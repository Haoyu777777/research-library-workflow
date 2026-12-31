const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const notices=[],mod={exports:{}};vm.runInNewContext(fs.readFileSync(require.resolve('../src/pdf-annotations'),'utf8'),{module:mod,require:id=>id==='./front-matter'?require('../src/front-matter'):id==='./setup-policy'?require('../src/setup-policy'):id==='./library-writes'?require('../src/library-writes'):id==='./library-discovery'?require('../src/library-discovery'):id==='obsidian'?{parseYaml:JSON.parse,Notice:class{constructor(text){notices.push(text);}}}:{},crypto,setTimeout,clearTimeout});
function harness(){const file={path:'Annotations/n.md'},view={file,getMode:()=>view.mode,mode:'source'},app={workspace:{getLeavesOfType:()=>[{view}]},vault:{getAbstractFileByPath:p=>p===file.path?file:null}},o=new mod.exports({app}),calls=[];o.data={pendingCommentSync:{[file.path]:1}};o.deletions={ready:Promise.resolve(),save:async()=>calls.push('save'),flushNote:async()=>calls.push('flush')};o.syncNote=async()=>calls.push('write');return {o,file,view,calls};}
test('Open editing session defers PDF writes, even when it is not the active pane',async()=>{const {o,calls,file}=harness();await o.syncPending();assert.deepEqual(calls,[]);assert.equal(o.data.pendingCommentSync[file.path],1);});
test('Ending editing syncs once and clears durable pending state',async()=>{const {o,calls,view}=harness();view.mode='preview';await Promise.all([o.syncPending(),o.syncPending()]);assert.deepEqual(calls,['write','save']);assert.deepEqual(Object.keys(o.data.pendingCommentSync),[]);});
test('Explicit sync flushes the current editor without closing it',async()=>{const {o,calls,view}=harness();await o.syncPending(true);assert.deepEqual(calls,['flush','write','save']);assert.equal(view.mode,'source');});
test('An edit arriving during PDF write remains queued',async()=>{const {o,file}=harness();o.syncNote=async()=>{o.data.pendingCommentSync[file.path]=2;};await o.syncPending(true);assert.equal(o.data.pendingCommentSync[file.path],2);});
test('Failed PDF sync retains queued work and reports a blocked outcome',async()=>{const {o,file}=harness();o.syncNote=async()=>{throw Error('version mismatch');};const result=await o.syncPending(true);assert.equal(result.blocked,1);assert.equal(result.remaining,1);assert.equal(o.data.pendingCommentSync[file.path],1);});
test('Missing note stays queued across retries and restart, then syncs exactly once',async()=>{
 const {o,file,calls}=harness(),path=file.path;
 o.data.pendingCommentInputs={[path]:{popup:'baseline'}};
 o.app.vault.getAbstractFileByPath=()=>null;
 for(const force of [false,true]){
  const r=await o.syncPending(force);
  assert.equal(r.completed,0);assert.equal(r.deferred,1);assert.equal(r.remaining,1);
  assert.equal(o.data.pendingCommentInputs[path].popup,'baseline');
 }
 assert.deepEqual(calls,[]);
 const next=harness();next.o.app.vault.read=async()=>'';next.view.mode='preview';next.o.data=JSON.parse(JSON.stringify(o.data));
 assert.equal((await next.o.syncPending()).completed,1);
 assert.equal((await next.o.syncPending()).remaining,0);
 assert.deepEqual(next.calls,['write','save']);
});
test('An unavailable note during a sync attempt retains its file binding and revision',async()=>{
 const {o,file,view}=harness();view.mode='preview';
 o.syncNote=async()=>{o.app.vault.getAbstractFileByPath=()=>null;throw Error('Unavailable');};
 const r=await o.syncPending();
 assert.equal(r.deferred,1);assert.equal(r.remaining,1);assert.equal(r.completed,0);
 assert.equal(o.pendingFiles.get(file.path),file);assert.equal(o.data.pendingCommentSync[file.path],1);
});
function realSync(){
  const h=harness(),{o,file}=h,pdf={path:'Papers/p.pdf'};
  const m={type:'research-annotation',annotation_id:'5R',annotation_rect:[1,2,3,4],source_pdf:pdf.path,source_page:1,source_sha256:'v1'};
  o.noteRevision=1;o.syncNote=mod.exports.prototype.syncNote;o.plugin.fields=()=>({});
  o.app.vault.read=async()=>`---\n${JSON.stringify(m)}\n---\n\n## My thoughts\nNew comment\n`;
  o.app.vault.getAbstractFileByPath=p=>p===file.path?file:p===pdf.path?pdf:null;
  o.versionFor=async()=>m.source_sha256;o.contents=()=> 'New comment';
  const mark={objectNumber:5,rect:[1,2,3,4],type:'/Highlight',text:'Old comment'},pages=[[mark],[]];
  const context={obj:x=>x,lookup:ref=>({ref,get:key=>({
    Subtype:ref.type,NM:ref.name&&{decodeText:()=>ref.name},
    Rect:{asArray:()=>ref.rect.map(n=>({asNumber:()=>n}))},
  })[key]})};
  const doc={getPageCount:()=>pages.length,getPage:i=>({node:{context,Annots:()=>({asArray:()=>pages[i]})}})};
  const io={read:async(_pdf,cb)=>cb(doc),getContentsFromAnnotation:d=>d.ref.text,
    process:async(_pdf,cb)=>{o.activeVersions.set(pdf.path,'v1');return cb(doc);},
    setContentsToAnnotation:(d,value)=>{d.ref.text=value;h.calls.push('pdf write');}};
  o.install=()=>io;
  return {...h,pdf,m,doc,io,mark,pages};
}
test('Unavailable PDF retains work, cannot announce success, and syncs after it returns',async()=>{const h=realSync(),lookup=h.o.app.vault.getAbstractFileByPath;h.o.app.vault.getAbstractFileByPath=p=>p===h.pdf.path?null:lookup(p);let result=await h.o.syncNow(h.file.path);assert.equal(result.blocked,1);assert(h.o.data.pendingCommentSync[h.file.path]);assert.match(notices.at(-1),/pending/);h.o.app.vault.getAbstractFileByPath=lookup;result=await h.o.syncNow(h.file.path);assert.equal(result.blocked,0);assert.equal(result.remaining,0);assert(h.calls.includes('pdf write'));assert.equal(notices.at(-1),'PDF comments synced.');});
test('Unavailable PDF marker retains the queued comment',async()=>{const {o,file,calls,pages}=realSync();pages[0]=[];const result=await o.syncPending(true);assert.equal(result.blocked,1);assert(o.data.pendingCommentSync[file.path]);assert(!calls.includes('pdf write'));});
for(const timing of ['initial','queued'])for(const [reason,change] of [
  ['reused object',h=>h.mark.rect[0]+=2],
  ['new name on unnamed mark',h=>h.mark.name='other'],
  ['duplicate name across pages',h=>h.pages[1].push({...h.mark,objectNumber:7})],
  ['duplicate object',h=>h.pages[0].push(h.mark)],
  ['popup',h=>h.mark.type='/Popup'],
]){
  test(timing+' lookup blocks '+reason+' and retains pending work',async()=>{
    const h=realSync();
    if(reason.startsWith('duplicate name'))h.mark.name=h.m.annotation_external_id='stable';
    if(timing==='initial'){change(h);h.mark.text='New comment';}
    else {const process=h.io.process;h.io.process=(pdf,cb)=>{change(h);return process(pdf,cb);};}
    const result=await h.o.syncPending(true);
    assert.equal(result.blocked,1);assert.equal(result.remaining,1);
    assert.equal(h.o.data.pendingCommentSync[h.file.path],1);assert(!h.calls.includes('pdf write'));
  });
}
test('Imported name follows renumbering while leaving the reused object unchanged',async()=>{
  const h=realSync();h.m.type='imported-annotation';h.m.annotation_external_id='external';
  const target={...h.mark,name:'external',objectNumber:10};h.pages[0].push(target);
  assert.equal((await h.o.syncPending(true)).remaining,0);
  assert.equal(target.text,'New comment');assert.equal(h.mark.text,'Old comment');
});
test('Version replacement between initial read and queued write is refused',async()=>{const h=realSync(),io=h.o.install();io.process=async(_pdf,cb)=>{h.o.activeVersions.set(h.pdf.path,'v2');return cb(h.doc);};h.o.install=()=>io;const result=await h.o.syncPending(true);assert.equal(result.blocked,1);assert(h.o.data.pendingCommentSync[h.file.path]);assert(!h.calls.includes('pdf write'));});
test('Relevant note completion does not claim other notes were synchronized',async()=>{const {o,file}=harness();o.data.pendingCommentSync['Annotations/other.md']=2;const result=await o.syncPending(true,file.path);assert.equal(result.remaining,0);assert(o.data.pendingCommentSync['Annotations/other.md']);});
test('Immediate manual sync flushes a new editor buffer before any autosave queued it',async()=>{const h=realSync();h.o.data.pendingCommentSync={};let flushed=false;h.o.deletions.flushNote=async()=>{flushed=true;};const result=await h.o.syncNow();assert(flushed);assert(h.calls.includes('pdf write'));assert.equal(result.remaining,0);});
test('A successful retry with a newer edit becomes pending rather than retaining an old pause',async()=>{const {o,file}=harness();o.syncProblems=new Map([[file.path,'Unavailable']]);o.syncNote=async()=>{o.data.pendingCommentSync[file.path]=2;};await o.syncPending(true);assert(!o.syncProblems.has(file.path));assert.equal(o.data.pendingCommentSync[file.path],2);});
test('Legacy mark at the same position still needs to match its saved snapshot',async()=>{
  const h=realSync();
  h.o.data.pdfStates={[h.pdf.path]:{version:'v1',annotations:[{page:1,id:'5R',snapshot:{}}]}};
  h.o.deletions.matchesSnapshot=()=>false;
  const result=await h.o.syncPending(true);
  assert.match(result.problems[0],/original PDF mark has changed/);
  assert.equal(result.remaining,1);
  assert(!h.calls.includes('pdf write'));
  h.o.deletions.matchesSnapshot=()=>true;
  assert.equal((await h.o.syncPending(true)).remaining,0);
  assert.equal(h.mark.text,'New comment');
});
test('Concurrent PDF popup edits survive a pending sync',async()=>{
  const h=realSync(),process=h.io.process;
  h.io.process=(pdf,callback)=>{h.mark.text='An external change';return process(pdf,callback);};
  assert.equal((await h.o.syncPending(true)).blocked,1);
  assert.equal(h.mark.text,'An external change');
  assert.equal(h.o.data.pendingCommentSync[h.file.path],1);
});

