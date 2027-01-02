const test=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module');
const {inFolder}=require('../src/library-scope'),discover=require('../src/library-discovery');
const load=Module._load;
Module._load=function(id,...args){return id==='obsidian'?new Proxy({},{get:(_,key)=>key==='parseYaml'?JSON.parse:key==='loadPdfJs'?async()=>{}:class{}}):load.call(this,id,...args);};
const Owner=require('../src/pdf-annotations'),Flow=require('../src/annotations'),Sync=require('../src/deletion-sync');
const Core=require('../src/main'),Previews=require('../src/preview');
Module._load=load;

function fixture(nested=false,extension='pdf'){
 const root=nested?'Work/Library/':'',files=new Map(),calls=[],dispose=[];
 const add=(path,m)=>{const file={path,m,extension:path.split('.').pop()};files.set(path,file);return file;};
 const paper=add(root+'Papers/Orbits.'+extension),other=add('Teaching/Papers/Orbits.pdf');
 const reference=add(root+'References/Orbits.md',{record_kind:'reading',source_pdf:paper.path});
 const vault={
  getAbstractFileByPath:key=>files.get(key),
  getMarkdownFiles:()=>[...files.values()].filter(f=>f.extension==='md'),
  readBinary:()=>assert.fail('Unexpected byte read'),
  modifyBinary:()=>assert.fail('Unexpected PDF save')
 };
 const native={
  process(...args){calls.push(['save',this,...args]);return 'native save';},
  deleteAnnotation(...args){calls.push(['delete',this,...args]);return 'native delete';},
  read(){assert.fail('Unexpected native document read');},findAnnotationRef(){},addAnnotation(){},getContentsFromAnnotation(){},setContentsToAnnotation(){},setAuthorToAnnotation(){}
 };
 const original={...native};
 const plus={settings:Object.freeze({warnEveryAnnotationDelete:false}),saveSettings(){},lib:{isEditable:()=>true,
  highlight:{writeFile:{getPdfIo:()=>native},geometry:{rectsToQuadPoints(){},mergeRectangles(){}}},copyLink:{getPageAndTextRangeFromSelection(){}}}};
 const plugin={app:{vault,plugins:{plugins:{'pdf-plus':plus}}},fields:f=>f.m,
  register:f=>dispose.push(f),run:f=>f(),libraryScope:nested?inFolder('Work/Library'):undefined};
 const owner=plugin.pdfAnnotations=new Owner(plugin);
 owner.data={pdfStates:{},annotationDeletionHistory:[],pendingAnnotationDeletes:{},annotationLinks:{},pdfContentVersions:{},pdfRevisions:{}};
 owner.deletions=new Sync(owner);
 const io=owner.install();
 return {plugin,owner,io,root,paper,other,native,original,reference,files,add,calls,plus,dispose};
}
test('excerpt crops use displayed line direction for all right-angle rotations and offset boxes',async t=>{
 const {document,window}=global;
 t.after(()=>{
  if(document===undefined)delete global.document;else global.document=document;
  if(window===undefined)delete global.window;else global.window=window;
 });
 global.document={createElement:()=>({getContext:()=>({})})};
 global.window={pdfjsLib:{AnnotationMode:{ENABLE:1}}};
 for(const rotate of [0,90,180,270]){
  const swapped=rotate%180!==0,sign=rotate===90||rotate===180?-1:1;
  const coords=(a,b,c,d)=>swapped?[b,a,d,c]:[a,b,c,d];
  let crop;
  const item=base=>({str:'Neighbor',height:10,fontName:'Moon',
   transform:[0,0,...coords(0,10*sign,82,base)]});
  const page={rotate,view:coords(18,18,774,594),
   getTextContent:async()=>({styles:{Moon:{ascent:.8,descent:-.2}},items:[
    item(sign>0?306:312),item(sign>0?363:369)
   ]}),
   getViewport:({scale})=>({convertToViewportRectangle:r=>{
    crop=r;return coords(...r).map(value=>scale*value);
   }}),render:()=>({promise:Promise.resolve()})};
  const canvas=await Flow.prototype.excerptCanvas(page,coords(72,318,208,357));
  assert.equal(crop[swapped?0:1],315);
  assert.equal(crop[swapped?2:3],360);
  assert(canvas.width>canvas.height*2);
  assert(canvas.height>=99&&canvas.height<=101);
  assert.deepEqual(coords(...crop).slice(0,2),[50,315]);
  if(swapped)assert.equal(crop[3],230,'Do not include a diagram in the next column');
  await Flow.prototype.excerptCanvas(page,null);
  assert.deepEqual(crop,page.view);
 }
});
test('external PDF++ operations preserve receiver, arguments, results and preferences',()=>{
 for(const nested of [true,false]){
  const h=fixture(nested),{native,calls,root,other}=h;
  for(const f of [other,h.add(root+'Inbox/Orbits.pdf'),h.add(root+'Exports/Orbits.pdf'),h.add(root+'Assets/Orbits.pdf')]){
   const cb=()=>{},options={color:'lime'},receiver={};
   assert.equal(native.process.call(receiver,f,cb,options,7),'native save');
   assert.equal(native.deleteAnnotation(f,1,'8R',options),'native delete');
   assert.deepEqual(calls.splice(0),[['save',receiver,f,cb,options,7],['delete',native,f,1,'8R',options]]);
  }
  assert.equal(h.owner.queues.size,0);
  assert.equal(h.plus.settings.warnEveryAnnotationDelete,false);
 }
});
test('internal saves, inspection, undo and retry cannot escape through the native fallback',async()=>{
 const {io,owner,other,calls,root}=fixture(true),sync=owner.deletions;
 assert.throws(()=>io.read(other,()=>{}),/outside/);
 await assert.rejects(io.process(other,()=>{}),/outside/);
 await assert.rejects(sync.inspect(other),/outside/);
 const link={note:root+'Annotations/A.md',pdf:other.path};
 owner.data.annotationDeletionHistory.push({key:'x',link,body:'text',snapshot:{},status:'deleted'});
 owner.data.pendingAnnotationDeletes[link.note]=link;
 sync.idle=async()=>{};
 assert.equal(sync.latestDeletion(),undefined);
 await assert.rejects(sync.undo('x'),/no annotation deletion/);
 await sync.retry(other.path);
 sync.schedule(other);
 assert.equal(sync.timers.size,0);
 assert.deepEqual(calls,[]);
});
test('folder libraries require exactly one live reference, even after a save is queued',async()=>{
 const {native,plugin,paper,add,root,reference,owner,calls}=fixture(true);
 const lib=discover(plugin);
 assert(lib.manages(paper));
 const job=native.process(paper,()=>assert.fail());
 add(root+'References/Copy.md',reference.m);
 await assert.rejects(job,/outside/);
 assert(!lib.manages(paper));
 assert.equal(native.process(paper,()=>{}),'native save');
 assert.equal(calls.length,1);
 assert.equal(owner.queues.size,0);
});
test('a pending library write cannot follow a PDF into another folder',async()=>{
 const {native,paper,owner,calls}=fixture();
 const job=native.process(paper,()=>assert.fail());
 paper.path='Teaching/Orbits.pdf';
 await assert.rejects(job,/moved/);
 assert.equal(owner.queues.size,0);
 assert.deepEqual(calls,[]);
});
test('library-only confirmation can cancel deletion without touching the PDF',async()=>{
 const {owner,paper,native,calls}=fixture();
 let prompts=0;
 owner.loadedPdfRevision=async()=> 'revision';
 owner.deletions.confirmPdfDeletion=async(f,n)=>{assert.equal(f,paper);assert.equal(n,4);prompts++;return false;};
 assert.equal(await native.deleteAnnotation(paper,4,'8R'),false);
 assert.equal(prompts,1);
 assert.deepEqual(calls,[]);
});
test('unrelated menus, reused toolbars and orphan links stay isolated',()=>{
 const {plugin,other,paper,root}=fixture(true),flow=new Flow(plugin);
 flow.readSelection=()=>assert.fail('Unrelated selection was read');
 flow.pdfMenu({child:{file:other}},{});
 let removed=0;
 const button={remove:()=>removed++};flow.buttons.add(button);
 const toolbar={contains:b=>b===button};
 plugin.app.workspace={getLeavesOfType:()=>[{view:{file:other,containerEl:{querySelector:()=>toolbar}}}]};
 flow.attachToolbars();
 assert.equal(removed,1);
 const m={type:'research-annotation',source_pdf:paper.path,annotation_id:'1R',source_sha256:'edition',source_page:1};
 const sync=plugin.pdfAnnotations.deletions;
 assert(!sync.linkFor({path:'Teaching/Annotations/A.md'},m));
 assert(!sync.linkFor({path:root+'Annotations/A.md'},{...m,source_pdf:other.path}));
 assert(sync.linkFor({path:root+'Annotations/A.md'},m));
});
test('a running vault rebinds PDF++ after disable and reload and rejects stale work',async()=>{
 const {owner,plugin,plus,native,io,original,paper,dispose}=fixture();
 const deps=plugin.app.plugins.plugins,cleanup=dispose.length;
 delete deps['pdf-plus'];
 assert.throws(()=>owner.install(),/PDF\+\+/);
 await assert.rejects(owner.deletions.inspect(paper),/Enable PDF\+\+/);
 assert.equal(native.process,original.process);
 assert.equal(native.deleteAnnotation,original.deleteAnnotation);
 for(const sameInstance of [false,true]){
  const replacement={...original};
  const current=sameInstance?deps['pdf-plus']:{...plus,lib:{...plus.lib,highlight:{...plus.lib.highlight}}};
  current.lib.highlight.writeFile={getPdfIo:()=>replacement};
  deps['pdf-plus']=current;
  const next=owner.install();
  assert.notEqual(next,io);assert.equal(owner.plus,current);
  assert.notEqual(replacement.process,original.process);
  assert.notEqual(replacement.deleteAnnotation,original.deleteAnnotation);
  assert.equal(owner.install(),next);
  assert.equal(dispose.length,cleanup);
  await assert.rejects(io.process(paper,()=>{}),/editor changed/i);
  assert.throws(()=>io.read(paper,()=>{}),/editor changed/i);
 }
 const fresh=deps['pdf-plus'].lib.highlight.writeFile.getPdfIo();
 for(const fn of dispose.reverse())fn();
 assert.equal(fresh.process,original.process);
 assert.equal(fresh.deleteAnnotation,original.deleteAnnotation);
});
test('an incompatible replacement or rejected deletion hook leaves no half-installed writer',()=>{
 const {owner,plugin,plus,original}=fixture();
 for(const broken of ['missing','setter','ignored']){
  let next={...original};
  if(broken==='missing')delete next.addAnnotation;
  else if(broken==='ignored')next=new Proxy(next,{set:(obj,key,value)=>key==='deleteAnnotation'||Reflect.set(obj,key,value)});
  else Object.defineProperty(next,'deleteAnnotation',{get:()=>original.deleteAnnotation,set(){}});
  plugin.app.plugins.plugins['pdf-plus']={...plus,lib:{...plus.lib,highlight:{...plus.lib.highlight,writeFile:{getPdfIo:()=>next}}}};
  assert.throws(()=>owner.install(),/PDF\+\+/);
  assert.equal(next.process,original.process);
  assert.equal(next.deleteAnnotation,original.deleteAnnotation);
 }
});
test('unloading restores PDF++ and leaves any subsequent plugin hooks intact',()=>{
 for(const replaced of [false,true]){
  const {native,original,dispose}=fixture();
  const later=()=>{};
  if(replaced)native.process=later;
  for(const fn of dispose.reverse())fn();
  assert.equal(native.process,replaced?later:original.process);
  assert.equal(native.deleteAnnotation,original.deleteAnnotation);
 }
});
function deletionDialog(plugin,file,title='PDF++: delete annotation'){
 const modal={querySelector:sel=>sel==='.modal-title'?{textContent:title}:null};
 const button={closest:sel=>sel==='.modal'?modal:sel==='button.mod-warning'?button:null};
 const win={event:{type:'click',target:button}};
 plugin.app.workspace={activeLeaf:{view:{file,containerEl:{ownerDocument:{defaultView:win}}}}};
 return win;
}
test('PDF++ warning settings alone cannot authorize a direct deletion',async()=>{
 for(const mode of ['no-dialog','backlink-only','other-dialog','other-pdf','not-clicked']){
  const {plugin,owner,native,paper,other,plus}=fixture();
  plus.settings={warnEveryAnnotationDelete:mode!=='backlink-only',warnBacklinkedAnnotationDelete:true};
  plus.lib.isBacklinked=()=>true;
  if(!['no-dialog','backlink-only'].includes(mode)){
   const win=deletionDialog(plugin,mode==='other-pdf'?other:paper,mode==='other-dialog'?'Remove item':undefined);
   if(mode==='not-clicked')win.event.type='mouseover';
  }
  let prompts=0;
  owner.loadedPdfRevision=async()=>'snapshot';
  owner.deletions.confirmPdfDeletion=async()=>{prompts++;return false;};
  owner.enqueue=()=>assert.fail('unconfirmed deletion queued in '+mode);
  assert.equal(await native.deleteAnnotation(paper,1,'8R'),false);
  assert.equal(prompts,1,mode);
 }
});
test('only a confirmed native deletion carries deletion intent through the library queue',async()=>{
 for(const mode of ['always','off','linked','unlinked','missing','error','unknown']){
  const {plugin,owner,native,paper,plus}=fixture(),sync=owner.deletions;
  deletionDialog(plugin,paper);
  const warned=mode==='always'||mode==='linked',checks=[];
  plus.settings={warnEveryAnnotationDelete:mode==='always',warnBacklinkedAnnotationDelete:mode!=='off'};
  if(mode!=='missing')plus.lib.isBacklinked=(file,query)=>{
   checks.push([file,query]);
   if(mode==='error')throw Error('Backlink cache is unavailable');
   if(mode==='unknown')return {};
   return mode==='linked'||mode==='off';
  };
  const bytes=new Uint8Array([1,2,3]),currentHash=Buffer.from(await crypto.subtle.digest('SHA-256',bytes)).toString('hex');
  const marker={id:'8R',page:1},state={currentHash,contentHash:'content',annotations:[marker]};
  const writes=[],accepted=[],removed=[];
  let prompts=0;
  plugin.app.vault.readBinary=async()=>bytes;
  plugin.app.vault.modifyBinary=async f=>writes.push(f);
  owner.loadedPdfRevision=async()=>currentHash;
  sync.confirmPdfDeletion=async()=>{prompts++;return true;};
  sync.inspect=async()=>state;
  sync.accept=async(f,s,v,intent)=>accepted.push(intent?.marker);
  sync.cleanDeletedPopups=()=>{};
  owner.normalizeNewHighlights=()=>{};
  native.findAnnotationRef=()=>marker;
  native.read=async(f,cb)=>cb({getPage:()=>({node:{removeAnnot:r=>removed.push(r)}}),save:async()=>bytes});
  await native.process(paper,()=>{},{nativeDeletion:{confirmed:true,page:1,id:'8R',revision:currentHash}});
  await native.deleteAnnotation(paper,1,'8R');
  assert.equal(prompts,warned?0:1,mode);
  assert.deepEqual(checks,['always','off','missing'].includes(mode)?[]:[[paper,{page:1,annotation:'8R'}]],mode);
  assert.deepEqual(removed,[marker]);
  assert.deepEqual(writes,[paper,paper]);
  assert.deepEqual(accepted,[undefined,marker]);
  if(warned){
   sync.confirmPdfDeletion=async()=>false;
   assert.equal(await native.deleteAnnotation(paper,1,'8R'),false,'one click must not confirm two writes');
   assert.deepEqual(removed,[marker]);
  }
 }
});
test('unknown backlink state requires confirmation and cancellation never edits a PDF',async()=>{
 const {owner,native,paper,plus}=fixture();
 plus.settings={warnBacklinkedAnnotationDelete:true};
 plus.lib.isBacklinked=()=>{throw Error('Unavailable');};
 owner.loadedPdfRevision=async()=>'snapshot';
 owner.deletions.confirmPdfDeletion=async()=>false;
 native.read=()=>assert.fail('unexpected PDF edit');
 assert.equal(await native.deleteAnnotation(paper,2,'7R'),false);
});
test('a stale link cannot rewrite a different note at the same path',async()=>{
 const {owner,paper,add,plugin}=fixture();
 const note=add('Annotations/A.md',{type:'research-annotation',source_pdf:'Papers/Other.pdf',
  source_sha256:'edition',source_page:1,annotation_id:'2R',pdf_annotation_nm:'mark'});
 owner.data.annotationLinks[note.path]={pdf:paper.path,note:note.path,version:'edition',id:'2R',nm:'mark',page:1};
 plugin.update=()=>assert.fail('unrelated note edited');
 const sync=owner.deletions;
 sync.save=async()=>{};
 await sync.accept(paper,{annotations:[{nm:'mark',id:'9R',page:2}]},'edition');
 assert.equal(owner.data.annotationLinks[note.path].id,'2R');
});

