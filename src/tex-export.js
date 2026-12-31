const yamlHeader=require('./front-matter');
const libraryWrites=require('./library-writes');
const discover=require('./library-discovery');
const Desktop=require('./desktop');
const {Modal,Notice}=require('obsidian');
const Format=require('./tex-format');
const ResultLayout=require('./result-layout');
const ResultStatus=require('./result-status');
const Names=require('./tex-names');
const eligible=e=>e&&!e.dismissed&&(e.m.type==='research-note'||e.type==='result'&&e.m.selection==='accepted'||e.type==='annotation'&&['definition','lemma','theorem','corollary','proposition','proof'].includes(e.kind));
async function prepare(p,selected,work){
 const lib=discover(p),{scope}=lib,v=p.app.vault,cache=p.app.metadataCache,s=p.searchReview;
 const keys=new Set(),images=[],titles=[],blocks=[],warnings=new Set(),catalog=p.citations.catalog();
 const inputs=new Map(selected.map(file=>[file,file.path]));
 const references=new Map(catalog.papers.map(row=>[row.file,row.file.path]));
 function check(file,name){
  if(p.disposed||discover(p)!==lib||!name||!lib.current(file,name))throw Error('A source moved or changed. Reopen export.');
 }
 function cite(file){
  const ref=file&&p.referenceFor(file.path);
  if(!ref)return '';
  const paper=catalog.papers.find(x=>x.file===ref);
  if(!paper){warnings.add('Private source omitted from bibliography.');return '';}
  check(ref,references.get(ref));
  inputs.set(ref,references.get(ref));
  const m=p.fields(ref),key=m.citekey||m.id;
  if(!/^[A-Za-z0-9.:+_/-]+$/.test(key))throw Error('Check the citation key for '+paper.title);
  keys.add(paper.key);return key;
 }
 for(const file of selected){
  const name=inputs.get(file);
  check(file,name);
  const view=p.app.workspace.getLeavesOfType('markdown').find(l=>l.view.file===file&&l.view.getMode()==='source')?.view;
  const raw=view?.editor?.getValue()??await v.read(file);
  check(file,name);
  await s.indexFile(file);
  check(file,name);
  const e=s.entry(name);
  if(!eligible(e)||e.file&&e.file!==file)throw Error('An item changed. Reopen export.');
  const m=e.m,body=raw.replace(yamlHeader,'');
  const render=t=>Format.latex(t,path=>{
   const f=cache.getFirstLinkpathDest(path,file.path);
   if(!scope.contains(f?.path))return '';
   if(f?.extension?.toLowerCase()==='pdf'){
    const refs=p.references().filter(r=>p.fields(r).source_pdf===f.path);
    if(refs.length===1)return cite(refs[0]);
   }
   return f?.extension?.toLowerCase()==='md'?cite(f):'';
  },key=>{
   const matches=catalog.papers.filter(r=>{const m=p.fields(r.file);return (m.citekey||m.id)===key;});
   if(matches.length!==1)throw Error('Check missing or duplicate citation key '+key);
   cite(matches[0].file);
  });
  const page=blocks.length&&m.type==='research-note'?'\\clearpage\n':'';
  const parts=[page+'\\RLheading{'+Format.inlineText(e.title)+'}'];
  if(discover(p).scope.isPrivate(e))warnings.add('Includes private material. Check before sharing.');
  if(m.type==='research-note'){
   const note=render(body.replace(/^(?:[ \t]*\r?\n)*# [^\r\n]+/,''));
   if(!note)throw Error('Write some text in '+e.title+' before exporting.');
   parts.push(note);
  }else{
   const key=cite(file);
   if(key)parts.push('Source: \\cite{'+key+'}'+(Number.isInteger(m.source_page)?' (PDF p. '+m.source_page+')':''));
   else warnings.add('A statement has no public citation.');
   const rows=ResultLayout.researchSections(body);
   const statement=ResultLayout.published(body,rows);
   if(statement){
    if(e.type==='result'){
     const status=ResultStatus.summary(m,statement,scope);
     parts.push('\\emph{'+Format.latex(status)+'}');
     if(ResultStatus.transcriptionState(m,statement)!=='checked')warnings.add('Review unchecked transcriptions.');
    }
    parts.push(render(statement));
   }else{
    const image=scope.under(m.excerpt_image,'assets')&&v.getAbstractFileByPath(m.excerpt_image);
    if(image&&['png','jpg','jpeg'].includes(image.extension?.toLowerCase())){
     const name='excerpt-'+(images.length+1)+'.'+image.extension.toLowerCase();
     const path=m.excerpt_image;
     check(image,path);
     const bytes=await v.readBinary(image);
     check(image,path);
     inputs.set(image,path);images.push({name,bytes});
     parts.push('\\noindent\\includegraphics[width=\\linewidth,height=.75\\textheight,keepaspectratio]{'+name+'}');
    }else if(e.passage){
     warnings.add('Extracted PDF text may lose notation.');
     parts.push('\\emph{Extracted PDF text, unchecked.}',render(e.passage));
    }else throw Error('No statement or excerpt for '+e.title+'. Add a statement first.');
   }
   for(const h of rows){
    if(!h.text)continue;
    const own=h.personal;
    if(own){
     if(!work)continue;
    }else{
     if(/^(statement|published statement|source|source passage)$/i.test(h.title))continue;
     if(h.parent&&/^(Statement|Published statement)$/.test(h.parent.title))continue;
     if(!h.assumptions&&!/^(proof|notation|your notation|proof ingredients|conclusion)$/i.test(h.title)){
      warnings.add('Some sections were omitted. Review the export against the original note.');
      continue;
     }
    }
    if(own)warnings.add('Includes personal work and draft material.');
    parts.push('\\subsection*{'+Format.inlineText(h.title)+(own?' (draft)':'')+'}',render(h.text));
   }
  }
  titles.push(e.title);
  blocks.push(parts.join('\n\n'));
 }
 const macros=scope.paths.help+'/Math commands.md';
 for(const key of keys){
  const file=catalog.byKey.get(key).file;
  check(file,inputs.get(file));
  if(p.fields(file).bibliography_version!==1&&!(/\x60{3}bibtex/i.test(await v.read(file))))throw Error('Save BibTeX in the reference first: '+file.basename);
  check(file,inputs.get(file));
 }
 const bundle=keys.size?await p.citations.build([...keys]):{text:'',sources:[]},bib=bundle.text;
 const refs=bundle.sources.map(paper=>{
  const m=p.fields(paper.file),key=m.citekey||m.id;
  const names=[].concat(m.author||[]).map(a=>typeof a==='string'?a:a.literal||[a.given,a.family].filter(Boolean).join(' ')).join(', ');
  const arxiv=m.arxiv_id||m.arxiv;
  const detail=[names,paper.title,m['container-title']||m.journal,m.issued?.['date-parts']?.[0]?.[0]||m.year,m.DOI||m.doi||(arxiv?'arXiv:'+arxiv:m.pdf_version)].filter(Boolean).join('. ');
  return '\\bibitem{'+key+'} '+Format.inlineText(detail.replace(/\s+/g,' ').replace(/\$\$[^$]*\$\$|\$[^$]*\$|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]|\b(SL|GL|PSL|PGL|Sp)_([a-zA-Z]|\d+)\((Z|R|C|Q)\)/g,(_,g,n,k)=>!g?_:'$\\mathrm{'+g+'}_{'+n+'}(\\mathbb{'+k+'})$'));
 }).join('\n');
 const defs=v.getAbstractFileByPath(macros);
 if(defs){check(defs,macros);inputs.set(defs,macros);}
 const text=Format.document(blocks.join('\n\n'),defs?await v.read(defs):'',refs);
 for(const [file,name] of inputs)check(file,name);
 return {text,bib,images,name:Names.suggest(titles),warnings:[...warnings],count:keys.size};
}
class ExportModal extends Modal{
 constructor(p){super(p.app);this.p=p;this.selected=p.texSelection??=new Set();}
 onOpen(){
  const p=this.p,s=p.searchReview,el=this.contentEl;
  this.modalEl.addClass('rl-tex');this.titleEl.setText('Export LaTeX');
  const refs=s.references(),rows=[...s.records.keys()].map(k=>s.entry(k,refs)).filter(eligible).sort((a,b)=>a.title.localeCompare(b.title));
  const valid=new Set(rows.map(r=>r.file));
  for(const file of this.selected)if(!valid.has(file))this.selected.delete(file);
  rows.sort((a,b)=>Number(this.selected.has(b.file))-Number(this.selected.has(a.file)));
  const input=el.createEl('input',{attr:{type:'search','aria-label':'Find export items',placeholder:'Search results, classified passages and notebook entries…'}});
  const list=el.createDiv({cls:'rl-tex-list'}),options=el.createEl('label');
  const work=options.createEl('input',{attr:{type:'checkbox'}});options.createSpan({text:' Include personal notes and adaptations for selected results'});
  const info=el.createEl('p',{cls:'research-meta',attr:{role:'status'}}),nav=el.createDiv({cls:'rl-math-actions'});
  const clear=p.button(nav,'Clear selection',()=>{this.selected.clear();count();draw();});
  const preview=p.button(nav,'Preview LaTeX',async()=>{
   preview.disabled=true;
   try{
    const data=await prepare(p,[...this.selected],work.checked);
    if(el.isConnected)new Preview(this,data).open();
   }catch(e){info.setText(e.message);}finally{update();}
  },true);
  const update=()=>{clear.disabled=preview.disabled=!this.selected.size;};
  const count=()=>{update();info.setText(this.selected.size+' selected · Selection order · Notebook entries include their text');};
  const draw=()=>{
   list.empty();
   for(const e of rows){
    const source=[e.parent?.title,e.m.source_page?'p. '+e.m.source_page:''].filter(Boolean).join(' · ');
    if(![e.title,source,e.authors,e.ownText,e.statement].join(' ').toLowerCase().includes(input.value.trim().toLowerCase()))continue;
    const label=list.createEl('label'),box=label.createEl('input',{attr:{type:'checkbox'}});
    box.checked=this.selected.has(e.file);
    box.onchange=()=>{if(box.checked)this.selected.add(e.file);else this.selected.delete(e.file);count();};
    const desc=label.createDiv({text:e.title});
    desc.createEl('small',{text:[e.type==='note'?'Notebook':e.kind,source,discover(p).scope.isPrivate(e)?'Private':''].filter(Boolean).join(' · ')});
   }
   if(!list.childElementCount)list.createEl('p',{text:'No matching items. Save a result, classify a passage or write a notebook entry.'});
  };
  input.oninput=draw;draw();count();input.focus();
 }
}
class Preview extends Modal{
 constructor(parent,data){super(parent.app);this.parent=parent;this.data=data;}
 onOpen(){
  const {text,bib,images,warnings,count}=this.data,p=this.parent.p,el=this.contentEl;
  this.modalEl.addClass('rl-tex');this.titleEl.setText('LaTeX preview');
  el.createEl('p',{text:count+(count===1?' source':' sources')+' · '+images.length+(images.length===1?' excerpt image':' excerpt images')+' · Saves to '+discover(p).scope.paths.exports});
  for(const warning of warnings)el.createEl('small',{text:warning});
  const name=el.createEl('input',{cls:'rl-export-name',attr:{type:'text','aria-label':'Export name',title:'Export name · The date is added automatically'}});
  name.value=this.data.name;
  const area=el.createEl('textarea',{attr:{readonly:'','aria-label':'LaTeX source'}});area.value=text;
  const nav=el.createDiv({cls:'rl-math-actions'});
  if(bib){const toggle=p.button(nav,'BibTeX',()=>{area.value=area.value===text?bib:text;toggle.setText(area.value===text?'BibTeX':'LaTeX');});}
  p.button(nav,'Copy visible text',async()=>{await navigator.clipboard.writeText(area.value);new Notice('Copied.');});
  const status=el.createEl('p',{cls:'research-meta',attr:{role:'status','aria-live':'polite'}});
  const finish=async()=>{
   if(this.pending)return;
   const title=Names.clean(name.value);
   if(!title){status.setText('Enter a name for this export.');name.focus();return;}
   this.pending=true;name.disabled=save.disabled=true;
   const v=this.app.vault,root=discover(p).scope.paths.exports;let dir=root;
   const controller=this.controller=new AbortController();
   try{
    if(controller.signal.aborted||!el.isConnected)return;
    status.setText('Saving export…');
    await libraryWrites(p).ensureFolder(root);
    const entries=await v.adapter.list(root);
    const existing=[...entries.files,...entries.folders].map(f=>f.split('/').pop());
    dir=root+'/'+Names.next(Desktop.fit(title,Desktop.room(v,root,64)),existing.concat(p.exportLabels?.()||[]));
    await libraryWrites(p).createFolder(dir);
    for(const image of images)await libraryWrites(p).createBinary(dir+'/'+image.name,image.bytes);
    if(bib)await libraryWrites(p).create(dir+'/references.bib',bib);
    await libraryWrites(p).create(dir+'/main.tex',text);
   }catch(error){
    const message='Export incomplete. Check '+dir+'. '+error.message;
    if(el.isConnected)status.setText(message);else new Notice(message);
    return;
   }finally{this.pending=false;name.disabled=save.disabled=false;}
   this.close();this.parent.close();new Notice('Saved '+dir,7000);
  };
  const save=p.button(nav,'Save export',finish,true);
 }
 onClose(){this.controller?.abort();}
}
module.exports=async function open(p){await p.searchReview.ready;new ExportModal(p).open();};

class SourceEditor extends Modal{
 sourceText(){
  const value=this.area.value.replace(/\r\n?/g,'\n');
  if(value===this.text.replace(/\r\n?/g,'\n'))return this.text;
  return this.text.includes('\r\n')?value.replace(/\n/g,'\r\n'):value;
 }
 constructor(p,item,source,text){
  super(p.app);Object.assign(this,{p,item,source,text});
  this.target=source.path;
 }
 close(){
  if(this.writing)return;
  if(this.area&&this.sourceText()!==this.text&&!this.discard){
   this.confirm.hidden=false;return;
  }
  super.close();
 }
 onClose(){this.controller?.abort();}
 onOpen(){
  const {p,source,item}=this,v=this.app.vault,el=this.contentEl;
  this.titleEl.setText(item.title);this.modalEl.addClass('rl-tex');
  el.createEl('small',{text:source.name+' · '+item.detail});
  const area=this.area=el.createEl('textarea',{attr:{'aria-label':'Saved LaTeX source',spellcheck:'false'}});
  area.value=this.text;
  const nav=el.createDiv({cls:'rl-math-actions'});
  const status=el.createEl('p',{cls:'research-meta',attr:{role:'status','aria-live':'polite'}});
  const confirm=this.confirm=el.createDiv();confirm.hidden=true;
  confirm.createSpan({text:'Discard unsaved edits? '});
  p.button(confirm,'Keep editing',()=>{confirm.hidden=true;area.focus();});
  p.button(confirm,'Discard',()=>{this.discard=true;this.close();});
  const changed='The source changed elsewhere. Copy your edits and reopen the export.';
  const check=async()=>{
   if(discover(p).scope.exportKind(source.path)!=='source'||v.getAbstractFileByPath(source.path)!==source||source.path!==this.target||await v.read(source)!==this.text)throw Error(changed);
  };
  const run=async()=>{
   if(this.busy)return;
   const text=this.sourceText();
   if(!text.trim()){status.setText('Enter LaTeX source first.');return;}
   this.busy=true;confirm.hidden=true;area.readOnly=true;
   save.disabled=true;
   const controller=this.controller=new AbortController();
   try{
    await check();
    if(controller.signal.aborted)return;
     this.writing=true;
     await libraryWrites(p).process(source,old=>{if(old!==this.text)throw Error(changed);return text;});
     this.text=text;
     status.setText('Source saved.');
   }catch(e){
    if(!controller.signal.aborted)status.setText(e.code?'Could not finish. Check the export files and try again.':e.message);
    return;
   }finally{
    this.writing=this.busy=area.readOnly=false;
    save.disabled=this.sourceText()===this.text;
   }
  };
  p.button(nav,'Copy LaTeX',async()=>{await navigator.clipboard.writeText(area.value);new Notice('Copied.');});
  const save=p.button(nav,'Save changes',run,true);
  p.button(nav,'Show in '+Desktop.fileManager,()=>{
   try{Desktop.reveal(v,source);}catch(error){status.setText(error.message);}
  });
  save.disabled=true;
  area.oninput=()=>{save.disabled=this.sourceText()===this.text;confirm.hidden=true;status.setText('');};
  area.onkeydown=e=>{if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='s'){e.preventDefault();e.stopPropagation();if(!save.disabled)save.click();}};
 }
}
module.exports.install=function install(p){
 const {vault:v,workspace:w}=p.app;
 const views=new Map(),selector='.nav-folder-title[data-path^="'+discover(p).scope.paths.exports+'/"]';
 let items=new Map(),disposed=false,timer,revision=0;
 p.exportLabels=()=>Array.from(items.values(),item=>item.label);
 function clear(row){
  if(!row.hasAttribute('data-rl-export'))return;
  row.removeAttribute('data-rl-export');row.removeAttribute('data-rl-kind');
  row.removeAttribute('title');
  row.querySelector(':scope > .rl-export-caption')?.remove();
 }
 function paint(host){
  for(const row of host.querySelectorAll(selector+',[data-rl-export]')){
   const item=items.get(row.dataset.path);
   if(!item){clear(row);continue;}
   const caption=row.querySelector(':scope > .rl-export-caption');
   if(caption&&row.dataset.rlExport===item.label&&caption.dataset.rlInfo===item.detail&&row.title===item.tip)continue;
   row.dataset.rlExport=item.label;
   row.dataset.rlKind=item.pdf?'PDF':'TeX';
   const label=caption||row.createSpan({cls:'rl-export-caption'});
   label.dataset.rlInfo=item.detail;
   label.setText(item.title);
   label.createEl('small',{text:item.detail});
   row.title=item.tip;
  }
 }
 async function edit(item,filename){
  if(discover(p).scope.exportKind(item.path+'/main.tex')!=='source'||filename&&!/^(main|print)\.tex$/.test(filename))throw Error('Choose a saved library export.');
  const name=filename||(item.pdf?.endsWith('/print.pdf')&&v.getAbstractFileByPath(item.path+'/print.tex')?'print.tex':'main.tex');
  const file=v.getAbstractFileByPath(item.path+'/'+name);
  if(!file||file.extension!=='tex')throw Error('The source moved. Check the export folder.');
  const text=await v.read(file);
  new SourceEditor(p,item,file,text).open();
 }
 p.texExports={list:()=>Array.from(items.values()),edit,open};
 p.registerEvent(w.on('file-menu',(menu,file)=>{
  const item=items.get(file.path)||items.get(file.parent?.path);
  if(!item||file.path!==item.path&&!/^(main|print)\.(pdf|tex)$/.test(file.name))return;
  menu.addItem(i=>i.setTitle('Edit LaTeX').setIcon('pencil').onClick(()=>p.run(()=>edit(item,file.path===item.path?undefined:file.name.replace(/\.pdf$/,'.tex')))));
 }));
 async function open(item){
  const file=discover(p).scope.exportKind(item.pdf)==='pdf'&&v.getAbstractFileByPath(item.pdf);
  if(file)return p.openReadingTab(file,{beside:true});
  return edit(item);
 }
 function click(e){
  if(e.button!==0||e.metaKey||e.ctrlKey||e.altKey||e.shiftKey||e.target.closest('input,button,[contenteditable=true],.collapse-icon,.tree-item-icon'))return;
  const row=e.target.closest(selector),item=row&&items.get(row.dataset.path);
  if(!item||row.querySelector('input,[contenteditable=true]'))return;
  e.preventDefault();e.stopImmediatePropagation();
  open(item).catch(()=>{schedule();new Notice('Could not open this export. Expand the folder to check its files.');});
 }
 function attach(){
  if(disposed)return;
  const hosts=new Set(w.getLeavesOfType('file-explorer').map(l=>l.view.containerEl));
  for(const [host,remove] of views)if(!hosts.has(host)){remove();views.delete(host);}
  for(const host of hosts){
   if(!views.has(host)){
    const observer=new MutationObserver(()=>paint(host));
    observer.observe(host,{childList:true,subtree:true,attributes:true,attributeFilter:['data-path']});
    host.addEventListener('click',click,true);
    views.set(host,()=>{
     observer.disconnect();host.removeEventListener('click',click,true);
     host.querySelectorAll('[data-rl-export]').forEach(clear);
    });
   }
   paint(host);
  }
 }
 async function refresh(run){
  const next=new Map(),labels=new Set();
  const {scope}=discover(p),dirs=v.getAbstractFileByPath(scope.paths.exports)?.children||[];
  for(const folder of [...dirs].sort((a,b)=>a.name.localeCompare(b.name))){
   if(disposed||run!==revision)return;
   if(!scope.under(folder.path,'exports')||!folder.children||!Names.legacy.test(folder.name)&&!(/ - \d{4}-\d\d-\d\d(?: \(\d+\))?$/.test(folder.name)))continue;
   const path=folder.path,source=path+'/main.tex';
   try{
    const stat=await v.adapter.stat(source);
    if(!stat||stat.type!=='file'||stat.size>4000000)continue;
    const prev=items.get(path);
    const info=prev&&stat.mtime===prev.mtime&&stat.size===prev.size?prev.info:Names.describe(folder.name,await v.adapter.read(source))||prev?.info||Names.edited(folder.name);
    if(!info)continue;
    const pdf=['main.pdf','print.pdf'].map(name=>path+'/'+name).find(f=>v.getAbstractFileByPath(f)?.extension?.toLowerCase()==='pdf');
    let label=info.label;
    for(let i=2;labels.has(label);i++)label=info.label+' ('+i+')';
    labels.add(label);
    const [,title,date,number]=label.match(/^(.+) - (\d{4}-\d\d-\d\d)(.*)$/);
    const detail=(pdf?'PDF':'TeX')+' · '+date+number;
    const tip=[...info.titles,'Open '+(pdf?'PDF':'LaTeX source')+' · Expand with the arrow'].join('\n');
    next.set(path,{info,mtime:stat.mtime,size:stat.size,path,pdf,label,title,detail,tip});
   }catch{/* Leave unsynced or unreadable folders in the native tree. */}
  }
  if(!disposed&&run===revision){items=next;attach();w.trigger('research-exports-updated');}
 }
 function schedule(){
  clearTimeout(timer);const run=++revision;
  timer=setTimeout(()=>p.run(()=>refresh(run)),100);
 }
 w.onLayoutReady(()=>{if(!disposed){attach();schedule();}});
 p.registerEvent(w.on('layout-change',attach));
 for(const event of ['create','delete','modify','rename'])p.registerEvent(v.on(event,(f,old)=>{
  const {scope}=discover(p);
  if(scope.under(f.path,'exports')||scope.under(old,'exports'))schedule();
 }));
 p.register(()=>{disposed=true;clearTimeout(timer);for(const remove of views.values())remove();views.clear();});
};
