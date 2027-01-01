const yamlHeader=require('./front-matter');
const onDocument=require('./workspace-events');
const {submitOnEnter}=require('./accessibility');
const libraryWrites=require('./library-writes');
const discover=require('./library-discovery');
const Desktop=require('./desktop');
const HighlightGeometry=require('./highlight-geometry');
const HighlightEditing=require('./highlight-editing');
const openDocument=require('./pdf-document');
const {Modal,Setting,Notice,setIcon,loadPdfJs,normalizePath,parseYaml}=require('obsidian');
const NamingRules=require('./naming-rules');
const QuestionLayout=require('./question-status');
const sha=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(x=>x.toString(16).padStart(2,'0')).join('');
const safe=text=>String(text).replace(/[\\/:*?"<>|#\[\]]/g,' ').replace(/\s+/g,' ').trim().slice(0,115);
const fm=fields=>'---\n'+Object.entries(fields).map(([k,v])=>`${k}: ${JSON.stringify(v)}`).join('\n')+'\n---\n\n';
const short=text=>{const s=text.replace(/\s+/g,' ').trim();return s.length>75?s.slice(0,72).replace(/\s+\S*$/,'')+'…':s;};

class TitleModal extends Modal {
  constructor(flow,file){super(flow.app);this.flow=flow;this.file=file;}
  onOpen(){this.modalEl.addClass('research-dialog');
    this.contentEl.createEl('h2',{text:'Name this annotation'});
    let title=this.flow.plugin.fields(this.file).annotation_title || this.file.basename;
    let field;
    const input=new Setting(this.contentEl).setName('Title').addText(c=>{field=c.inputEl;field.setAttribute('aria-label','Title');c.setValue(title).onChange(v=>title=v);c.inputEl.style.width='100%';setTimeout(()=>c.inputEl.focus(),0);});
    input.controlEl.style.width='70%';
    new Setting(this.contentEl).addButton(c=>{
      submitOnEnter(field,c.buttonEl);
      c.setButtonText('Rename note').setCta().onClick(()=>this.flow.plugin.run(async()=>{
        if(this.saving)return;
        if(!safe(title))throw new Error('Enter a descriptive title.');
        this.saving=true;c.setDisabled(true);
        try{await this.flow.rename(this.file,title.trim());this.close();}
        finally{this.saving=false;c.setDisabled(false);}
      }));
    });
  }
  onClose(){this.contentEl.empty();}
}

module.exports=class AnnotationWorkflow {
  attachReference(fields,reference){
    if(reference&&!discover(this.plugin).scope.isReference(reference))throw Error('Choose a paper note inside the library.');
    if(reference)fields.reference=reference;
    const parent=reference?{path:reference,m:this.plugin.fields(this.app.vault.getAbstractFileByPath(reference))}:null;
    if(discover(this.plugin).scope.isPrivate({m:fields,parent})){
      fields.local_processing_only=true;
      fields.source_kind='draft';
    }
  }
  constructor(plugin){this.plugin=plugin;this.app=plugin.app;this.buttons=new Set();this.inFlight=null;this.created=new Map();this.selections=new WeakMap();}
  onload(){
    this.highlightEditing=new HighlightEditing(this);
    this.plugin.pdfAnnotations.data.annotationPaperFolders ||= {};
    this.plugin.addCommand({id:'browse-annotations',name:'Browse comments by paper',callback:()=>this.plugin.run(()=>this.openLibrary())});
    this.plugin.addCommand({id:'organize-annotations',name:'Organize annotation notes by paper',callback:()=>this.plugin.run(()=>this.organizeAll())});
    this.plugin.addCommand({id:'comment-on-pdf-selection',name:'Comment on selected PDF passage',callback:()=>this.plugin.run(()=>this.capture())});
    this.plugin.addCommand({id:'delete-annotation',name:'Delete current annotation and PDF highlight',checkCallback:checking=>{const f=this.app.workspace.getActiveFile();if(!this.isAnnotation(f))return false;if(!checking)this.plugin.run(()=>this.plugin.pdfAnnotations.deletions.requestDeleteNote(f));return true;}});
    this.plugin.addCommand({id:'rename-annotation',name:'Rename current annotation',checkCallback:checking=>{const f=this.app.workspace.getActiveFile();if(!this.isAnnotation(f))return false;if(!checking)new TitleModal(this,f).open();return true;}});
    this.plugin.registerEvent(this.app.workspace.on('pdf-menu',(menu,data)=>this.pdfMenu(menu,data)));
    onDocument(this.plugin,'click',event=>this.onPdfClick(event),true);
    onDocument(this.plugin,'selectionchange',event=>{
      const leaf=this.app.workspace.activeLeaf;
      if(leaf?.view?.getViewType()!=='pdf'||leaf.view.containerEl.ownerDocument!==event.target)return;
      const selected=this.readSelection(leaf);
      if(selected)this.selections.set(leaf,{source:selected,at:Date.now()});
      else if(this.hasPendingPassageSelection(leaf))this.selections.delete(leaf);
    });
    const schedule=()=>{
      if(this.closed||this.frame)return;
      this.frame=requestAnimationFrame(()=>{this.frame=null;if(!this.closed)this.attachToolbars();});
    };
    this.plugin.registerEvent(this.app.workspace.on('layout-change',schedule));
    this.plugin.registerEvent(this.app.workspace.on('file-open',schedule));
    this.plugin.registerEvent(this.app.vault.on('rename',schedule));
    this.plugin.registerEvent(this.app.workspace.on('active-leaf-change',schedule));
    this.plugin.registerEvent(this.app.vault.on('rename',(file,oldPath)=>{if(!discover(this.plugin).scope.contains(oldPath))return;for(const [key,path] of this.created)if(path===oldPath){if(discover(this.plugin).scope.contains(file.path))this.created.set(key,file.path);else this.created.delete(key);}}));
    const selector='.pdf-toolbar,.pdf-toolbar-right';
    const observer=this.toolbarObserver=new MutationObserver(records=>{
      for(const record of records)for(const node of record.addedNodes){
        if(node.nodeType===1&&(node.matches(selector)||node.querySelector(selector))){schedule();return;}
      }
    });
    this.plugin.register(()=>{this.closed=true;observer.disconnect();if(this.frame)cancelAnimationFrame(this.frame);for(const b of this.buttons)b.remove();});
    this.app.workspace.onLayoutReady(schedule);
    this.app.workspace.onLayoutReady(()=>{
      if(this.closed)return;
      this.organizationReady=this.plugin.run(async()=>{
        await this.plugin.pdfAnnotations.deletions.ready;
        if(this.closed)return;
        await this.plugin.projectReady;
        if(!this.closed)await this.organizeAll();
      });
    });
    this.highlightEditing.onload();
  }
  editingIssue(child){
    const owner=this.plugin.pdfAnnotations;
    try{
      const io=owner.install();
      if(!owner.plus.lib.isEditable(child))return 'PDF++ reports this PDF is read-only. Check native PDF editing in PDF++ and use an editable local copy.';
      // ensure() writes both comments and highlights with addAnnotation.
      if(typeof io.addAnnotation==='function')return '';
    }catch{}
    return 'PDF editing is unavailable. Check that PDF++ is enabled and compatible, then reopen the PDF.';
  }
  pdfMenu(menu,data){
    if(!discover(this.plugin).manages(menu.child?.file))return;
    const pane=this.app.workspace?.getLeavesOfType?.('pdf').find(leaf=>leaf.view.viewer?.child===menu.child);
    const selected=this.readSelection(pane),annotation=this.fromAnnotationMenu(menu,data);
    const selection=selected?.file===menu.child?.file&&selected?.page===data.pageNumber?selected:null;
    const add=(title,icon,action,target=menu)=>target.addItem(item=>item.setTitle(title).setIcon(icon).onClick(()=>this.plugin.run(action)));
    if(!annotation&&!selection){
      // A scanned or read-only page is still a valid notebook source.
      const page=data?.pageNumber,file=menu.child.file;
      if(this.plugin.notebook&&Number.isSafeInteger(page)&&page>0&&this.plugin.reading?.ref(file.path))
        add('Quick note on page '+page,'notebook-pen',()=>this.plugin.notebook.quick({file,page}));
      return;
    }
    const owner=this.plugin.pdfAnnotations;
    const state=annotation&&owner.data.pdfStates[annotation.file.path];
    const linked=annotation&&this.pdfMenuComment(annotation,state,state?.version);
    const comment=()=>linked
      ?add('Open comment','message-square',async()=>{
        const current=await owner.deletions.inspect(annotation.file);
        const note=this.pdfMenuComment(annotation,current,owner.deletions.versionForState(annotation.file,current));
        if(note!==linked)throw Error('The linked comment changed. Open the PDF menu again.');
        return this.openForWriting(note);
      })
      :add('Add comment','message-square-plus',()=>this.capture(annotation||selection,pane));
    const hitHighlight=annotation&&(annotation.subtype==='Highlight'||!annotation.subtype);
    const overlaps=(a,b)=>a&&b&&a[0]<b[2]&&a[2]>b[0]&&a[1]<b[3]&&a[3]>b[1];
    const marks=selection&&(owner.data.pdfStates[selection.file.path]?.annotations||[]);
    const canAdjust=hitHighlight||marks?.some(mark=>mark.page===selection.page&&mark.subtype==='/Highlight'&&selection.rects.some(rect=>overlaps(rect,mark.rect)));
    const adjust=()=>add('Adjust highlight','highlighter',()=>this.highlightEditing.adjust({source:hitHighlight?annotation:null,selection}));
    const original=Array.isArray(menu.items)?[...menu.items]:[];
    const canGroup=Array.isArray(menu.items)&&Array.isArray(menu.sections)&&
      (!original.length||original.some(item=>typeof item.setSubmenu==='function'));
    if(canGroup)menu.items.length=0;
    else menu.addSeparator();
    // A selection on an existing annotation must never create a second mark.
    if(selection&&!annotation){
      const reason=this.editingIssue(menu.child);
      if(reason)add('Why can’t I mark this PDF?','help-circle',()=>new Notice(reason,9000));
      else{
        add('Highlight','highlighter',()=>{
          const issue=this.editingIssue(menu.child);
          if(issue)throw Error(issue);
          return this.saveHighlight(selection);
        });
        comment();
        if(canAdjust)adjust();
      }
    }else{
      comment();
      if(canAdjust)adjust();
    }
    if(selection&&this.plugin.notebook&&this.plugin.reading?.ref(selection.file.path))
      add('Quick note','notebook-pen',()=>this.plugin.notebook.quick(selection));
    if(!canGroup)return;
    if(selection)menu.addItem(item=>{
      const copy=item.setTitle('Copy').setIcon('copy').setSubmenu();
      copy.setUseNativeMenu(false);
      const write=async(text,message)=>{
        await navigator.clipboard.writeText(text);
        new Notice(message);
      };
      add('Text','copy',()=>write(selection.text,'Selected text copied.'),copy);
      add('Passage link','link',()=>{
        const subpath=selection.sourceLink.slice(selection.file.path.length);
        const link=this.app.fileManager.generateMarkdownLink(selection.file,'',subpath,`PDF page ${selection.page}`);
        return write(link,'Passage link copied.');
      },copy);
    });
    if(original.length)menu.addItem(item=>{
      const extra=item.setTitle('PDF tools').setIcon('ellipsis').setSubmenu();
      extra.setUseNativeMenu(false);
      extra.sections=[...menu.sections];
      extra.submenuConfigs={...menu.submenuConfigs};
      for(const entry of original){entry.menu=extra;extra.items.push(entry);}
    });
  }
  pdfMenuComment(source,state,version){
    const marker=state?.annotations.find(mark=>mark.page===source.page&&mark.id===source.annotationId&&source.rect.every((value,i)=>Math.abs(value-mark.rect?.[i])<.15));
    if(!marker||!version)return null;
    return this.highlightEditing.noteFor({...source,annotationNm:marker.nm,rect:marker.rect},version);
  }
  isAnnotation(file){return discover(this.plugin).annotationPath(file?.path)&&['imported-annotation','research-annotation'].includes(this.plugin.fields(file).type);}
  annotations(){
    const lib=discover(this.plugin);
    return lib.markdown('annotations').filter(f=>this.isAnnotation(f)&&(!lib.scope.root||lib.validSources(this.plugin.fields(f))));
  }
  sorted(notes){
    const number=(value,fallback)=>Number.isFinite(Number(value))&&value!==null?Number(value):fallback;
    return [...notes].sort((a,b)=>{
      const x=this.plugin.fields(a),y=this.plugin.fields(b),page=number(x.source_page,Infinity)-number(y.source_page,Infinity);
      if(page)return page;
      const top=m=>Array.isArray(m.source_quad_rects)&&m.source_quad_rects.length?Math.max(...m.source_quad_rects.map(r=>r[3])):number(m.annotation_rect?.[3],-Infinity);
      const position=top(y)-top(x);if(position&&!Number.isNaN(position))return position;
      const left=number(x.annotation_rect?.[0],Infinity)-number(y.annotation_rect?.[0],Infinity);if(left&&!Number.isNaN(left))return left;
      return String(x.annotation_title || a.basename).localeCompare(String(y.annotation_title || b.basename),undefined,{numeric:true}) || a.path.localeCompare(b.path);
    });
  }
  paperNoteLookup(){
    const byPdf=new Map();
    for(const note of this.annotations()){
      const key=this.plugin.fields(note).source_pdf;
      if(!byPdf.has(key))byPdf.set(key,[]);
      byPdf.get(key).push(note);
    }
    return (pdf,version)=>this.sorted((byPdf.get(pdf)||[]).filter(f=>!version||this.plugin.fields(f).source_sha256===version));
  }
  paperNotes(pdf,version){return this.sorted(this.annotations().filter(f=>{const m=this.plugin.fields(f);return m.source_pdf===pdf&&(!version||m.source_sha256===version);}));}
  async saveHighlight(source){
    const owner=this.plugin.pdfAnnotations,version=await owner.versionFor(source.file);
    const key=await sha(new TextEncoder().encode(`${version}:${source.sourceLink}`));
    return owner.ensure({...source,expectedVersion:version,highlightOnly:true},key,short(source.text));
  }
  async readPdf(file,path=file.path){
    await loadPdfJs();
    const library=discover(this.plugin);
    library.requirePDF(file,path);
    const bytes=new Uint8Array(await this.app.vault.readBinary(file));
    library.requirePDF(file,path);
    return openDocument(window.pdfjsLib,bytes);
  }
  highlightPassage(annotation,content){
    const rect=Array.from(annotation.rect),points=annotation.quadPoints;
    let rects;
    try{rects=HighlightGeometry.fromQuads(Array.from(points||[]));}catch{rects=[rect];}
    const includes=(x,y)=>rects.some(r=>x>=r[0]&&x<=r[2]&&y>=r[1]&&y<=r[3]);
    const text=content.items.map(item=>{
      if(item.chars?.length){
        const selected=item.chars.filter(char=>char.r?.length===4&&includes((char.r[0]+char.r[2])/2,(char.r[1]+char.r[3])/2));
        if(selected.length===item.chars.length&&typeof item.str==='string')return item.str;
        return selected.map(char=>char.u||char.c||'').join('');
      }
      const [,,,,x,y]=item.transform||[],height=item.height||0,width=item.width||0;
      return rects.some(r=>x<r[2]&&x+width>r[0]&&y<r[3]&&y+height>r[1])?item.str:'';
    }).filter(Boolean).join(' ').replace(/\s+/g,' ').trim();
    return {text,rect,rects};
  }
  bareHighlights(state,notes){
    const pages=new Map();
    for(const note of notes){
      const m=this.plugin.fields(note),page=m.source_page,name=m.pdf_annotation_nm||m.annotation_external_id;
      if(!pages.has(page))pages.set(page,{names:new Set(),ids:new Set()});
      const seen=pages.get(page);
      // A PDF rewrite can reassign an object ID. Only unnamed legacy
      // notes use that ID, and only on their original page.
      if(name)seen.names.add(name);else seen.ids.add(m.annotation_id);
    }
    return state.annotations.filter(mark=>{
      if(mark.subtype!=='/Highlight')return false;
      const seen=pages.get(mark.page);
      return !seen||(!seen.names.has(mark.nm)&&!seen.ids.has(mark.id));
    });
  }
  counts(path,version,notes){
    const state=this.plugin.pdfAnnotations.data.pdfStates[path];
    const known=!!version&&state?.version===version&&Array.isArray(state.annotations);
    const highlights=known?this.bareHighlights(state,notes).length:null;
    const label=(n,name)=>n+' '+name+(n===1?'':'s');
    const parts=[];
    if(notes.length)parts.push(label(notes.length,'comment'));
    if(highlights)parts.push(label(highlights,'highlight'));
    return parts.join(' · ')||(known?'':'Comments and highlights');
  }
  async highlightRows(file,version,notes,readOnly=false,current=()=>true){
    const owner=this.plugin.pdfAnnotations;
    if(!file||!current())return;
    if(!discover(this.plugin).manages(file))return;
    const bytes=await this.app.vault.readBinary(file);
    if(!current())return;
    const revision=await sha(bytes);
    if(!current())return;
    let state=owner.data.pdfStates[file.path];
    if(readOnly&&state?.currentHash!==revision)return;
    if(state?.currentHash!==revision)state=await owner.deletions.inspect(file);
    if(state.currentHash!==revision||owner.deletions.versionForState(file,state)!==version)return;
    const marks=this.bareHighlights(state,notes);
    if(!marks.length)return [];
    await loadPdfJs();
    if(!current())return;
    const pdf=await openDocument(window.pdfjsLib,new Uint8Array(bytes));
    const rows=[];
    try{
      if(!current())return;
      const pages=new Map();
      for(const {page,id} of marks){
        if(!pages.has(page))pages.set(page,new Set());
        pages.get(page).add(id);
      }
      for(const number of [...pages.keys()].sort((a,b)=>a-b)){
        if(!current())return;
        const page=await pdf.getPage(number),ids=pages.get(number);
        try{
          if(!current())return;
          const annotations=await page.getAnnotations();
          const native=annotations.filter(a=>a.subtype==='Highlight'&&ids.has(a.id));
          if(!native.length)continue;
          if(!current())return;
          const content=await page.getTextContent({includeChars:true});
          if(!current())return;
          for(const a of native.sort((x,y)=>y.rect[3]-x.rect[3]||x.rect[0]-y.rect[0])){
            const passage=this.highlightPassage(a,content);
            rows.push({...passage,file,page:number,annotationId:a.id,subtype:'Highlight',revision,
              comment:a.contentsObj?.str||a.contents||'',sourceLink:`${file.path}#page=${number}&annotation=${a.id}`});
          }
        }finally{page.cleanup();}
      }
    }finally{await pdf.destroy();}
    return rows;
  }
  async renderHighlightOnly(el,file,version,notes){
    const rows=await this.highlightRows(file,version,notes);
    if(!rows?.length)return;
    const section=el.createEl('section',{cls:'research-bare-highlights'});
    section.createEl('h2',{text:'Highlights'});
    const list=section.createEl('ol');
    for(const [index,source] of rows.entries()){
      const row=list.createEl('li').createDiv({cls:'research-highlight-row'});
      const label=short(source.text)||'Highlight';
      const title=this.plugin.button(row,`${label} · p${source.page}`,()=>toggle());
      title.addClass('research-highlight-passage');
      const toggle=this.plugin.previews.bind(row.parentElement,title,{mark:source});
      const add=this.plugin.button(row,'Add comment',()=>this.capture(source));
      add.addClass('research-highlight-add');
      add.setAttribute('aria-label',`Add comment to highlight ${index+1}, PDF page ${source.page}`);
    }
  }
  groups(notes=this.annotations()){
    const lookup=this.plugin.referenceLookup(),versionsByPdf=new Map(),counts=new Map();
    for(const {pdf,version} of Object.values(this.plugin.pdfAnnotations.data.annotationPaperFolders||{})){
      if(!versionsByPdf.has(pdf))versionsByPdf.set(pdf,[]);
      versionsByPdf.get(pdf).push(version);
    }
    const groups=new Map();for(const note of notes){const m=this.plugin.fields(note),key=JSON.stringify([m.source_pdf,m.source_sha256]);if(!groups.has(key)){
      const file=this.app.vault.getAbstractFileByPath(m.source_pdf),reference=lookup(m)?.file||null,r=this.plugin.fields(reference);
      counts.set(m.source_pdf,(counts.get(m.source_pdf)||0)+1);
      groups.set(key,{pdf:m.source_pdf,version:m.source_sha256,file,reference,title:r.title || file?.basename || m.source_pdf,edition:r.source_sha256===m.source_sha256?r.pdf_version:null,notes:[]});
    }groups.get(key).notes.push(note);}
    return [...groups.values()].sort((a,b)=>String(a.title).localeCompare(String(b.title),undefined,{numeric:true}) || a.pdf.localeCompare(b.pdf) || String(a.version).localeCompare(String(b.version))).map(group=>{
      const versions=versionsByPdf.get(group.pdf)||[];
      const multiple=counts.get(group.pdf)>1;
      return {...group,edition:group.edition || (multiple?`Saved PDF version ${Math.max(0,versions.indexOf(group.version))+1}`:null),notes:this.sorted(group.notes)};
    });
  }
  async paperFolder(file,version){
    const task=async()=>{
      const lib=discover(this.plugin);
      if(lib.scope.root)lib.requirePDF(file);
      const registry=this.plugin.pdfAnnotations.data.annotationPaperFolders;
      const matches=m=>m?.type==='paper-annotation-index'&&m.source_pdf===file.path&&m.source_sha256===version;
      const {scope}=discover(this.plugin),root=scope.paths.annotations;
      const annotations=this.app.vault.getAbstractFileByPath(root);
      const registered=Object.keys(registry).filter(path=>scope.under(path,'annotations')&&registry[path].pdf===file.path&&registry[path].version===version);
      const readIndex=async path=>{
        const index=this.app.vault.getAbstractFileByPath(path+'/_Comments.md');
        if(index?.extension?.toLowerCase()!=='md')return null;
        const raw=await this.app.vault.read(index);
        return parseYaml(raw.match(yamlHeader)?.[1]||'')||{};
      };
      let folder;
      for(const path of registered)if(matches(await readIndex(path))){folder=path;break;}
      if(!folder){
        // The index belongs to the paper version even if a synced settings
        // snapshot is missing its folder registration.
        const candidates=[];
        for(const entry of annotations?.children||[]){
          if(!scope.under(entry.path,'annotations')||!entry.children||!this.app.vault.getAbstractFileByPath(entry.path+'/_Comments.md'))continue;
          if(matches(await readIndex(entry.path)))candidates.push(entry);
        }
        candidates.sort((a,b)=>b.children.filter(f=>f.extension?.toLowerCase()==='md').length-a.children.filter(f=>f.extension?.toLowerCase()==='md').length||a.path.localeCompare(b.path,undefined,{numeric:true}));
        folder=candidates[0]?.path;
      }
      if(!folder){
        const base=`${root}/${NamingRules.safe(file.basename,Math.min(220,Desktop.room(this.app.vault,root,52)))}`;folder=base;let n=2;
        while(registry[folder]||Desktop.lookup(this.app.vault,folder))folder=`${base} (${n++})`;
      }
      if(!this.app.vault.getAbstractFileByPath(root))await libraryWrites(this.plugin).createFolder(root);
      if(!this.app.vault.getAbstractFileByPath(folder))await libraryWrites(this.plugin).createFolder(folder);
      const index=`${folder}/_Comments.md`,existing=this.app.vault.getAbstractFileByPath(index);
      if(!existing){
        await libraryWrites(this.plugin).create(index,fm({type:'paper-annotation-index',source_pdf:file.path,source_sha256:version})+`# Paper comments\n\nComments are listed in PDF page order, then from top to bottom on each page.\n\n\`\`\`research-library\npaper-annotations\n\`\`\`\n`);
      }else if(this.plugin.fields(existing).type&&this.plugin.fields(existing).type!=='paper-annotation-index')throw new Error('The paper comments index name is already used by another note.');
      if(registry[folder]?.pdf!==file.path||registry[folder]?.version!==version){
        registry[folder]={pdf:file.path,version};
        await this.plugin.pdfAnnotations.deletions.save();
      }
      return folder;
    };
    this.folderQueue=(this.folderQueue || Promise.resolve()).catch(()=>{}).then(task);return this.folderQueue;
  }
  async openPaperIndex(file,version){
    const folder=await this.paperFolder(file,version || await this.plugin.pdfAnnotations.versionFor(file));return this.openIndex(`${folder}/_Comments.md`);
  }
  async openIndex(path){
    const leaf=await this.plugin.open(path);
    if(leaf.view.getMode?.()!=='preview')await leaf.setViewState({type:'markdown',state:{file:path,mode:'preview'}});
    return leaf;
  }
  async openLibrary(){
    const root=discover(this.plugin).scope.paths.annotations,path=root+'/All paper comments.md';
    if(!this.app.vault.getAbstractFileByPath(path)){
      if(!this.app.vault.getAbstractFileByPath(root))await libraryWrites(this.plugin).createFolder(root);
      await libraryWrites(this.plugin).create(path,fm({type:'annotation-catalog'})+'# Comments by paper\n\n```research-library\nannotation-library\n```\n');
    }
    return this.openIndex(path);
  }
  async organizeNote(file){
    const lib=discover(this.plugin),pathBeforeRead=file.path;
    if(!lib.current(file,pathBeforeRead))return;
    // Newly restored files can precede metadata-cache updates. Read their saved
    // frontmatter so Undo also restores notes directly into the right folder.
    const raw=await this.app.vault.read(file),m=parseYaml(raw.match(yamlHeader)?.[1] || '') || {};
    if(!lib.current(file,pathBeforeRead)||!lib.validSources(m)||!lib.scope.importablePDF(m.source_pdf))return;
    if(!['research-annotation','imported-annotation'].includes(m.type)||!m.source_sha256)return;
    const pdf=this.app.vault.getAbstractFileByPath(m.source_pdf);if(!pdf)return;
    const registered=Object.keys(this.plugin.pdfAnnotations.data.annotationPaperFolders || {}).find(path=>path===file.parent?.path&&(this.plugin.pdfAnnotations.data.annotationPaperFolders[path].pdf===pdf.path)&&(this.plugin.pdfAnnotations.data.annotationPaperFolders[path].version===m.source_sha256));
    if(registered&&/^p\d{4} - /.test(file.basename))return file;
    await this.plugin.pdfAnnotations.deletions.flushNote(file);
    const path=await this.uniquePath(pdf,m.annotation_title || file.basename,m.source_page,file.path,m.source_sha256);
    if(path!==file.path)await libraryWrites(this.plugin).renameFile(file,path);
    return file;
  }
  async organizeAll(){
    for(const file of this.sorted(this.annotations())){
      if(this.closed)return;
      await this.organizeNote(file);
    }
    if(this.closed)return;
    await this.plugin.pdfAnnotations.deletions.idle();
    if(this.closed)return;
    await this.plugin.naming?.cleanupEmptyAnnotationFolders?.();
  }
  author(file){
    const reference=this.plugin.references().find(f=>this.plugin.paperInfo(f).path===file.path),m=this.plugin.fields(reference);
    const first=m.author?.[0];return safe(first?.family || first?.literal || file.basename.split(' - ')[0]) || 'Paper';
  }
  title(comment,text,page){
    const first=comment?.split(/\r?\n/).find(x=>x.trim());
    const heading=text?.normalize('NFKC').match(/\b(Definition|Lemma|Theorem|Corollary|Proposition|Remark)\s+([\d.A-Za-z′'’-]+)/i);
    if(first)return short(first);
    if(heading)return `${heading[1]} ${heading[2].replace(/\.+$/,'')}`;
    return NamingRules.annotationTitle({annotation_title:short(text || `Notes on page ${page}`)});
  }
  kind(text){return text?.normalize('NFKC').match(/^\s*(Definition|Lemma|Theorem|Corollary|Proposition)\b/i)?.[1]?.toLowerCase() || 'comment';}
  async uniquePath(file,title,page,ignore,version,userTitle=false){
    const folder=await this.paperFolder(file,version || await this.plugin.pdfAnnotations.versionFor(file));
    const base=`${folder}/${Desktop.fit(NamingRules.annotation({annotation_title:title,source_page:page,...(userTitle?{annotation_title_source:'user'}:{})}),Desktop.room(this.app.vault,folder,12))}`;
    let path=normalizePath(base+'.md'),n=2;
    while(Desktop.lookup(this.app.vault,path)&&path!==ignore)path=normalizePath(`${base} (${n++}).md`);
    return path;
  }
  editorLeaf(file){return this.plugin.readingLeaf(file);}
  async prepareNoteLeaf(file){
    const path=file.path;
    const check=()=>{
      if(this.closed||!discover(this.plugin).current(file,path))throw Error('The note is no longer available.');
    };
    await new Promise(resolve=>this.app.workspace.onLayoutReady(resolve));
    check();
    await this.ensureQuestionWidget(file);
    check();
    const leaf=this.editorLeaf(file),previous=leaf.view?.file;
    if(previous!==file){
      if(leaf.view?.getViewType()==='markdown'&&typeof leaf.view.save==='function')await leaf.view.save();
      check();
      if(leaf.view?.file!==previous)throw Error('The reading tab changed. Reopen the note.');
      await leaf.openFile(file,{active:true});
    }
    check();
    if(leaf.view?.file!==file)throw Error('The reading tab changed. Reopen the note.');
    return leaf;
  }
  async openNote(file){
    const leaf=await this.prepareNoteLeaf(file);
    if(this.closed||leaf.view.file!==file)throw Error('The reading tab changed. Reopen the note.');
    this.app.workspace.setActiveLeaf(leaf,{focus:true});return leaf;
  }
  async ensureQuestionWidget(file,{create=false}={}){
    if(this.closed||file?.extension?.toLowerCase()!=='md'||this.app.vault.getAbstractFileByPath(file.path)!==file)return false;
    const allowed=m=>['research-annotation','imported-annotation','research-result'].includes(m.type)||(create&&m.type==='research-note'),fields=raw=>parseYaml(raw.match(yamlHeader)?.[1]||'')||{},transform=create?QuestionLayout.addSection:QuestionLayout.forDisplay;
    const sourceLeaf=()=>{const leaves=this.app.workspace.getLeavesOfType('markdown').filter(leaf=>leaf.view.file===file&&leaf.view.getMode?.()==='source'&&leaf.view.editor);return leaves.find(leaf=>leaf===this.app.workspace.activeLeaf)||leaves[0];};
    let inserted=false,leaf=sourceLeaf();
    if(leaf){
      // Markdown widgets can render during a CodeMirror update. Yield before
      // dispatching an editor edit, then reread the latest buffer and selection.
      await new Promise(resolve=>setTimeout(resolve,0));if(this.closed)return false;leaf=sourceLeaf();if(!leaf)return this.ensureQuestionWidget(file,{create});
      // Edit the current buffer synchronously so a saved-file replacement cannot
      // overwrite keystrokes typed after an asynchronous read or move the caret.
      const editor=leaf.view.editor,raw=editor.getValue();if(!allowed(fields(raw)))return false;const next=transform(raw);if(next===raw)return false;libraryWrites(this.plugin).editorTarget(file,raw);let at=0;while(at<raw.length&&raw[at]===next[at])at++;const count=next.length-raw.length;if(count<0||next.slice(0,at)+next.slice(at+count)!==raw)throw Error('Question controls could not be inserted without changing your writing.');const offset=pos=>{const lines=raw.split('\n');return lines.slice(0,pos.line).reduce((n,line)=>n+line.length+1,0)+pos.ch;},position=n=>{const lines=next.slice(0,n).split('\n');return {line:lines.length-1,ch:lines.at(-1).length};},selection=(editor.listSelections?.()||[{anchor:editor.getCursor('from'),head:editor.getCursor('to')}]).map(range=>({anchor:offset(range.anchor),head:offset(range.head)})),lines=raw.slice(0,at).split('\n');editor.replaceRange(next.slice(at,at+count),{line:lines.length-1,ch:lines.at(-1).length});const moved=selection.map(range=>({anchor:position(range.anchor>=at?range.anchor+count:range.anchor),head:position(range.head>=at?range.head+count:range.head)}));if(editor.setSelections)editor.setSelections(moved);else editor.setSelection(moved[0].anchor,moved[0].head);inserted=true;await leaf.view.save();
    }else{
      // Rendering must never save an editor that is still loading.
      const raw=await this.app.vault.read(file);if(this.closed||!allowed(fields(raw))||transform(raw)===raw)return false;let defer=false;
      await libraryWrites(this.plugin).process(file,current=>{if(this.closed)return current;if(sourceLeaf()){defer=true;return current;}if(!allowed(fields(current)))return current;const next=transform(current);inserted=next!==current;return next;});if(defer)return this.ensureQuestionWidget(file,{create});
    }
    if(inserted){const saved=await this.app.vault.read(file);await this.plugin.pdfAnnotations.deletions.remember(file,fields(saved));await this.plugin.searchReview?.indexFile(file);}
    return inserted;
  }
  async writeProofIdea(file){
    const leaf=await this.openNote(file);
    if(leaf.view.file!==file)return;
    if(leaf.view.getMode()!=='source')await leaf.setViewState({type:'markdown',state:{file:file.path,mode:'source',source:false}});
    const editor=leaf.view.editor;
    if(!editor||leaf.view.file!==file||this.app.workspace.activeLeaf!==leaf)return;
    const {line,ch,insertAt,add}=this.plugin.pageLayout.proofPosition(editor.getValue());
    if(add){libraryWrites(this.plugin).editorTarget(file,editor.getValue());editor.replaceRange(add,insertAt);}
    editor.setCursor({line,ch});editor.scrollIntoView({from:{line,ch},to:{line,ch}},true);editor.focus();
  }
  async writeQuestion(file){
    const path=file.path;
    await this.ensureQuestionWidget(file,{create:true});
    if(this.closed||!discover(this.plugin).current(file,path))return;
    const leaf=await this.openNote(file);
    const current=()=>!this.closed&&leaf.view.file===file&&this.app.workspace.activeLeaf===leaf&&discover(this.plugin).current(file,path);
    if(!current())return;
    if(leaf.view.getMode?.()!=='source')await leaf.setViewState({type:'markdown',state:{file:path,mode:'source',source:false}});
    if(!current()||!leaf.view.editor)return;
    // Use the live buffer and the same fence-aware scan that placed the widget.
    const editor=leaf.view.editor,raw=editor.getValue(),view=QuestionLayout.insert(raw);
    if(!view.hasHeading||!view.hasWidget)return leaf;
    const lines=raw.split('\n'),first=raw.slice(0,view.widgetEnd).split('\n').length;
    let target=first;
    while(target<lines.length&&!lines[target].trim())target++;
    if(target===lines.length||/^#{1,6}\s/.test(lines[target]))target--;
    if(target<first){
      const pos={line:first-1,ch:lines[first-1].length};
      libraryWrites(this.plugin).editorTarget(file,raw);
      editor.replaceRange('\n',pos);target=first;
    }
    editor.setCursor({line:target,ch:0});editor.focus();return leaf;
  }
  openClickedNote(files){
    if(files.length===1){
      const request=(this.navigationRequest || 0)+1;this.navigationRequest=request;
      this.noteNavigation=(this.noteNavigation || Promise.resolve()).catch(()=>{}).then(()=>{if(request===this.navigationRequest)return this.openForWriting(files[0]);});
      return this.noteNavigation;
    }
    const modal=new Modal(this.app);modal.onOpen=()=>{modal.modalEl.addClass('research-dialog');modal.contentEl.createEl('h2',{text:'Choose an annotation'});for(const file of files){const m=this.plugin.fields(file);const b=modal.contentEl.createEl('button',{text:m.annotation_title || file.basename});b.style.display='block';b.style.marginBottom='8px';b.addEventListener('click',()=>{modal.close();this.plugin.run(()=>this.openForWriting(file));});}};modal.open();
  }
  onPdfClick(event){
    if(event.button!==0||event.metaKey||event.ctrlKey||event.altKey||event.shiftKey||event.detail>1)return;
    const target=event.target?.closest?event.target:event.target?.parentElement,page=target?.closest('.page[data-page-number]');
    if(!page||target.closest('a,button,input,textarea,.popupWrapper,.annotationEditorLayer'))return;
    const leaf=this.app.workspace.getLeavesOfType('pdf').find(l=>l.view.containerEl.contains(page));if(!discover(this.plugin).manages(leaf?.view.file))return;
    const selection=(page.ownerDocument?.defaultView||window).getSelection();if(selection&&!selection.isCollapsed&&selection.toString().trim())return;
    const number=Number(page.dataset.pageNumber),state=this.plugin.pdfAnnotations.data.pdfStates[leaf.view.file.path];
    if(!state?.version||!Array.isArray(state.annotations))return;
    const notes=this.annotations().filter(f=>{const m=this.plugin.fields(f);return m.source_pdf===leaf.view.file.path&&m.source_page===number&&m.source_sha256===state?.version;});
    if(!notes.length)return;
    // PDF object IDs can change on save. Resolve the existing note by its
    // stable mark in this edition, never by a recycled object number alone.
    const marks=new Map();
    for(const f of notes){
      const m=this.plugin.fields(f),nm=m.pdf_annotation_nm||m.annotation_external_id;
      const matches=state.annotations.filter(a=>a.page===number&&(nm?a.nm===nm:
        !a.nm&&a.id===String(m.annotation_id)&&a.rect?.length===4&&a.rect.every((v,i)=>Math.abs(v-m.annotation_rect?.[i])<.1)));
      if(matches.length===1)marks.set(f,matches[0]);
    }
    const id=target.closest('[data-annotation-id]')?.getAttribute('data-annotation-id'),direct=notes.filter(f=>id&&marks.get(f)?.id===id);
    if(direct.length){event.preventDefault();event.stopPropagation();this.plugin.run(()=>this.openClickedNote(direct));return;}
    // Highlights without a PDF popup can be painted only on the page canvas.
    // Test the actual quadrilaterals, not just their union rectangle.
    const pageView=leaf.view.viewer?.child?.pdfViewer?.pdfViewer?.getPageView(number-1);if(!pageView?.pdfPage)return;
    const bounds=(page.querySelector('.canvasWrapper')||page).getBoundingClientRect(),viewport=pageView.viewport;
    const point=viewport.convertToPdfPoint((event.clientX-bounds.left)*viewport.width/bounds.width,(event.clientY-bounds.top)*viewport.height/bounds.height);
    const contains=r=>r&&point[0]>=r[0]-.5&&point[0]<=r[2]+.5&&point[1]>=r[1]-.5&&point[1]<=r[3]+.5;
    if(!notes.some(f=>contains(marks.get(f)?.rect)))return;
    this.plugin.run(async()=>{
      const annotations=await pageView.pdfPage.getAnnotations({intent:'display'}),matches=notes.filter(f=>{
        const mark=marks.get(f),annotation=mark&&annotations.find(a=>a.id===mark.id);if(!annotation)return false;
        const quads=annotation.quadPoints;if(!quads?.length)return contains(annotation.rect);
        for(let i=0;i+7<quads.length;i+=8){const q=Array.from(quads.slice(i,i+8)),xs=q.filter((_,j)=>j%2===0),ys=q.filter((_,j)=>j%2===1);if(contains([Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)]))return true;}
        return false;
      });
      if(matches.length)await this.openClickedNote(matches);
    });
  }
  activePdf(){
    const active=this.app.workspace.activeLeaf;
    if(active?.view?.getViewType()==='pdf')return discover(this.plugin).manages(active.view.file)?active:null;
    const doc=active?.view?.containerEl?.ownerDocument||document;
    return this.app.workspace.getLeavesOfType('pdf').find(l=>l.view.containerEl.contains(doc.activeElement)&&discover(this.plugin).manages(l.view.file));
  }
  pdfViewer(leaf){return leaf?.view?.viewer?.child?.pdfViewer?.pdfViewer;}
  validPage(page,reader){
    if(!Number.isSafeInteger(page)||page<1)return false;
    const total=reader?.pdfDocument?.numPages??reader?.pagesCount;
    return !Number.isInteger(total)||page<=total;
  }
  recentSelection(leaf){
    if(!leaf?.view?.file)return null;
    const remembered=this.selections.get(leaf),age=Date.now()-remembered?.at;
    if(remembered?.source?.file!==leaf.view.file||!(age>=0&&age<15000))return null;
    return remembered.source;
  }
  hasPendingPassageSelection(leaf){
    const container=leaf?.view?.containerEl,win=container?.ownerDocument?.defaultView||(typeof window==='undefined'?null:window);
    if(typeof win?.getSelection!=='function')return false;
    const selected=win.getSelection();
    if(!selected||selected.rangeCount===0||selected.isCollapsed||typeof selected.toString!=='function')return false;
    let text;try{text=selected.toString().trim();}catch{return false;}
    if(!text)return false;
    const anchor=selected.anchorNode?.nodeType===1?selected.anchorNode:selected.anchorNode?.parentElement;
    const focus=selected.focusNode?.nodeType===1?selected.focusNode:selected.focusNode?.parentElement;
    const pages=[anchor?.closest?.('.page[data-page-number]'),focus?.closest?.('.page[data-page-number]')];
    return typeof container?.contains==='function'&&pages.some(page=>page&&container.contains(page));
  }
  selectionRects(pageView,coordinates,range){
    const layer=pageView.textLayer?.textLayer||pageView.textLayer;
    const pageBounds=pageView.pdfPage?.view;
    const exact=HighlightGeometry.selectionTextRects(layer?.textContentItems,coordinates,pageBounds);
    if(exact)return exact;
    const surface=pageView.div.querySelector('.canvasWrapper')||pageView.div.querySelector('.textLayer');
    const bounds=surface?.getBoundingClientRect(),viewport=pageView.viewport;
    if(!bounds?.width||!bounds.height)return [];
    const rects=[];
    for(const client of range.getClientRects()){
      const left=Math.max(bounds.left,client.left),right=Math.min(bounds.right,client.right);
      const top=Math.max(bounds.top,client.top),bottom=Math.min(bounds.bottom,client.bottom);
      if(left>=right||top>=bottom)continue;
      const point=(x,y)=>viewport.convertToPdfPoint((x-bounds.left)*viewport.width/bounds.width,(y-bounds.top)*viewport.height/bounds.height);
      const a=point(left,top),b=point(right,bottom);
      rects.push([Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[0],b[0]),Math.max(a[1],b[1])]);
    }
    return viewport.rotation%180?HighlightGeometry.union(rects):HighlightGeometry.padTextRects(HighlightGeometry.lineRects(rects),pageBounds);
  }
  readSelection(expectedLeaf){
    const pane=expectedLeaf||this.app.workspace.activeLeaf;
    const win=pane?.view?.containerEl?.ownerDocument?.defaultView||(typeof window==='undefined'?null:window);
    if(typeof win?.getSelection!=='function')return null;
    const selected=win.getSelection();
    if(!selected||selected.rangeCount===0||selected.isCollapsed||typeof selected.toString!=='function'||typeof selected.getRangeAt!=='function')return null;
    let text;try{text=selected.toString().trim();}catch{return null;}
    if(!text)return null;
    const anchor=selected.anchorNode?.nodeType===1?selected.anchorNode:selected.anchorNode?.parentElement,pageEl=anchor?.closest?.('.page[data-page-number]');if(!pageEl)return null;
    const leaf=this.app.workspace.getLeavesOfType?.('pdf')?.find(l=>l.view?.containerEl?.contains?.(pageEl));if(!discover(this.plugin).manages(leaf?.view.file)||(expectedLeaf&&leaf!==expectedLeaf))return null;
    const page=Number(pageEl.dataset.pageNumber),reader=this.pdfViewer(leaf);
    if(!this.validPage(page,reader)||typeof reader?.getPageView!=='function')return null;
    let range;try{range=selected.getRangeAt(0);}catch{return null;}
    const end=(selected.focusNode?.nodeType===1?selected.focusNode:selected.focusNode?.parentElement)?.closest?.('.page[data-page-number]');
    if(end!==pageEl)return null;
    let pageView;try{pageView=reader.getPageView(page-1);}catch{return null;}if(!pageView)return null;
    let selection;try{selection=this.app.plugins?.plugins?.['pdf-plus']?.lib?.copyLink?.getPageAndTextRangeFromSelection?.(selected)?.selection;}catch{return null;}
    if(!selection)return null;
    const coordinates=Array.isArray(selection)?selection:[selection.beginIndex,selection.beginOffset,selection.endIndex,selection.endOffset];
    if(coordinates.length!==4||!coordinates.every(Number.isSafeInteger))return null;
    let rects;try{rects=this.selectionRects(pageView,coordinates,range);}catch{return null;}
    if(!rects.length)return null;
    return {file:leaf.view.file,page,rect:HighlightGeometry.bounds(rects),rects,text,sourceLink:`${leaf.view.file.path}#page=${page}&selection=${coordinates.join(',')}`};
  }
  fromAnnotationMenu(menu,data){
    const child=menu.child,raw=data?.annot?.data || data?.annot?.annotation?.data;
    if(!child?.file||!raw?.id||!raw.rect||raw.subtype==='Link')return null;
    return {file:child.file,page:data.pageNumber,rect:Array.from(raw.rect),text:'',annotationId:raw.id,subtype:raw.subtype,comment:raw.contentsObj?.str || raw.contents || '',sourceLink:`${child.file.path}#page=${data.pageNumber}&annotation=${raw.id}`};
  }
  attachToolbars(){
    // Follow PDF panes as they open, change file or close. Toolbars can arrive
    // after file-open, so observe the pane even before its toolbar exists.
    this.toolbarObserver?.disconnect();
    const library=discover(this.plugin);
    for(const leaf of this.app.workspace.getLeavesOfType('pdf')){
      const host=leaf.view.containerEl;
      if(library.pdf(leaf.view.file))this.toolbarObserver?.observe(host,{childList:true,subtree:true});
      const toolbar=host.querySelector('.pdf-toolbar-right');
      if(!toolbar)continue;
      if(!discover(this.plugin).manages(leaf.view.file)){
        for(const button of this.buttons)if(toolbar.contains(button)){button.remove();this.buttons.delete(button);}
        continue;
      }
      if(toolbar.querySelector('.research-comment-button'))continue;
      const button=toolbar.createEl('button',{cls:'pdf-toolbar-button clickable-icon research-comment-button',attr:{'aria-label':'Add comment',title:'Add comment'}});
      setIcon(button,'message-square-plus');this.buttons.add(button);
      // Mouse focus can clear the browser selection before the click arrives.
      const snapshot=()=>{
        const source=this.readSelection(leaf);
        return {file:leaf.view.file,source,pending:!source&&this.hasPendingPassageSelection(leaf)};
      };
      let pressed=null;
      button.addEventListener('mousedown',event=>{
        event.preventDefault();
        pressed=snapshot();
      });
      button.addEventListener('click',event=>this.plugin.run(()=>{
        const {file,source,pending}=event.detail&&pressed?pressed:snapshot();
        pressed=null;
        if(file!==leaf.view.file||source&&source.file!==file)throw Error('The PDF changed. Select the passage again.');
        if(pending)throw Error('Wait for the PDF passage to load, then select text on one page and retry.');
        if(source)return this.capture(source,leaf);
        const cur=this.plugin.reading.current(leaf);
        if(!cur)throw Error('Wait for the PDF page to load.');
        return this.capture({file,page:cur.page,rect:null,text:'',sourceLink:cur.path+'#page='+cur.page},leaf);
      }));
      const title=require('./desktop').readingCommand;
      const save=toolbar.createEl('button',{cls:'pdf-toolbar-button clickable-icon rl-share-page',attr:{'aria-label':title,title}});
      setIcon(save,'bookmark-plus');this.buttons.add(save);
      save.addEventListener('click',()=>this.plugin.run(()=>this.plugin.reading.share(leaf)));
    }
    // A pane can be reused for an unrelated file before it is reattached.
    for(const button of this.buttons)if(button.isConnected===false){
      button.remove();this.buttons.delete(button);
    }
  }
  async capture(given,leaf=given?null:this.activePdf()){
    const file=given?.file||leaf?.view?.file,link=given?.sourceLink;
    if(this.inFlight){
      const pending=this.captureTarget;
      if(pending.leaf!==leaf||pending.file!==file||pending.link!==link)
        throw Error('Another PDF comment is in progress. Wait for it to finish, then retry.');
      return this.inFlight;
    }
    this.captureTarget={leaf,file,link};
    this.inFlight=this.createFromSelection(given,leaf).finally(()=>{
      this.inFlight=null;this.captureTarget=null;
    });
    return this.inFlight;
  }
  async createFromSelection(given,leaf=given?null:this.activePdf()){
    let source=given || (leaf&&this.readSelection(leaf));
    if(!source){
      if(this.hasPendingPassageSelection(leaf))throw new Error('The PDF is still loading or the passage is unavailable. Select text on one page and retry.');
      source=this.recentSelection(leaf);
      if(!source&&leaf?.view?.file){
        const reader=this.pdfViewer(leaf),page=reader?.currentPageNumber;
        if(!this.validPage(page,reader))throw new Error('The PDF is still loading. Wait for the page to load, then retry.');
        source={file:leaf.view.file,page,rect:null,text:'',sourceLink:`${leaf.view.file.path}#page=${page}`};
      }
    }
    if(!source?.file)throw new Error('Select a passage in the PDF first, then choose Add comment.');
    if(leaf&&leaf.view.file!==source.file)throw Error('The PDF changed. Select the passage again.');
    const sourceLeaf=leaf||this.app.workspace.getLeavesOfType?.('pdf')?.find(l=>l.view?.file===source.file);
    if(!this.validPage(source.page,this.pdfViewer(sourceLeaf)))throw new Error('The PDF is still loading or the selected page is unavailable. Reopen the PDF and retry.');
    discover(this.plugin).requirePDF(source.file);
    const child=sourceLeaf?.view.viewer?.child;
    if(!source.annotationId&&source.rects?.length&&child){
      const issue=this.editingIssue(child);
      if(issue)throw Error(issue);
    }
    const owner=this.plugin.pdfAnnotations,version=await owner.versionFor(source.file);
    const state=source.annotationId?await owner.deletions.inspect(source.file):null;
    if(source.revision&&source.revision!==state?.currentHash)throw Error('The PDF changed. Reopen the highlights list and choose the passage again.');
    const original=state?.annotations.find(a=>a.page===source.page&&a.id===source.annotationId);
    if(source.annotationId&&(!original||!source.rect.every((value,i)=>Math.abs(value-original.rect?.[i])<.15))){
      throw Error('The PDF highlight changed. Reopen the PDF and choose the passage again.');
    }
    const key=await sha(new TextEncoder().encode(`${version}:${source.sourceLink}`));
    const previous=this.annotations().find(f=>{
      const m=this.plugin.fields(f);
      const name=m.pdf_annotation_nm||m.annotation_external_id;
      return m.capture_key===key || (original&&m.source_pdf===source.file.path&&m.source_sha256===version&&m.source_page===source.page&&
        (original.nm?name===original.nm:!name&&m.annotation_id===original.id));
    });
    const cached=this.created.get(key),existing=previous || (cached&&this.app.vault.getAbstractFileByPath(cached));
    if(existing){await this.plugin.pdfAnnotations.backfill(existing);await this.openForWriting(existing);new Notice('Opened your existing note for this passage.');return existing;}
    if(original?.subtype==='/Highlight'&&!source.text){
      const pdf=await this.readPdf(source.file);
      try{
        const page=await pdf.getPage(source.page),annotation=(await page.getAnnotations()).find(a=>a.id===original.id);
        if(annotation)source={...source,...this.highlightPassage(annotation,await page.getTextContent({includeChars:true}))};
      }finally{await pdf.destroy();}
    }
    const title=this.title(source.comment,source.text,source.page);
    const marker=await owner.ensure({...source,expectedVersion:version,annotationNm:original?.nm,
      revision:state?.currentHash},key,title);
    const pdf=await this.readPdf(source.file);
    let excerpt;
    try{excerpt=await this.excerpt(await pdf.getPage(source.page),source.rect,key.slice(0,20));}finally{await pdf.destroy();}
    const path=await this.uniquePath(source.file,title,source.page,undefined,version);
    const reference=this.plugin.references().find(f=>this.plugin.paperInfo(f).path===source.file.path)?.path;
    const projects=this.plugin.projects?.paperIds(source.file.path) || [],fields={type:'research-annotation',project:projects[0] || null,projects,origin:'user',annotation_title:title,naming_review:title.startsWith('Highlight — '),annotation_kind:this.kind(source.text),annotation_format:2,source_pdf:source.file.path,source_sha256:version,source_page:source.page,source_link:`${source.file.path}#page=${source.page}&annotation=${marker.id}`,capture_source_link:source.sourceLink,annotation_id:marker.id,pdf_annotation_nm:marker.nm,source_quad_rects:source.rects || null,source_text:source.text,annotation_rect:source.rect,excerpt_image:excerpt,capture_key:key,created:new Date().toISOString(),selection:'personal-note'};
    this.attachReference(fields,reference);
    if(original&&source.comment)fields.annotation_comment=source.comment;
    const body=this.plugin.pageLayout.annotationBody(title,excerpt,fields.annotation_comment);
    const note=await libraryWrites(this.plugin).create(path,fm(fields)+body);await this.plugin.pdfAnnotations.deletions.remember(note,fields);this.created.set(key,note.path);await this.openForWriting(note);return note;
  }
  async previewHighlight(panel,mark){
    const host=panel.createDiv();
    let task;
    try{
      discover(this.plugin).requirePDF(mark.file);
      const bytes=await this.app.vault.readBinary(mark.file);
      if(await sha(bytes)!==mark.revision){host.setText('The PDF changed. Refresh the list to see this passage.');return;}
      if(!host.isConnected)return;
      await loadPdfJs();
      task=window.pdfjsLib.getDocument({data:new Uint8Array(bytes),cMapPacked:true,cMapUrl:'/lib/pdfjs/cmaps/',standardFontDataUrl:'/lib/pdfjs/standard_fonts/',isEvalSupported:false});
      const pdf=await task.promise,page=await pdf.getPage(mark.page);
      if(host.isConnected)host.appendChild(await this.excerptCanvas(page,mark.rect));
    }catch{host.setText(mark.text||'Preview unavailable. Open the PDF to read this passage.');}
    finally{if(task)await task.destroy();}
  }
  async excerptCanvas(page,rect){
    const view=page.view,crop=[...view];
    if(rect){
      // Coordinates are stored in PDF space. On a quarter-turned page a
      // horizontal line runs along the PDF y axis, including its padding.
      const across=Math.abs(page.rotate)%180===90?1:0,vertical=1-across;
      // Keep the existing portrait reading band. For quarter turns, extending
      // it across the long edge can pull in unrelated columns and diagrams.
      const width=view[across+2]-view[across];
      crop[across]=Math.max(view[across],across?rect[across]-22:Math.min(rect[across]-22,view[across]+width*.14));
      crop[across+2]=Math.min(view[across+2],across?rect[across+2]+22:Math.max(rect[across+2]+22,view[across]+width*.86));
      crop[vertical]=Math.max(view[vertical],rect[vertical]-8);
      crop[vertical+2]=Math.min(view[vertical+2],rect[vertical+2]+8);
      const text=await page.getTextContent();
      for(const item of text.items){
        if(!item.str?.trim()||!item.transform)continue;
        const style=text.styles[item.fontName]||{},baseline=item.transform[4+vertical];
        const size=item.transform[2+vertical];
        if(!size)continue;
        const descent=baseline+(style.descent??-.22)*size,ascent=baseline+(style.ascent??.9)*size;
        const low=Math.min(descent,ascent),high=Math.max(descent,ascent);
        if(low<crop[vertical]&&high>crop[vertical]&&high<rect[vertical])crop[vertical]=Math.min(rect[vertical],high+1);
        if(low<crop[vertical+2]&&high>crop[vertical+2]&&low>rect[vertical+2])crop[vertical+2]=Math.max(rect[vertical+2],low-1);
      }
    }
    const viewport=page.getViewport({scale:2.2}),converted=viewport.convertToViewportRectangle(crop);
    const left=Math.floor(Math.min(converted[0],converted[2])),top=Math.floor(Math.min(converted[1],converted[3]));
    const canvas=document.createElement('canvas');canvas.width=Math.ceil(Math.max(converted[0],converted[2]))-left;canvas.height=Math.ceil(Math.max(converted[1],converted[3]))-top;
    const context=canvas.getContext('2d');if(!context)throw new Error('Could not create the source excerpt.');
    await page.render({canvasContext:context,viewport,transform:[1,0,0,1,-left,-top],background:'#ffffff',annotationMode:window.pdfjsLib.AnnotationMode.ENABLE}).promise;
    return canvas;
  }
  async excerpt(page,rect,id){
    const canvas=await this.excerptCanvas(page,rect);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(!blob)throw new Error('Could not save the source excerpt.');
    const {scope}=discover(this.plugin),folder=scope.paths.assets+'/Excerpts';
    await libraryWrites(this.plugin).ensureFolder(folder);
    const path=folder+`/${id}.png`,file=this.app.vault.getAbstractFileByPath(path),data=await blob.arrayBuffer();
    if(file&&scope.root){
      libraryWrites(this.plugin).checkFile(file,path);
      if(await sha(await this.app.vault.readBinary(file))!==await sha(data))throw Error('The excerpt already exists with different contents.');
    }else if(file)await libraryWrites(this.plugin).modifyBinary(file,data);else await libraryWrites(this.plugin).createBinary(path,data);
    canvas.width=1;canvas.height=1;return path;
  }
  async openForWriting(file){
    const leaf=await this.prepareNoteLeaf(file);
    if(this.closed||leaf.view.file!==file)return;
    if(leaf.view.getMode?.()!=='source')await leaf.setViewState({type:'markdown',state:{file:file.path,mode:'source',source:false}});
    if(this.closed||leaf.view.file!==file)return;
    this.app.workspace.setActiveLeaf(leaf,{focus:true});
    if(leaf.view?.file?.path!==file.path||!leaf.view.editor){
      new Notice('The comment is saved. Open the annotation again when the editor is ready.');return;
    }
    const editor=leaf.view.editor,lines=editor.getValue().split('\n'),index=lines.findIndex(l=>l==='## My thoughts');
    if(index>=0){let end=index+1;while(end+1<lines.length&&!/^## /.test(lines[end+1]))end++;while(end>index+2&&!lines[end].trim())end--;const line=Math.min(Math.max(index+2,end),lines.length-1);editor.setCursor({line,ch:lines[line]?.length || 0});editor.scrollIntoView({from:{line,ch:0},to:{line,ch:0}},true);}
    editor.focus();
  }
  async rename(file,title){
    await this.plugin.pdfAnnotations.deletions.flushNote(file);
    const m=this.plugin.fields(file),pdf=this.app.vault.getAbstractFileByPath(m.source_pdf);if(!pdf)throw new Error('Source PDF not found.');
    const path=await this.uniquePath(pdf,title,m.source_page,file.path,m.source_sha256,true);
    await libraryWrites(this.plugin).process(file,content=>content.replace(/^# .+$/m,()=>`# ${title}`));
    await this.plugin.update(file,{annotation_title:title,annotation_title_source:'user',naming_review:false});if(path!==file.path)await libraryWrites(this.plugin).renameFile(file,path);
  }
  async openSource(file){
    const m=this.plugin.fields(file);await this.plugin.openPdf(m.source_link,file.path);
  }
  async migrateExisting(overrides={}){
    const notes=this.annotations().filter(f=>this.plugin.fields(f).type==='imported-annotation'),documents=new Map(),changed=[];
    try{
      for(const file of notes){
        const m={...this.plugin.fields(file)};if(m.annotation_format===2)continue;
        const pdfFile=this.app.vault.getAbstractFileByPath(m.source_pdf);if(!pdfFile||!m.annotation_rect)continue;
        if(!documents.has(pdfFile.path))documents.set(pdfFile.path,await this.readPdf(pdfFile));
        const doc=documents.get(pdfFile.path),page=await doc.getPage(m.source_page),raw=await this.app.vault.read(file);
        const extracted=raw.match(/## Highlighted passage\s*\n([\s\S]*?)(?=\n## )/)?.[1]?.split('\n').filter(l=>l.startsWith('>')).map(l=>l.replace(/^> ?/,'')).join('\n') || '';
        const title=overrides[m.source_page] || this.title(m.annotation_comment,extracted,m.source_page),asset=await this.excerpt(page,m.annotation_rect,(await sha(new TextEncoder().encode(m.source_sha256+':'+m.annotation_id))).slice(0,20));
        await libraryWrites(this.plugin).process(file,current=>{
          let next=current.replace(/^# Highlight · page \d+$/m,()=>`# ${title}\n\n\`\`\`research-library\nannotation\n\`\`\``);
          next=next.replace(/## Highlighted passage\s*\n[\s\S]*?(?=\n## )/,`## Source passage\n\n![[${asset}]]\n`);
          next=next.replace('## Your continuing notes','## My thoughts').replace('Write explanations, equations, questions, or proof ideas here.','');
          return next;
        });
        await this.plugin.update(file,{annotation_title:title,naming_review:title.startsWith('Highlight — '),annotation_kind:this.kind(extracted),annotation_format:2,source_text:extracted,excerpt_image:asset});
        const old=file.path,path=await this.uniquePath(pdfFile,title,m.source_page,file.path,m.source_sha256);
        if(path!==file.path)await libraryWrites(this.plugin).renameFile(file,path);changed.push({from:old,to:path});
      }
    }finally{for(const doc of documents.values())await doc.destroy();}
    return changed;
  }
  importIndex(file,state){
    const byId=new Map(),byName=new Map(),seen=new Set();
    const put=(map,key,mark)=>map.set(key,map.has(key)?null:mark);
    for(const mark of state.annotations){
      put(byId,mark.page+':'+mark.id,mark);
      if(mark.nm)put(byName,mark.nm,mark);
    }
    for(const note of this.annotations()){
      const m=this.plugin.fields(note);
      if(m.source_pdf!==file.path||m.source_sha256!==state.version)continue;
      const name=m.pdf_annotation_nm||m.annotation_external_id;
      const mark=name?byName.get(name):byId.get(m.source_page+':'+m.annotation_id);
      if(!mark)continue;
      if(name||(!mark.nm&&mark.rect?.length===4&&m.annotation_rect?.length===4&&
         mark.rect.every((v,i)=>Math.abs(v-m.annotation_rect[i])<.15)))seen.add(mark);
    }
    return {seen,match(page,a){
      const mark=byId.get(page+':'+a.id);
      if(!a.id||!mark||mark.subtype!=='/'+a.subtype||(mark.nm&&byName.get(mark.nm)!==mark))
        throw Error('Cannot identify a PDF mark uniquely on page '+page+'. Check the PDF before importing again.');
      return mark;
    }};
  }
  async importAnnotation(file,state,marker,annotation,page,text){
    discover(this.plugin).requirePDF(file);
    const version=state.version,pageNumber=marker.page;
    const check=()=>{
      if(this.plugin.pdfAnnotations.data.pdfStates[file.path]?.currentHash!==state.currentHash)
        throw Error('The PDF changed during import. Reopen it and try again.');
    };
    check();
    const comment=annotation.contentsObj?.str || annotation.contents || '',title=this.title(comment,text,pageNumber);
    // A recycled PDF object number must never overwrite an older note's excerpt.
    const asset=await this.excerpt(page,annotation.rect,crypto.randomUUID().replace(/-/g,'').slice(0,20)),path=await this.uniquePath(file,title,pageNumber,undefined,version);
    const reference=this.plugin.references().find(f=>this.plugin.paperInfo(f).path===file.path)?.path;
    const projects=this.plugin.projects?.paperIds(file.path) || [],fields={type:'imported-annotation',project:projects[0] || null,projects,origin:'imported-pdf',annotation_title:title,naming_review:title.startsWith('Highlight — '),annotation_kind:this.kind(text),annotation_format:2,source_pdf:file.path,source_sha256:version,source_page:pageNumber,source_link:`${file.path}#page=${pageNumber}&annotation=${annotation.id}`,source_text:text,annotation_id:annotation.id,annotation_rect:Array.from(annotation.rect),annotation_comment:comment,excerpt_image:asset,selection:'imported'};this.attachReference(fields,reference);
    check();if(marker.nm)fields.annotation_external_id=marker.nm;
    const body=this.plugin.pageLayout.annotationBody(title,asset,comment);
    const note=await libraryWrites(this.plugin).create(path,fm(fields)+body);await this.plugin.pdfAnnotations.deletions.remember(note,fields);return true;
  }
  renderActions(el,file){
    if(!file||this.app.vault.getAbstractFileByPath(file.path)!==file)return;
    el.addClass('research-annotation-toolbar');
    const m=this.plugin.fields(file);
    const notes=this.paperNotes(m.source_pdf,m.source_sha256),index=notes.findIndex(note=>note.path===file.path),pdf=this.app.vault.getAbstractFileByPath(m.source_pdf);
    const context=['PDF page '+m.source_page,index>=0?'Comment '+(index+1)+' of '+notes.length:null,discover(this.plugin).scope.isPrivate(m)?'Local only':null].filter(Boolean).join(' · ');
    const alerts=el.createDiv({cls:'rl-page-alerts'});
    const detached=this.plugin.pdfAnnotations.deletions.links[file.path]?.status==='detached';
    if(detached)alerts.createEl('p',{text:'PDF highlight missing. Your comment is saved.',cls:'research-meta',attr:{role:'status'}});
    const pendingHighlight=this.highlightEditing.pendingFor(file);if(pendingHighlight)alerts.createEl('p',{text:pendingHighlight.problem?'Highlight update paused':'Highlight update pending',cls:'research-meta research-highlight-update-state',attr:{role:'status',title:pendingHighlight.problem||'The source preview and note are being updated.'}});
    const sync=this.plugin.pdfAnnotations.syncState(file.path);if(sync.pending)alerts.createEl('p',{text:sync.problem?'PDF update paused':'PDF update pending',cls:'research-meta research-pdf-sync-state',attr:{role:'status',title:sync.problem||'Your Markdown note saves normally. The PDF updates after editing ends, or choose More → PDF highlight → Sync PDF comment.'}});
    const reference=this.plugin.referenceFor(file.path),pdfActions=[];
    if(pendingHighlight)pdfActions.push({title:'Finish highlight update',icon:'refresh-cw',action:()=>this.highlightEditing.recoverAll(true)});
    else if(detached&&m.type==='research-annotation'&&m.pdf_annotation_nm?.startsWith('research-')&&m.source_quad_rects?.length)pdfActions.push({title:'Restore PDF highlight',icon:'highlighter',action:()=>this.plugin.pdfAnnotations.restoreLinkedHighlight(file)});
    else if(this.highlightEditing.canAdjust(file))pdfActions.push({title:'Adjust highlight',icon:'highlighter',action:()=>this.highlightEditing.adjust({note:file,selection:this.readSelection()})});
    if(sync.pending)pdfActions.push({title:'Sync PDF comment',icon:'refresh-cw',action:()=>this.plugin.pdfAnnotations.syncNow(file.path)});
    const menu=[
      {title:'Save result…',icon:'bookmark-plus',items:[
        {title:'Write statement',icon:'file-pen',action:()=>this.plugin.resultWorkflow.open(file)},
        {title:'Transcribe to LaTeX',icon:'scan-text',action:()=>this.plugin.transcription.open(file)},
      ]},
      this.plugin.related.action(file),
      {title:'Proof dependencies',icon:'network',action:()=>this.plugin.proofs.open(file)},
      {title:'Add question',icon:'message-square',action:()=>this.writeQuestion(file)},
      {title:'Add proof idea',icon:'pen-line',action:()=>this.writeProofIdea(file)},
      {title:'Edit title',icon:'pencil',action:()=>new TitleModal(this,file).open()},
      {title:'Review',icon:'list-checks',items:this.plugin.reviewMenuItems(file)},
      {title:'PDF highlight',icon:'highlighter',items:pdfActions},
    ];
    if(reference)menu.push({title:'Paper details',icon:'file-text',action:()=>this.plugin.open(reference.path)});
    const deletion=this.plugin.pdfAnnotations.deletions,mark=deletion.linkedMark(file);
    menu.push({separator:true});
    if(deletion.links[file.path]?.nm&&mark?.subtype==='/Highlight'){
      menu.push({title:'Keep highlight only',icon:'message-square-x',action:()=>deletion.requestDeleteNote(file,true)});
    }
    menu.push({title:deletion.deleteLabel(mark),icon:'trash-2',warning:true,action:()=>deletion.requestDeleteNote(file)});
    const navigation=[];
    if(index>0)navigation.push({title:'Previous comment',action:()=>this.openForWriting(notes[index-1])});
    if(index>=0&&index<notes.length-1)navigation.push({title:'Next comment',action:()=>this.openForWriting(notes[index+1])});
    this.plugin.pageToolbar(el,{context,pinned:m.review_pinned,primary:{title:'Open original passage',action:()=>this.openSource(file)},
      secondary:[{title:'Write my thoughts',action:()=>this.openForWriting(file)},...(pdf?[{title:'Comments and highlights',action:()=>this.openPaperIndex(pdf,m.source_sha256)}]:[])],
      menu,navigation,label:'More annotation actions'});
    el.appendChild(alerts);
    if(m.naming_review)el.createEl('p',{text:'Give this highlight a descriptive name with More → Edit title.',cls:'research-meta research-note-hint'});
    if(m.annotation_title_source==='source-context-review')el.createEl('p',{text:'Title suggested from the visible source context. Edit it to reflect your own purpose.',cls:'research-meta research-note-hint'});
  }
};