test('Windows comment sections produce the same popup as LF, including math',()=>{
 const {owner}=fixture(),raw='## My thoughts\nUse $x$.\n## Questions to check\nWhy?\n## Possible changes / proof ideas\nCheck equality.';
 const expected='My thoughts\nUse $x$.\n\nQuestions to check\nWhy?\n\nPossible changes / proof ideas\nCheck equality.';
 for(const text of [raw,raw.replaceAll('\n','\r\n')])assert.equal(owner.contents(text,{}),expected);
});
test('popup sections ignore fenced headings and keep literal examples inside real sections',()=>{
 const {owner}=fixture();
 const ticks=String.fromCharCode(96).repeat(3);
 for(const fence of [ticks,'~~~'])for(const eol of ['\n','\r\n']){
  const example=[fence+fence+'md','## Questions to check',fence,'## Example',fence+fence];
  const lines=[fence+'md','## My thoughts','Example only',fence,'## My thoughts','Orbit',...example,
   'After example','### Detail','Blue', '## Questions to check',ticks+'research-library','question-status',ticks,
   'Why?','## Unrelated','Outside'];
  assert.equal(owner.contents(lines.join(eol),{annotation_comment:'Original'}),
   ['Original','','My thoughts','Orbit',...example,'After example','### Detail','Blue','','Questions to check','Why?'].join('\n'));
  assert.equal(owner.contents([fence,'## My thoughts','Example',fence].join(eol),{}),'');
 }
});

