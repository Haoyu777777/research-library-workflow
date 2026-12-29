const test=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module');
const original=Module._load;
const parseYaml=raw=>Object.fromEntries(raw.trim().split('\n').map(line=>{
 const i=line.indexOf(':');return [line.slice(0,i),JSON.parse(line.slice(i+1))];
}));
Module._load=function(id,...args){return id==='obsidian'?{Modal:class{},SuggestModal:class{},parseYaml}:original.call(this,id,...args);};
test.after(()=>{Module._load=original;});
const Quick=require('../src/quick-note'),{draft}=require('../src/notebook').helpers;
const Search=require('../src/search-review'),discover=require('../src/library-discovery');
const {inFolder,dedicated}=require('../src/library-scope');
test('Home accepts one local PDF and keeps folders, empty files and mixed drops out of import',()=>{
 const {droppedPdf}=require('../src/home'),file={name:'Orbit.PDF',size:3322};
 assert.equal(droppedPdf({files:[file]}),file);
 for(const files of [[],[file,file],[{...file,size:0}],[{...file,name:'Orbit.pdf.txt'}]])
  assert.equal(droppedPdf({files}),null);
 assert.equal(droppedPdf({files:[file],items:[{webkitGetAsEntry:()=>({isDirectory:true})}]}),null);
});
test('Review surfaces active questions with pinned items first and shows the actual question',()=>{
 const {reviewItems,questionQueue,questionSummary}=require('../src/home');
 const e={m:{},hasQuestions:true,title:'Odd cycle',modified:1,questionText:'- [ ] Does $n=3$ work?\nTry the boundary case.'};
 const later={...e,modified:2},pinned={...e,pinned:true},archive={...e,m:{notebook_archived:true}};
 const {questions}=reviewItems([later,archive,pinned,{...e,resolved:true}]);
 assert.deepEqual(questionQueue(questions),[pinned,later]);
 assert.equal(questionSummary(e),'Does $n=3$ work?');
 assert.equal(questionSummary({...e,questionText:''}),'Odd cycle');
});
function fixture(shared){
 const scope=shared?inFolder('Work/Study'):dedicated,files=new Map();
 function add(path,m={},text=''){
  assert(!files.has(path));const file={path,m,extension:path.split('.').at(-1),text};
  files.set(path,file);return file;
 }
 const pdf=add(scope.path('Papers/Orbit.pdf'));
 const ref=add(scope.path('References/Orbit.md'),{title:'Orbit',record_kind:'reading',source_pdf:pdf.path,source_sha256:'abc',projects:['orbit']});
 const vault={getFiles:()=>[...files.values()],getMarkdownFiles:()=>vault.getFiles().filter(f=>f.extension==='md'),
  getAbstractFileByPath:path=>files.get(path),adapter:{exists:async path=>files.has(path)},
  createFolder:path=>Object.assign(add(path),{children:[]}),create:(path,text)=>add(path,{},text)};
 const p={libraryScope:scope,app:{vault,workspace:{activeLeaf:{view:{file:pdf}}},fileManager:{
  generateMarkdownLink:(f,path,anchor,title)=>'[['+f.path+anchor+'|'+title+']]'}},
  fields:f=>f.m,reading:{ref:()=>ref,current:()=>({page:4})},annotationWorkflow:{readSelection:()=>null},
  projects:{all:()=>[{id:'orbit'}],ids:m=>m.projects||[]}};
 const lib=discover(p);
 const write=options=>Quick.save(p,lib,draft,{text:'Can the path close?',kind:'problem',project:'orbit',title:'',...options});
 return {p,ref,pdf,files,vault,scope,write};
}
test('a quick question links the exact passage, stays local and appears in Review in either layout',async()=>{
 for(const shared of [false,true]){
  const {p,pdf,scope,write}=fixture(shared);
  const source=Quick.context(p,{file:pdf,page:3,sourceLink:pdf.path+'#page=3&selection=1,2,3,4',text:'Unrequested passage text'});
  const f=await write({source});
  assert.equal(f.path,scope.path('Notes/Can the path close.md'));
  assert.match(f.text,/Orbit\.pdf#page=3&selection=1,2,3,4/);
  assert(!f.text.includes('Unrequested passage text'));
  const m=parseYaml(f.text.match(require('../src/front-matter'))[1]);
  const e=Search.enrich(Search.makeEntry(f,f.text,m,scope),null,m.projects,scope);
  assert(e.hasQuestions&&!e.resolved&&e.localOnly);
  assert.equal(e.questionText,'Can the path close?');
  assert.deepEqual(e.projectIDs,['orbit']);
  assert.equal(pdf.text,'');
 }
});
test('repeat ideas keep both files and a page fallback without a selection',async()=>{
 const {write,p}=fixture(true),source=Quick.context(p);
 const a=await write({source,kind:'idea',text:'軌道'}),b=await write({kind:'idea',text:'軌道'});
 assert.match(a.text,/Orbit\.pdf#page=4/);
 assert(!b.text.includes('Orbit.pdf'));
 assert.match(b.path,/軌道 \(2\)\.md$/);
 assert.notEqual(a.path,b.path);
});
test('source changes during naming fail safely and unrelated notes are never consulted',async()=>{
 const {write,p,ref,vault,files}=fixture(true);
 const source=Quick.context(p);
 vault.adapter.exists=async()=>{ref.m.source_sha256='new';return false;};
 await assert.rejects(write({source}),/source changed/);
 assert(![...files.keys()].some(x=>x.includes('/Notes/')));
 p.app.workspace.activeLeaf.view.file={path:'Work/Other.md'};
 p.fields=()=>assert.fail('out of scope');
 assert.equal(Quick.context(p),undefined);
});
test('project defaults respect the source and shortcuts respect text composition',()=>{
 assert.equal(Quick.initialProject('other',['orbit']),'orbit');
 assert.equal(Quick.initialProject('other',['a','b']),'');
 assert.equal(Quick.initialProject('a',['a','b']),'a');
 const e={key:'Enter',metaKey:true};
 assert(Quick.shortcut(e)&&Quick.shortcut({key:'Enter',ctrlKey:true}));
 for(const flag of ['isComposing','repeat','defaultPrevented','shiftKey'])assert(!Quick.shortcut({...e,[flag]:true}));
 assert(!Quick.shortcut({...e,keyCode:229}));
});
test('Save and read waits for indexing and yields to a later change of tab or file',async()=>{
 const {startReading}=require('../src/paper-import');
 for(const action of ['index','navigate','replace']){
  const {p,ref,pdf,files}=fixture(true);
  const leaf=p.app.workspace.activeLeaf={view:{file:ref}};
  const fields=ref.m;ref.m={};
  p.paperInfo=()=>({file:pdf});
  let opened=false;
  p.reading.read=(f,path)=>{assert.equal(f,ref);assert.equal(path,pdf.path);opened=true;};
  const job=startReading(p,{reference:ref,pdf},leaf,pdf.path);
  assert(!opened);ref.m=fields;
  if(action==='navigate')p.app.workspace.activeLeaf={};
  if(action==='replace')files.set(pdf.path,{...pdf});
  if(action==='replace')await assert.rejects(job,/moved/);
  else await job;
  assert.equal(opened,action==='index');
 }
});
test('a linked proof note previews an adaptation as a draft and keeps a link instead of duplicating it',async()=>{
 const {write,scope,files,p}=fixture(true);
 const m={type:'research-result',title:'Blue orbit',selection:'accepted',id:'R',projects:['orbit']};
 const file={path:scope.path('Results/Orbit.md'),m,extension:'md'};
 files.set(file.path,file);
 p.searchReview={entry:()=>({m,file,statement:'Published',proposedStatement:'A new assumption'})};
 const source=Quick.context(p,{file});
 const preview=Quick.resultContext(p,source);
 assert.match(preview.label,/draft/);assert.equal(preview.text,'A new assumption');
 const saved=await write({source,kind:'attempt',text:'What if we relax this assumption?'});
 assert(saved.text.includes('[[Work/Study/Results/Orbit.md|Blue orbit]]'));
 assert(!saved.text.includes('A new assumption'));
});
test('a cited snippet uses the checked published statement and matching paper only',async()=>{
 const {ref,pdf,scope,vault,files,p}=fixture(true);
 const cited=require('../src/cited-result'),status=require('../src/result-status');
 const title='Even $n$ suffices.',result={path:scope.path('Results/Orbit.md'),stat:{mtime:1,size:50}};
 const m={type:'research-result',selection:'accepted',result_usage:'adaptation',source_sha256:'abc',source_pdf:pdf.path,
  ...status.checkUpdates(title,true)};
 ref.stat={mtime:2,size:40};ref.m.citekey='Blue2025';
 files.set(result.path,result);
 p.referenceFor=()=>ref;p.app.workspace.getLeavesOfType=()=>[];
 p.bibtexFor=async()=> '@article{Blue2025, title={Orbit}}';
 const fm=fields=>'---\n'+Object.entries(fields).map(([k,v])=>k+': '+JSON.stringify(v)).join('\n')+'\n---\n';
 vault.read=async f=>f===ref?fm(ref.m):fm(m)+'## Statement\n'+title+'\n\n## My work\n### Proposed statement\nUnpublished draft';
 const current=await cited.read(p,result);
 assert.equal(current.statement,title);
 assert.equal(cited.snippet(current.statement,current.key,'Lemma 4'),title+'~\\cite[Lemma 4]{Blue2025}');
 ref.m.source_sha256='other';await assert.rejects(cited.read(p,result),/edition/);
 ref.m.source_sha256='abc';ref.m.record_kind='draft';await assert.rejects(cited.read(p,result),/Private/);
 ref.m.record_kind='reading';m.transcription_status='unchecked';await assert.rejects(cited.read(p,result),/Compare/);
 Object.assign(m,status.checkUpdates(title,true));p.bibtexFor=async()=>'@book{Wrong, title={Orbit}}';
 await assert.rejects(cited.read(p,result),/BibTeX key/);
});
