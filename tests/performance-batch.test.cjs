const test=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module');
const native=Module._load;
Module._load=function(id,...args){
 if(id==='obsidian')return {Modal:class{},parseYaml:JSON.parse};
 return native.call(this,id,...args);
};
const Search=require('../src/search-review'),Connections=require('../src/result-connections');
const Editing=require('../src/highlight-editing'),Health=require('../src/library-health'),Folders=require('../src/library-folders');
Module._load=native;
const scale=!!process.env.RL_SCALE;
async function fixture(n){
 const files=new Map(),records=[],states={},stats={reads:0},papers=[],results=[];
 const vault={getAbstractFileByPath:path=>files.get(path),getMarkdownFiles:()=>[...files.values()],
  read(file){stats.reads++;return file.raw;}};
 const plugin={app:{vault,workspace:{}},projects:{ids:()=>[]},results:()=>results};
 const search=plugin.searchReview=new Search(plugin),connections=new Connections(plugin);
 function add(kind,path,pdf,m){
  const raw='---\n'+JSON.stringify(m)+'\n---\n',file={extension:'md',stat:{mtime:1,size:raw.length},path,raw,basename:path};
  files.set(path,file);records.push({kind,path,pdf,m});return file;
 }
 for(let i=0;i<n;i++){
  const pdf='Papers/Orbit '+i+'.pdf',version='v'+i,source={source_pdf:pdf,source_sha256:version};
  const ref=add('paper','References/'+i+'.md',pdf,{...source,title:'Orbit '+(i*617%n),id:'paper'+i});
  papers.push({type:'paper',title:'Orbit '+(i*617%n),m:{},path:ref.path});
  const state=states[pdf]={version,annotations:[]};
  for(let j=0;j<10;j++){
   const id='mark'+i+'-'+j;
   state.annotations.push({id,nm:id,page:j+1});
   add('annotation','Annotations/'+i+'/'+j+'.md',pdf,{...source,type:'research-annotation',id,source_page:j+1,pdf_annotation_nm:id});
  }
  results.push(add('result','Results/'+i+'.md',pdf,{...source,type:'research-result',id:'r'+i,selection:'accepted',source_page:1,source_annotation_marker:'mark'+i+'-0',related_questions:['mark'+i+'-0']}));
 }
 for(const file of files.values())await search.indexFile(file);
 const input={records,states,files:[...files.keys(),...Object.keys(states)]};
 return {input,files,plugin,stats,search,connections,papers,owner:results[0]};
}
test('fictional library health, sidebar sorting and warm connection preparation',async()=>{
 const n=scale?1000:10,{input,stats,connections,papers,owner}=await fixture(n);
 const medians={};
 for(const [key,fn] of Object.entries({
  health:()=>assert.equal(Health.inspect(input).issues.length,0),
  sidebarSort:()=>assert.equal(Folders.groups(papers,'*','')[0].items.length,n),
  prepare:()=>connections.prepare(owner)
 })){
  const times=[];
  for(let i=0;i<(scale?6:1);i++){
   stats.reads=0;const start=performance.now();await fn();times.push(performance.now()-start);
  }
  if(scale)medians[key]=Number(times.slice(1).sort((a,b)=>a-b)[2].toFixed(2));
 }
 assert.equal(stats.reads,1);
 if(scale)console.log({n,medians,reads:stats.reads});
});
test('highlight extension inspects one page of fictional geometry',async()=>{
 let reads=0,scans=0;
 const annotations=Array.from({length:40},(_,i)=>({id:String(i),page:1,subtype:'/Highlight'}));
 const page={getCropBox:()=>({x:0,y:0,width:80,height:100})};
 const owner={versionFor:()=> 'v1',deletions:{inspect:()=>({annotations,currentHash:'revision'}),versionForState:()=> 'v1'},
  install:()=>({read:async(_,fn)=>{reads++;return fn({getPage:()=>page});}}),
  find:()=>({dict:{context:{obj:k=>k},get:k=>k==='QuadPoints'?{asArray:()=>[2,6,8,6,2,3,8,3].map(n=>({asNumber:()=>n}))}:null}})};
 const flow={plugin:{pdfAnnotations:owner},paperNotes(){scans++;return [];}};
 const rows=await new Editing(flow).extensionCandidates({file:{path:'Papers/Cloud.pdf'},page:1,rects:[[0,0,20,20]]});
 assert.equal(rows.length,40);assert.equal(reads,1);assert.equal(scans,1);
 if(scale)console.log({reads,scans});
});
test('Connections refreshes queued, modified and replacement files but leaves unrelated editors untouched',async()=>{
 const {files,plugin,stats,search,connections,owner}=await fixture(2);
 const note=i=>files.get('Annotations/0/'+i+'.md');
 const saved=[];
 plugin.app.workspace.getLeavesOfType=()=>[owner,note(0),{path:'Notes/Other.md'}].map(file=>({view:{file,save(){saved.push(file.path);}}}));
 note(1).stat.mtime++;
 note(2).stat.size++;
 const changed=note(3);changed.raw=changed.raw.replace('"id":"mark0-3"','"id":"mark0-x"');
 search.queue(changed);
 files.set(note(4).path,{...note(4)});
 stats.reads=0;await connections.prepare(owner);
 assert.deepEqual(saved,[owner.path,note(0).path]);assert.equal(stats.reads,6);
 assert.equal(search.records.get(changed.path).m.id,'mark0-x');
 assert.equal(search.records.get(note(4).path).file,note(4));
 assert.equal(search.timers.size,0);
});
test('an in-flight read or metadata change during indexing cannot become a warm hit',async()=>{
 const {plugin,owner,search}=await fixture(1);
 let resolve;plugin.app.vault.read=()=>new Promise(done=>{resolve=done;});
 const pending=search.indexFile(owner);assert.equal(search.isIndexed(owner),false);
 owner.stat.size++;resolve(owner.raw);await pending;
 assert.equal(search.isIndexed(owner),false);
});
test('Connections saves still recheck an unannounced same-stat change to a target',async()=>{
 const {files,plugin,connections,owner}=await fixture(2);
 plugin.pdfAnnotations={deletions:{flushNote(){}}};
 const target=files.get('Results/1.md');
 target.raw=target.raw.replace('accepted','rejected');
 await assert.rejects(connections.apply(owner,[],['r1'],'r0'),/no longer available or accepted/);
});
test('health indexing preserves source edition ambiguity and duplicate trimmed identities',async()=>{
 const {input}=await fixture(2);
 const result=input.records.find(r=>r.kind==='result'),question=input.records.find(r=>r.kind==='annotation');
 input.records.push({...question,path:'Annotations/0/extra.md',m:{...question.m,id:' '+question.m.id+' ',source_sha256:'other'}});
 const codes=()=>Health.inspect(input).issues.map(i=>i.code);
 assert.ok(codes().includes('related_questions'));assert.ok(!codes().includes('source'));
 delete result.m.source_sha256;
 assert.ok(codes().includes('source'));
});