// Real vault event handlers, sync queue and guarded PDF writer. Only the host,
// PDF objects, recovery storage and disk are simulated.
async function queuedComment(nested=true,extension='md',restored=false){
 const h=fixture(nested),{plugin,owner,root,files,add,native,paper}=h,{vault}=plugin.app;
 const m={type:'imported-annotation',source_pdf:paper.path,source_page:1,source_sha256:'edition',
  annotation_id:'5R',pdf_annotation_nm:'orbit'};
 const note=add(root+'Annotations/Blue/Orbit.'+extension,m);
 const raw=(text='Baseline')=>['---',JSON.stringify(m),'---','## My thoughts',text].join('\n');
 const disk={note:raw(),popup:'Independent PDF edit',writes:0,discarded:0};
 owner.data.annotationNoteBodies={[note.path]:disk.note};
 if(restored===true)owner.data.pendingCommentSync={[note.path]:1};
 else if(restored){
  owner.data=JSON.parse(restored.data);
  disk.note=restored.note;disk.popup=restored.popup;
 }
 const events=new Map();
 const on=(event,fn)=>{if(!events.has(event))events.set(event,[]);events.get(event).push(fn);};
 Object.assign(plugin,{loadData:async()=>owner.data,manifest:{id:'research-library-workflow'},
  registerDomEvent(){},registerEvent(){},addCommand(){}});
 Object.assign(vault,{on,adapter:{exists:async()=>false},read:async file=>{assert.equal(file,note);return disk.note;},
  readBinary:async()=>Buffer.from(disk.popup),modifyBinary:async(file,bytes)=>{
   assert.equal(file,paper);disk.writes++;disk.popup=bytes.toString();
  }});
 plugin.app.metadataCache={on};
 plugin.app.workspace={on(){},onLayoutReady(){},getLeavesOfType:()=>[]};
 const checkpoint=require('../src/pdf-checkpoint'),install=checkpoint.install;
 const {document,window}=global;
 try{
  global.document={};global.window={};checkpoint.install=()=>{};
  await owner.onload();
 }finally{
  checkpoint.install=install;
  if(document===undefined)delete global.document;else global.document=document;
  if(window===undefined)delete global.window;else global.window=window;
 }
 const sync=owner.deletions;
 sync.save=async()=>{};
 sync.inspect=async()=>({annotations:[{id:'5R',nm:'orbit',page:1}],contentHash:'pages',
  currentHash:require('node:crypto').createHash('sha256').update(disk.popup).digest('hex')});
 sync.versionForState=owner.versionFor=()=>m.source_sha256;
 owner.scheduleNote=()=>{}; // Tests flush the queue explicitly.
 owner.checkpoint=async()=>{await disk.duringCheckpoint?.();return async()=>{disk.discarded++;};};
 native.read=async(file,cb)=>{
  const dict={text:disk.popup,get:key=>key==='NM'?{decodeText:()=>'orbit'}:'/Highlight'};
  const page={node:{context:{obj:key=>key,lookup:()=>dict},Annots:()=>({asArray:()=>[{objectNumber:5}]})}};
  return cb({getPages:()=>[page],getPage:()=>page,getPageCount:()=>1,save:async()=>Buffer.from(dict.text)});
 };
 native.getContentsFromAnnotation=d=>d.text;
 native.setContentsToAnnotation=(d,t)=>{d.text=t;};
 const fire=async(event,...args)=>{
  for(const fn of events.get(event))fn(...args);
  await Promise.all([...sync.jobs]);
 };
 const edit=async text=>{disk.note=raw(text);await fire('modify',note);};
 const move=async(path,folder=false)=>{
  const old=note.path;
  files.delete(old);note.path=path;files.set(path,note);
  const parent=p=>p.slice(0,p.lastIndexOf('/'));
  if(folder)await fire('rename',{path:parent(path)},parent(old));
  else await fire('rename',note,old);
 };
 return {...h,sync,note,m,disk,fire,edit,move};
}
async function matchedComment(...args){
 const h=await queuedComment(...args);
 h.disk.popup=h.owner.contents(h.disk.note,h.m);
 return h;
}
test('an independent popup edit or clear while typing survives retries, bulk sync and queue reload',async()=>{
 for(const external of ['Other writing','']){
  const {owner,note,disk,edit}=await matchedComment();
  await edit('New thought');disk.popup=external;
  const pending=JSON.parse(JSON.stringify(owner.data.pendingCommentInputs));
  assert(!JSON.stringify(pending).includes('Baseline'));
  for(const force of [false,true,false]){
   const state=await owner.syncPending(force);
   assert.equal(state.blocked,1);assert.equal(state.remaining,1);
   assert.match(state.problems[0],/PDF comment.*changed/i);
   assert.equal(disk.popup,external);assert.equal(disk.writes,0);
   assert.match(disk.note,/New thought/);
   assert.deepEqual(owner.data.pendingCommentInputs,pending);
   owner.data.pendingCommentInputs=structuredClone(pending);
   owner.syncProblems.clear();
  }
  disk.popup='My thoughts\nNew thought';
  assert.equal((await owner.syncPending()).remaining,0);
  assert.equal(disk.writes,0);assert.equal(owner.syncState(note.path).problem,null);
 }
});
test('only an individual confirmed replacement can overwrite a popup and both sides are revalidated',async()=>{
 for(const mode of ['cancel','replace','other popup','other note']){
  const {owner,note,disk,edit}=await matchedComment();
  await edit('Amended');disk.popup='Outside edit';
  let prompts=0;
  owner.confirmCommentReplacement=async(file,popup,proposed)=>{
   prompts++;assert.equal(file,note);assert.equal(popup,'Outside edit');
   assert.equal(proposed,'My thoughts\nAmended');
   if(mode==='other popup')disk.popup='Later popup';
   if(mode==='other note')await edit('Later note');
   return mode!=='cancel';
  };
  assert.equal((await owner.syncPending()).blocked,1);assert.equal(prompts,0);
  const result=await owner.syncPending(true,note.path);
  assert.equal(prompts,1);
  assert.equal(disk.writes,mode==='replace'?1:0);
  assert.equal(result.remaining,mode==='replace'?0:1);
  assert.equal(disk.popup,mode==='replace'?'My thoughts\nAmended':mode==='other popup'?'Later popup':'Outside edit');
  if(mode==='other note')assert.match(disk.note,/Later note/);
 }
});
test('a note reverted during a completed save must still sync against the just-written popup',async()=>{
 const {owner,plugin,disk,edit}=await matchedComment(),vault=plugin.app.vault;
 const write=vault.modifyBinary;
 vault.modifyBinary=async(...args)=>{
  vault.modifyBinary=write;
  await write(...args);await edit('Baseline');
 };
 await edit('First');
 assert.equal((await owner.syncPending()).remaining,1);
 assert.equal(disk.popup,'My thoughts\nFirst');
 assert.equal((await owner.syncPending()).remaining,0);
 assert.equal(disk.writes,2);assert.equal(disk.popup,'My thoughts\nBaseline');
});
test('Undo keeps the recovered popup and syncs only verified writing pending at deletion',async()=>{
 for(const mode of ['independent','cleared','metadata','writing','conflict']){
  const {owner,plugin,sync,note,m,disk,edit,fire}=await matchedComment();
  const path=note.path,link=sync.linkFor(note,m);
  if(mode==='metadata'){m.review_pinned=true;await edit();}
  if(['writing','conflict'].includes(mode))await edit('Pending writing');
  if(mode!=='writing')disk.popup=mode==='cleared'?'':'Other popup';
  const saved=disk.popup;
  const rec=await sync.stageDeletion(link,disk.note,{snapshot:{kept:true}},'confirmed-pdf');
  rec.status='deleted';owner.clearPending(path);
  sync.idle=async()=>{};sync.refreshResultLinks=async()=>0;
  plugin.update=async()=>{
   await fire('modify',note);
  };
  await sync.undo(rec.key);
  await owner.syncPending();
  assert.equal(rec.status,'restored');
  assert.equal(disk.popup,mode==='writing'?'My thoughts\nPending writing':saved,mode);
  assert.equal(disk.writes,Number(mode==='writing'),mode);
  assert.equal(owner.syncState(path).pending,mode==='conflict',mode);
  if(mode==='conflict')assert.match(owner.syncState(path).problem,/changed separately/);
 }
});
test('Keep highlight only and Undo respect independent edits before and after removal',async t=>{
 const original=Module._load;
 Module._load=function(id,...args){return id==='obsidian'?{parseYaml:JSON.parse}:original.call(this,id,...args);};
 t.after(()=>{Module._load=original;});
 for(const mode of ['regular','before','after','cleared']){
  const {owner,plugin,sync,note,files,disk,fire}=await matchedComment();
  const text=disk.popup,inspect=sync.inspect;
  sync.inspect=async()=>{
   const state=await inspect();
   Object.assign(state.annotations[0],{subtype:'/Highlight',snapshot:{original:true}});
   return state;
  };
  owner.find=page=>({dict:page.node.context.lookup()});
  plugin.app.vault.trash=async f=>files.delete(f.path);
  sync.announceUndo=()=>{};sync.idle=async()=>{};sync.refreshResultLinks=async()=>0;
  if(mode==='before')disk.popup='Outside comment';
  if(mode==='cleared')disk.popup='';
  const rec=await sync.removeComment(note);
  assert(!files.has(note.path));
  assert.equal(disk.popup,mode==='before'?'Outside comment':'');
  if(mode==='after')disk.popup='Outside comment';
  files.set(note.path,note);
  plugin.update=async()=>fire('modify',note);
  await sync.undo(rec.key);await owner.syncPending();
  assert.equal(disk.popup,mode==='regular'?text:mode==='cleared'?'':'Outside comment',mode);
  assert.equal(owner.syncState(note.path).pending,mode==='after',mode);
 }
});
test('non-popup frontmatter and toggling a pin back cannot erase an independent PDF edit',async()=>{
 for(const toggle of [false,true]){
  const {owner,m,disk,edit}=await queuedComment();
  if(toggle){m.review_pinned=true;await edit();delete m.review_pinned;}
  else m.tags=['rings'];
  await edit();
  assert.equal((await owner.syncPending()).remaining,0);
  assert.equal(disk.writes,0);assert.equal(disk.popup,'Independent PDF edit');
 }
});
test('manual sync never reads or enqueues a comment that leaves the library during editor save',async()=>{
 const {owner,plugin,note,move,sync}=await queuedComment();
 const reads=[],read=plugin.app.vault.read;
 plugin.app.workspace.getLeavesOfType=()=>[{view:{file:note,getMode:()=>'source'}}];
 plugin.app.vault.read=async file=>{reads.push(file.path);return read(file);};
 sync.flushNote=()=>move('Other/Orbit.md');
 const result=await owner.syncNow().catch(e=>e);
 assert.deepEqual(reads,[]);
 assert.match(result.message,/changed|moved/i);
 assert.deepEqual(owner.data.pendingCommentSync,{});
});
test('A returning queued note schedules a retry and still checks the remote popup',async()=>{
 const {owner,files,note,edit,fire,disk}=await queuedComment();
 await edit('Local writing');
 files.delete(note.path);
 assert.equal((await owner.syncPending()).deferred,1);
 const retries=[];
 owner.scheduleNote=path=>retries.push(path);
 files.set(note.path,note);
 await fire('create',note);
 assert.deepEqual(retries,[note.path]);
 const r=await owner.syncPending();
 assert.equal(r.blocked,1);assert.equal(r.remaining,1);
 assert.equal(disk.writes,0);assert.equal(disk.popup,'Independent PDF edit');
});
test('a vault delete and create of the same saved comment resumes exactly once, even with a reloaded queue',async()=>{
 for(const offline of [false,true]){
  const {owner,plugin,files,paper,note,m,disk,edit,add,fire}=await matchedComment();
  const path=note.path;
  if(offline)files.delete(paper.path);
  else plugin.app.workspace.getLeavesOfType=()=>[{view:{file:note,getMode:()=>'source'}}];
  await edit('Saved while waiting');
  await fire('changed',note,disk.note,{frontmatter:m});
  const first=await owner.syncPending(),baseline=owner.data.pendingCommentInputs[path].popup;
  assert.equal(offline?first.blocked:first.deferred,1);
  files.delete(path);
  await fire('delete',note);
  plugin.app.workspace.getLeavesOfType=()=>[];
  assert.equal((await owner.syncNow()).remaining,1);
  assert.equal(owner.data.pendingCommentInputs[path].popup,baseline);
  if(offline){
   owner.data=JSON.parse(JSON.stringify(owner.data));
   owner.pendingFiles.clear();
   files.set(paper.path,paper);
   assert.equal((await owner.syncPending()).deferred,1);
  }
  const returned=add(path,m);
  plugin.app.vault.read=async f=>{assert.equal(f,returned);return disk.note;};
  const retries=[];owner.scheduleNote=key=>retries.push(key);
  await fire('create',returned);
  assert(retries.includes(path));
  await fire('changed',returned,disk.note,{frontmatter:m});
  const [auto,again]=await Promise.all([owner.syncPending(),owner.syncNow()]);
  assert.equal(auto.completed,1);assert.equal(again.remaining,0);
  assert.equal(disk.popup,'My thoughts\nSaved while waiting');assert.equal(disk.writes,1);
  assert(!owner.data.pendingCommentInputs[path]);
 }
});
test('a returning note keeps its pre-edit popup comparison even when the metadata cache lags',async()=>{
 const {owner,plugin,files,note,m,disk,edit,add,fire}=await matchedComment();
 await edit('Queued writing');
 files.delete(note.path);
 await fire('delete',note);
 disk.popup='Independently edited in the PDF';
 const returned=add(note.path,m);
 plugin.app.vault.read=async()=>disk.note;
 await fire('create',returned);
 for(const force of [false,true]){
  const r=await owner.syncPending(force);
  assert.equal(r.blocked,1);assert.equal(r.remaining,1);
  assert.match(r.problems[0],/changed separately/);
 }
 assert.equal(disk.writes,0);assert.equal(disk.popup,'Independently edited in the PDF');
});
// Restart without delivering a delete or create event to the old vault.
async function restartComment(h,note=h.disk.note){
 const restored=await queuedComment(true,'md',{data:JSON.stringify(h.owner.data),note,popup:h.disk.popup});
 await restored.sync.remember(restored.note,restored.m,true);
 return restored;
}
test('restart blocks stale or competing Markdown before any automatic or bulk PDF write',async()=>{
 for(const replacement of ['Earlier copy','Competing version']){
  const h=await matchedComment();
  h.files.delete(h.paper.path);
  await h.edit('First edit');
  await h.fire('changed',h.note,h.disk.note,{frontmatter:h.m});
  await h.edit('Latest queued proof');
  assert.equal((await h.owner.syncPending()).blocked,1);
  const next=await restartComment(h,h.disk.note.replace('Latest queued proof',replacement));
  const {owner,disk,note}=next;
  for(const result of [await owner.syncPending(),await owner.syncNow()]){
   assert.equal(result.blocked,1);assert.equal(result.remaining,1);
   assert.match(result.problems[0],/review/i);
  }
  assert.equal(disk.writes,0);assert.equal(disk.popup,h.disk.popup);
  assert.equal(owner.data.pendingCommentInputs[note.path].queuedBody,h.disk.note);
  // Neither reindexing nor a further edit to the replacement blesses it.
  await next.edit('More competing work');
  await next.fire('changed',note,disk.note,{frontmatter:next.m});
  assert.equal((await owner.syncPending()).blocked,1);
  const again=await restartComment(next);
  assert.equal((await again.owner.syncNow()).blocked,1);
  assert.equal(again.disk.writes,0);assert.equal(again.disk.popup,h.disk.popup);
  assert.equal(again.owner.data.pendingCommentInputs[note.path].queuedBody,h.disk.note);
 }
});
test('a restarted comment can be reviewed individually, cancelled, or resolved without losing the queued copy',async()=>{
 for(const mode of ['cancel','review','restore','edit during review']){
  const h=await matchedComment();
  await h.edit('Saved proof');
  const next=await restartComment(h,h.disk.note.replace('Saved proof','Other text'));
  const {owner,disk,note}=next;
  let shown=0;
  owner.confirmCommentReplacement=async(file,popup,proposed,queued)=>{
   shown++;assert.equal(file,note);assert.equal(popup,h.disk.popup);
   assert.equal(proposed,'My thoughts\nOther text');assert.equal(queued,h.disk.note);
   if(mode==='edit during review')await next.edit('Changed again');
   return mode==='review'||mode==='edit during review';
  };
  assert.equal((await owner.syncNow()).blocked,1);assert.equal(shown,0);
  if(mode==='restore')await next.edit('Saved proof');
  const result=mode==='restore'?await owner.syncPending():await owner.syncNow(note.path);
  const written=mode==='restore'||mode==='review';
  assert.equal(shown,Number(mode!=='restore'));
  assert.equal(result.remaining,Number(!written));
  assert.equal(disk.writes,Number(written));
  assert.equal(disk.popup,written?'My thoughts\n'+(mode==='restore'?'Saved proof':'Other text'):h.disk.popup);
  if(!written)assert.equal(owner.data.pendingCommentInputs[note.path].queuedBody,h.disk.note);
 }
});
test('an identical pending note after restart syncs once and retains protection against independent popup changes',async()=>{
 for(const changed of [false,true]){
  const h=await matchedComment();
  await h.edit('Latest proof');
  const {owner,disk}=await restartComment(h);
  if(changed)disk.popup='Separate PDF edit';
  const result=await owner.syncPending();
  assert.equal(result.completed,Number(!changed));
  assert.equal((await owner.syncNow()).remaining,Number(changed));
  assert.equal(disk.writes,Number(!changed));
  assert.equal(disk.popup,changed?'Separate PDF edit':'My thoughts\nLatest proof');
 }
});
test('legacy queues use the cache saved before startup and stop if that copy is missing or different',async()=>{
 for(const state of ['verified','stale','missing']){
  const h=await matchedComment();
  await h.edit('Original writing');
  await h.fire('changed',h.note,h.disk.note,{frontmatter:h.m});
  delete h.owner.data.pendingCommentInputs[h.note.path].queuedBody;
  if(state==='missing')delete h.owner.data.annotationNoteBodies[h.note.path];
  const next=await restartComment(h,state==='stale'?h.disk.note.replace('Original writing','Earlier writing'):h.disk.note);
  const result=await next.owner.syncPending();
  assert.equal(result.remaining,Number(state!=='verified'));
  assert.equal(next.disk.writes,Number(state==='verified'));
  if(state==='stale')assert.equal(next.owner.data.pendingCommentInputs[h.note.path].queuedBody,h.disk.note);
 }
});
test('a rollback to the current PDF text still requires review before discarding saved work',async()=>{
 const h=await matchedComment(),original=h.disk.note;
 await h.edit('Still needed');
 const next=await restartComment(h,original);
 assert.equal((await next.owner.syncPending()).blocked,1);
 let shown=0;
 next.owner.confirmCommentReplacement=async(_,popup,proposed,queued)=>{
  shown++;assert.equal(popup,proposed);assert.equal(queued,h.disk.note);return true;
 };
 assert.equal((await next.owner.syncNow(next.note.path)).remaining,0);
 assert.equal(shown,1);assert.equal(next.disk.writes,0);
});
test('an offline retry can take a later edit once the saved revision is verified',async()=>{
 const h=await matchedComment();
 await h.edit('First');
 const next=await restartComment(h);
 next.files.delete(next.paper.path);
 assert.equal((await next.owner.syncPending()).blocked,1);
 await next.edit('Updated');
 const again=await restartComment(next);
 assert.equal((await again.owner.syncPending()).completed,1);
 assert.equal(again.disk.popup,'My thoughts\nUpdated');
 assert.equal(again.disk.writes,1);
});
test('a confirmed deletion releases a queued comment instead of scheduling its return',async()=>{
 const {owner,sync,files,note,disk,edit,fire}=await matchedComment();
 await edit('Pending writing');
 sync.suppressed.add(note.path);
 files.delete(note.path);await fire('delete',note);
 sync.suppressed.delete(note.path);
 assert(!owner.syncState(note.path).pending);assert(!owner.data.pendingCommentInputs[note.path]);
 assert(!owner.pendingFiles.has(note.path));assert.equal(disk.writes,0);
});
test('choosing Keep deleted ends the missing comment retry and retains the recovery copy',async()=>{
 const {owner,sync,files,note,m,disk,edit,fire}=await matchedComment();
 await edit('Waiting for the PDF');
 await fire('changed',note,disk.note,{frontmatter:m});
 files.delete(note.path);await fire('delete',note);
 const record=owner.data.annotationDeletionHistory.at(-1);
 assert.equal(record.status,'missing-note');assert(owner.syncState(note.path).pending);
 sync.inspect=async()=>({annotations:[]});
 await sync.keepDeleted(record);
 assert(record.keptDeletedAt);assert.equal(record.body,disk.note);assert.equal(disk.writes,0);
 assert(!owner.syncState(note.path).pending);assert(!owner.data.pendingCommentInputs[note.path]);
});
test('a same-path replacement cannot inherit a retry even after reindexing with a matching PDF marker',async()=>{
 for(const force of [false,true]){
  const {owner,plugin,files,note,m,disk,edit,add,fire}=await matchedComment();
  await edit('Queued text');
  await fire('changed',note,disk.note,{frontmatter:m});
  files.delete(note.path);await fire('delete',note);
  const replacement=add(note.path,m),other=disk.note.replace('Queued text','Replacement text');
  plugin.app.vault.read=async()=>other;
  await fire('create',replacement);
  await fire('changed',replacement,other,{frontmatter:m});
  const result=await owner.syncPending(force);
  assert.equal(result.blocked,1);assert.match(result.problems[0],/replaced/);
  assert.equal(disk.writes,0);assert.equal(disk.popup,'My thoughts\nBaseline');
  assert.equal((await owner.syncPending()).remaining,0);
 }
});
test('deleting a queued comment or its folder cannot transfer the pending write to a replacement',async()=>{
 for(const folder of [false,true]){
  const {owner,plugin,files,note,disk,edit,add,fire}=await queuedComment();
  await edit('Old comment');
  const path=note.path;
  files.delete(path);
  await fire('delete',folder?{path:path.slice(0,path.lastIndexOf('/'))}:note);
  add(path,note.m);
  plugin.app.vault.read=async()=>disk.note.replace('Old comment','Unrelated replacement');
  await owner.syncPending();
  assert.equal(disk.writes,0);assert.equal(disk.popup,'Independent PDF edit');
  assert.deepEqual(owner.syncState(path),{pending:false,problem:null});
  assert(!owner.data.pendingCommentInputs?.[path]);
 }
});
test('alpha queue fingerprints allow the original popup but protect an independent edit or clear',async()=>{
 for(const mode of ['original','external','clear','missing']){
  const {owner,note,disk,edit}=await matchedComment();
  const {pdf,review}=owner.commentInputs(disk.note);
  await edit('Next orbit');
  owner.data.pendingCommentInputs[note.path]=mode==='missing'?{}:{pdf,review};
  if(mode!=='original')disk.popup=mode==='clear'?'':'Newer PDF text';
  const before=disk.popup;
  const outcome=await owner.syncPending();
  assert.equal(outcome.blocked,mode==='original'?0:1,mode);
  assert.equal(disk.writes,Number(mode==='original'),mode);
  assert.equal(disk.popup,mode==='original'?'My thoughts\nNext orbit':before,mode);
  if(mode!=='original'){
   assert.equal((await owner.syncPending(true)).blocked,1,mode);
   assert.equal(disk.writes,0);
   owner.confirmCommentReplacement=async()=>true;
   assert.equal((await owner.syncPending(true,note.path)).completed,1);
   assert.equal(disk.popup,'My thoughts\nNext orbit');
  }
 }
});
test('a restored comment queue binds to its note and requires review if its previous text is unknown',async()=>{
 for(const replace of [false,true]){
  const {owner,files,note,plugin,disk}=await queuedComment(true,'md',true);
  if(replace){
   files.set(note.path,{...note});
   plugin.app.vault.read=async()=>disk.note.replace('Baseline','Replacement');
  }
  const result=await owner.syncPending();
  assert.equal(disk.writes,0);
  assert.equal(disk.popup,'Independent PDF edit');
  assert.equal(result.remaining,replace?0:1);
  if(!replace){
   assert.match(owner.syncState(note.path).problem,/review/i);
   let prompted=false;
   owner.confirmCommentReplacement=async()=>{prompted=true;return true;};
   assert.equal((await owner.syncPending(true,note.path)).completed,1);
   assert(prompted);
   assert.equal(disk.popup,'My thoughts\nBaseline');
  }
 }
});
test('a replacement without a delete event cannot receive a pending comment retry',async()=>{
 for(const when of ['queued','blocked']){
  const {owner,plugin,note,disk,files,edit}=await queuedComment();
  await edit('First writing');
  if(when==='blocked'){
   const version=owner.versionFor;
   owner.versionFor=()=>null;
   assert.equal((await owner.syncPending()).blocked,1);
   owner.versionFor=version;
  }
  files.set(note.path,{...note});
  let reads=0;
  plugin.app.vault.read=async()=>{reads++;return disk.note.replace('First writing','Other writing');};
  await owner.syncPending();await owner.syncPending();
  assert.equal(reads,0);assert.equal(disk.writes,0);assert.equal(disk.popup,'Independent PDF edit');
  assert.deepEqual(owner.syncState(note.path),{pending:false,problem:null});
 }
});
test('a PDF moved outside the library during final note verification is never read there',async()=>{
 const {owner,plugin,paper,disk,files,edit}=await matchedComment();
 await edit('Green orbit');
 const vault=plugin.app.vault,read=vault.read,binary=vault.readBinary,outside='Other/Orbit.pdf';
 let foreign=0;
 vault.readBinary=async file=>{if(file.path===outside)foreign++;return binary(file);};
 disk.duringCheckpoint=()=>{vault.read=async file=>{
  files.delete(paper.path);paper.path=outside;files.set(outside,paper);
  return read(file);
 };};
 assert.equal((await owner.syncPending()).blocked,1);
 assert.equal(foreign,0);assert.equal(disk.writes,0);assert.equal(disk.discarded,1);
});
test('a metadata read of the former name can finish after a rename without masking live read failures',async()=>{
 const {sync,plugin,note,files,m,root}=await matchedComment();
 const error=Object.assign(Error('Missing file'),{code:'ENOENT'});
 plugin.app.vault.read=async()=>{throw error;};
 await assert.rejects(sync.remember(note,m),error);
 const old=note.path;
 plugin.app.vault.read=async()=>{
  files.delete(old);note.path=root+'Annotations/Blue/Even.md';files.set(note.path,note);
  throw error;
 };
 await sync.remember(note,m);
 assert(!sync.links[old]);
});
test('a pin followed by a note or folder rename never overwrites an independent PDF comment',async()=>{
 for(const nested of [false,true])for(const folder of [false,true]){
  const {owner,root,note,m,disk,edit,move}=await queuedComment(nested);
  m.review_pinned=true;await edit();
  const from=note.path;
  await move(root+'Annotations/'+(folder?'Gold/Orbit.md':'Blue/Rings.md'),folder);
  assert.deepEqual(Object.keys(owner.data.pendingCommentSync),[note.path]);
  assert.equal((await owner.syncPending()).remaining,0);
  assert.equal(disk.writes,0);assert.equal(disk.popup,'Independent PDF edit');
  assert(!owner.data.pendingCommentInputs[from]);
 }
});
test('renaming a paused comment carries its error to the new path until a successful retry',async()=>{
 const {owner,root,note,disk,edit,move}=await matchedComment();
 await edit('Updated');
 const version=owner.versionFor,old=note.path;
 owner.versionFor=()=>null;
 assert.equal((await owner.syncPending()).blocked,1);
 await move(root+'Annotations/Blue/Rings.md');
 assert(!owner.syncState(old).problem);assert(owner.syncState(note.path).problem);
 owner.versionFor=version;
 assert.equal((await owner.syncPending()).remaining,0);
 assert.equal(disk.popup,'My thoughts\nUpdated');assert.equal(disk.writes,1);
 assert.equal(owner.syncProblems.size,0);
});
test('a note leaving the shared library during checkpoint creation cancels the PDF commit',async()=>{
 const {owner,note,disk,edit,move,add}=await matchedComment();
 const old=note.path;
 await edit('Revised orbit');
 disk.duringCheckpoint=()=>move('General/Orbit.md');
 const result=await owner.syncPending();
 assert.equal(disk.writes,0);assert.equal(disk.popup,'My thoughts\nBaseline');
 assert.equal(disk.discarded,1);assert.equal(result.completed,0);
 assert(!owner.syncState(note.path).pending);
 assert.deepEqual(owner.syncState(old),{pending:false,problem:null});
 add(old,note.m);
 assert.equal((await owner.syncPending()).blocked,0);
 assert.equal(disk.writes,0);
});
test('an edit or internal move during final PDF read keeps only the current revision queued',async()=>{
 for(const rename of [true,false]){
  const {owner,note,root,plugin,disk,edit,move}=await matchedComment();
  const vault=plugin.app.vault,read=vault.readBinary;
  await edit('First');
  disk.duringCheckpoint=()=>{
   disk.duringCheckpoint=null;
   vault.readBinary=async file=>{
    vault.readBinary=read;
    if(rename)await move(root+'Annotations/Blue/Rings.md');else await edit('Second');
    return read(file);
   };
  };
  const result=await owner.syncPending();
  assert.equal(result.completed,0);assert.equal(disk.writes,0);
  assert.equal(disk.discarded,1);assert.equal(owner.syncProblems.size,0);
  assert.deepEqual(Object.keys(owner.data.pendingCommentSync),[note.path]);
  assert.equal((await owner.syncPending()).completed,1);
  assert.equal(disk.writes,1);assert.equal(disk.popup,'My thoughts\n'+(rename?'First':'Second'));
 }
});
test('returning to the editor while a checkpoint is being made defers the automatic write',async()=>{
 const {owner,note,plugin,disk,edit}=await matchedComment();
 await edit('Before typing again');
 let editing=false;
 plugin.app.workspace.getLeavesOfType=kind=>kind==='markdown'&&editing?[{view:{file:note,getMode:()=>'source'}}]:[];
 disk.duringCheckpoint=()=>{editing=true;};
 const result=await owner.syncPending();
 assert.equal(result.deferred,1);assert.equal(result.blocked,0);
 assert.equal(disk.writes,0);assert.equal(disk.discarded,1);
 assert.deepEqual(owner.syncState(note.path),{pending:true,problem:null});
 await edit('Newer text');editing=false;disk.duringCheckpoint=null;
 assert.equal((await owner.syncPending()).completed,1);
 assert.equal(disk.popup,'My thoughts\nNewer text');assert.equal(disk.writes,1);
});
test('a note replaced or edited during a checkpoint cannot commit stale text',async()=>{
 for(const replace of [false,true]){
  const {owner,note,files,disk,edit}=await matchedComment();
  await edit('First edit');
  disk.duringCheckpoint=()=>{
   if(replace)files.set(note.path,{...note});else disk.note+='\nLater edit';
  };
  assert.equal((await owner.syncPending()).blocked,1);
  assert.equal(disk.writes,0);assert.equal(disk.discarded,1);
  if(replace){
   assert.deepEqual(owner.syncState(note.path),{pending:false,problem:null});
   assert.equal((await owner.syncPending()).remaining,0);assert.equal(disk.writes,0);
  }
 }
});
test('mixed-case Markdown events queue edits and track changed and deleted comments',async()=>{
 for(const extension of ['MD','mD']){
  const {owner,note,m,disk,edit,fire,sync,files}=await matchedComment(true,extension);
  await edit('Updated orbit');
  assert(owner.syncState(note.path).pending);
  await fire('changed',note,disk.note,{frontmatter:m});
  assert.equal(owner.data.annotationNoteBodies[note.path],disk.note);
  assert.equal((await owner.syncPending()).completed,1);
  assert.equal(disk.popup,'My thoughts\nUpdated orbit');
  let missing;
  sync.rememberMissingNote=async path=>{missing=path;};
  files.delete(note.path);await fire('delete',note);
  assert.equal(missing,note.path);
 }
});
test('a short write restores the previous PDF, while a competing edit survives',async()=>{
 for(const foreign of [false,true]){
  const {owner,paper,plugin}=fixture(true),v=plugin.app.vault;
  const before=Buffer.from('previous'),after=Buffer.from('new contents');
  let disk=before,calls=0;
  v.readBinary=async()=>disk;
  v.modifyBinary=async(f,b)=>{
   if(calls++===0){disk=Buffer.from(foreign?'other':'new');throw Error('interrupted');}
   disk=b;
  };
  await assert.rejects(owner.writePDF(paper,before,after,require('crypto').createHash('sha256').update(after).digest('hex'),()=>{}),foreign?/changed/:/restored/);
  assert.equal(String(disk),foreign?'other':'previous');
  assert.equal(calls,foreign?1:2);
 }
});
test('unknown or changing bytes during an interrupted save are never auto-restored',async()=>{
 for(const changing of [false,true]){
  const {owner,paper,plugin}=fixture(),vault=plugin.app.vault;
  const intended=Buffer.from('%PDF-1.4\nFictional orbit'),other=Buffer.from('Concurrent orbit edit');
  let reads=0,writes=0;
  vault.modifyBinary=async()=>{writes++;throw Error('Writer disconnected');};
  vault.readBinary=async()=>changing?(++reads===1?intended.subarray(0,9):other):Buffer.alloc(13);
  const expected=require('node:crypto').createHash('sha256').update(intended).digest('hex');
  await assert.rejects(owner.writePDF(paper,Buffer.from('Original orbit'),intended,expected,()=>{}),/recovery copies/);
  assert.equal(writes,1);
 }
});
test('a host rename onto a stale queued path cannot apply either pending edit automatically',async()=>{
 const {owner,note,disk,root,edit,move}=await queuedComment();
 const next=root+'Annotations/Blue/Other.md';
 await edit('Blue orbit');
 owner.data.pendingCommentSync[next]=99;
 owner.data.pendingCommentInputs[next]={pdf:'old',review:'old'};
 await move(next);
 assert.equal(note.path,next);
 await owner.syncPending();
 assert.equal(disk.writes,0);
 assert.deepEqual(owner.data.pendingCommentSync,{});
 assert.deepEqual(owner.data.pendingCommentInputs,{});
});
test('a direct move cannot replace cached recovery evidence for a former occupant',async()=>{
 for(const field of ['annotationLinks','pendingAnnotationDeletes','annotationNoteBodies','pdfStates','pdfRevisions','pdfContentVersions','annotationPaperFolders']){
  const {owner,plugin,paper}=fixture(),sync=owner.deletions,data=owner.data;
  sync.save=async()=>assert.fail('A conflict must not save a partial remap');
  plugin.update=async()=>assert.fail('A conflict must not rewrite a link');
  const name=field.startsWith('pdf')?'Papers':'Annotations';
  const from=name+'/Blue',to=name+'/Gold',suffix=field==='annotationPaperFolders'?'':name==='Papers'?'/Orbit.pdf':'/Orbit.md';
  data[field]={
   [from+suffix]:{note:from+suffix,pdf:paper.path,version:'first'},
   [to+suffix]:{note:to+suffix,pdf:paper.path,version:'second'}
  };
  data.annotationDeletionHistory=[{link:{pdf:paper.path,note:from+'/Orbit.md'}}];
  const before=structuredClone(data);
  await assert.rejects(sync.renamed({path:to},from),/recovery data/i);
  assert.deepEqual(data,before,field);
 }
});
test('the write guard checks recovery collisions before calling the host rename',async()=>{
 const {plugin,owner,add}=fixture();
 const from='Annotations/Blue.md',to='Annotations/Gold.md',file=add(from);
 owner.data.annotationNoteBodies={[from]:'Blue',[to]:'Gold'};
 plugin.app.fileManager={renameFile:()=>assert.fail('Rename reached the host')};
 await assert.rejects(require('../src/library-writes')(plugin).renameFile(file,to),/recovery data/i);
 assert.equal(file.path,from);
});
test('a vacant target with recovery data cannot acquire an unrelated note that has no saved state',async()=>{
 const {plugin,owner,add}=fixture();
 const from='Annotations/Incoming.md',to='Annotations/Removed.md',file=add(from);
 owner.data.annotationNoteBodies={[to]:'Prior occupant'};
 plugin.app.fileManager={renameFile:()=>assert.fail('Rename reached the host')};
 await assert.rejects(require('../src/library-writes')(plugin).renameFile(file,to),/recovery data/i);
 assert.deepEqual(owner.data.annotationNoteBodies,{[to]:'Prior occupant'});
});
test('two quick moves cannot redirect recovery records through a mutable file path outside the library',async()=>{
 const {sync,owner,root,note,paper,move}=await queuedComment(true);
 const original=note.path,intermediate=root+'Annotations/Blue/Inner.md';
 sync.links[original]={note:original,pdf:paper.path};
 owner.data.annotationNoteBodies[original]='Fictional passage';
 await Promise.all([move(intermediate),move('Elsewhere/Orbit.md')]);
 assert.equal(sync.links[intermediate]?.note,intermediate);
 assert.equal(owner.data.annotationNoteBodies[intermediate],'Fictional passage');
 assert(!sync.links[note.path]);assert(!owner.data.annotationNoteBodies[note.path]);
});
test('moving a PDF never syncs metadata over a popup or drops a real queued edit',async()=>{
 for(const pending of [false,true]){
  const h=await queuedComment(false),{owner,plugin,paper,files,note,disk,sync,m}=h;
  plugin.app.vault.read=async f=>f===note?disk.note:'---\n'+JSON.stringify(f.m)+'\n---\n';
  const before=paper.path,after='Papers/Rings.pdf';
  sync.links[note.path]={note:note.path,pdf:before,page:1,id:'5R',version:'edition'};
  if(pending){disk.popup='My thoughts\nBaseline';await h.edit('Real edit');}
  plugin.app.fileManager={processFrontMatter:async(f,change)=>{
   change(f.m);if(f===note)await h.edit(pending?'Real edit':'Baseline');
  }};
  files.delete(before);paper.path=after;files.set(after,paper);
  await sync.renamed(paper,before);
  assert.equal(m.source_pdf,after);
  files.delete(after);paper.path='Papers/Blue/Rings.pdf';files.set(paper.path,paper);
  await sync.renamed(paper,after);
  assert.equal(m.source_pdf,paper.path);
  assert.equal((await owner.syncPending()).remaining,0);
  assert.equal(disk.writes,Number(pending));
  assert.equal(disk.popup,pending?'My thoughts\nReal edit':'Independent PDF edit');
 }
});
test('a failed link refresh cannot split PDF recovery indexes across old and new names',async()=>{
 const {plugin,owner,paper,files,add}=fixture(),sync=owner.deletions;
 const before=paper.path,after='Papers/Rings.pdf',note=add('Annotations/Orbit.md').path;
 const link={note,pdf:before,page:1,id:'5R'};
 sync.links[note]={...link};sync.pending[note]={...link};sync.states[before]={version:'blue'};
 owner.data.annotationDeletionHistory=[{link:{...link}}];
 files.delete(before);paper.path=after;files.set(after,paper);
 files.get(note).m={type:'imported-annotation',source_pdf:before};
 plugin.app.workspace={getLeavesOfType:()=>[]};
 plugin.app.fileManager={processFrontMatter:async()=>{throw Error('editor locked');}};
 let saves=0;sync.save=async()=>{saves++;};
 await assert.rejects(sync.renamed(paper,before),/editor locked/);
 assert.equal(saves,1);
 assert.equal(sync.states[after].version,'blue');assert(!sync.states[before]);
 for(const record of [sync.links[note],sync.pending[note],owner.data.annotationDeletionHistory[0].link])
  assert.equal(record.pdf,after);
});
test('dedicated naming stages retain queued comments through completion and rollback',async()=>{
 for(const rollback of [false,true]){
  const {owner,plugin,note,disk,edit,move}=await matchedComment(false);
  const original=note.path;
  await edit('Queued orbit');
  plugin.naming={applying:true};
  await move('_Naming staging/fictional/0001.md');
  assert.deepEqual(Object.keys(owner.data.pendingCommentSync),[note.path]);
  assert.equal((await owner.syncPending()).completed,0);
  if(rollback)await move('_Naming staging/fictional/rollback/1.md');
  await move(rollback?original:'Annotations/Gold/Orbit.md');
  plugin.naming.applying=false;
  assert.deepEqual(Object.keys(owner.data.pendingCommentSync),[note.path]);
  assert.equal((await owner.syncPending()).remaining,0);
  assert.equal(disk.writes,1);assert.equal(disk.popup,'My thoughts\nQueued orbit');
 }
});
test('pending removal follows renamed folder, intermediate moves never edit notes',async()=>{
 const {owner,paper,plugin}=fixture(),sync=owner.deletions;
 sync.save=async()=>{};
 const note='Annotations/Old/N.md',link={note,pdf:paper.path,page:1};
 sync.pending[note]={...link};sync.links[note]={...link};
 await sync.renamed({path:'Annotations/New'},'Annotations/Old');
 assert.equal(sync.pending[note],undefined);
 assert.equal(sync.pending['Annotations/New/N.md'].note,'Annotations/New/N.md');
 plugin.naming={applying:true};
 plugin.update=()=>assert.fail('stage must not edit');
 await sync.renamed({path:'Papers/New.pdf',extension:'pdf'},paper.path);
 assert.equal(sync.pending['Annotations/New/N.md'].pdf,'Papers/New.pdf');
});
test('an interrupted Undo retains the original pending item and remains retryable',async()=>{
 const {owner,paper}=fixture(),sync=owner.deletions;
 const note='Annotations/Test.md',link={note,pdf:paper.path,page:1,version:'v',nm:'stable'};
 const record={key:'a',link,status:'deleted',body:'saved',snapshot:{}};
 owner.data.annotationDeletionHistory.push(record);
 sync.pending[note]=link;
 sync.idle=sync.save=async()=>{};
 sync.inspect=async()=>({annotations:[]});sync.versionForState=()=>link.version;
 owner.io={process:async()=>{throw Error('interrupted');}};
 await assert.rejects(sync.undo('a'),/interrupted/);
 assert.equal(record.status,'deleted');assert.equal(sync.pending[note],link);
});
test('checkpoint failure and a concurrent edit during preparation both stop PDF writes',async()=>{
 for(const conflict of [true,false]){
  const {plugin,owner,paper,native}=fixture(true),sync=owner.deletions;
  let disk=Buffer.from('original'),warnings=0;
  const currentHash=require('crypto').createHash('sha256').update(disk).digest('hex');
  sync.inspect=async()=>({annotations:[],currentHash});sync.versionForState=()=>1;
  plugin.app.vault.readBinary=async()=>disk;
  native.read=async(f,cb)=>cb({save:async()=>Buffer.from('intended'),getPages:()=>[]});
  owner.checkpoint=async()=>{
   if(!conflict)throw Error('no space');
   disk=Buffer.from('newer');
   return async()=>{};
  };
  owner.warnCheckpoint=()=>warnings++;
  await assert.rejects(owner.io.process(paper,()=>{},{preserveHighlights:true}),conflict?/changed during recovery/:/no space/);
  assert.equal(warnings,0);
  assert.equal(String(disk),conflict?'newer':'original');
 }
});
test('pending delete refuses changed, ambiguous, relocated and recycled highlights',()=>{
 const {owner}=fixture(),sync=owner.deletions;
 const mark={nm:'id',id:'3R',page:1,snapshot:{text:'original'}},record={snapshot:mark.snapshot};
 const target=(entries,link=mark)=>sync.deletionTarget({annotations:entries},link,record);
 assert.equal(target([mark]),mark);
 for(const marks of [[mark,mark],[{...mark,page:2}],[{...mark,snapshot:{text:'changed'}}]])
  assert.throws(()=>target(marks),/ambiguous/);
 assert.throws(()=>target([mark],{...mark,nm:null}),/ambiguous/);
 assert.equal(target([]),null);
});
test('retry rechecks the snapshot in the PDF queue and never deletes a replacement',async()=>{
 const {owner,paper}=fixture(),s=owner.deletions;
 const note='Annotations/Old.md',link={note,pdf:paper.path,nm:'x',page:1,id:'5R',version:'v',confirmedDeletionKey:'q'};
 const mark={...link,snapshot:{text:'old'}};
 s.pending[note]=link;
 owner.data.annotationDeletionHistory.push({key:'q',status:'deleted',reason:'confirmed-note',link,snapshot:mark.snapshot});
 s.inspect=async()=>({annotations:[mark]});s.versionForState=()=>link.version;
 owner.activeVersions.set(paper.path,link.version);
 owner.io={process:async(f,cb)=>cb({}, {annotations:[{...mark,snapshot:{text:'edited'}}]})};
 await assert.rejects(s.retry(paper.path),/ambiguous/);
 assert.equal(s.pending[note],link);
});
test('a restored note cancels a queued delete even after the PDF document was prepared',async()=>{
 for(const extension of ['pdf','PDF'])for(const restore of [false,true]){
  const {owner,paper,add}=fixture(false,extension),s=owner.deletions;
  const note='Annotations/Entry.md',link={note,pdf:paper.path,nm:'key',page:1,id:'2R',version:'edition',confirmedDeletionKey:'a'};
  const marker={...link,snapshot:{text:'unchanged'}};
  s.pending[note]=link;s.save=async()=>{};
  owner.data.annotationDeletionHistory.push({key:'a',status:'deleted',reason:'confirmed-note',link,snapshot:marker.snapshot});
  s.inspect=async()=>({annotations:[marker]});s.versionForState=()=>link.version;
  s.matchesSnapshot=()=>true;
  owner.activeVersions.set(paper.path,link.version);
  let saved=false;
  owner.find=()=>({id:link.id,ref:'target'});
  owner.io={process:async(f,cb,{beforeCommit})=>{
   cb({getPage:()=>({node:{removeAnnot:ref=>assert.equal(ref,'target')}})},await s.inspect());
   if(restore)add(note,{});
   beforeCommit();
   saved=true;
  }};
  if(restore)await assert.rejects(s.retry(paper.path),/paused/);
  await s.retry(paper.path);
  assert.equal(saved,!restore);
  assert.equal(s.pending[note],undefined);
 }
});
test('only successful readback, inspection and reconciliation discard the recovery copy',async()=>{
 for(const fail of [false,'reconcile','abort','corrupt']){
  const {owner,paper,plugin,native}=fixture(),s=owner.deletions;
  let disk=Buffer.from('before'),removed=0,warnings=0;
  s.inspect=async()=>({annotations:[],currentHash:require('crypto').createHash('sha256').update(disk).digest('hex')});
  s.versionForState=()=>1;
  s.accept=async()=>{assert.equal(removed,0);if(fail)throw Error('reconcile failed');};
  owner.checkpoint=async(name,bytes)=>{
   assert.equal(name,paper.path);assert.equal(bytes.toString(),'before');
   return async()=>{removed++;};
  };
  owner.warnCheckpoint=()=>warnings++;
  native.read=async(f,cb)=>cb({getPages:()=>[],save:async()=>Buffer.from('after')});
  plugin.app.vault.readBinary=async()=>disk;
  let writes=0;
  plugin.app.vault.modifyBinary=async(f,b)=>{writes++;disk=fail==='corrupt'?Buffer.alloc(b.length):b;};
  const beforeCommit=async()=>{if(fail==='abort')throw Error('abort');};
  const job=owner.io.process(paper,()=>{},{preserveHighlights:true,beforeCommit});
  if(fail)await assert.rejects(job,{abort:/abort/,corrupt:/damaged/,reconcile:/reconcile failed/}[fail]);else await job;
  assert.equal(writes,Number(fail!=='abort'));
  assert.equal(removed,Number(!fail||fail==='abort'));assert.equal(warnings,1-removed);
 }
});
function commentFixture(extension){
 const h=fixture(false,extension),{owner,plugin,paper,add}=h,s=owner.deletions;
 const m={type:'research-annotation',source_pdf:paper.path,source_sha256:'v1',annotation_id:'5R',pdf_annotation_nm:'stable',source_page:1};
 const file=add('Annotations/Graph.md',m),body='---\r\n'+JSON.stringify(m)+'\r\n---\r\nComment';
 const link=s.linkFor(file,m),mark={...link,subtype:'/Highlight',snapshot:{text:'original'}};
 const state=s.states[paper.path]={annotations:[mark],version:'v1'};
 owner.data.annotationNoteBodies={};
 owner.activeVersions.set(paper.path,'v1');
 plugin.app.vault.read=async()=>body;
 s.save=s.flushNote=s.idle=async()=>{};
 s.inspect=async()=>state;s.versionForState=()=>state.version;
 return {...h,s,file,link,body,mark,state};
}
test('comment removal preserves the original failure if popup rollback also fails',async()=>{
 const {owner,s,state,plugin,file,body}=commentFixture();
 owner.contents=()=> 'popup';
 let calls=0;
 owner.find=()=>({dict:{}});
 owner.install=()=>({
  read:async(_,cb)=>cb({getPage:()=>({})}),getContentsFromAnnotation:()=> 'popup',
  setContentsToAnnotation:()=>{},
  process:async(_,cb,options)=>{
   if(calls++)throw Error('rollback failed');
   await cb({getPage:()=>({})},state);
   await options.beforeCommit();
   plugin.app.vault.read=async()=>body+' edit';
  }
 });
 await assert.rejects(s.removeComment(file),e=>/comment changed/.test(e.message)&&e.rollbackError.message==='rollback failed');
 assert.equal(calls,2);
});
test('invalid deletion cannot stage a phantom record and new attempts use fresh snapshots',async()=>{
 const {s,owner,link,mark,file,body}=commentFixture(),history=owner.data.annotationDeletionHistory;
 const snapshot=mark.snapshot;
 delete mark.snapshot;
 await assert.rejects(s.deleteNote(file),/snapshot/);
 assert.equal(history.length,0);
 mark.snapshot=snapshot;
 for(const status of ['prepared','deleted']){
  const first=await s.stageDeletion(link,body,null,'confirmed-note');first.status=status;
  mark.snapshot={text:status};
  const next=await s.stageDeletion(link,body,null,'confirmed-note');
  assert.notEqual(first.key,next.key);assert.equal(next.snapshot,mark.snapshot);
 }
});
test('a changed first mark does not block a second confirmed deletion',async()=>{
 const {s,owner,paper,mark,state,link}=commentFixture();
 const second={...link,nm:'second',id:'6R',note:'Annotations/Other.md',snapshot:{text:'second'}};
 state.annotations.push(second);
 for(const entry of [mark,second]){
  const record=await s.stageDeletion(entry,'saved',entry,'confirmed-note');
  s.pending[entry.note]={...entry,confirmedDeletionKey:record.key};
 }
 mark.snapshot={text:'changed'};
 let removed;
 owner.find=()=>({id:second.id,ref:second.id});s.matchesSnapshot=()=>true;
 owner.io={process:async(_,cb)=>cb({getPage:()=>({node:{removeAnnot:id=>{removed=id;}}})},state)};
 // The first comment must be absent for its pending delete to remain active.
 const vault=owner.app.vault,lookup=vault.getAbstractFileByPath;
 vault.getAbstractFileByPath=p=>p===link.note?null:lookup(p);
 await assert.rejects(s.retry(paper.path),/ambiguous/);
 assert.equal(removed,second.id);assert(s.pending[link.note]);assert(!s.pending[second.note]);
});
test('failed final Undo save reverts all returned statuses without rearming deletion',async()=>{
 const {s,owner,plugin,link,mark,body}=commentFixture();
 const record={key:'a',link,status:'deleted',body,snapshot:mark.snapshot};
 const missing={...record,key:'b',status:'missing-note'};
 owner.data.annotationDeletionHistory.push(record,missing);
 s.pending[link.note]={...link,confirmedDeletionKey:'a'};
 plugin.update=async()=>{};
 s.save=async()=>{assert.equal(missing.status,'restored');throw Error('save failed');};
 await assert.rejects(s.undo('a'),/save failed/);
 assert.equal(record.status,'deleted');assert.equal(missing.status,'missing-note');
 assert.equal(missing.restoredAt,undefined);assert(!s.pending[link.note]);
});
test('backfill reads the saved edition and refuses a newer queued PDF',async()=>{
 const {owner,plugin,file,paper}=commentFixture();
 const m={...file.m,annotation_id:null,pdf_annotation_nm:null};
 plugin.app.vault.read=async()=>'---\n'+JSON.stringify(m)+'\n---\n';
 owner.activeVersions.set(paper.path,'v2');
 owner.install=()=>({process:async(_,cb)=>cb({}, {annotations:[]})});
 await assert.rejects(owner.backfill(file),/different version/);
});
test('a stale cached highlight stops deletion before staging or trashing the note',async()=>{
 const {s,owner,mark,file}=commentFixture();
 s.inspect=async()=>({version:'v1',annotations:[{...mark,snapshot:{text:'changed'}}]});
 await assert.rejects(s.deleteNote(file),/ambiguous/);
 assert.deepEqual(owner.data.annotationDeletionHistory,[]);
 assert.deepEqual(s.pending,{});
});
test('PDF clicks with no indexed edition leave legacy notes alone',()=>{
 const {paper,plugin}=fixture(),flow=new Flow(plugin);
 const originalElement=global.Element,originalWindow=global.window;
 try{
  global.Element=class{closest(s){return s.startsWith('.page')?{dataset:{pageNumber:'1'}}:null;}};
  global.window={getSelection:()=>null};
  plugin.app.workspace={getLeavesOfType:()=>[{view:{file:paper,containerEl:{contains:()=>true}}}]};
  flow.annotations=()=>assert.fail('no edition is available');
  flow.onPdfClick({button:0,target:new Element()});
 }finally{
  if(originalElement===undefined)delete global.Element;else global.Element=originalElement;
  if(originalWindow===undefined)delete global.window;else global.window=originalWindow;
 }
});