test('Moving a file while queued never leaks a queue or runs the previous write',async()=>{
  const {o,file}=harness();
  const original=file.path;
  let wrote=false;
  const job=o.enqueue(file,async()=>{wrote=true;});
  file.path='Elsewhere.pdf';
  await assert.rejects(job,/moved|changed/);
  assert(!o.queues.has(original));
  assert.equal(wrote,false);
});
test('Unloading Research Library cancels queued PDF operations',async()=>{
  const {o,file}=harness();
  const job=o.enqueue(file,async()=>true);
  o.stopped=true;
  await assert.rejects(job,/reopen|reload/i);
  assert.equal(o.queues.size,0);
});
test('A reload or a rename during the final binary read cancels the write and clears the old version',async()=>{
  for(const change of ['disable','rename','reload','success']){
    const {o}=harness(),file={path:'Papers/paper.pdf'},bytes=new Uint8Array([1,2,3]);
    const currentHash=Buffer.from(await crypto.subtle.digest('SHA-256',bytes)).toString('hex');
    const io={process(){},read:async(_,callback)=>callback({save:async()=>bytes})};
    const noop=()=>{};
    Object.assign(io,{deleteAnnotation:noop,findAnnotationRef:noop,addAnnotation:noop,getContentsFromAnnotation:noop,setContentsToAnnotation:noop,setAuthorToAnnotation:noop});
    const plus={settings:{warnEveryAnnotationDelete:true},saveSettings:noop,lib:{isEditable:()=>true,highlight:{writeFile:{getPdfIo:()=>io},geometry:{rectsToQuadPoints:noop,mergeRectangles:noop}},copyLink:{getPageAndTextRangeFromSelection:noop}}};
    o.plugin.register=()=>{};
    o.app.plugins={plugins:{'pdf-plus':plus}};
    let writes=0;
    o.app.vault={
      getAbstractFileByPath:()=>file,
      readBinary:async()=>{
        if(change==='rename')file.path='moved.pdf';
        if(change==='disable')o.stopped=true;
        if(change==='reload')o.app.plugins.plugins['pdf-plus']={};
        return bytes;
      },
      modifyBinary:async()=>{writes++;},
    };
    o.data.pdfContentVersions={};
    o.deletions={
      inspect:async()=>({currentHash,contentHash:'example'}),versionForState:()=>1,
      cleanDeletedPopups(){},accept:async()=>{}
    };
    const job=o.install().process(file,async()=>true,{preserveHighlights:true});
    if(change==='success')await job;
    else await assert.rejects(job,/changed|moved/);
    assert.equal(writes,Number(change==='success'));
    assert.equal(o.queues.size,0);
    assert.equal(o.activeVersions.size,0);
  }
});
