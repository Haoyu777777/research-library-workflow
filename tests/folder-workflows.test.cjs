const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),Module=require('node:module'),vm=require('node:vm');
const {inFolder,dedicated}=require('../src/library-scope');
const {guideFiles}=require('../src/folder-setup');
const guides=require('../src/guide-assets'),writes=require('../src/library-writes');
const parseYaml=text=>Object.fromEntries(text.split('\n').filter(Boolean).map(line=>{
 const i=line.indexOf(':');const v=line.slice(i+1).trim();
 try{return [line.slice(0,i),JSON.parse(v)];}catch{return [line.slice(0,i),v];}
}));
const el={isConnected:true,addClass(){},setText(){},createEl:()=>({...el}),createDiv:()=>el,createSpan(){}};
class Modal{constructor(app){Object.assign(this,{app,contentEl:el,modalEl:el,titleEl:el});}close(){}}
const mock=new Proxy({Modal,parseYaml,normalizePath:p=>p},{get:(o,k)=>o[k]||class{}});
const native=Module._load;
Module._load=function(id,...args){return id==='obsidian'?mock:native.call(this,id,...args);};
test.after(()=>{Module._load=native;});
const Import=require('../src/paper-import'),Annotations=require('../src/annotations'),Citations=require('../src/citations');
const Core=require('../src/main'),View=require('../src/stable-note-view');
const filename=require.resolve('../src/tex-export'),mod={exports:{}};
vm.runInNewContext(fs.readFileSync(filename,'utf8')+'\nmodule.exports={Preview,SourceEditor,prepare};',
 {module:mod,Buffer,AbortController,require:Module.createRequire(filename)});