test('stamping a PDF name preserves a direct, indirect or absent author even on encoding failure',()=>{
 const {owner,native}=fixture();
 class Hex{static fromText(text){if(text==='bad')throw Error('encode');return text;}}
 native.setAuthorToAnnotation=dict=>dict.set('T',new Hex());
 for(const original of [undefined,{ref:17},new Hex()]){
  const dict=new Map();dict.context={obj:key=>key};
  if(original)dict.set('T',original);
  owner.setString(dict,'NM','Orbit');
  assert.equal(dict.get('NM'),'Orbit');
  assert.throws(()=>owner.setString(dict,'NM','bad'),/encode/);
  assert.equal(dict.has('T'),original!==undefined);
  assert.equal(dict.get('T'),original);
 }
});
test('import follows a stable name across renumbering and imports a recycled ID only once',async()=>{
 const {paper,plugin,owner,add}=fixture(),flow=plugin.annotationWorkflow=new Flow(plugin);
 const bytes=Buffer.from('fictional orbit'),rect=[0,0,4,4],oldWindow=global.window;
 const marks=[['9R','A'],['5R','B'],['7R',null]].map(([id,nm])=>({page:1,id,nm,rect,subtype:'/Highlight'}));
 const state={version:'v',currentHash:require('crypto').createHash('sha256').update(bytes).digest('hex'),annotations:marks};
 const base={type:'imported-annotation',source_pdf:paper.path,source_sha256:'v',source_page:1,annotation_rect:rect};
 add('Annotations/Orbit.md',{...base,annotation_id:'5R',annotation_external_id:'A'});
 add('Annotations/Leaf.md',{...base,annotation_id:'7R'});
 owner.deletions.reconcile=async()=>{owner.data.pdfStates[paper.path]=state;};
 plugin.app.vault.readBinary=async()=>bytes;
 const page={getAnnotations:()=>[...marks,marks[1]].map(m=>({...m,subtype:'Highlight'})),getTextContent:()=>({items:[]}),cleanup(){}};
 const created=[];
 flow.importAnnotation=async(file,s,mark)=>{created.push(mark.nm);add('Annotations/New.md',{...base,annotation_id:mark.id,pdf_annotation_nm:mark.nm});};
 try{
  global.window={pdfjsLib:{getDocument:()=>({promise:{numPages:1,getPage:()=>page,destroy(){}}})}};
  const run=()=>Core.prototype.importAnnotations.call(plugin,paper,{quiet:true});
  assert.deepEqual(await run(),{imported:1,skipped:3});
  assert.deepEqual(await run(),{imported:0,skipped:4});
  assert.deepEqual(created,['B']);
  marks[2].rect=[1,1,4,4];
  assert(!flow.importIndex(paper,state).seen.has(marks[2]));
  marks[2].nm='A';
  await assert.rejects(run(),/uniquely/);
  state.currentHash='changed';
  await assert.rejects(run(),/PDF changed/);
 }finally{if(oldWindow===undefined)delete global.window;else global.window=oldWindow;}
});

