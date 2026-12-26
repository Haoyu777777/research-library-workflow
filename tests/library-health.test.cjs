const {test}=require('node:test'),assert=require('node:assert/strict');
const {inspect}=require('../src/library-health');
const fs=require('node:fs'),vm=require('node:vm');
function fixture(){
 const pdf='Papers/Book.pdf',m={source_pdf:pdf,source_sha256:'v1',source_page:2};
 const paper={path:'References/Book.md',pdf,kind:'paper',m};
 const note={path:'Annotations/A/My thought.md',pdf,kind:'annotation',m:{...m,id:'question',annotation_id:'5R',pdf_annotation_nm:'mark',excerpt_image:'capture.png'}};
 const result={path:'Results/Lemma.md',pdf,kind:'result',m:{...m,id:'lemma',source_annotation:note.path,source_annotation_marker:'mark',related_questions:['question']}};
 const state={version:'v1',currentHash:'hash',pageCount:4,annotations:[{page:2,id:'7R',nm:'mark'},{page:2,id:'8R',nm:'just-a-highlight'}]};
 const data={annotationLinks:{[note.path]:{pdf,version:'v1',page:2,id:'7R',nm:'mark'}}};
 const input={files:[pdf,paper.path,note.path,result.path,'capture.png'],records:[paper,note,result],states:{[pdf]:state},data};
 return {input,pdf,state,data,paper,note,result};
}
const codes=input=>inspect(input).issues.map(i=>i.code);
test('Healthy notes, highlight-only marks and renamed results remain quiet and read-only',()=>{
 const {input,result}=fixture();result.m.source_annotation='prior.md';const before=structuredClone(input);
 assert.deepEqual(codes(input),[]);assert.deepEqual(input,before);
});
test('Missing, ambiguous and different-edition marks give distinct diagnostics',()=>{
 const {input,state}=fixture();state.annotations.push({...state.annotations[0],page:3});
 assert.deepEqual(codes(input),['identity']);state.annotations=[];assert.deepEqual(codes(input),['mark']);
 state.version='v2';assert.deepEqual(codes(input),['version']);
});
test('An unavailable PDF cannot be reported missing or verified from stale data',()=>{
 const {input,pdf,state}=fixture();state.annotations=[];
 input.unavailable=[pdf];assert.deepEqual(codes(input),['unavailable']);assert.equal(inspect(input).unchecked,1);
 input.unavailable=[];input.states={};assert.equal(inspect(input).unchecked,1);
 input.files=input.files.filter(f=>f!==pdf);assert(codes(input).includes('pdf'));assert(!codes(input).includes('mark'));
});
test('Legacy identity uses the original page and rectangle',()=>{
 const {input,note,state}=fixture();delete note.m.pdf_annotation_nm;note.m.annotation_rect=[1,1,5,6];
 state.annotations=[{page:2,id:'5R',rect:[1,1,5,6]}];assert(!codes(input).includes('identity'));
 state.annotations[0].rect[3]=9;assert(codes(input).includes('identity'));
});
test('Previously linked missing comments differ from intentional removal or a rename',()=>{
 const {input,note,data}=fixture();input.files=input.files.filter(f=>f!==note.path);input.records=[input.records[0]];
 assert.deepEqual(codes(input),['missing-note']);
 const link={note:note.path,...data.annotationLinks[note.path]};data.annotationDeletionHistory=[{link,status:'deleted',reason:'comment-only'}];
 assert.deepEqual(codes(input),[]);
 data.annotationDeletionHistory=[];input.records.push({...note,path:'Annotations/B/New.md'});assert.deepEqual(codes(input),[]);
});
test('Two versions with the same title stay separate and matching bytes are reported',()=>{
 const {input,pdf,paper,state}=fixture(),other='Papers/v2.pdf';input.files.push(other);
 input.records.push({...paper,pdf:other,path:'References/v2.md',m:{source_sha256:'v2'}});
 input.states[other]={...state,version:'v2',currentHash:'other'};assert.deepEqual(codes(input),[]);
 input.states[other].currentHash=state.currentHash;assert.deepEqual(codes(input),['copies']);
 input.records.push({...paper,path:'References/Copy.md'});assert.equal(codes(input).filter(s=>s==='duplicate').length,1);
});
test('Index-only folders count for the exact edition, empty unrelated folders do not',()=>{
 const {input,note}=fixture();input.records.push({...note,kind:'index',path:'Annotations/Old/_Comments.md'});
 assert.deepEqual(codes(input),['folders']);
 input.records.push({...note,path:'Annotations/Old/Copy.md'});assert(codes(input).includes('note'));
});
test('Result connections and missing captures point back to the affected note',()=>{
 const {input,result}=fixture();result.m.uses_results=['gone'];result.m.related_questions=['missing'];result.m.source_page=7;
 input.files.pop();for(const issue of ['image','source','uses_results','related_questions','page'])assert(codes(input).includes(issue));
});
test('Operational findings respect successful rollback and normal pending edits',()=>{
 const {input,data,note}=fixture();input.journal={phase:'rolled back'};data.pendingCommentSync={[note.path]:2};
 assert.deepEqual(codes(input),[]);input.journal.phase='moving';input.backupFailed=true;input.blocked=[note.path];
 data.highlightUpdateOperations={a:{note:note.path}};data.pendingAnnotationDeletes={z:{pdf:'missing.pdf'}};
 input.files.push('Page (conflicted copy).md');
 assert.deepEqual(codes(input).sort(),['backup','conflict','delete','highlight','rename','sync']);
});
function integration(){
 const {input,state,pdf}=fixture();let reads=0;
 const mod={exports:{}};
 vm.runInNewContext(fs.readFileSync(require.resolve('../src/library-maintenance'),'utf8'),{module:mod,require:n=>n==='obsidian'?{}:n==='./library-health'?{inspect}:require('node:module').createRequire(require.resolve('../src/library-maintenance'))(n),setTimeout,clearTimeout,localStorage:{getItem:()=>null,setItem(){},removeItem(){}}});
 const file={path:pdf},v={getFiles:()=>input.files.map(path=>({path})),getMarkdownFiles:()=>input.records,
 getAbstractFileByPath:p=>p===pdf?file:null,adapter:{exists:async()=>false}};
 const pa={queues:new Map(),data:input.data,deletions:{states:input.states,inspect:async()=>{reads++;return state;},versionForState:()=>state.version}};
 const service=new mod.exports({manifest:{dir:'config'},app:{vault:v},fields:r=>({...r.m,type:r.kind==='annotation'?'research-annotation':r.kind==='result'?'research-result':'article'}),pdfAnnotations:pa});
 return {service,pa,input,reads:()=>reads};
}
test('Quick checks never open PDFs. Deep checks read each PDF once without altering saved state',async()=>{
 const {service,input,reads}=integration();const before=structuredClone(input);
 await service.checkHealth();assert.equal(reads(),0);
 await service.checkHealth({deep:true});assert.equal(reads(),1);assert.deepEqual(input,before);
 assert.equal(await service.checkHealth({deep:true,cancelled:()=>true}),null);assert.equal(reads(),1);
});
test('Read failures, competing writers and unfinished recovery journals stay visible',async()=>{
 const {service,pa,input,reads}=integration();
 pa.queues.set(input.files[0],true);assert.equal((await service.checkHealth({deep:true})).unchecked,1);assert.equal(reads(),0);
 pa.queues.clear();pa.deletions.inspect=async()=>{throw Error('offline')};
 service.app.vault.adapter.exists=async()=>true;service.app.vault.adapter.read=async()=>'{';
 assert.deepEqual((await service.checkHealth({deep:true})).issues.map(x=>x.code),['rename','unavailable']);
});
test('A later successful backup clears the local failure indicator',async()=>{
 const {service}=integration();service.plugin.pdfAnnotations.data.distributionSetup={backupsEnabled:true};
 service.scheduleHealth=()=>{};service.createBackup=async()=>{throw Error('full')};
 await assert.rejects(service.backup(),/full/);assert.equal((await service.checkHealth()).issues[0].code,'backup');
 service.createBackup=async()=>({});await service.backup();assert.equal((await service.checkHealth()).issues.length,0);
});
test('Paired losses are grouped once per paper, with no guess if the PDF is unavailable',()=>{
 const {input,pdf,data,note,state}=fixture();input.files=input.files.filter(f=>f!==note.path);input.records=input.records.slice(0,1);
 state.annotations=[];const first=data.annotationLinks[note.path];
 data.annotationLinks.second={...first,nm:'other'};
 data.annotationDeletionHistory=[{status:'missing-note',link:{...first,note:note.path}},{status:'missing-highlight',link:{...first,note:note.path}}];
 const issues=inspect(input).issues;assert.equal(issues.length,1);assert.equal(issues[0].code,'absent-pair');
 assert.deepEqual(issues[0].notes,[note.path,'second']);
 input.unavailable=[pdf];assert(!codes(input).includes('absent-pair'));
});
test('health reports isolated journal damage until the next clean read',()=>{
 const {input}=fixture();
 input.damagedRecovery=1;
 assert.deepEqual(codes(input),['damaged-recovery']);
 input.damagedRecovery=0;
 assert.deepEqual(codes(input),[]);
});
test('orphaned shared rename staging files are reported even without a journal',()=>{
 const {input}=fixture();
 input.files.push('School/Library/Papers/rl-move-0123456789abcdef.PDF');
 assert.deepEqual(codes(input),['rename']);
});
test('health surfaces orphaned proof memos without deleting or reconnecting them',()=>{
 const {input,result}=fixture();
 result.m.type='research-result';
 result.m.proof_dependencies=[{target:'r:lost',status:'adapt',assumptions:'finite'}];
 const before=structuredClone(input);
 assert.ok(codes(input).includes('proof-links'));assert.deepEqual(input,before);
});
