const test=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module');
const {inFolder}=require('../src/library-scope'),discover=require('../src/library-discovery');
const load=Module._load;
Module._load=function(id,...args){return id==='obsidian'?new Proxy({},{get:()=>class{}}):load.call(this,id,...args);};
const Owner=require('../src/pdf-annotations'),Flow=require('../src/annotations'),Sync=require('../src/deletion-sync');
Module._load=load;

function fixture(nested=false){
 const root=nested?'Work/Library/':'',files=new Map(),calls=[],dispose=[];
 const add=(path,m)=>{const file={path,m,extension:path.split('.').pop()};files.set(path,file);return file;};
 const paper=add(root+'Papers/Orbits.pdf'),other=add('Teaching/Papers/Orbits.pdf');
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
  read(){assert.fail('Unexpected native document read');},findAnnotationRef(){}
 };
 const original={...native};
 const plus={settings:Object.freeze({warnEveryAnnotationDelete:false}),lib:{highlight:{writeFile:{getPdfIo:()=>native}}}};
 const plugin={app:{vault,plugins:{plugins:{'pdf-plus':plus}}},fields:f=>f.m,
  register:f=>dispose.push(f),run:f=>f(),libraryScope:nested?inFolder('Work/Library'):undefined};
 const owner=plugin.pdfAnnotations=new Owner(plugin);
 owner.data={pdfStates:{},annotationDeletionHistory:[],pendingAnnotationDeletes:{},annotationLinks:{},pdfContentVersions:{},pdfRevisions:{}};
 owner.deletions=new Sync(owner);
 const io=owner.install();
 return {plugin,owner,io,root,paper,other,native,original,reference,files,add,calls,plus,dispose};
}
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
 await native.deleteAnnotation(paper,4,'8R');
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
test('only a confirmed native deletion carries deletion intent through the library queue',async()=>{
 for(const warned of [true,false]){
  const {plugin,owner,native,paper,plus}=fixture(),sync=owner.deletions;
  plus.settings={warnEveryAnnotationDelete:warned};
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
  assert.equal(prompts,warned?0:1);
  assert.deepEqual(removed,[marker]);
  assert.deepEqual(writes,[paper,paper]);
  assert.deepEqual(accepted,[undefined,marker]);
 }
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