const root='School/Reading Group',nested=inFolder(root);
const bytes=Buffer.from('fictional PDF');
const meta={title:'Coloring a Tree',edition:'Preprint',year:'2025',author:[{family:'Aster',given:'Rae'}],recordKind:'reading'};
function fixture(scope=nested){
 const files=new Map(),buttons={},touches=[];
 const add=(path,data)=>{
  const name=path.split('/').pop(),file={path,name,basename:name.replace(/\.[^.]+$/,''),data,extension:name.split('.').pop()};
  if(data===undefined)file.children=[];
  files.set(path,file);return file;
 };
 const touch=path=>{touches.push(path);assert(scope.contains(path),'escaped the library: '+path);};
 const create=(path,data)=>{touch(path);assert(!files.has(path));return add(path,data);};
 const vault={adapter:{list:p=>{touch(p);return {files:[],folders:[]};}},
  getAbstractFileByPath:p=>files.get(p),getMarkdownFiles:()=>[...files.values()].filter(f=>f.extension==='md'),
  create,createBinary:create,createFolder:p=>create(p),
  read:f=>{touch(f.path);return f.data;},readBinary:f=>{touch(f.path);return f.data;},
  process:(f,fn)=>{touch(f.path);f.data=fn(f.data);},
  modifyBinary:(f,b)=>{touch(f.path);f.data=b;},
  rename(f,to){touch(f.path);touch(to);files.delete(f.path);f.path=to;files.set(to,f);},
  delete:f=>{touch(f.path);files.delete(f.path);}
 };
 const plugin={app:{vault,workspace:{getLeavesOfType:()=>[]}},libraryScope:scope,
  fields:f=>parseYaml(f.data.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/)?.[1]||''),
  references:()=>vault.getMarkdownFiles().filter(f=>scope.isReference(f.path)),
  button:(_,label,click)=>buttons[label]={click},pdfAnnotations:{data:{}}};
 if(scope.root){
  add(root);
  for(const p of ['Papers/Tree.pdf','Templates/Paper note.md','Help/Math commands.md','Exports/Trees.bib','Home.md'])
   add(p,'untouched');
 }
 const service=new Import(plugin);
 service.inspect=async()=>({pageCount:2});
 return {plugin,vault,add,files,service,buttons,touches};
}
for(const scope of [dedicated,nested])test('confirmed PDF import with local template and excerpt in '+(scope.root||'dedicated vault'),async()=>{
 const {plugin,service,files}=fixture(scope);
 const {pdf,reference}=await service.savePaper({meta,bytes});
 assert(scope.under(pdf.path,'papers')&&scope.isReference(reference.path));
 assert.equal(plugin.fields(reference).source_pdf,pdf.path);
 assert(files.has(scope.paths.templates+'/Paper note.md'));
 const flow=new Annotations(plugin);
 flow.excerptCanvas=async()=>({toBlob:cb=>cb({arrayBuffer:async()=>bytes})});
 const id='a'.repeat(20);
 const image=await flow.excerpt(null,null,id);
 assert.equal(image,scope.paths.assets+'/Excerpts/'+id+'.png');
 assert.equal(await flow.excerpt(null,null,id),image);
 if(scope.root){
  files.get(image).data=Buffer.from('edited');
  await assert.rejects(flow.excerpt(null,null,id),/different contents/);
  assert.equal(files.get('Templates/Paper note.md').data,'untouched');
  await writes(plugin).modifyBinary(pdf,Buffer.from('marked'));
  assert.equal(pdf.data.toString(),'marked');
 }
});
test('draft layout, incoming move and verified rollback stay in the selected tree',async()=>{
 const {plugin,add,service}=fixture();
 const {pdf,reference}=await service.savePaper({meta:{...meta,recordKind:'draft'},bytes});
 assert(nested.under(pdf.path,'drafts')&&nested.under(reference.path,'draftReferences'));
 assert(plugin.fields(reference).local_processing_only);
 const w=writes(plugin),from=nested.paths.inbox+'/Tree.pdf',file=add(from,bytes),to=nested.paths.papers+'/Tree.pdf';
 await assert.rejects(w.moveIncoming(pdf,to));
 await w.moveIncoming(file,to);
 await assert.rejects(w.moveIncoming(file,nested.paths.inbox+'/Other.pdf',true));
 await w.moveIncoming(file,from,true);
 assert.equal(file.path,from);
 await assert.rejects(w.moveIncoming(file,'Papers/Other.pdf'));
 assert.throws(()=>w.modifyBinary(file,bytes),/outside/);
});
test('saving a result cannot use a cached PDF that disagrees with the saved paper',async()=>{
 const {plugin:p,add}=fixture();
 const current=add(nested.paths.papers+'/Current.pdf',bytes),old=add(nested.paths.papers+'/Old.pdf',bytes);
 const reference=add(nested.paths.references+'/Orbit.md','---\ntype: paper\nsource_pdf: '+current.path+'\n---\n');
 const seen=[],saved=[];
 p.fields=()=>({type:'paper',source_pdf:old.path});
 p.paperInfo=Core.prototype.paperInfo;
 p.projects={all:()=>[{id:'blue'}]};
 p.pdfAnnotations={io:{read:async pdf=>{seen.push(pdf.path);return 2;}},versionFor:async()=>'v1'};
 p.naming={createResult:async data=>saved.push(data.source_pdf)};
 const workflow=new (require('../src/result-workflow'))(p);
 await workflow.performSave({id:'r',title:'Orbit',usage:'direct',kind:'lemma',project:'blue',page:1,reference:reference.path});
 assert.deepEqual(seen,[current.path]);assert.deepEqual(saved,[current.path]);
});
test('a multi-paper bibliography stops before reading a reference moved outside the library',async()=>{
 const {plugin:p,add,vault,files}=fixture(),service=new Citations(p);
 const paper=id=>add(nested.paths.references+'/'+id+'.md','---\ntype: paper\nid: '+id+'\n---\n');
 const a=paper('Blue'),b=paper('Green'),reads=[];
 p.results=()=>[];
 p.bibtexFor=async f=>{
  reads.push(f.path);
  if(f===a){files.delete(b.path);b.path='Other/Green.md';files.set(b.path,b);}
  await vault.read(f);
  return '@article{'+f.basename+',title={Orbit}}';
 };
 await assert.rejects(service.build(['paper:Blue','paper:Green']),/changed|moved/i);
 assert.deepEqual(reads,[a.path]);
});
test('public citations export once per paper and stop if a previous reference is replaced',async()=>{
 const {plugin:p,add,files}=fixture(),service=new Citations(p);
 const paper=id=>add(nested.paths.references+'/'+id+'.md','---\ntype: paper\nid: '+id+'\nrecord_kind: reading\nbibliography_version: 1\n---\n');
 const first=paper('Blue');paper('Green');
 p.results=()=>[];p.bibtexFor=Core.prototype.bibtexFor;
 let replace=false;
 p.paperImport={bibtexForRecord(m){
  if(replace&&m.id==='Green')files.set(first.path,{...first});
  return '@article{'+m.id+',title={Blue orbit}}';
 }};
 const selection=['paper:Blue','paper:Green','paper:Blue'];
 const bundle=await service.build(selection);
 assert.equal(bundle.entryCount,2);
 assert.deepEqual(bundle.sources.map(row=>row.id),['Blue','Green']);
 assert.match(bundle.text,/@article\{Blue,[\s\S]*@article\{Green,/);
 replace=true;
 await assert.rejects(service.build(selection),/moved|changed/i);
});
test('a saved draft classification overrides a stale public citation cache during export',async()=>{
 const {plugin:p,add}=fixture(),service=new Citations(p);
 add(nested.paths.references+'/Sky.md','---\ntype: paper\nid: Sky\nrecord_kind: draft\nbibliography_version: 1\n---\n');
 p.results=()=>[];p.fields=()=>({id:'Sky',record_kind:'reading'});
 p.bibtexFor=Core.prototype.bibtexFor;
 let calls=0;
 p.paperImport={bibtexForRecord(){calls++;return '@article{Sky,title={Blue orbit}}';}};
 await assert.rejects(service.build(['paper:Sky']),/private|draft|changed/i);
 assert.equal(calls,0);
});
test('BibTeX export and repeated edits cannot follow a foreign export path',async()=>{
 const {plugin,add,files}=fixture(),service=new Citations(plugin);
 const file=add(nested.paths.citations+'/Trees.md','---\ntype: research-citation-list\ntitle: Trees\n---\n');
 service.build=async()=>({text:'first',sources:[]});
 const {file:out}=await service.performExport(file);
 assert.equal(out.path,nested.paths.exports+'/Trees.bib');
 service.build=async()=>({text:'second',sources:[]});
 await service.performExport(file);assert.equal(out.data,'second');
 file.data=file.data.replace(nested.paths.exports+'/Trees.bib','Exports/Trees.bib');
 await assert.rejects(service.performExport(file),/inside this library/);
 assert.equal(files.get('Exports/Trees.bib').data,'untouched');
});
test('save and edit LaTeX with images, bibliography and compiled output under a nested folder',async()=>{
 const {plugin:p,files,buttons}=fixture();
 const {Preview,SourceEditor}=mod.exports;
 new Preview({app:p.app,p,close(){}},{name:'Trees',count:1,text:'abc',bib:'citation',warnings:[],
  images:[{name:'excerpt-1.png',bytes}]}).onOpen();
 await buttons['Save export'].click();
 const source=[...files.values()].find(f=>f.path.endsWith('/main.tex'));
 assert(source&&nested.under(source.path,'exports'));
 const dir=source.path.slice(0,-9);
 assert.equal(files.get(dir+'/references.bib').data,'citation');
 assert(files.has(dir+'/excerpt-1.png'));
 const edit=new SourceEditor(p,{title:'Trees'},source,'abc',null);
 edit.onOpen();edit.area.value='revised';edit.area.oninput();await buttons['Save changes'].click();
 assert.equal(source.data,'revised');
 const w=writes(p),pdf=await w.createBinary(dir+'/main.pdf',bytes);
 await w.modifyBinary(pdf,Buffer.from('updated'));
 assert.equal(pdf.data.toString(),'updated');
 await assert.rejects(w.createBinary(dir+'/other.pdf',bytes));
 await assert.rejects(w.create(nested.paths.exports+'/outside.txt','unsafe'));
});
test('Help, Home and title styling stay local despite a second Home at the vault root',async()=>{
 const {plugin}=fixture(),opened=[];
 plugin.open=async path=>{opened.push(path);return {view:{file:{path},getMode:()=>'preview'}};};
 await Core.prototype.openHelp.call(plugin);
 assert.deepEqual(opened,[nested.paths.help+'/Start here.md']);
 const pages=guideFiles(nested,guides);
 for(const [path,body] of Object.entries(pages)){
  assert(nested.under(path,'help'));
  for(const [,link] of body.matchAll(/\[\[([^|#\]]+)/g))assert(link+'.md'===nested.paths.home||pages[link+'.md']);
 }
 assert(View.managedPage({path:nested.paths.home},null,nested));
 assert(!View.managedPage({path:'Home.md'},null,nested));
});
test('LaTeX keeps a mixed-case excerpt and writes a portable lowercase output suffix',async()=>{
 const {plugin:p,add}=fixture();
 const note=add(nested.paths.annotations+'/Example.MD','# Example\n');
 const image=add(nested.paths.assets+'/Excerpts/Blue.PnG',bytes);
 p.citations={catalog:()=>({papers:[]})};p.referenceFor=()=>null;
 p.searchReview={indexFile:async()=>{},entry:()=>({file:note,title:'Example',type:'annotation',kind:'lemma',
  m:{type:'research-annotation',excerpt_image:image.path}})};
 const result=await mod.exports.prepare(p,[note]);
 assert.equal(result.images.length,1);
 assert.equal(result.images[0].name,'excerpt-1.png');
 assert.deepEqual(result.images[0].bytes,bytes);
 assert.match(result.text,/excerpt-1\.png/);
});
test('LaTeX aborts when a selected note or an excerpt leaves the library during preparation',async()=>{
 for(const change of ['note','image','replacement']){
  const {plugin:p,add,files,vault}=fixture();
  const note=add(nested.paths.annotations+'/Example.Md','# Example\n');
  const image=add(nested.paths.assets+'/Excerpts/Leaf.PnG',bytes),path=image.path;
  p.citations={catalog:()=>({papers:[]})};p.referenceFor=()=>null;
  p.searchReview={indexFile:async()=>{},entry:()=>({file:note,title:'Example',type:'annotation',kind:'lemma',
   m:{type:'research-annotation',excerpt_image:path}})};
  const move=f=>{files.delete(f.path);f.path='Outside/'+f.name;files.set(f.path,f);};
  if(change==='note')vault.read=async f=>{move(f);return f.data;};
  else vault.readBinary=async f=>{if(change==='image')move(f);else files.set(path,{...f});return bytes;};
  await assert.rejects(mod.exports.prepare(p,[note]),/moved|changed/i);
 }
});
test('LaTeX preparation reads only the selected library’s macros and notes',async()=>{
 const {plugin:p,files,add}=fixture();
 const note=add(nested.paths.notes+'/Trees.md','# Trees\n\nLet $x\\in\\ZZ$.');
 add(nested.paths.help+'/Math commands.md','\\newcommand{\\ZZ}{\\mathbb{Z}}');
 p.citations={catalog:()=>({papers:[]})};
 p.searchReview={indexFile:async()=>{},entry:()=>({file:note,title:'Trees',type:'note',m:{type:'research-note'}})};
 const result=await mod.exports.prepare(p,[note]);
 assert(result.text.includes('\\newcommand{\\ZZ}'));
 await assert.rejects(mod.exports.prepare(p,[files.get('Home.md')]),/moved/);
});
test('paper comment index and saved results share one group below the nested root',async()=>{
 const {plugin,service,files}=fixture();
 const {pdf,reference}=await service.savePaper({meta,bytes});
 const version=plugin.fields(reference).source_sha256;
 const flow=plugin.annotationWorkflow=new Annotations(plugin);
 plugin.pdfAnnotations.data.annotationPaperFolders={};
 plugin.pdfAnnotations.deletions={save:async()=>{}};
 const folder=await flow.paperFolder(pdf,version);
 assert.equal(folder,nested.paths.annotations+'/'+pdf.basename);
 assert(files.has(folder+'/_Comments.md'));
 const Naming=require('../src/naming'),naming=new Naming(plugin);
 const saved=await naming.createResult({type:'research-result',kind:'lemma',title:'Leaf count',id:'abc',
  source_pdf:pdf.path,reference:reference.path,source_sha256:version,source_page:1},'# Leaf count');
 assert(saved.path.startsWith(nested.paths.results+'/'+pdf.basename+'/'));
 await assert.rejects(flow.paperFolder(files.get('Papers/Tree.pdf'),version),/outside/);
});

for(const scope of [dedicated,nested])test('native PDF rename and move refresh saved source paths in '+(scope.root||'dedicated'),async()=>{
 const {plugin,vault,add}=fixture(scope),Sync=require('../src/deletion-sync');
 const original=scope.paths.papers+'/Tree.pdf',pdf=add(original,bytes);
 let lateWrite=true;
 const body='\nAn example path in prose: '+original;
 const front=m=>'---\n'+Object.entries(m).map(([k,v])=>k+': '+JSON.stringify(v)).join('\n')+'\n---'+body;
 plugin.app.fileManager={processFrontMatter(f,change){
  const fields=plugin.fields(f),previous=f.data;change(fields);
  f.data=front(fields).slice(0,-body.length)+previous.split('\n---')[1];
  if(f===result&&lateWrite){
   lateWrite=false;
   queueMicrotask(()=>{f.data=previous.replace('An example','Updated example');});
  }
 }};
 const source={source_pdf:original,source_sha256:'v1'};
 const reference=add(scope.paths.references+'/Tree.md',front({...source,record_kind:'reading',attachment:'[['+original+'|PDF]]'}));
 const mark='#page=2&annotation=31R',capture='#page=2&selection=1,2,3,4';
 const annotation=add(scope.paths.annotations+'/Tree.md',front({...source,type:'research-annotation',source_link:original+mark,capture_source_link:original+capture,capture_key:'old'}));
 const result=add(scope.paths.results+'/Tree.md',front({...source,type:'research-result',source_link:original+capture}));
 const controls=[add(scope.paths.results+'/Other.md',front({...source,source_pdf:original+'.pdf',type:'research-result'})),
  add('Unrelated/Tree.md',front({...source,type:'research-result'})),
  add(scope.paths.results+'/Old.md',front({...source,source_sha256:'different',type:'research-result'}))];
 const saved=controls.map(f=>f.data);
 const data={annotationLinks:{},annotationDeletionHistory:[],pendingAnnotationDeletes:{},annotationNoteBodies:{},
  pdfStates:{[original]:{version:'v1'}},pdfRevisions:{},pdfContentVersions:{}};
 const sync=new Sync({plugin,app:plugin.app,data});sync.save=async()=>{};
 for(const path of [scope.paths.papers+'/Tree edited.pdf',scope.paths.papers+'/Reading/Tree edited.pdf']){
  const from=pdf.path;vault.rename(pdf,path);await sync.renamed(pdf,from);
  for(const f of [reference,result,annotation]){
   assert.equal(plugin.fields(f).source_pdf,path);
   assert(f.data.endsWith(f===result?body.replace('An example','Updated example'):body));
  }
  assert.equal(plugin.fields(reference).attachment,'[['+path+'|PDF]]');
  assert.equal(plugin.fields(result).source_link,path+capture);
  assert.equal(plugin.fields(annotation).source_link,path+mark);
  assert.equal(plugin.fields(annotation).capture_source_link,path+capture);
  assert.equal(plugin.fields(annotation).capture_key,require('crypto').createHash('sha256').update('v1:'+path+capture).digest('hex'));
  assert.deepEqual(controls.map(f=>f.data),saved);
 }
});
for(const scope of [dedicated,nested])test('annotation rename preserves the result source through Undo in '+(scope.root||'dedicated'),async()=>{
 const {plugin,vault,add}=fixture(scope),Sync=require('../src/deletion-sync'),Layout=require('../src/result-layout');
 const pdf=add(scope.paths.papers+'/Orbit.pdf',bytes),old=scope.paths.annotations+'/Blue/Parity.md';
 const reference=add(scope.paths.references+'/Orbit.md','---\nrecord_kind: reading\nsource_pdf: '+pdf.path+'\n---\n');
 const front=m=>'\uFEFF---\r\n'+Object.entries(m).map(([k,v])=>k+': '+JSON.stringify(v)).join('\r\n')+'\r\n---\r\n';
 const source={source_pdf:pdf.path,source_page:2,source_sha256:'v1',excerpt_image:scope.paths.assets+'/Excerpts/fixed.png',
  source_link:pdf.path+'#page=2&annotation=44R'};
 const note=add(old,front({...source,type:'research-annotation',annotation_id:'44R',pdf_annotation_nm:'orbit'}));
 const link={note:old,pdf:pdf.path,version:'v1',page:2,id:'44R',nm:'orbit',status:'active'};
 const data={annotationLinks:{[old]:link},annotationDeletionHistory:[],pendingAnnotationDeletes:{},annotationNoteBodies:{[old]:note.data}};
 const sync=new Sync({plugin,app:plugin.app,data});sync.save=async()=>{};
 const fields={type:'research-result',...source,reference:reference.path,source_annotation:old};
 const body=sourceLink=>Layout.createWorkspace({title:'Parity',sourceLink,reference:reference.path,
  text:'My note still quotes '+old+' and '+source.source_link}).replaceAll('\n','\r\n');
 const result=(name,changes={})=>add(scope.paths.results+'/'+name+'.md',front({...fields,...changes})+body(source.source_link));
 const legacy=result('Capture'),named=result('Named',{source_annotation_marker:'orbit'});
 const controls=[result('Other edition',{source_sha256:'v2'}),result('Other page',{source_page:1}),
  result('Other capture',{excerpt_image:'different.png'}),result('Other mark',{source_annotation_marker:'unrelated'}),
  result('Other note',{source_annotation:scope.paths.annotations+'/Other.md'}),
  add('Unrelated/example.md',front(fields)+body(source.source_link))];
 const before=controls.map(f=>f.data);
 const next=scope.paths.annotations+'/Blue/Even turns.md';
 vault.rename(note,next);await sync.renamed(note,old);
 assert.equal(legacy.data,front({...fields,source_annotation:next})+body(source.source_link));
 assert.equal(plugin.fields(named).source_annotation,next);
 const moved=next.replace('/Blue/','/Gold/');
 vault.rename(note,moved);
 await sync.renamed({path:scope.paths.annotations+'/Gold'},scope.paths.annotations+'/Blue');
 assert.equal(plugin.fields(legacy).source_annotation,moved);
 const restored=source.source_link.replace('44R','64R'),current={...link,id:'64R'};
 data.annotationLinks[moved]=current;
 note.data=note.data.replaceAll('44R','64R');
 assert.equal(await sync.refreshResultLinks(note,link,current),0);
 assert.equal(legacy.data,front({...fields,source_annotation:moved,source_link:restored})+body(restored));
 assert.equal(plugin.fields(named).source_annotation,moved);
 assert.equal(plugin.fields(named).source_link,restored);
 assert.deepEqual(controls.map(f=>f.data),before);
});

for(const scope of [dedicated,nested])test('Undo refreshes only generated result links with matching evidence in '+(scope.root||'dedicated'),async()=>{
 const {plugin,vault,add,files}=fixture(scope),Sync=require('../src/deletion-sync'),Layout=require('../src/result-layout');
 const pdf=add(scope.paths.papers+'/Orbit.pdf',bytes),note=add(scope.paths.annotations+'/A.md','');
 add(scope.paths.references+'/Orbit.md','---\nrecord_kind: reading\nsource_pdf: '+pdf.path+'\n---\n');
 const link={note:note.path,pdf:pdf.path,version:'v1',page:2,id:'4R',nm:'orbit'};
 const old=pdf.path+'#page=2&annotation=4R',next=old.replace('4R','8R'),image=scope.paths.assets+'/Excerpts/fixed.png';
 const current={...link,id:'8R',status:'active'},data={annotationLinks:{[note.path]:current}};
 const sync=new Sync({plugin,app:plugin.app,data});
 const front=m=>'\uFEFF---\r\n'+Object.entries(m).map(([k,v])=>k+': '+JSON.stringify(v)).join('\r\n')+'\r\n---\r\n';
 note.data=front({type:'research-annotation',annotation_id:'8R',source_pdf:pdf.path,source_page:2,source_sha256:'v1',
  source_link:next,pdf_annotation_nm:'orbit',excerpt_image:image});
 const fields={type:'research-result',source_link:old,source_annotation:note.path,source_annotation_marker:'orbit',
  source_pdf:pdf.path,source_page:2,source_sha256:'v1',excerpt_image:image,reference:scope.paths.references+'/Orbit.md'};
 const prose='My example [['+old+'|Original passage]]\n~~~md\n## Source\n\n[['+old+'|Original passage]]\n~~~';
 const body=sourceLink=>Layout.createWorkspace({title:'Blue orbit',sourceLink,image,reference:fields.reference,text:prose}).replaceAll('\n','\r\n');
 const result=(name,m={},text=body(old))=>add(scope.paths.results+'/'+name+'.md',front({...fields,...m})+text);
 const good=result('Matched'),legacy=result('Capture',{source_annotation_marker:null}),changed=result('Racing');
 const shortened=link=>body(link).replace('[['+link+'|Original passage]] · ','[['+link.split('/').at(-1)+'|Original passage]] · ')
  .replace('[['+fields.reference+'|','[[Orbit|');
 const short=result('Moved',{},shortened(old)),other=result('Wrong destination',{},shortened(old));
 plugin.app.metadataCache={getFirstLinkpathDest:(name,origin)=>{
  if(origin!==short.path)return null;
  if(name==='Orbit.pdf')return pdf;
  if(name==='Orbit')return files.get(fields.reference);
 }};
 const protectedFiles=[result('Version',{source_sha256:'v2'}),result('Other mark',{source_annotation_marker:'other'}),
  result('Other page',{source_page:1}),result('Other note',{source_annotation:scope.paths.annotations+'/B.md'}),
  result('Other capture',{source_annotation_marker:null,excerpt_image:image+'-new.png'}),
  result('Handwritten',{},body(old).replace(' · [[',' plus [[')),result('Ambiguous',{},body(old)+'\r\n## Source\r\n'),
  other,add('Unrelated/example.md',front(fields)+body(old))];
 const before=protectedFiles.map(f=>f.data),process=vault.process;
 vault.process=(f,fn)=>{if(f===changed)f.data+='Concurrent writing';return process(f,fn);};
 const original=changed.data;
 assert.equal(await sync.refreshResultLinks(note,link,current),1);
 assert.equal(good.data,front({...fields,source_link:next})+body(next));
 assert.equal(short.data,front({...fields,source_link:next})+shortened(next));
 assert.equal(legacy.data,front({...fields,source_annotation_marker:null,source_link:next})+body(next));
 assert.equal(changed.data,original+'Concurrent writing');
 assert.deepEqual(protectedFiles.map(f=>f.data),before);
 files.delete(changed.path);
 assert.equal(await sync.refreshResultLinks(note,link,current),0);
});

function dedicatedMove(){
 const {plugin,vault,files,add}=fixture(dedicated),log=new Map(),noop=()=>{};
 const naming=plugin.naming=new (require('../src/naming'))(plugin);
 const from='Papers/Quartz.pdf',to='Papers/Cafe\u0301/Quartz.pdf',pdf=add(from,bytes);
 plugin.manifest={dir:'.obsidian/plugins/test'};
 plugin.app.fileManager={renameFile:vault.rename};
 vault.getFiles=()=>[...files.values()].filter(f=>!f.children);
 plugin.pdfAnnotations.deletions={save:noop,idle:noop};
 plugin.searchReview={indexFile:noop,emit:noop};
 Object.assign(vault.adapter,{exists:n=>files.has(n)||log.has(n),write:(n,t)=>log.set(n,t),read:n=>log.get(n)});
 const plan={id:'orbit',moves:[{from,to}],records:[],groups:[],titles:[],links:{}};
 return {plan,plugin,naming,from,to,pdf,vault,files,journal:()=>JSON.parse(log.get(naming.journalPath()))};
}
test('dedicated moves validate staged and final destinations before claiming success',async()=>{
 for(const failure of ['none','stage','final','replacement','rollback','content']){
  const {plan,plugin,naming,from,to,pdf,vault,files,journal}=dedicatedMove();
  let count=0;
  plugin.app.fileManager.renameFile=(file,target)=>{
   count++;
   if(failure==='stage'&&count===1||failure==='final'&&count===2)target+='.unexpected.pdf';
   if(failure==='rollback'&&target===from)target='Papers/Unexpected.pdf';
   vault.rename(file,target.normalize('NFC'));
   if(count===2){
    if(failure==='replacement')files.set(target,{...file});
    if(failure==='content')file.data=Buffer.from('concurrent PDF');
    if(['rollback','content'].includes(failure))throw Error('write interrupted');
   }
  };
  if(failure==='none'){
   await naming.apply(plan);
   assert.equal(pdf.path,to.normalize('NFC'));
   assert.equal(journal().phase,'complete');
  }else if(['stage','final'].includes(failure)){
   await assert.rejects(naming.apply(plan),/original paths were restored/i,failure);
   assert.equal(journal().phase,'rolled back');
   assert.equal(pdf.path,from);
   assert.equal(files.get(from),pdf);
  }else{
   await assert.rejects(naming.apply(plan),/Recovery needs/,failure);
   assert.equal(journal().phase,'recovery needed');
   if(failure==='content')assert.equal(String(pdf.data),'concurrent PDF');
   if(failure==='replacement')assert.notEqual(files.get(to.normalize('NFC')),pdf);
  }
  assert.equal(journal().moves[0].current,pdf.path);
 }
});

test('dedicated rollback restores only equivalent Obsidian link spellings and keeps newer writing',async()=>{
 for(const scenario of ['short','foreign','concurrent','code']){
  const {plan,plugin,naming,from,pdf,vault,files,journal}=dedicatedMove();
  const path='References/Quartz.md',short='Quartz.pdf',front='---\r\ntype: paper\r\nattachments:\r\n  - "[['+from+']]"\r\n---\r\n';
  const raw=front+'My writing\r\n~~~\r\n[['+from+']]\r\n~~~\r\n';
  const ref=vault.create(path,raw);
  plan.records=[{path,file:ref,raw,m:plugin.fields(ref)}];
  const other=vault.create('Papers/Other.pdf',Buffer.from('other'));
  plugin.app.metadataCache={getFirstLinkpathDest:(key,note)=>note===path&&key===short?(scenario==='foreign'?other:pdf):files.get(key)};
  let edit;
  plugin.app.fileManager.renameFile=(file,target)=>{
   vault.rename(file,target);
   if(target===from){
    edit=raw.replace(from,short);
    if(scenario==='concurrent')edit+='A new paragraph';
    if(scenario==='code')edit=edit.replace(from,short);
    ref.data=edit;
   }else if(target.startsWith('Papers/Café/'))throw Error('late provider error');
  };
  const recover=scenario!=='short';
  await assert.rejects(naming.apply(plan),recover?/Recovery needs/:/original paths were restored/i,scenario);
  assert.equal(ref.data,recover?edit:raw);
  assert.equal(journal().phase,recover?'recovery needed':'rolled back');
  assert.equal(files.get(from),pdf);
 }
});

function movingFixture(){
 const {plugin,vault,service,files,add}=fixture();
 const Naming=require('../src/naming'),naming=plugin.naming=new Naming(plugin);
 const noop=()=>{},source=root+'/Papers/Tree.pdf',dest=root+'/Papers/Research/Trees';
 const note=root+'/References/Tree.md',pdf=add(source,bytes);
 const ref=add(note,'---\nrecord_kind: reading\ntitle: Coloring a Tree\nsource_pdf: '+source+'\n---\nPersonal writing');
 const book=add(root+'/Notes/Idea.md','---\ntype: research-note\n---\n[['+note+'|source]] [paper](../Papers/Tree.pdf#page=1)');
 add(dest);
 const log=new Map();
 Object.assign(vault.adapter,{exists:n=>files.has(n)||log.has(n),write:(n,t)=>log.set(n,t),read:n=>log.get(n)});
 vault.getFiles=()=>[...files.values()].filter(f=>!f.children);
 plugin.manifest={dir:'.obsidian/plugins/test'};
 plugin.app.metadataCache={resolvedLinks:{},getFirstLinkpathDest:(name,path)=>files.get(name)||files.get(require('path').posix.join(require('path').posix.dirname(path),name))};
 plugin.searchReview={indexFile:noop,emit:noop};
 plugin.paperImport=service;
 plugin.pdfAnnotations.deletions={idle:noop,save:noop};
 return {plugin,naming,ref,pdf,book,dest,source,note,files,vault,log};
}
test('folder moves preserve unrelated files, aliases, page fragments and personal writing',async()=>{
 const {plugin,ref,pdf,book,dest,files}=movingFixture();
 await plugin.paperImport.moveToFolder(ref,dest);
 assert.equal(pdf.path,dest+'/Tree.pdf');
 assert.equal(ref.path,root+'/References/Research/Trees/Tree.md');
 assert.equal(plugin.fields(ref).source_pdf,pdf.path);
 assert(ref.data.endsWith('Personal writing'));
 assert(book.data.includes('[['+ref.path+'|source]]'));
 assert(book.data.includes('../Papers/Research/Trees/Tree.pdf#page=1'));
 assert.equal(files.get('Papers/Tree.pdf').data,'untouched');
 const plan=await plugin.naming.plan();
 assert(plan.moves.length>=2&&plan.moves.every(m=>nested.contains(m.from)&&nested.contains(m.to)));
 await plugin.naming.apply(plan);
 assert.equal(plugin.fields(ref).source_pdf,pdf.path);
 assert(book.data.includes('[['+ref.path+'|source]]'));
 assert.deepEqual((await plugin.naming.plan()).moves,[]);
});
test('external references, stale edits and privacy changes stop shared moves',async()=>{
 const {plugin,naming,ref,pdf,book,dest,source}=movingFixture();
 const plan=await naming.planPaperMove(ref,dest);
 plugin.app.metadataCache.resolvedLinks={'Other.md':{[source]:1}};
 await assert.rejects(naming.apply(plan),/outside note/);
 plugin.app.metadataCache.resolvedLinks={};
 book.data+='Later edit';
 await assert.rejects(naming.apply(plan),/changed/);
 await assert.rejects(writes(plugin).movePaper(pdf,root+'/Drafts/PDFs/Tree.pdf'),/same paper/);
 assert.equal(pdf.path,source);
});
test('interrupted shared move rolls back both files and reference before retry',async()=>{
 const {naming,ref,pdf,book,dest,source,note,vault,log}=movingFixture();
 const original=ref.data,process=vault.process;
 vault.process=(file,fn)=>{if(file===book)throw Error('disk full');return process(file,fn);};
 await assert.rejects(naming.apply(await naming.planPaperMove(ref,dest)),/Original paths restored/);
 assert.equal(ref.path,note);assert.equal(pdf.path,source);assert.equal(ref.data,original);
 assert.equal(JSON.parse(log.get(naming.journalPath())).phase,'rolled back');
});

async function exchange(target,insensitive=false){
 const h=movingFixture(),{naming,vault,files,ref,pdf,book,plugin}=h;
 const put=(name,data)=>{const f={path:root+'/'+name,extension:name.split('.').pop(),data};files.set(f.path,f);return f;};
 const second=put('Papers/Bird.pdf',Buffer.from('second paper'));
 const other=put('References/Bird.md','---\nrecord_kind: reading\ntitle: Bird\nsource_pdf: '+second.path+'\n---\nSecond note');
 const comment=put('Annotations/Tree/A.md','---\ntype: research-annotation\nsource_pdf: '+pdf.path+'\nsource_link: '+pdf.path+'#page=2&annotation=4R\n---\nObservation');
 const result=put('Results/Tree/B.md','---\ntype: research-result\nreference: '+ref.path+'\nsource_annotation: '+comment.path+'\nsource_pdf: '+pdf.path+'\n---\nArgument');
 const list=put('Citation lists/List.md','---\ntype: research-citation-list\npaper_ids: ["one","two"]\n---\n[['+ref.path+'|first]] [['+other.path+'|second]]');
 if(insensitive){
  vault.getAbstractFileByPathInsensitive=name=>[...files.values()].find(f=>f.path.toLowerCase()===name.toLowerCase());
  const exists=vault.adapter.exists;
  vault.adapter.exists=name=>exists(name)||!!vault.getAbstractFileByPathInsensitive(name);
 }
 const rename=vault.rename;
 vault.rename=(f,to)=>{
  assert(!files.has(to)&&!vault.getAbstractFileByPathInsensitive?.(to),'occupied target');
  rename(f,to);
 };
 const pairs=[[pdf,target+'.pdf'],[ref,target+'.md']];
 if(target==='Bird')pairs.push([second,'Tree.pdf'],[other,'Tree.md']);
 if(target==='Cycle'){
  const third=put('Papers/Cloud.pdf',Buffer.from('third paper'));
  const thirdRef=put('References/Cloud.md','---\nrecord_kind: reading\ntitle: Cloud\nsource_pdf: '+third.path+'\n---\nThird note');
  pairs.splice(0,pairs.length,[pdf,'Bird.pdf'],[second,'Cloud.pdf'],[third,'Tree.pdf'],[ref,'Bird.md'],[other,'Cloud.md'],[thirdRef,'Tree.md']);
 }
 if(target==='Chain')pairs.splice(0,pairs.length,[pdf,'Bird.pdf'],[second,'Cloud.pdf'],[ref,'Bird.md'],[other,'Cloud.md']);
 const plan={id:'fixture',moves:pairs.map(([f,t])=>({from:f.path,to:f.path.replace(/[^/]+$/,t)})),records:await naming.records(),groups:[],titles:[],links:{}};
 return {...h,plan,comment,result,list,second,other};
}
for(const target of ['tree','Bird','Chain'])test('shared library preserves identity and links during '+target,async()=>{
 const h=await exchange(target,true),{naming,plan,pdf,ref,book,plugin,comment,result,list,second,other,files}=h;
 const out=await naming.apply(plan);
 assert.equal(out.moves,plan.moves.length);
 assert.equal(pdf.path,plan.moves[0].to);
 assert.equal(plugin.fields(ref).source_pdf,pdf.path);
 assert.equal(plugin.fields(other).source_pdf,second.path);
 assert.equal(plugin.fields(comment).source_link,pdf.path+'#page=2&annotation=4R');
 assert.equal(plugin.fields(result).reference,ref.path);
 assert.equal(plugin.fields(result).source_pdf,pdf.path);
 assert.deepEqual(plugin.fields(list).paper_ids,['one','two']);
 assert(list.data.includes('[['+ref.path+'|first]] [['+other.path+'|second]]'));
 assert(book.data.includes('[['+ref.path+'|source]]'));
 assert.equal(files.get(pdf.path).data,bytes);
 assert.equal(String(files.get(second.path).data),'second paper');
 assert(![...files.keys()].some(k=>k.includes('rl-move-')));
 assert.equal(files.get('Papers/Tree.pdf').data,'untouched');
});
test('new paper folders return the Unicode spelling registered by Obsidian',async()=>{
 const {plugin,vault,files}=movingFixture(),create=vault.createFolder;
 vault.createFolder=path=>create(path.normalize('NFC'));
 const parent=root+'/Papers',ctx={plugin,app:plugin.app,paperFolderRoot:()=>parent};
 const path=await require('../src/projects').prototype.createPaperFolder.call(ctx,'*','Cafe\u0301');
 assert.equal(path,parent+'/Café');
 assert.equal(files.get(path).path,path);
});
test('a shared rename rewrites a real link but leaves fenced CRLF examples untouched',async()=>{
 const {naming,plan,book,note,ref}=await exchange('Azure');
 const old='[['+note+'|example]]',examples=['~~~md',old,'~~~','\x60\x60\x60',old,'\x60\x60\x60'].join('\r\n');
 book.data=['---','type: research-note','---',old,examples,''].join('\r\n');
 const original=book.data;
 plan.records=await naming.records();
 await naming.apply(plan);
 assert.equal(book.data,original.replace(note,ref.path));
});
test('a normalizing provider moves both files and uses the registered spelling in links',async()=>{
 const {naming,plan,vault,pdf,ref,plugin,comment,result,log}=await exchange('Cafe\u0301');
 const rename=vault.rename;
 vault.rename=(f,to)=>rename(f,to.normalize('NFC'));
 await naming.apply(plan);
 assert.equal(pdf.path,root+'/Papers/Café.pdf');
 assert.equal(ref.path,root+'/References/Café.md');
 assert.equal(plugin.fields(ref).source_pdf,pdf.path);
 assert.equal(plugin.fields(comment).source_link,pdf.path+'#page=2&annotation=4R');
 assert.equal(plugin.fields(result).reference,ref.path);
 assert.equal(JSON.parse(log.get(naming.journalPath())).moves[0].to,pdf.path);
 assert.equal(plan.moves[0].to,root+'/Papers/Cafe\u0301.pdf');
});
test('a failure after a normalized rename restores both originals and verifies their bytes',async()=>{
 const {vault,naming,plan,log,pdf,ref,source,note}=await exchange('Cafe\u0301');
 const rename=vault.rename,original=ref.data;
 vault.rename=(f,to)=>{if(f===ref)throw Error('interrupted');rename(f,to.normalize('NFC'));};
 await assert.rejects(naming.apply(plan),/Original paths restored.*interrupted/);
 assert.equal(pdf.path,source);
 assert.equal(ref.path,note);
 assert.equal(ref.data,original);
 assert.equal(pdf.data,bytes);
 assert.equal(JSON.parse(log.get(naming.journalPath())).phase,'rolled back');
});
test('rollback never reports success after an unexpected rename, replacement or changed PDF',async()=>{
 for(const failure of ['rename','replacement','bytes']){
  const {vault,naming,plan,log,pdf,ref,source,files}=await exchange('Azure');
  const rename=vault.rename;
  vault.rename=(f,to)=>{
   if(f===ref)throw Error('interrupted');
   rename(f,failure==='rename'?to.replace('Azure','Other'):to);
   if(to===source&&failure==='bytes')f.data=Buffer.from('changed');
   if(to===source&&failure==='replacement')files.set(source,{...f});
  };
  await assert.rejects(naming.apply(plan),/Keep the naming journal/);
  const journal=JSON.parse(log.get(naming.journalPath()));
  assert.equal(journal.phase,'recovery needed');
  assert.equal(journal.moves[0].current,pdf.path);
  if(failure==='rename')assert.equal(pdf.path,root+'/Papers/Other.pdf');
 }
});
test('a provider failure after each staging or final rename rolls back a swap',async()=>{
 for(let at=1;at<=8;at++){
  const {vault,files,naming,plan,log}=await exchange('Bird',true),rename=vault.rename;
  const original=[...files].filter(([,f])=>!f.children).map(([path,f])=>[path,f,f.data]);
  let count=0;
  vault.rename=(f,to)=>{rename(f,to);if(++count===at)throw Error('interrupted');};
  await assert.rejects(naming.apply(plan),/Original paths restored/);
  for(const [path,f,data] of original){assert.equal(files.get(path),f);assert.equal(f.data,data);}
  assert.equal(JSON.parse(log.get(naming.journalPath())).phase,'rolled back');
 }
});
test('a foreign case collision and duplicate targets stop before any file moves',async()=>{
 for(const clash of ['unrelated','duplicate']){
  const {naming,plan,pdf,source,vault,log}=await exchange('Bird',true);
  plan.moves[0].to=clash==='duplicate'?plan.moves[2].to.toUpperCase().replace(/^.*PAPERS\//,root+'/Papers/'):root+'/Papers/foreign.pdf';
  if(clash==='unrelated')vault.create(root+'/Papers/Foreign.pdf','unrelated');
  await assert.rejects(naming.apply(plan),/unavailable/);
  assert.equal(pdf.path,source);assert.equal(log.size,0);
 }
});

test('the real preview handles a case-only correction and then has nothing left to move',async()=>{
 const {naming,pdf,ref,files,vault,book}=movingFixture();
 vault.getAbstractFileByPathInsensitive=name=>[...files.values()].find(f=>f.path.toLowerCase()===name.toLowerCase());
 await naming.apply(await naming.plan());
 const canonical=pdf.path;
 await vault.rename(pdf,canonical.toLowerCase().replace(/^.*papers\//,root+'/Papers/'));
 ref.data=ref.data.replace(canonical,pdf.path);
 book.data+='\n[['+pdf.path+']]';
 const plan=await naming.plan();
 assert(plan.moves.some(m=>m.from===pdf.path&&m.to===canonical));
 await naming.apply(plan);
 assert.equal(pdf.path,canonical);
 assert.deepEqual((await naming.plan()).moves,[]);
});
test('an ordinary folder move preserves code and rebases relative links to stationary notes',async()=>{
 const {naming,ref,dest,book,source}=movingFixture();
 const example='~~~md\n[['+source+']]\n~~~\n'+String.fromCharCode(96)+'[['+source+']]'+String.fromCharCode(96);
 book.data+='\n'+example;
 ref.data+='\n[idea](../Notes/Idea.md#thought)';
 await naming.apply(await naming.planPaperMove(ref,dest));
 assert(ref.data.endsWith('[idea](../../../Notes/Idea.md#thought)'));
 assert(book.data.endsWith(example));
});
test('rollback of link updates after a shared swap restores every original byte',async()=>{
 const {naming,vault,plan,files,result}=await exchange('Bird',true);
 const originals=[...files].filter(([,f])=>!f.children).map(([p,f])=>[p,f,f.data]);
 const process=vault.process;
 let injected=false;
 vault.process=(file,fn)=>{
  process(file,fn);
  if(file===result&&!injected){injected=true;throw Error('provider error after save');}
 };
 await assert.rejects(naming.apply(plan),/Original paths restored/);
 assert(injected);
 for(const [p,f,data] of originals){assert.equal(files.get(p),f);assert.equal(f.data,data);}
});
test('recovery checks an unexpected provider path and records the verified final locations',async()=>{
 const {naming,plan,pdf,source,ref,note,vault,files,log}=await exchange('Azure');
 const rename=vault.rename;
 vault.rename=(f,to)=>rename(f,to.replace('Azure','Other spelling'));
 await assert.rejects(naming.apply(plan),/Keep the naming journal/);
 const saved=await naming.interrupted(),unexpected=pdf.path;
 assert.equal(saved.data.moves[0].current,unexpected);
 rename(pdf,source);
 const duplicate={...pdf,path:unexpected};
 files.set(unexpected,duplicate);
 await assert.rejects(naming.verifyOriginals(saved),/remaining copy/);
 assert.equal(files.get(unexpected),duplicate);
 files.delete(unexpected);
 const read=vault.read;
 vault.read=f=>{
  if(f===ref)files.set(source,{...pdf});
  return read(f);
 };
 await assert.rejects(naming.verifyOriginals(saved),/moved or was replaced/);
 files.set(source,pdf);vault.read=read;
 await naming.verifyOriginals(saved);
 const final=JSON.parse(log.get(naming.journalPath()));
 assert.equal(final.phase,'rolled back');
 assert.deepEqual(final.moves.map(m=>m.current),[source,note]);
});
test('unfinished moves block a second operation and require verified originals after restart',async()=>{
 const {naming,plan,plugin,pdf,source,vault,log,ref}=await exchange('Bird',true);
 const rename=vault.rename;
 let count=0;
 vault.rename=(f,to)=>{if(count++>0)throw Error('offline');rename(f,to);};
 await assert.rejects(naming.apply(plan),/interrupted/);
 const restarted=new (require('../src/naming'))(plugin);
 const entry=await restarted.interrupted();
 assert.equal(entry.data.phase,'recovery needed');
 assert.equal(entry.data.moves[0].stage,pdf.path);
 assert.equal(plugin.paperImport.eligible(pdf),false);
 await assert.rejects(restarted.apply(plan),/unfinished/);
 await assert.rejects(restarted.verifyOriginals(entry),/Restore/);
 rename(pdf,source);
 const original=ref.data;ref.data+='new edit';
 await assert.rejects(restarted.verifyOriginals(entry),/does not match/);
 assert.equal(ref.data,original+'new edit');
 ref.data=original;
 log.set(naming.journalPath(),entry.raw+' ');
 await assert.rejects(restarted.verifyOriginals(entry),/journal changed/);
 await restarted.verifyOriginals(await restarted.interrupted());
 assert.equal(await restarted.interrupted(),null);
});
for(const target of ['Bird','Cycle'])test('on-disk shared '+(target==='Cycle'?'three-way cycle':'swap')+' preserves PDF bytes and unrelated files',async t=>{
 const path=require('node:path'),base=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'library-move-'));
 t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
 const {files,naming,plan,vault,pdf,second,ref}=await exchange(target);
 const disk=name=>path.join(base,name);
 for(const [name,f] of files){
  fs.mkdirSync(disk(f.children?name:path.dirname(name)),{recursive:true});
  if(!f.children)fs.writeFileSync(disk(name),f.data);
 }
 for(const dir of ['Papers','References']){
  const path=root+'/'+dir;
  if(!files.has(path))files.set(path,{path,children:[]});
 }
 const {rename,process,createFolder}=vault;
 vault.adapter.getBasePath=()=>base;
 vault.createFolder=p=>{fs.mkdirSync(disk(p),{recursive:true});return createFolder(p);};
 vault.readBinary=f=>fs.readFileSync(disk(f.path));
 vault.read=f=>fs.readFileSync(disk(f.path),'utf8');
 vault.rename=(f,to)=>{assert(!fs.existsSync(disk(to)));fs.renameSync(disk(f.path),disk(to));rename(f,to);};
 vault.process=(f,fn)=>{process(f,fn);fs.writeFileSync(disk(f.path),f.data);};
 await naming.apply(plan);
 assert.deepEqual(vault.readBinary(pdf),bytes);
 assert.equal(String(vault.readBinary(second)),'second paper');
 assert(vault.read(ref).includes(pdf.path));
 if(target==='Cycle'){
  for(const [paper,value] of [['Tree','third paper'],['Bird',bytes],['Cloud','second paper']]){
   const path=root+'/Papers/'+paper+'.pdf';
   assert.deepEqual(fs.readFileSync(disk(path)),Buffer.from(value));
   const note=fs.readFileSync(disk(root+'/References/'+paper+'.md'),'utf8');
   assert.equal(parseYaml(note.split('---')[1].trim()).source_pdf,path);
  }
  for(const dir of ['Papers','References'])assert(!fs.readdirSync(disk(root+'/'+dir)).some(name=>name.startsWith('rl-move-')));
 }
 assert.equal(fs.readFileSync(disk('Papers/Tree.pdf'),'utf8'),'untouched');
});

test('truncated rename journal pauses moves without overwriting recovery evidence',async()=>{
 const {naming,plan,log,pdf,source}=await exchange('Bird');
 log.set(naming.journalPath(),'{');
 const state=await naming.interrupted();
 assert.equal(state.data.damaged,true);
 await assert.rejects(naming.verifyOriginals(state));
 await assert.rejects(naming.apply(plan),/Library Health/);
 assert.equal(log.get(naming.journalPath()),'{');
 assert.equal(pdf.path,source);
});
test('swaps preserve literal links in long code spans and fences',async()=>{
 const {naming,plan,book,ref}=await exchange('Bird',true);
 const old='[['+ref.path+']]',literal='\n\x60\x60'+old+'\x60\x60\n~~~~\n'+old+'\n~~~~';
 book.data+=literal+'\n'+old;
 plan.records=await naming.records();
 await naming.apply(plan);
 assert.ok(book.data.endsWith(literal+'\n[['+ref.path+']]'));
});
test('failed first journal readback leaves every file in place and permits retry',async()=>{
 const {naming,ref,dest,vault,log,pdf,source}=movingFixture(),plan=await naming.planPaperMove(ref,dest);
 const read=vault.adapter.read;
 let once=true;
 vault.adapter.read=name=>{if(once){once=false;throw Error('readback');}return read(name);};
 await assert.rejects(naming.apply(plan),/readback/);
 assert.equal(pdf.path,source);
 assert.equal(JSON.parse(log.get(naming.journalPath())).phase,'rolled back');
 await naming.apply(plan);
 assert.equal(pdf.path,dest+'/Tree.pdf');
});
test('uppercase Markdown and Unicode aliases verify without accepting an extra copy',async()=>{
 const {naming,book,vault,files,log}=movingFixture();
 const name=root+'/Notes/Café.MD',to=name.normalize('NFD');
 vault.rename(book,to);
 const data={phase:'moving',root,moves:[{from:name,to}],originals:[[name,require('crypto').createHash('sha256').update(book.data).digest('hex')]]};
 log.set(naming.journalPath(),JSON.stringify(data));
 const saved=await naming.interrupted();
 files.set(name,{...book,path:name});
 await assert.rejects(naming.verifyOriginals(saved),/remaining copy/);
 files.delete(name);
 await naming.verifyOriginals(saved);
 assert.equal(await naming.interrupted(),null);
});
test('escaped short links, CRLF, code examples and merge receipts survive a shared move',async()=>{
 const {plugin,naming,ref,dest,pdf,source}=movingFixture();
 const resolve=plugin.app.metadataCache.getFirstLinkpathDest;
 plugin.app.metadataCache.getFirstLinkpathDest=(n,p)=>n==='Tree.pdf'?pdf:resolve(n,p);
 plugin.app.metadataCache.resolvedLinks={[ref.path]:{[source]:1}};
 const literal=String.fromCharCode(96).repeat(2)+'[[Tree.pdf]]'+String.fromCharCode(96).repeat(2);
 ref.data=ref.data.replace(/\n/g,'\r\n')+'\r\n| [[Tree.pdf\\|source]] |\r\n'+literal;
 const receipt={mapping:{input:source},records:[{target:source}]};
 plugin.pdfAnnotations.data.libraryMergeReceipts={one:receipt};
 await naming.apply(await naming.planPaperMove(ref,dest));
 assert(ref.data.includes('[['+pdf.path+'\\|source]]'));
 assert(!/(?<!\r)\n/.test(ref.data));
 assert(ref.data.endsWith(literal));
 assert.equal(receipt.mapping.input,pdf.path);assert.equal(receipt.records[0].target,pdf.path);
});
test('updated source_pdf alone cannot hide an unresolved incoming link',async()=>{
 const {plugin,naming,ref,dest,source,pdf}=movingFixture();
 plugin.app.metadataCache.resolvedLinks={[ref.path]:{[source]:1}};
 ref.data+='\n[reference][paper]\n[paper]: Tree.pdf';
 await assert.rejects(naming.apply(await naming.planPaperMove(ref,dest)),/cannot be moved/);
 assert.equal(pdf.path,source);
});
test('rollback cleans new empty folders, restores receipts and refreshes the old index',async()=>{
 const {plugin,naming,ref,dest,vault,files,note,source}=movingFixture();
 const indexed=new Map(),removed=[];
 vault.adapter.rmdir=(dir,recursive)=>{
  assert.equal(recursive,false);
  assert(![...files.keys()].some(p=>p.startsWith(dir+'/')));
  removed.push(dir);files.delete(dir);
 };
 plugin.pdfAnnotations.data.libraryMergeReceipts={a:{mapping:{key:source}}};
 let fail=true;
 plugin.searchReview={forget:path=>indexed.delete(path),indexFile:f=>indexed.set(f.path,f.data),emit(){if(fail){fail=false;throw Error('index failure');}}};
 await assert.rejects(naming.apply(await naming.planPaperMove(ref,dest)),/Original paths restored/);
 assert.equal(indexed.get(note),ref.data);assert(!indexed.has(root+'/References/Research/Trees/Tree.md'));
 assert.equal(plugin.pdfAnnotations.data.libraryMergeReceipts.a.mapping.key,source);
 assert(removed.includes(root+'/References/Research/Trees'));assert(files.has(dest));
});
test('foreign paths cannot authorize lookups, citations or annotation metadata reads',async()=>{
 const {plugin,service}=fixture(),m={recordKind:'reading',source_pdf:'Papers/Tree.pdf',id:'outside'};
 let requests=0;
 service.get=async()=>{requests++;throw Error('unexpected request');};
 await assert.rejects(service.sourcePage('https://example.invalid',m),/classification/);
 assert.equal(requests,0);
 assert.equal(new Citations(plugin).paperId(m,{path:'References/Tree.md'}),null);
 plugin.fields=()=>assert.fail('foreign metadata');
 assert.throws(()=>new Annotations(plugin).attachReference({},'References/Tree.md'),/library/);
});
test('a dedicated rename cannot overwrite a journal that synced after the initial review',async()=>{
 const {plugin,vault,files,add}=fixture(dedicated),naming=new (require('../src/naming'))(plugin);
 plugin.manifest={dir:'.obsidian/plugins/test'};
 const path='Annotations/Orbit.md',file=add(path,'Original'),to='Annotations/Leaf.md';
 add('Annotations');
 const prior=JSON.stringify({phase:'complete'}),newer=JSON.stringify({phase:'moving',id:'other'});
 const journal=naming.journalPath(),log=new Map([[journal,prior]]);
 Object.assign(vault.adapter,{exists:n=>files.has(n)||log.has(n),write:(n,t)=>log.set(n,t),read:n=>log.get(n),rmdir:p=>files.delete(p)});
 let moved=false;
 plugin.app.fileManager={renameFile:()=>{moved=true;throw Error('unexpected move');}};
 plugin.pdfAnnotations.deletions={idle(){log.set(journal,newer);},save(){}};
 const plan={id:'orbit',moves:[{from:path,to}],titles:[],groups:[],records:[]};
 await assert.rejects(naming.apply(plan),/changed/i);
 assert.equal(log.get(journal),newer);assert.equal(moved,false);
 assert.equal(file.path,path);assert.equal(file.data,'Original');
 assert(![...files.keys()].some(p=>p.startsWith('_Naming staging')));
});
test('dedicated rollback preserves literal dollar headings and CRLF, removes staging and reindexes',async()=>{
 const {plugin,vault,add,files}=fixture(dedicated),naming=new (require('../src/naming'))(plugin);
 const before='Price $& and $$',after='Revised',path='Annotations/Old.MD',to='Annotations/New.md';
 const original='---\r\ntype: research-annotation\r\nannotation_title: '+before+'\r\n---\r\n# '+before+'\r\n';
 const file=add(path,original),log=new Map(),indexed=new Map();
 add('Annotations');
 plugin.manifest={dir:'.obsidian/plugins/custom'};
 plugin.app.metadataCache={getFirstLinkpathDest:()=>null};
 plugin.app.fileManager={renameFile:vault.rename,processFrontMatter:(f,fn)=>{
  const m=parseYaml(f.data.split('---')[1].trim());fn(m);
  f.data='---\r\n'+Object.entries(m).map(([k,v])=>k+': '+v).join('\r\n')+'\r\n---'+f.data.split('---')[2];
 }};
 Object.assign(vault.adapter,{exists:n=>files.has(n)||log.has(n),write:(n,t)=>log.set(n,t),read:n=>log.get(n),rmdir:p=>files.delete(p)});
 vault.getFiles=()=>[...files.values()].filter(f=>!f.children);
 plugin.pdfAnnotations.deletions={idle(){},save(){}};
 let fail=true;
 plugin.searchReview={forget:p=>indexed.delete(p),indexFile:f=>indexed.set(f.path,f.data),emit(){if(fail){fail=false;throw Error('index');}}};
 const plan={id:require('crypto').randomUUID(),moves:[{from:path,to}],titles:[{path,before,after}],groups:[],links:{},records:[{file,path,raw:original,m:parseYaml(original.split('---')[1].trim())}]};
 await assert.rejects(naming.apply(plan),/original paths were restored/);
 assert.equal(file.data,original);assert.equal(indexed.get(path),original);assert(!indexed.has(to));
 assert(![...files.keys()].some(p=>p.startsWith('_Naming staging')));
 assert.equal(JSON.parse(log.get(naming.journalPath())).phase,'rolled back');
});

test('LaTeX respects section ownership, exports hypotheses and emits nested proofs once',async()=>{
 const {plugin:p,add}=fixture();
 const body=['## Statement','Claim','','### Proof','PUBLICPROOF','## Hypotheses','COMPACTNESS',
  '## My work','Personal','### Proof','DRAFTPROOF','### Case split','CASEONLY',
  '### Statement','DRAFTCLAIM','## Source','[[Original]]','### Assumptions and conventions','FINITEONLY'].join('\r\n');
 const note=add(nested.paths.results+'/Example.md',body);
 p.citations={catalog:()=>({papers:[]})};p.referenceFor=()=>null;
 p.searchReview={indexFile:async()=>{},entry:()=>({file:note,title:'Example',type:'result',
  m:{type:'research-result',selection:'accepted'}})};
 for(const work of [false,true]){
  const {text,warnings}=await mod.exports.prepare(p,[note],work);
  for(const token of ['PUBLICPROOF','COMPACTNESS','FINITEONLY'])assert.equal(text.split(token).length,2);
  for(const token of ['Personal','DRAFTPROOF','CASEONLY','DRAFTCLAIM'])assert.equal(text.split(token).length,work?2:1);
  assert.equal(warnings.some(x=>x.includes('personal work')),work);
  if(work)assert.match(text,/Proof \(draft\)\}\s+DRAFTPROOF/);
 }
});

test('LaTeX export preserves result mathematics, resolves its citation and excludes My work by default',async()=>{
 const {plugin:p,add}=fixture();
 const equation=String.raw`\begin{align}
a_{12} &= \frac{x^2}{y_1} \\
b_n &= \begin{cases}u_1 & v^2 \\ w_3 & z^4\end{cases}
\end{align}`;
 const note=add(nested.paths.results+'/Finite groups.md',
  '## Statement\nThe result follows from the construction.\n\n'+equation+
  '\n\nSL₂(𝔽ₚ) acts transitively; see \\cite{Orbit}.\n\n## My work\n### Proof\nPRIVATE_DRAFT_PROOF');
 const reference=add(nested.paths.references+'/Orbit.md',
  '---\ntitle: Finite group actions\ncitekey: Orbit\nbibliography_version: 1\n---\n');
 const paper={file:reference,title:'Finite group actions',key:'paper:Orbit'};
 p.citations={catalog:()=>({papers:[paper],byKey:new Map([[paper.key,paper]])}),
  build:async keys=>({text:'',sources:keys.map(()=>paper)})};
 p.referenceFor=path=>path===reference.path?reference:null;
 p.searchReview={indexFile:async()=>{},entry:()=>({file:note,title:'Finite groups',type:'result',
  m:{type:'research-result',selection:'accepted'}})};
 const result=await mod.exports.prepare(p,[note],false);
 assert.equal(result.text.split(equation).length-1,1);
 assert.equal(result.text.split('$\\mathrm{SL}_{2}(\\mathbb{F}_{p})$').length-1,1);
 assert.equal(result.text.split('\\cite{Orbit}').length-1,1);
 assert.match(result.text,/\\bibitem\{Orbit\}/);
 assert.equal(result.count,1);
 assert(!result.text.includes('PRIVATE_DRAFT_PROOF'));
});