function standaloneFixture(){
 const {owner,paper,files}=fixture(true),sync=owner.deletions;
 const marker={id:'7R',nm:'orbit',page:2,subtype:'/Highlight',snapshot:{root:{kind:'ref',id:'7'},objects:{7:{kind:'dict',entries:[]}}}};
 const before={annotations:[marker],currentHash:'old',contentHash:'pages'};
 const after={annotations:[],currentHash:'new',contentHash:'pages'};
 const accept=(confirmed=true)=>sync.accept(paper,after,'edition',confirmed?{before,marker}:null);
 const restored=[],notices=[];
 sync.save=async()=>{};
 sync.announceUndo=r=>notices.push(r);
 owner.activeVersions.set(paper.path,'edition');
 const ctx={obj:key=>typeof key==='string'?key:new Map(),nextRef:()=>({objectNumber:9}),
  assign(ref,dict){this.dict=dict;},lookup(){return this.dict;}};
 owner.io={setContentsToAnnotation:d=>d.set('Contents',''),process:async(file,write,opts)=>{
  assert.equal(file,paper);assert.equal(opts.preserveHighlights,true);
  await write({getPage:index=>{assert.equal(index,1);return {node:{context:ctx,addAnnot:r=>restored.push(r)}};}},after);
 }};
 return {sync,paper,files,marker,accept,after,restored,notices};
}
test('confirmed standalone highlight Undo restores once without creating a note',async()=>{
 const {sync,accept,files,notices,restored}=standaloneFixture(),count=files.size;
 await accept();
 assert.equal(notices.length,1);
 assert.equal(sync.latestDeletion(),notices[0]);
 await sync.undo(notices[0].key);
 assert.equal(restored.length,1);assert.equal(files.size,count);
 assert.equal(sync.latestDeletion(),undefined);
 await assert.rejects(sync.undo(notices[0].key),/no annotation deletion/);
});
test('standalone Undo refuses changed bytes or moved files and cannot overwrite a later deletion',async()=>{
 const {sync,paper,after,accept,restored}=standaloneFixture();
 await accept();const old=sync.latestDeletion().key;
 await accept();await assert.rejects(sync.undo(old),/no annotation deletion/);
 after.currentHash='other';await assert.rejects(sync.undo(),/PDF changed/);
 paper.path='Teaching/Outside.pdf';await assert.rejects(sync.undo(),/outside/);
 assert.equal(restored.length,0);
});
test('sync disappearance, surviving marks and non-highlights never offer standalone Undo',async()=>{
 const {accept,after,marker,notices}=standaloneFixture();
 await accept(false);after.annotations=[marker];await accept();
 after.annotations=[];marker.subtype='/Text';await accept();
 assert.deepEqual(notices,[]);
});

