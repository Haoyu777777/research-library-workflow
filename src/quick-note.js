const {Modal,Notice}=require('obsidian');
const Desktop=require('./desktop');
const discover=require('./library-discovery');
const writes=require('./library-writes');
const Questions=require('./question-status');

// Freeze the source at the instant of capture. Never read an unrelated note
// or copy selected text into a notebook entry.
function context(p,selection){
 const lib=discover(p),leaf=p.app.workspace.activeLeaf;
 const file=selection?.file||leaf?.view?.file;
 if(!file||!lib.current(file,file.path))return;
 if(file.extension?.toLowerCase()==='pdf'){
  if(!lib.manages(file))return;
  const ref=p.reading.ref(file.path);
  if(!ref)return;
  const m=p.fields(ref);
  if(!m.source_sha256||!lib.validSources(m))return;
  const selected=selection||p.annotationWorkflow.readSelection(leaf);
  const position=selected||p.reading.current(leaf);
  if(!position||!Number.isSafeInteger(position.page)||position.page<1)return;
  const page=position.page;
  let fragment='#page='+page;
  if(selected?.file===file&&selected.sourceLink?.startsWith(file.path+fragment+'&selection=')){
   const tail=selected.sourceLink.slice(file.path.length);
   if(/^#page=\d+&selection=\d+,\d+,\d+,\d+$/.test(tail))fragment=tail;
  }
  return {file,path:file.path,ref,refPath:ref.path,edition:m.source_sha256,fragment,
   label:(m.title||ref.basename)+' · PDF p. '+page,projects:p.projects.ids(m)};
 }
 if(!lib.indexPath(file.path))return;
 const m=p.fields(file);
 if(!lib.scope.ownsNote(file.path,m)||!lib.validSources(m))return;
 return {file,path:file.path,id:m.id,type:m.type,fragment:'',label:m.annotation_title||m.title||file.basename,
  projects:m.project_id?[m.project_id]:p.projects.ids(m)};
}
function current(p,source){
 const lib=discover(p),{file,path,ref}=source;
 if(!lib.current(file,path))return false;
 if(ref){
  if(!lib.current(ref,source.refPath)||p.reading.ref(path)!==ref||!lib.manages(file))return false;
  const m=p.fields(ref);
  return m.source_pdf===path&&m.source_sha256===source.edition&&lib.validSources(m);
 }
 const m=p.fields(file);
 return m.type===source.type&&m.id===source.id&&lib.scope.ownsNote(path,m)&&lib.validSources(m);
}
function initialProject(active,assigned=[]){
 if(assigned.length===1)return assigned[0];
 return active!=='*'&&(!assigned.length||assigned.includes(active))?active:'';
}
// Show the statement alongside the writing field. Only the link goes into
// the notebook so correcting a result cannot leave an old copy in a proof.
function resultContext(p,source){
 if(source?.type!=='research-result')return;
 const entry=p.searchReview.entry(source.path);
 if(!entry||entry.file!==source.file||entry.m.selection!=='accepted')return;
 const draft=entry.proposedStatement;
 const text=draft||entry.statement;
 if(!text)return;
 const verified=require('./result-status').transcriptionState(entry.m,text)==='checked';
 return {text,label:draft?'Proposed statement · draft':verified?'Statement · transcription checked':'Statement · check against the source'};
}
function suggested(text,kind){
 const first=text.trim().split(/\r?\n/,1)[0].replace(/^[-#>*\s]+/,'').replace(/[\u0000-\u001f\x7f\\/:*?"<>|#\[\]^~\x60]/g,' ').replace(/\s+/g,' ').trim();
 const name=Array.from(first).slice(0,48).join('').replace(/^[. ]+|[. ]+$/g,'');
 return name|| (kind==='problem'?'Open question':'Research note');
}
async function save(p,lib,draft,{text,title,kind,project,source}){
 const body=text.trim();
 if(!body)throw Error('Write something before saving.');
 const check=()=>{
  if(p.disposed||lib!==discover(p)||!lib.scope.active())throw Error('The library changed. Reopen Quick note.');
  if(project&&!p.projects.all().some(t=>t.id===project))throw Error('Choose an available project.');
  if(source&&!current(p,source))throw Error('The source changed. Uncheck the link to keep your writing without it.');
 };
 check();
 const {vault,scope}=lib,guard=writes(p);
 const d=draft(title.trim()||suggested(body,kind),kind,project);
 const stem=d.path.slice('Notes/'.length,-3),folder=scope.paths.notes;
 const room=Desktop.room(vault,folder,'.md');
 const occupied=new Set(lib.files().map(f=>f.path.normalize('NFC').toLowerCase()));
 let path;
 for(let n=1;n<=1000;n++){
  const tail=n===1?'':' ('+n+')';
  const candidate=folder+'/'+Desktop.fit(stem,room-tail.length)+tail+'.md';
  if(!occupied.has(candidate.toLowerCase())&&!Desktop.lookup(vault,candidate)&&!await vault.adapter.exists(candidate)){
   path=candidate;break;
  }
 }
 if(!path)throw Error('Choose a different title for this note.');
 await guard.ensureFolder(folder);
 check();
 let raw=d.text;
 if(source){
  const alias=String(source.label).replace(/[\r\n\[\]|]/g,' ').trim()||'Source';
  const link=p.app.fileManager.generateMarkdownLink(source.file,path,source.fragment,alias);
  raw+='From '+link+'\n\n';
 }
 if(kind==='problem')raw=Questions.addSection(raw).trimEnd()+'\n\n';
 return guard.create(path,raw+body+'\n');
}
function pick(el,name,items,value){
 const field=el.createEl('select',{cls:'dropdown',attr:{'aria-label':name}});
 for(const [id,text] of items)field.createEl('option',{text,value:id});
 field.value=value;
 if(field.selectedIndex<0)field.selectedIndex=0;
 return field;
}
function shortcut(event){
 return event.key==='Enter'&&(event.metaKey||event.ctrlKey)&&!event.altKey&&!event.shiftKey&&
  !event.isComposing&&event.keyCode!==229&&!event.repeat&&!event.defaultPrevented;
}
class QuickNote extends Modal{
 constructor(book,source,helpers){
  super(book.p.app);
  this.book=book;this.p=book.p;this.helpers=helpers;this.lib=discover(book.p);
  this.value=book.unsaved||{source,linked:!!source,title:'',text:'',kind:'idea',
   project:initialProject(book.p.projects.active(),source?.projects)};
 }
 onOpen(){
  const {p,book,value:v}=this,el=this.contentEl;
  this.modalEl.addClass('rl-quick');
  this.titleEl.setText('Quick note');
  if(book.unsaved)el.createDiv({cls:'research-meta',text:'Continuing your unsaved note. Discard it to start a new one.'});
  const result=resultContext(p,v.source);
  if(result){
   const preview=el.createDiv({cls:'rl-quick-reference'});
   preview.createEl('strong',{text:result.label});
   require('./proof-math').typeset(preview.createDiv(),result.text);
  }
  // Obsidian gives the first control focus after onOpen returns.
  const text=el.createEl('textarea',{attr:{'aria-label':'Research note',rows:'5'}});
  text.value=v.text;
  const title=el.createEl('input',{attr:{type:'text','aria-label':'Note title (optional)'}});
  title.value=v.title;
  const bar=el.createDiv({cls:'rl-quick-bar'});
  const kind=pick(bar,'Note category',Object.entries(this.helpers.kinds).map(([k,name])=>[k,k==='problem'?'Open question':name]),v.kind);
  const project=pick(bar,'Note project',[['','No project'],...p.projects.all().map(t=>[t.id,t.title])],v.project);
  let include;
  if(v.source){
   const line=el.createEl('label',{cls:'rl-quick-source'});
   include=line.createEl('input',{attr:{type:'checkbox'}});
   include.checked=v.linked;
   line.createSpan({text:'Link to '+v.source.label});
  }
  const hint=el.createDiv({cls:'research-meta'}),msg=el.createDiv({cls:'rl-quick-error',attr:{role:'alert'}});
  const footer=el.createDiv({cls:'rl-quick-bar'});
  footer.createEl('small',{text:(process.platform==='darwin'?'⌘':'Ctrl')+' + Enter to save'});
  const discard=p.button(footer,'Discard',()=>{this.discard=true;book.unsaved=null;this.close();});
  const submit=p.button(footer,'Save note',async()=>{
   if(this.busy||submit.disabled)return;
   const fields=[text,title,kind,project,include,discard,submit].filter(Boolean);
   this.busy=true;fields.forEach(f=>f.disabled=true);
   let file;
   try{
    file=await save(p,this.lib,this.helpers.draft,{...v,source:v.linked?v.source:null});
   }catch(error){
    fields.forEach(f=>f.disabled=false);this.busy=false;
    if(this.closed){book.unsaved=v;new Notice('Note not saved. Reopen Quick note to retry.');}
    else{msg.setText(error.message);text.focus();}
    return;
   }finally{book.saving=false;}
   book.unsaved=null;this.saved=true;this.close();
   if(p.disposed)return;
   const fragment=document.createDocumentFragment();
   const message=document.createElement('span');fragment.appendChild(message);
   message.textContent=v.kind==='problem'?'Question saved to Review. ':'Saved in Notebook. ';
   p.button(message,'Open note',()=>book.write(file,false));
   new Notice(fragment,5000);
   await p.searchReview.indexFile(file);
   if(!p.disposed)p.searchReview.emit();
  },true);
  const update=()=>{
   Object.assign(v,{text:text.value,title:title.value,project:project.value,kind:kind.value,linked:!!include?.checked});
   text.placeholder=v.kind==='problem'?'What do you want to check?':'What is worth remembering?';
   title.placeholder=v.text.trim()?'Title · '+suggested(v.text,v.kind):'Optional title · defaults to the first line';
   hint.setText(v.kind==='problem'?'Saved in Notebook and Review → Open questions.':'Saved in Notebook. Your source stays open.');
   submit.disabled=!v.text.trim();
  };
  text.oninput=title.oninput=kind.onchange=project.onchange=update;
  if(include)include.onchange=update;
  el.onkeydown=e=>{
   if(!shortcut(e))return;
   e.preventDefault();e.stopPropagation();
   if(!submit.disabled)submit.click();
  };
  update();text.focus();
  // A PDF context menu can restore focus to the reader after onOpen.
  // Leave a later field choice or another modal alone.
  setTimeout(()=>{
   const doc=text.ownerDocument;
   if(!this.closed&&text.isConnected&&doc.activeElement?.closest('.pdf-viewer-container')&&
      [...doc.querySelectorAll('.modal')].at(-1)===this.modalEl)text.focus();
  },0);
 }
 onClose(){
  this.closed=true;
  if(this.book.quickModal===this)this.book.quickModal=null;
  if(this.busy&&!this.saved)this.book.saving=true;
  if(!this.saved&&!this.discard&&!this.p.disposed&&(this.value.text.trim()||this.value.title.trim())){
   this.book.unsaved=this.value;
   if(!this.busy)new Notice('Quick note kept in memory until the plugin closes. Reopen Quick note to continue.');
  }
  this.contentEl.empty();
 }
}
module.exports={QuickNote,context,resultContext,initialProject,suggested,shortcut,save};
