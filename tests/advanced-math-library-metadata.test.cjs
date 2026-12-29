const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const mod={exports:{}};
vm.runInNewContext(fs.readFileSync(require.resolve('../src/pdf-annotations'),'utf8'),{module:mod,require:id=>{
 if(id==='obsidian')return {parseYaml:JSON.parse};
 if(id==='crypto')return require('crypto');
 if(['./front-matter','./library-writes','./library-discovery','./question-status','./result-layout'].includes(id))return require('../src/'+id.slice(2));
 return {};
},crypto,setTimeout,clearTimeout});
const note=(metadata={},text='same')=>['---',JSON.stringify({type:'imported-annotation',annotation_id:'42R',source_page:5,annotation_kind:'comment',...metadata}),'---','','## My thoughts',text,''].join('\n');
function trial(after){
 const file={path:'Annotations/n.md'},app={workspace:{getLeavesOfType:()=>[]},vault:{getAbstractFileByPath:()=>file,read:async()=>after}};
 const pa=new mod.exports({app}),writes=[];
 pa.data={pendingCommentSync:{[file.path]:1},pendingCommentInputs:{[file.path]:pa.commentInputs(note())}};
 assert(pa.data.pendingCommentInputs[file.path]);
 pa.deletions={ready:Promise.resolve(),save:async()=>{},flushNote:async()=>{}};
 pa.syncNote=async()=>{writes.push('sync')};
 return {pa,writes,file};
}
for(const changes of [{math_topics:['graph']},{review_pinned:true},{annotation_kind:'definition'}]){
 test('Only metadata changed · '+Object.keys(changes)[0],async()=>{
  const {pa,writes}=trial(note(changes));await pa.syncPending();assert.equal(writes.length,0);assert.deepEqual(Object.keys(pa.data.pendingCommentSync),[]);
 });
}
test('Explicit sync, a changed marker or edited writing always go through PDF validation',async()=>{
 for(const [after,force] of [[note({math_topics:['graph']}),true],[note({annotation_kind:'definition',annotation_id:'77R'}),false],[note({review_pinned:true},'revised'),false]]){
  const {pa,writes}=trial(after);await pa.syncPending(force);assert.equal(writes.length,1);
 }
});
test('An overlapping comment edit stays queued after a topic-only event',async()=>{
 const {pa,file,writes}=trial(note({review_pinned:true}));
 pa.app.vault.read=async()=>{pa.data.pendingCommentSync[file.path]=2;return note({review_pinned:true})};
 await pa.syncPending();assert.equal(writes.length,0);assert.equal(pa.data.pendingCommentSync[file.path],2);
 pa.app.vault.read=async()=>note({review_pinned:true},'new');await pa.syncPending();assert.equal(writes.length,1);
});

test('comment inputs accept each BOM and newline combination',()=>{
 const pa=new mod.exports({app:{}});
 for(const eol of ['\n','\r\n']){
  const raw=note().replace(/\n/g,eol);
  assert(pa.commentInputs(raw));
  assert.deepEqual(pa.commentInputs('\uFEFF'+raw),pa.commentInputs(raw));
 }
});
