const onDocument=require('./workspace-events');
const {SuggestModal,Notice}=require('obsidian');

const clean=text=>String(text??'').replace(/\s+/g,' ').trim();
const fold=text=>clean(text).normalize('NFKD').toLowerCase().replace(/\p{M}/gu,'').replace(/[{}_]/g,'');
const short=text=>{const s=clean(text);return s.length>78?s.slice(0,75).trimEnd()+'…':s;};
const kinds={paper:'Paper',draft:'Draft',annotation:'Comment',result:'Result',note:'Note',highlight:'Highlight'};
function matches(rows,query,source){
  const words=fold(query).split(' ').filter(Boolean);
  const pageTerm=words.find(w=>/^p\.?[0-9]+$/.test(w));
  const page=pageTerm?Number(pageTerm.replace(/\D/g,'')):null;
  const terms=words.filter(w=>w!==pageTerm),found=[];
  for(const row of rows){
    const pageLink=page!==null&&row.paper&&row.pdf&&page>0&&page<=row.pageCount;
    const ownPassage=row.file.path===source&&row.mark&&!row.pdfOnly;
    if((page!==null&&row.page!==page&&!pageLink)||(!pageLink&&!ownPassage&&row.file.path===source))continue;
    if(!terms.every(w=>row.search.includes(w)))continue;
    const score=terms.reduce((n,w)=>n+(row.heading.includes(w)?5:0),0);
    found.push({row:pageLink?{...row,page,kind:'PDF page',pdfOnly:true}:ownPassage?{...row,kind:'PDF passage',pdfOnly:true}:row,score});
  }
  return found.sort((a,b)=>b.score-a.score||Number(b.row.here)-Number(a.row.here)||
    (words.length?a.row.book.localeCompare(b.row.book)||(a.row.page||0)-(b.row.page||0):b.row.modified-a.row.modified)).map(x=>x.row);
}
function target(p,entry,here){
  const {m,file,type,title}=entry,paper=type==='paper'||type==='draft';
  const book=clean(entry.parent?.title||(paper?title:m.source_pdf?.split('/').pop()?.replace(/\.pdf$/i,'')));
  const pdf=m.source_pdf&&p.app.vault.getAbstractFileByPath(m.source_pdf);
  const state=pdf&&p.pdfAnnotations.data.pdfStates[pdf.path];
  const page=Number(m.source_page)||null;
  const mark=type==='annotation'&&p.pdfAnnotations.deletions.linkedMark(file);
  const version=m.source_sha256;
  const kind=type==='result'&&m.selection==='suggested'?'Result · Suggested':kinds[type];
  return {file,title:clean(title),kind,book,paper,page,version,mark,pdf,modified:entry.modified,
    here:!!here&&here===m.source_pdf,authors:entry.authors,
    pageCount:version&&state?.version===version?state.pageCount:0,
    heading:fold(title),search:fold([kind,title,entry.kind,m.math_topics,m.tags,...Object.values(entry.fields)].join(' '))};
}
function markerFor(row,state){
  if(!row.version||state.version!==row.version||row.page<1||row.page>state.pageCount)throw Error('The PDF edition or page changed. Reopen the link picker.');
  if(!row.mark)return null;
  const m=row.mark;
  const candidates=state.annotations.filter(a=>m.nm?a.nm===m.nm:
    !a.nm&&a.id===m.id&&JSON.stringify(a.snapshot)===JSON.stringify(m.snapshot));
  if(candidates.length!==1||candidates[0].page!==row.page||candidates[0].subtype!==m.subtype)
    throw Error('The PDF mark changed or is ambiguous. Reopen the link picker.');
  return candidates[0];
}
const libraryWrites=require('./library-writes');
function capture(editor,view,fromMenu=false,blank=null,plugin=null){
  const file=view?.file,text=editor.getValue();
  let from=editor.getCursor('from'),to=editor.getCursor('to'),selected=editor.getSelection();
  // macOS can select a blank line's newline after the editor menu opens.
  // Collapse only the insertion range so cancel never changes the document.
  // Native menus may collapse that selection onto the next line on close.
  if(blank&&blank.file===file&&blank.text===text&&!selected&&to.line===blank.pos.line+1&&to.ch===0)
    from=to=blank.pos;
  if(fromMenu&&selected&&/^[ \t]*(?:\r?\n)?$/.test(selected)&&
    (to.line===from.line||(to.line===from.line+1&&to.ch===0))){
    to=from;selected='';
  }
  if(!file||file.extension?.toLowerCase()!=='md'||view.editor!==editor)throw Error('Place the cursor in a Markdown note first.');
  if(from.line!==to.line||editor.listSelections?.().length>1)throw Error('Select a single line or place the cursor where you want the link.');
  if(/^[\s]*$/.test(selected)&&selected)throw Error('Select words or place the cursor where you want the link.');
  if(/^[\ufeff]?---\r?\n/.test(text)){
    const end=text.split('\n').findIndex((l,i)=>i>0&&/^---\s*$/.test(l));
    if(end<0||from.line<=end)throw Error('Place the cursor below the note properties.');
  }
  const originalPath=file.path;
  return {file,selected,insert(link){
    if(plugin)libraryWrites(plugin).editorTarget(file,text,originalPath);
    if(view.file!==file||view.editor!==editor||view.getMode?.()==='preview'||editor.getValue()!==text)
      throw Error('The note changed. Place your cursor and insert the link again.');
    editor.replaceRange(link,from,to);
    editor.setCursor({line:from.line,ch:from.ch+link.length});
    editor.focus();
  }};
}
function linkText(app,source,file,fragment,label,selected){
  const alias=selected||short(label).replace(/[\[\]|]/g,' ').trim()||'Source';
  if(/[\[\]|]/.test(alias)){
    const path=file.path.split('/').map(encodeURIComponent).join('/').replace(/\(/g,'%28').replace(/\)/g,'%29');
    return '['+alias.replace(/[\[\]]/g,'\\$&')+']('+path+fragment+')';
  }
  return app.fileManager.generateMarkdownLink(file,source,fragment,alias);
}
class Picker extends SuggestModal{
  constructor(plugin,dest,rows){
    super(plugin.app);this.plugin=plugin;this.dest=dest;this.rows=rows;
    this.setPlaceholder('Search papers, comments, highlights or results…');
    this.setInstructions([{command:'↵',purpose:'Insert link'},{command:'⇧ ↵',purpose:'PDF passage'},{command:'p9',purpose:'Filter by page'}]);
    this.emptyStateText='No matching research links';
    this.limit=80;
    this.suggestions=new WeakMap();
    this.inputEl.setAttribute('aria-label','Search research links');
    // Refreshing SuggestModal resets its selected row. Once navigation starts,
    // expose late highlights on the next edit instead of moving the selection.
    this.inputEl.addEventListener('keydown',event=>{
      if(['ArrowUp','ArrowDown','PageUp','PageDown','Home','End'].includes(event.key))this.navigating=true;
    },true);
    this.inputEl.addEventListener('input',()=>{this.navigating=false;});
    this.inputEl.addEventListener('compositionstart',()=>{this.composing=true;});
    this.inputEl.addEventListener('compositionend',()=>{this.composing=false;});
    this.scope.register(['Shift'],'Enter',e=>{
      if(e.isComposing)return;
      const el=this.containerEl.querySelector('.suggestion-item.is-selected');
      const row=el&&this.suggestions.get(el);
      if(row&&(row.mark||row.pdfOnly)){this.close();this.choose(row,true);}
      return false;
    });
  }
  refreshHighlights(){
    if(this.navigating||this.composing||!this.inputEl.isConnected)return;
    const InputEvent=this.inputEl.ownerDocument.defaultView.Event;
    this.inputEl.dispatchEvent(new InputEvent('input',{bubbles:true}));
  }
  getSuggestions(q){return matches(this.rows,q,this.dest.file.path);}
  renderSuggestion(row,el){
    this.suggestions.set(el,row);el.addClass('mod-complex');
    const body=el.createDiv({cls:'suggestion-content'});
    body.createDiv({cls:'suggestion-title',text:short(row.title)});
    const context=[row.kind,row.page?'p. '+row.page:'',row.paper?row.authors:row.book].filter(Boolean).join(' · ');
    body.createDiv({cls:'suggestion-note',text:context});
    if(row.mark&&!row.pdfOnly){
      const b=el.createEl('button',{text:'PDF',cls:'mod-muted',attr:{type:'button','aria-label':'Link to PDF passage'}});
      b.addEventListener('mousedown',e=>e.preventDefault());
      b.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();this.close();this.choose(row,true);});
    }
  }
  onChooseSuggestion(row,event){this.choose(row,!!event?.shiftKey&&!!row.mark);}
  choose(row,pdf){
    if(this.chosen)return;this.chosen=true;
    this.plugin.run(async()=>{
      const {file:source,selected,insert}=this.dest,v=this.app.vault;
      let file=row.file,fragment='',label=row.title;
      if(pdf||row.pdfOnly){
        file=row.pdf;
        if(!file||v.getAbstractFileByPath(file.path)!==file)throw Error('Source PDF unavailable.');
        const pa=this.plugin.pdfAnnotations,ds=pa.deletions;
        await pa.queues.get(file.path);
        const state=await ds.inspect(file);
        const mark=markerFor(row,{...state,version:ds.versionForState(file,state)});
        if(pa.queues.has(file.path))throw Error('The PDF is changing. Please try again.');
        fragment='#page='+row.page+(mark?'&annotation='+encodeURIComponent(mark.id):'');
        label=short(row.title).slice(0,65)+' · p. '+row.page;
      }
      if(v.getAbstractFileByPath(source.path)!==source||v.getAbstractFileByPath(file.path)!==file)
        throw Error('A note moved while the picker was open. Please try again.');
      insert(linkText(this.app,source.path,file,fragment,label,selected));
    });
  }
}
async function open(plugin,editor,view,fromMenu=false,blank=null){
  const dest=capture(editor,view,fromMenu,blank,plugin),search=plugin.searchReview,pa=plugin.pdfAnnotations,flow=plugin.annotationWorkflow;
  await Promise.all([search.ready,pa.deletions.ready]);
  const here=plugin.fields(dest.file).source_pdf,refs=search.references(),rows=[];
  for(const path of search.records.keys()){
    const entry=search.entry(path,refs);
    if(entry&&!entry.dismissed&&kinds[entry.type])rows.push(target(plugin,entry,here));
  }
  const picker=new Picker(plugin,dest,rows);picker.open();
  // Read only PDFs with unlinked highlights. Keep notes searchable while text loads.
  const done=new Set(),notesFor=flow.paperNoteLookup();
  for(const paper of rows.filter(r=>r.paper&&r.pdf)){
    if(!picker.inputEl.isConnected)break;
    const {pdf,version}=paper,state=pa.data.pdfStates[pdf.path];
    if(!state||state.version!==version||done.has(pdf.path))continue;
    done.add(pdf.path);
    const notes=notesFor(pdf.path,version);
    const linked=new Set(notes.map(f=>pa.deletions.linkedMark(f)?.id));
    if(!state.annotations.some(a=>a.subtype==='/Highlight'&&!linked.has(a.id)))continue;
    try{
      const highlights=await flow.highlightRows(pdf,version,notes);
      if(!picker.inputEl.isConnected)break;
      for(const h of highlights||[]){
        const mark=state.annotations.find(a=>a.id===h.annotationId&&a.page===h.page);
        if(!mark||state.currentHash!==h.revision)continue;
        const title=h.text||h.comment||'Highlight';
        rows.push({...paper,file:pdf,kind:'Highlight',title,mark,page:h.page,pdfOnly:true,paper:false,
          heading:fold(title),search:fold(['Highlight',title,h.comment,paper.book,paper.authors,pdf.basename].join(' '))});
      }
      if(highlights?.length)picker.refreshHighlights();
    }catch{if(picker.inputEl.isConnected)new Notice('Some highlights are unavailable. Check that the PDF is stored locally.');}
  }
}
function installCrossReferences(plugin){
  const {workspace:w,metadataCache}=plugin.app,original=w.openLinkText;
  let clickSource=null,enabled=true,expiry;
  const remember=e=>{
    clearTimeout(expiry);clickSource=null;
    if(e.button!==0||e.altKey||e.shiftKey)return;
    const leaf=w.activeLeaf;
    if(leaf?.view?.getViewType()!=='markdown'||!leaf.view.containerEl.contains(e.target))return;
    if(!e.target.closest?.('.cm-hmd-internal-link,.cm-link,.internal-link'))return;
    clickSource=leaf;
    expiry=setTimeout(()=>{clickSource=null;},600);
  };
  onDocument(plugin,'click',remember,true);
  const isVisible=l=>l.view.containerEl.getBoundingClientRect().width>0;
  const wrapped=async function(link,source,newLeaf,...args){
    const origin=clickSource,normal=()=>original.call(this,link,source,newLeaf,...args);
    if(!enabled||!origin||origin!==w.activeLeaf||origin.view.file?.path!==source||
       typeof link!=='string'||newLeaf==='window'||newLeaf==='split')return normal();
    const [name,fragment='']=link.split('#');
    const dest=name&&metadataCache.getFirstLinkpathDest(name,source);
    if(!dest||dest.path===source||plugin.libraryScope&&(!plugin.libraryScope.contains(source)||!plugin.libraryScope.contains(dest.path)))return normal();
    const relative=plugin.libraryScope?plugin.libraryScope.relative(dest.path):dest.path;
    const isPage=dest.extension?.toLowerCase()==='pdf'&&(new URLSearchParams(fragment).has('page')||/^(Papers|Drafts)\//.test(relative));
    const record=plugin.searchReview?.records.get(dest.path);
    if(!isPage&&(!record||!kinds[record.type]||fragment))return normal();
    clickSource=null;
    if(plugin.readingLeaf&&origin.getRoot()===w.rootSplit){
      if(isPage){
        const target=dest.path+(fragment?'#'+fragment:'');
        // An inserted cross-reference can point to a different paper than the author's source.
        return plugin.openPdf(target,plugin.fields(origin.view.file).source_link===target?source:'');
      }
      return plugin.openReadingTab(dest,{beside:true});
    }
    const siblings=[];
    w.iterateAllLeaves(l=>{
      if(l.parent!==origin.parent&&l.getRoot()===origin.getRoot()&&isVisible(l)&&
        ['pdf','markdown'].includes(l.view.getViewType()))siblings.push(l);
    });
    const matching=siblings.find(l=>l.view.file?.path===dest.path);
    const peer=matching||siblings.find(l=>!l.getViewState().pinned)||siblings[0];
    if(!peer)return original.call(this,link,source,'split',...args);
    w.setActiveLeaf(peer,{focus:false});
    return original.call(this,link,source,matching?false:'tab',...args);
  };
  w.openLinkText=wrapped;
  plugin.register(()=>{enabled=false;clearTimeout(expiry);if(w.openLinkText===wrapped)w.openLinkText=original;});
}
function register(plugin){
  const allowed=view=>!plugin.libraryScope||plugin.libraryScope.contains(view?.file?.path);
  const start=(editor,view)=>{if(allowed(view))return plugin.run(()=>open(plugin,editor,view));};
  installCrossReferences(plugin);
  plugin.addCommand({id:'insert-research-link',name:'Insert research link',editorCallback:start});
  let clickedLine=null;
  onDocument(plugin,'contextmenu',event=>{
    const line=event.target.closest?.('.cm-content .cm-line');
    clickedLine=line;
    setTimeout(()=>{if(clickedLine===line)clickedLine=null;},500);
  },true);
  plugin.registerEvent(plugin.app.workspace.on('editor-menu',(menu,editor,view)=>{
    const line=clickedLine;clickedLine=null;
    if(view?.file?.extension?.toLowerCase()!=='md'||!allowed(view))return;
    let blank=null;
    if(line&&view.containerEl?.contains(line)&&editor.cm?.posAtDOM&&editor.listSelections().length===1){
      const pos=editor.offsetToPos(editor.cm.posAtDOM(line,0));
      if(editor.getLine(pos.line)==='')blank={pos,file:view.file,text:editor.getValue()};
    }
    menu.addItem(item=>item.setTitle('Insert research link').setIcon('link').onClick(()=>plugin.run(()=>open(plugin,editor,view,true,blank))));
  }));
}
module.exports={register,matches,capture,markerFor,linkText};