test('a paused linked deletion supersedes standalone Undo even on another paper',async t=>{
 const {s,file,plugin,owner,files,paper}=commentFixture('PDF');
 const other={path:'Papers/Amber.pdf',extension:'pdf'};
 files.set(other.path,other);
 const marker={page:1,id:'1R',nm:'amber',subtype:'/Highlight',snapshot:{}};
 s.announceUndo=()=>{};
 await s.accept(other,{annotations:[],contentHash:'pages',currentHash:'new'},'edition',
  {before:{annotations:[marker]},marker});
 const oldKey=s.latestDeletion().key;
 plugin.app.vault.trash=async f=>files.delete(f.path);
 const original=Module._load;
 Module._load=function(id,...args){return id==='obsidian'?{parseYaml:JSON.parse}:original.call(this,id,...args);};
 t.after(()=>{Module._load=original;});
 s.retry=async path=>{assert.equal(path,paper.path);throw Error('paused write');};
 await assert.rejects(s.deleteNote(file),/Undo is available.*paused write/);
 const record=s.latestDeletion();
 assert.equal(record.link.note,file.path);
 assert.equal(record.status,'deleted');
 await assert.rejects(s.undo(oldKey),/no annotation deletion/);
 // Simulate a concurrent return of the exact trashed note.
 files.set(file.path,file);
 plugin.update=owner.syncNote=async()=>{};
 await s.undo();
 assert.equal(record.status,'restored');
 assert.equal(s.pending[file.path],undefined);
});
test('standalone expiration cannot silently undo a different linked deletion',async()=>{
 for(const cause of ['file','folder','bytes','replacement']){
  const {sync,accept,after,files,paper}=standaloneFixture();
  const old={key:'older',body:'saved',status:'deleted',snapshot:{},
   link:{note:'Work/Library/Annotations/Old.md',pdf:paper.path}};
  sync.owner.data.annotationDeletionHistory.push(old);
  assert.equal(sync.latestDeletion(),old);
  await accept();const key=sync.latestDeletion().key;
  const path=paper.path;
  if(cause==='bytes')await sync.accept(paper,{...after,currentHash:'changed'},'edition');
  else if(cause==='replacement')files.set(path,{...paper});
  else{
   const folder=path.slice(0,path.lastIndexOf('/'));
   files.delete(path);paper.path=folder+'/rings/Orbits.pdf';files.set(paper.path,paper);
   files.get('Work/Library/References/Orbits.md').m.source_pdf=paper.path;
   if(cause==='folder')await sync.renamed({path:folder+'/rings'},folder);
   else await sync.renamed(paper,path);
  }
  assert.equal(sync.latestDeletion(),undefined);
  assert.equal(sync.standalone,null);
  await assert.rejects(sync.undo(key),/no annotation deletion/);
  assert.equal(old.status,'deleted');
  const next={...old,key:'next'};
  sync.owner.data.annotationDeletionHistory.push(next);
  await sync.finishDeletion(next);
  assert.equal(sync.latestDeletion(),next);
 }
});
test('mixed-case PDF extension allows restoring a saved selection',async()=>{
 const {owner,plugin,file,paper,s,state,mark}=commentFixture('PdF');
 const m={...file.m,pdf_annotation_nm:'research-orbit',source_quad_rects:[[10,10,50,20]],
  capture_source_link:paper.path+'#page=1&selection=1,2,3,4'};
 mark.nm=m.pdf_annotation_nm;
 plugin.app.vault.read=async()=>'---\n'+JSON.stringify(m)+'\n---\nComment';
 plugin.update=owner.emitSyncState=s.remember=async()=>{};
 assert.equal(await owner.restoreLinkedHighlight(file),mark);
});

test('first-page preview reads an uppercase library PDF but skips an outside PDF',async()=>{
 const {plugin,paper,other}=fixture(true,'PDF'),reads=[];
 paper.stat=other.stat={size:128};
 let task;
 plugin.run=fn=>{task=fn();};
 plugin.app.vault.readBinary=async file=>{reads.push(file);return new ArrayBuffer(0);};
 const host={createDiv(){return this;},childElementCount:1,isConnected:false,setText(text){this.text=text;}};
 for(const file of [paper,other]){
  new Previews(plugin).render(host,{type:'paper',m:{source_pdf:file.path}});
  await task;
  assert.deepEqual(reads,[paper]);
 }
 assert.match(host.text,/unavailable/);
});
