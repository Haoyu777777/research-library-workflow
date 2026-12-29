const libraryWrites=require('./library-writes');
const discover=require('./library-discovery');
const {dedicated:Scope}=require('./library-scope');
const Desktop=require('./desktop');
const {submitOnEnter}=require('./accessibility');
const {Modal,Notice}=require('obsidian');
const {randomUUID}=require('crypto');
const kinds={idea:'Research idea',conjecture:'Conjecture',attempt:'Proof attempt',counterexample:'Counterexample',problem:'Open problem'};
const category=m=>Object.hasOwn(kinds,m.notebook_kind)?m.notebook_kind:'idea';
function draft(title,kind,project){
 title=title.normalize('NFC').trim().replace(/\s+/g,' ');
 const base=Desktop.portable(title.replace(/[\\/:*?"<>|#\[\]^\x00-\x1f]/g,' ').replace(/\s+/g,' ').trim().replace(/^\.+|[. ]+$/g,'').trim());
 if(!base||!Object.hasOwn(kinds,kind)||title.includes('```'))throw Error('Enter a short, readable title.');
 if(Buffer.byteLength(base)>210)throw Error('Shorten the title to fit the filename.');
 const fields={type:'research-note',id:randomUUID(),title,notebook_kind:kind,projects:project?[project]:[],local_processing_only:true};
 const body=Object.entries(fields).map(([k,v])=>k+': '+JSON.stringify(v)).join('\n');
 return {path:'Notes/'+base+'.md',text:'---\n'+body+'\n---\n\n# '+title+'\n\n```research-library\nnotebook\n```\n\n'};
}
function select(parent,label,opts,value){
 const el=parent.createEl('select',{cls:'dropdown',attr:{'aria-label':label}});
 for(const [value,text] of opts)el.createEl('option',{value,text});
 el.value=value;if(el.selectedIndex<0)el.selectedIndex=0;
 return el;
}
function matches(e,kind,project,archived,q){
 if(e.m.type!=='research-note'||(e.m.notebook_archived===true)!==archived)return false;
 if(kind!=='*'&&category(e.m)!==kind||project!=='*'&&!e.projectIDs.includes(project))return false;
 const norm=t=>t.normalize('NFKC').toLowerCase().replace(/[{}_]/g,'');
 const text=norm([e.title,e.ownText,kinds[category(e.m)]].join(' '));
 return norm(q).split(/\s+/).every(t=>text.includes(t));
}
class NotebookModal extends Modal{
 constructor(service,project){super(service.p.app);this.service=service;this.p=service.p;this.project=project;}
 onOpen(){
  const p=this.p,el=this.contentEl;
  this.modalEl.addClass('rl-book');
  this.titleEl.setText('Research notebook');
  const top=el.createDiv({cls:'rl-book-bar'});
  this.search=top.createEl('input',{attr:{type:'search','aria-label':'Search notebook',placeholder:'Search ideas and notes…'}});
  p.button(top,'New note',()=>this.service.create(this.projectFilter.value,this),true);
  const filters=el.createDiv({cls:'rl-book-bar'});
  this.kind=select(filters,'Category',[['*','All categories'],...Object.entries(kinds)],'*');
  this.projectFilter=select(filters,'Notebook project',[['*','All projects'],...p.projects.all().map(v=>[v.id,v.title])],this.project);
  this.state=select(filters,'Notebook view',[['active','Active'],['archive','Archived']],'active');
  this.list=el.createDiv({cls:'rl-book-list'});
  this.search.oninput=this.kind.onchange=this.projectFilter.onchange=this.state.onchange=()=>this.draw();
  this.listener=this.app.workspace.on('research-library-search-updated',()=>this.draw());
  this.draw();this.search.focus();
 }
 draw(){
  const p=this.p,s=p.searchReview,archived=this.state.value==='archive',names=new Map(p.projects.all().map(v=>[v.id,v.title]));
  const refs=s.references(),items=[...s.records.values()].filter(r=>r.m.type==='research-note').map(r=>s.entry(r.path,refs))
   .filter(e=>e&&matches(e,this.kind.value,this.projectFilter.value,archived,this.search.value))
   .sort(this.service.order);
  this.list.empty();
  if(!items.length)this.list.createEl('p',{cls:'research-meta',text:archived?'No archived notes match.':'No matching notes. Choose New note to start writing.'});
  for(const e of items){
   const row=this.list.createDiv({cls:'rl-book-row'});
   const b=p.button(row,e.title,()=>{this.close();return this.service.write(e.file,false);});
   if(e.pinned)p.pinIndicator(b);
   b.createEl('small',{text:[kinds[category(e.m)],...e.projectIDs.map(id=>names.get(id)),new Date(e.modified).toLocaleDateString()].filter(Boolean).join(' · ')});
   p.button(row,archived?'Restore':'Archive',()=>this.service.change(e.file,e.m,'notebook_archived',!archived));
  }
 }
 onClose(){
  if(this.listener)this.app.workspace.offref(this.listener);
  if(this.service.modal===this)this.service.modal=null;
 }
}
class NewNote extends Modal{
 constructor(service,project,book){super(service.p.app);this.service=service;this.project=project;this.book=book;}
 onOpen(){
  const el=this.contentEl,b=this.book,p=this.service.p;
  this.titleEl.setText('New research note');this.modalEl.addClass('rl-book-create');
  const title=el.createEl('input',{attr:{'aria-label':'Note title',placeholder:'Title',type:'text'}});
  const bar=el.createDiv({cls:'rl-book-bar'});
  const kind=select(bar,'Note category',Object.entries(kinds),b?.kind.value||"idea");
  const project=select(bar,'Note project',[['','No project'],...p.projects.all().map(v=>[v.id,v.title])],this.project);
  const msg=el.createEl('small',{attr:{role:'alert'}});
  const footer=el.createDiv({cls:'rl-book-footer'});
  const cancel=p.button(footer,'Cancel',()=>this.close());
  const submit=p.button(footer,'Create and write',async()=>{
   if(submit.disabled)return;submit.disabled=cancel.disabled=true;
   let file;
   try{
    const d=draft(title.value,kind.value,project.value),vault=this.app.vault;
    if(project.value&&!p.projects.all().some(v=>v.id===project.value))throw Error('Reopen the notebook to refresh projects.');
    const scope=discover(p).scope;
    d.path=scope.path(d.path);
    if(d.path.length-scope.paths.notes.length-4>Desktop.room(vault,scope.paths.notes,'.md'))throw Error('Shorten the title to fit the vault path.');
    if(discover(p).files().some(f=>f.path.normalize("NFC").toLowerCase()===d.path.toLowerCase())||await vault.adapter.exists(d.path))throw Error('A note already uses this filename. Choose another title.');
    if(!vault.getAbstractFileByPath(scope.paths.notes))await libraryWrites(p).createFolder(scope.paths.notes);
    file=await libraryWrites(p).create(d.path,d.text);
   }catch(error){msg.setText(error.message);submit.disabled=cancel.disabled=false;return;}
   this.close();b?.close();await p.searchReview.indexFile(file);p.searchReview.emit();await this.service.write(file,true);
  },true);
  submitOnEnter(title,submit);title.focus();
 }
}
module.exports=class Notebook{
 constructor(p){
  this.p=p;
  p.addCommand({id:'research-notebook',name:'Research notebook',callback:()=>p.run(()=>this.open())});
  p.addCommand({id:'quick-note',name:'Quick note',callback:()=>p.run(()=>this.quick())});
  p.register(()=>{this.modal?.close();this.quickModal?.close();this.unsaved=null;});
 }
 quick(selection){
  if(this.quickModal||this.p.disposed)return;
  if(this.saving){new Notice('The previous note is still saving.');return;}
  const {QuickNote,context}=require('./quick-note');
  const source=this.unsaved||selection===null?null:context(this.p,selection);
  if(!this.unsaved&&selection&&!source)throw Error('Reopen the saved paper to link this passage.');
  this.quickModal=new QuickNote(this,source,{draft,kinds});
  this.quickModal.open();
 }
 order(a,b){return Number(!!b.pinned)-Number(!!a.pinned)||b.modified-a.modified;}
 categoryLabel(e){return kinds[category(e.m)];}
 create(project,book=null){new NewNote(this,project,book).open();}
 async open(project=this.p.projects.active()){
  await this.p.searchReview.ready;this.modal?.close();this.modal=new NotebookModal(this,project);this.modal.open();
 }
 async write(file,fresh){
  const leaf=await this.p.open(file.path);
  await leaf.setViewState({type:'markdown',state:{file:file.path,mode:'source'}});
  const editor=leaf.view.editor;
  if(editor&&leaf.view.file===file){if(fresh)editor.setCursor({line:editor.lastLine(),ch:0});editor.focus();}
 }
 async change(file,original,key,value){
  const p=this.p;
  await p.pdfAnnotations.deletions.flushNote(file);
  await libraryWrites(p).processFrontMatter(file,m=>{
   if(m.type!=='research-note'||m.id!==original.id||JSON.stringify(m[key])!==JSON.stringify(original[key]))throw Error('This note changed. Reopen it before editing.');
   if(value===false)delete m[key];else m[key]=value;
  });
  await p.searchReview.indexFile(file);p.searchReview.emit();
 }
 toolbar(el,file,m){
  const p=this.p;
  const kind=select(el,'Note category',Object.entries(kinds),category(m));
  kind.onchange=()=>p.run(()=>this.change(file,m,'notebook_kind',kind.value));

  const menu=[{title:'Add question',icon:'message-square',action:()=>p.annotationWorkflow.writeQuestion(file)},p.related.action(file),{title:'Review',icon:'list-checks',items:p.reviewMenuItems(file)}];
  if(Array.isArray(m.projects)&&m.projects.length<=1&&!m.project){
   const choices=[['','No project'],...p.projects.all().map(v=>[v.id,v.title])];
   menu.unshift({title:'Move to project',icon:'folder',items:choices.map(([id,title])=>({
    title,action:()=>this.change(file,m,'projects',id?[id]:[])
   }))});
  }
  const names=p.projects.all().filter(t=>m.projects?.includes(t.id)).map(t=>t.title);
  const actions=p.pageToolbar(el,{pinned:m.review_pinned,context:[names.join(', ')||'No project',m.notebook_archived?'Archived':'',Scope.isPrivate(m)?'Local only':''].filter(Boolean).join(' · '),
   primary:{title:'Notebook',action:()=>this.open(m.projects?.[0]||'*')},
   secondary:[{title:'Dependencies',action:()=>p.proofs.open(file)}],menu,label:'More note actions'});
  actions.insertBefore(kind,actions.querySelector('.research-more-button'));
 }
};
module.exports.helpers={draft,matches,kinds};
