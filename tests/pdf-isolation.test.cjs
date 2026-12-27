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

test('Windows comment sections produce the same popup as LF, including math',()=>{
 const {owner}=fixture(),raw='## My thoughts\nUse $x$.\n## Questions to check\nWhy?\n## Possible changes / proof ideas\nCheck equality.';
 const expected='My thoughts\nUse $x$.\n\nQuestions to check\nWhy?\n\nPossible changes / proof ideas\nCheck equality.';
 for(const text of [raw,raw.replaceAll('\n','\r\n')])assert.equal(owner.contents(text,{}),expected);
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
