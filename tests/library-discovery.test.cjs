const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
const {inFolder}=require('../src/library-scope'),discover=require('../src/library-discovery');
const load=Module._load;
const mock=new Proxy({parseYaml:text=>text?JSON.parse(text):{}},{get:(obj,key)=>obj[key]||class{}});
Module._load=function(id,...args){return id==='obsidian'?mock:load.call(this,id,...args)};
const Library=require('../src/main'),Search=require('../src/search-review'),Inbox=require('../src/paper-import');
const Flow=require('../src/annotations'),Projects=require('../src/projects'),Health=require('../src/library-maintenance');
Module._load=load;

const root='Work/Research',inside=inFolder(root);
function fixture(){
 const files=[],seen=[],dispose=[],notices=[],events=new Map();
 const on=(name,fn)=>{if(!events.has(name))events.set(name,[]);events.get(name).push(fn);};
 const fire=(name,...args)=>{for(const fn of events.get(name)||[])fn(...args);};
 const add=(path,m={},text='')=>{
  const file={path,m,text,basename:path.split('/').pop().slice(0,-3),name:path.split('/').pop(),extension:path.split('.').pop()};
  files.push(file);return file;
 };
 const inspect=file=>{seen.push(file.path);assert(inside.contains(file.path),'Foreign access '+file.path);return file.m;};
 const vault={getName:()=>'Fiction',getFiles:()=>files.slice(),getAllLoadedFiles:()=>files.slice(),
  getMarkdownFiles:()=>files.filter(f=>f.extension==='md'),getAbstractFileByPath:name=>files.find(f=>f.path===name),
  read:async file=>'---\n'+JSON.stringify(inspect(file))+'\n---\n'+file.text,
  readBinary:async file=>{inspect(file);return Buffer.from('paper');},adapter:{exists:async()=>false},on};
 const app={vault,metadataCache:{on,getFileCache:file=>({frontmatter:inspect(file)})},
  workspace:{onLayoutReady:fn=>fn(),trigger:name=>fire(name)}};
 const plugin=Object.assign(Object.create(Library.prototype),{app,libraryScope:inside,
  manifest:{dir:'Plugins/Library'},pdfAnnotations:{data:{},deletions:{states:{}}},annotationWorkflow:{},
  addCommand(){},registerEvent(){},register:fn=>dispose.push(fn),run:fn=>fn()});
 plugin.projects=new Projects(plugin);
 const search=new Search(plugin),inbox=new Inbox(plugin);
 inbox.ensureTemplate=async()=>{};
 inbox.notice=message=>notices.push(message);
 const start=async()=>{search.onload();inbox.onload();await Promise.all([search.ready,inbox.ready]);};
 return {add,files,seen,vault,plugin,search,inbox,start,fire,notices,close:()=>dispose.forEach(fn=>fn())};
}
test('Search, reference inheritance, catalogs, health and inbox stay in the chosen library',async t=>{
 const f=fixture();t.after(f.close);
 for(const prefix of [root,'Work/Research copy','Work/research','Teaching','Projects/Other']){
  const source_pdf=prefix+'/Papers/Trees.pdf',reference=prefix+'/References/Trees.md';
  f.add(source_pdf);
  f.add(reference,{record_kind:'reading',title:'Trees',author:'Aster',source_pdf});
  f.add(prefix+'/Annotations/A.md',{type:'research-annotation',reference,source_pdf},'## My thoughts\ncoloring');
  f.add(prefix+'/Results/B.md',{type:'research-result',selection:'accepted',reference,source_pdf});
  f.add(prefix+'/Notes/C.md',{type:'research-note'},'## Ideas\ncoloring');
  f.add(prefix+'/Projects/T.md',{type:'research-project',project_id:'trees'});
  f.add(prefix+'/Inbox/New.pdf');
 }
 f.add(root+'/Exports/proof.pdf');
 f.add(root+'/Templates/Example.md',{type:'research-result'});
 f.add(root+'/.obsidian/data.md',{type:'research-note'});
 f.add(root+'/Results/Foreign.md',{type:'research-result',source_pdf:'Teaching/Papers/Trees.pdf'});
 f.add(root+'/Annotations/Other.md',{type:'research-annotation',reference:'[[Teaching/References/Trees|Trees]]'});
 await f.start();
 assert.equal(f.search.records.size,5);
 assert.equal(f.search.entry(root+'/Annotations/A.md').parent.path,root+'/References/Trees.md');
 assert.equal(f.search.search({...f.search.state,q:'coloring'}).length,2);
 assert.equal(f.plugin.projects.all().length,1);
 assert.equal(f.plugin.results().length,1);
 assert.equal(new Flow(f.plugin).annotations().length,1);
 assert.deepEqual((await f.inbox.pending()).map(f=>f.path),[root+'/Inbox/New.pdf']);
 assert.equal(f.notices.length,1);
 const report=await new Health(f.plugin).checkHealth();
 assert.equal(report.papers,1);assert.equal(report.comments,1);assert.equal(report.results,1);
 assert(!f.seen.some(p=>!inside.contains(p)||p.includes('Templates/')));
});
test('Outside events and explicit refreshes have no side effects. Moving a folder removes its descendants',async t=>{
 const f=fixture();t.after(f.close);
 const note=f.add('Other/Notes/A.md',{type:'research-note'}),pdf=f.add('Other/A.pdf');
 await f.start();
 for(const file of [note,pdf])for(const event of ['create','modify','changed','delete'])f.fire(event,file);
 f.fire('rename',note,'Other/B.md');
 await f.search.indexFile(note);await f.inbox.notify(pdf);
 assert.equal(f.seen.length+f.search.timers.size+f.inbox.timers.size+f.notices.length,0);
 note.path=root+'/Notes/Tests/A.md';pdf.path=root+'/Notes/Tests/A.pdf';
 f.fire('rename',{path:root+'/Notes/Tests'},'Other/Notes');
 assert(f.search.timers.has(note.path));assert(f.inbox.timers.has(pdf.path));
 await f.search.indexFile(note);assert(f.search.records.has(note.path));
 await f.inbox.notify(pdf);assert.equal(f.notices.length,1);
 note.path='Other/Notes/A.md';pdf.path='Other/Notes/A.pdf';
 f.fire('rename',{path:'Other/Notes'},root+'/Notes/Tests');
 assert.equal(f.search.records.size+f.inbox.timers.size+f.inbox.notified.size,0);
 assert(!f.seen.some(p=>!inside.contains(p)));
});
test('Leave and re-enter during a delayed index read cannot resurrect a stale note',async t=>{
 const f=fixture();t.after(f.close);await f.start();
 const path=root+'/Notes/Entry.md',note=f.add(path,{type:'research-note'});
 let finish;
 f.vault.read=()=>new Promise(resolve=>finish=resolve);
 const pending=f.search.indexFile(note);
 note.path='Other/Notes/A.md';f.fire('rename',note,path);
 note.path=path;f.fire('rename',note,'Other/Notes/A.md');
 finish('old contents');await pending;
 assert(!f.search.records.has(path));
 f.vault.read=async()=>'new contents';await f.search.indexFile(note);
 assert.equal(f.search.entry(path).ownText,'new contents');
 f.vault.read=async()=>{throw Error('unavailable');};await f.search.indexFile(note);
 assert(!f.search.entry(path));assert(f.search.failures.has(path));
 f.fire('delete',note);assert(!f.search.failures.has(path));
});
test('Moving a PDF out during hashing suppresses the notification and never hashes the next foreign file',async t=>{
 const f=fixture();t.after(f.close);await f.start();
 const a=f.add(root+'/A.pdf'),b=f.add(root+'/B.pdf');
 f.plugin.pdfAnnotations.data.paperInboxIgnored={[a.path]:'old',[b.path]:'old'};
 let reads=0;
 f.vault.readBinary=async file=>{reads++;assert.equal(file,a);a.path='Teaching/A.pdf';b.path='Teaching/B.pdf';return Buffer.from('changed');};
 await f.inbox.notify(a);assert.equal(reads,1);assert.equal(f.notices.length,0);
});
test('A custom configuration directory is excluded and stored settings cannot select the active scope',()=>{
 const plugin={app:{vault:{configDir:'Settings'}},data:{libraryRoot:'Folder'}};
 const lib=discover(plugin);
 assert.equal(lib.scope.root,'');
 assert(!lib.pdf({path:'settings/files/a.pdf',extension:'pdf'}));
 assert(lib.pdf({path:'A.pdf',extension:'pdf'}));
});
test('Only the discovery boundary and the whole-vault setup preflight enumerate vault files',()=>{
 const dir=path.join(__dirname,'../src');
 for(const file of fs.readdirSync(dir).filter(f=>f.endsWith('.js')&&f!=='library-discovery.js')){
  const raw=fs.readFileSync(path.join(dir,file),'utf8');
  const calls=raw.match(/\b(?:getAllLoadedFiles|getMarkdownFiles|getFiles)\b/g)||[];
  assert.deepEqual(calls,file==='entry.js'?['getFiles']:[],file);
 }
});
test('A PDF moved into the library is offered once. Delete and replace permits a fresh prompt',async t=>{
 const f=fixture();t.after(f.close);await f.start();
 const pdf=f.add('School/Tree.pdf'),old=pdf.path;
 pdf.path=root+'/Tree.pdf';f.fire('rename',pdf,old);assert(f.inbox.timers.has(pdf.path));
 await Promise.all([f.inbox.notify(pdf),f.inbox.notify(pdf)]);
 assert.equal(f.notices.length,1);
 f.files.splice(f.files.indexOf(pdf),1);f.fire('delete',pdf);
 assert.equal(f.inbox.timers.size,0);
 const replacement=f.add(pdf.path);f.fire('create',replacement);
 await f.inbox.notify(pdf);assert.equal(f.notices.length,1);
 await f.inbox.notify(replacement);assert.equal(f.notices.length,2);
});
test('Foreign links, recovery metadata and open editors cannot extend the discovery boundary',async()=>{
 const f=fixture(),outside=f.add('Teaching/Notes/Entry.md'),insideNote=f.add(root+'/Notes/Entry.md');
 const lib=discover(f.plugin);
 const workspace={getLeavesOfType:()=>[insideNote,outside].map(file=>({view:{file}}))};
 assert.deepEqual(lib.editors(workspace).map(leaf=>leaf.view.file),[insideNote]);
 assert(!lib.validSources({attachments:['[[Teaching/Tree.pdf|Tree]]']}));
 assert(!lib.validSources({source_pdf:root+'/Papers/../../Teaching/Tree.pdf'}));
 assert(lib.validSources({attachment:['[['+root+'/Papers/Tree.pdf#page=2|Tree]]']}));
 const link={note:outside.path,pdf:'Teaching/Papers/Tree.pdf'};
 const data={annotationLinks:{[link.note]:link},annotationDeletionHistory:[{link,status:'missing-note'}],
   highlightUpdateOperations:{test:link},pendingAnnotationDeletes:{[link.note]:link}};
 f.plugin.pdfAnnotations.data=data;
 const report=await new Health(f.plugin).checkHealth({deep:true});
 assert(!JSON.stringify(report).includes('Teaching'));
 assert.equal(data.annotationDeletionHistory.length,1);
});
