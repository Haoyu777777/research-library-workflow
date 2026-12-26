const libraryWrites=require('./library-writes');
const {dedicated:Scope}=require('./library-scope');
const {Notice}=require('obsidian');
const storeKey='research-library-progress-v1';
const edition=m=>m.source_sha256||null;
function valid(pos,id){
 return !!id&&pos?.edition===id&&Number.isSafeInteger(pos.page)&&pos.page>0&&
  Number.isSafeInteger(pos.total)&&pos.total>=pos.page&&Number.isSafeInteger(pos.time)&&pos.time>0;
}
function latest(m,local){
 const id=edition(m);
 return [local,m.reading_place].filter(pos=>valid(pos,id)).sort((a,b)=>b.time-a.time)[0];
}
function state(m,pos){
 if(Scope.isPrivate(m))return 'draft';
 if(m.reading_status==='read')return 'read';
 return pos||m.reading_status==='reading'?'progress':'unread';
}
class ReadingProgress{
 constructor(p){
  this.p=p;this.app=p.app;
  this.local=this.app.loadLocalStorage(storeKey)||{};
  this.sessions=new Map();
  this.app.workspace.onLayoutReady(()=>{
   if(p.disposed)return;
   const w=this.app.workspace;
   p.registerInterval(window.setInterval(()=>this.sample(),750));
   p.registerEvent(w.on('active-leaf-change',()=>{this.pending=null;this.refresh();}));
  });
  p.addCommand({id:'save-reading-place',name:require('./desktop').readingCommand,callback:()=>p.run(()=>this.share())});
 }
 get(m){return latest(m,this.local[edition(m)]);}
 label(m){
  const pos=this.get(m);
  return pos?'Resume · p. '+pos.page:Scope.isPrivate(m)?'Read draft':'Read PDF';
 }
 refresh(){if(this.dirty){this.dirty=false;this.app.workspace.trigger('research-reading-updated');}}
 pause(path){this.sessions.set(path,{paused:true});this.pending=null;}
 async read(ref,path){
  const m=this.p.fields(ref),pos=this.get(m);
  this.sessions.set(path,{ref,id:edition(m),start:pos?.page||1});
  this.pending=null;
  return this.p.openPdf(path+'#page='+(pos?.page||1),ref.path,true);
 }
 current(leaf=this.app.workspace.activeLeaf){
  const view=leaf?.view;
  if(view?.getViewType?.()!=='pdf'||!view.file)return;
  const reader=view.viewer?.child?.pdfViewer?.pdfViewer;
  const page=reader?.currentPageNumber,total=reader?.pdfDocument?.numPages||reader?.pagesCount;
  if(!Number.isInteger(page)||!Number.isInteger(total)||page<1||page>total||!reader.container?.clientWidth)return;
  return {path:view.file.path,page,total,reader};
 }
 ref(path){
  const matches=this.p.references().filter(f=>this.p.fields(f).source_pdf===path);
  return matches.length===1?matches[0]:null;
 }
 remember(pos){
  this.local[pos.edition]=pos;
  this.app.saveLocalStorage(storeKey,this.local);
  this.dirty=true;
 }
 sample(){
  const cur=this.current();
  if(!cur){this.pending=null;return;}
  const {path,page,total,reader}=cur;
  let session=this.sessions.get(path);
  if(!session){
   const ref=this.ref(path),id=edition(this.p.fields(ref));
   // A PDF opened through a deep link or workspace restore must not replace a bookmark on load.
   session={ref,id,start:page,initial:true};this.sessions.set(path,session);
  }
  if(session.paused||!session.id)return;
  const m=this.p.fields(session.ref);
  if(m.source_pdf!==path||edition(m)!==session.id||m.reading_status==='read')return;
  if(session.initial&&session.start===page)return;
  session.initial=false;
  if(this.pending?.reader!==reader||this.pending.page!==page||this.pending.path!==path){
   this.pending={reader,page,path,since:Date.now()};return;
  }
  if(Date.now()-this.pending.since<1500||this.pending.done)return;
  this.pending.done=true;
  const old=this.get(m);
  if(old&&old.page===page&&old.total===total)return;
  this.remember({edition:session.id,page,total,time:Date.now()});
 }
 async share(leaf){
  const cur=this.current(leaf);
  if(!cur)throw Error('Open a PDF and wait for the page to load.');
  const {path,page,total}=cur,ref=this.ref(path),cached=ref&&this.p.fields(ref),id=cached&&edition(cached);
  if(!ref||!id)throw Error('This PDF needs a unique paper record and edition.');
  const seen=cached.reading_place&&{...cached.reading_place};
  const pos={edition:id,page,total,time:Date.now()};
  await libraryWrites(this.p).processFrontMatter(ref,m=>{
   if(m.source_pdf!==path||edition(m)!==id)throw Error('The paper changed. Reopen the PDF first.');
   const saved=m.reading_place;
   if(valid(saved,id)!==valid(seen,id)||valid(saved,id)&&
     (saved.time!==seen.time||saved.page!==seen.page||saved.total!==seen.total))
    throw Error('The shared reading place changed. Check Resume before saving again.');
   if(valid(saved,id)&&saved.time>pos.time)
    throw Error('The shared reading place is newer. Check the clocks on both devices before saving.');
   m.reading_place=pos;
  });
  this.sessions.set(path,{ref,id,start:page});this.pending=null;
  this.remember(pos);this.refresh();
  new Notice('Page '+page+' saved in the paper note. Wait for your sync service to finish.');
 }
}
module.exports=ReadingProgress;
module.exports.helpers={latest,valid,state};
