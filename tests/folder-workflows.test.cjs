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
  fields:f=>parseYaml(f.data.match(/^---\n([\s\S]*?)\n---/)?.[1]||''),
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
