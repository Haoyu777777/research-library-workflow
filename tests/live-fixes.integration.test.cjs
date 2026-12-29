const {test}=require('node:test');
const assert=require('node:assert/strict');
const Module=require('node:module');
const {inFolder}=require('../src/library-scope');
const Status=require('../src/result-status');

// Simulate host elements and controls. Keep parent links and move (not copy)
// existing children so repeated renders and detached tabs behave like the DOM.
class Element {
 constructor(tag='div',{text='',attr={},cls=''}={}){
  Object.assign(this,{tag,text,attrs:{...attr},cls,children:[],listeners:{},style:{},dataset:{},value:''});
 }
 get isConnected(){return this.parentElement?.isConnected??!!this.attached;}
 setText(value){this.text=value;}
 setAttribute(name,value){if(name==='class')this.cls=value;else this.attrs[name]=value;}
 addClass(...names){this.cls=[...new Set([...this.cls.split(' '),...names].filter(Boolean))].join(' ');}
 cloneNode(){return new Element(this.tag,{cls:this.cls,attr:this.attrs});}
 get attributes(){return Object.entries({...this.attrs,class:this.cls}).map(([name,value])=>({name,value}));}
 getAttribute(name){return name==='class'?this.cls:this.attrs[name];}
 hasAttribute(name){return this.getAttribute(name)!==undefined;}
 removeAttribute(name){delete this.attrs[name];}
 get childNodes(){return this.children;}
 get innerHTML(){
  const serialize=e=>[e.tag,e.text,e.attributes,e.children.map(serialize)];
  return JSON.stringify(this.children.map(serialize));
 }
 addEventListener(event,fn){this.listeners[event]=fn;}
 fire(event){return this.listeners[event]({target:this});}
 remove(){
  const parent=this.parentElement;
  if(parent)parent.children.splice(parent.children.indexOf(this),1);
  this.parentElement=null;
 }
 appendChild(child){child.remove();child.parentElement=this;this.children.push(child);return child;}
 empty(){for(const child of [...this.children])child.remove();}
 replaceChildren(...children){this.empty();for(const child of children)this.appendChild(child);}
 createEl(tag,options){return this.appendChild(new Element(tag,options));}
 createDiv(options){return this.createEl('div',options);}
 createSpan(options){return this.createEl('span',options);}
 all(){return [this,...this.children.flatMap(child=>child.all())];}
 labels(){return this.all().filter(e=>!e.hidden).map(e=>e.text).filter(Boolean);}
}
class Control {
 constructor(host,tag='button'){
  this.el=host.createEl(tag);
  this[{button:'buttonEl',input:'inputEl',select:'selectEl',toggle:'toggleEl'}[tag]]=this.el;
 }
 setDisabled(disabled){this.el.disabled=disabled;return this;}
 setButtonText(label){this.el.setText(label);return this;}
 setCta(){return this;}
 setValue(value){this.el.value=value;return this;}
 getValue(){return this.el.value;}
 addOption(value,text){this.el.createEl('option',{text}).value=value;return this;}
 addOptions(options){for(const [key,text] of Object.entries(options))this.addOption(key,text);return this;}
 onChange(fn){this.el.addEventListener('change',()=>fn(this.el.value));return this;}
 onClick(fn){this.el.addEventListener('click',fn);return this;}
}
class Setting {
 constructor(host){this.settingEl=host.createDiv();this.controlEl=this.settingEl.createDiv();}
 setName(){return this;}
 setDesc(){return this;}
 addButton(fn){fn(new Control(this.controlEl));return this;}
 addDropdown(fn){fn(new Control(this.controlEl,'select'));return this;}
 addText(fn){fn(new Control(this.controlEl,'input'));return this;}
 addToggle(fn){fn(new Control(this.controlEl,'toggle'));return this;}
}
class Modal {
 constructor(app){this.app=app;this.modalEl=new Element();this.titleEl=this.modalEl.createDiv();this.contentEl=this.modalEl.createDiv();}
 open(){this.opened=this.onOpen();}
}
class MarkdownRenderChild {
 callbacks=[];
 register(fn){this.callbacks.push(fn);}
 registerEvent(){}
 unload(){for(const fn of this.callbacks)fn();}
}
const host=new Proxy({parseYaml:JSON.parse,MarkdownRenderChild,Modal,Setting,ButtonComponent:Control,loadPdfJs:async()=>{}},{get:(obj,key)=>obj[key]??class {}});
const original=Module._load;
let Library,PaperImport,Citations,SearchReview;
try{
 Module._load=function(id,...args){return id==='obsidian'?host:original.call(this,id,...args);};
 Library=require('../src/main');
 Citations=require('../src/citations');
 SearchReview=require('../src/search-review');
 PaperImport=require('../src/paper-import');
}finally{Module._load=original;}

function library(){
 const jobs=[];
 const app={vault:{getAllLoadedFiles:()=>[],getAbstractFileByPath:()=>null}};
 return Object.assign(Object.create(Library.prototype),{
  app,libraryScope:inFolder('Work/Study'),jobs,run(fn){const job=fn();jobs.push(job);return job;},
  references:()=>[],fields:file=>file?.m||{},projects:{active:()=>'*',all:()=>[]},actionMenu(){}
 });
}

// Replay the text runs of the fictional Orbit-named.pdf, including separate
// separators, spaces and a numeric-only run. CI needs no PDF.js installation.
function orbitFixture(){
 const line=(str,y,height,x=58)=>({str,height,transform:[height,0,0,height,x,y]});
 const items=[line('Orbit bounds for paper moons',740,22),line('',706,0),
  line('Aster Vale and Nori Elm',706,13),line(' ',706,0,196.71),line('|',706,13,211.166),
  line(' ',706,0,214.546),line('2025',706,13,229.002),line(' ',706,0,257.914),
  line('|',706,13,272.37),line(' ',706,0,275.75),line('Fictional research',706,13,290.206),
  line('',633,0),line('Lemma 1. Every blue orbit has at most seven rings.',633,16),
  line('',578,0),line('Proof. Count one ring for each fictional day of the week.',578,14),
  line('An amber orbit may have an eighth ring.',523,14),line('Question. Which assumption excludes the amber orbit?',450,14)];
 const doc={numPages:2,getMetadata:async()=>({info:{}}),getPage:async()=>({getTextContent:async()=>({items})}),destroy:async()=>{}};
 return {bytes:Buffer.from('%PDF-fixture'),pdfjsLib:{getDocument:()=>({promise:Promise.resolve(doc)})}};
}
async function dialogFor(t){
 const {bytes,pdfjsLib}=await orbitFixture();
 globalThis.window={pdfjsLib};t.after(()=>{delete globalThis.window;});
 const p=library(),service=new PaperImport(p);
 service.open();
 const [dialog]=service.dialogs;
 t.after(()=>dialog.onClose());
 await dialog.opened;
 const choose=async()=>{
  dialog.fileInput.files=[{name:'Orbit-named.pdf',arrayBuffer:async()=>Uint8Array.from(bytes).buffer}];
  dialog.fileInput.fire('change');
  await p.jobs.at(-1);
  assert(dialog.bytes,dialog.status.text);
 };
 await choose();
 return {dialog,choose};
}
test('Add paper carries the split printed byline through inspection, review and metadata',async t=>{
 const {dialog:d}=await dialogFor(t);
 assert.equal(d.controls.authors.input.value,'Aster Vale\nNori Elm');
 assert.equal(d.controls.year.input.value,'2025');
 assert.equal(d.yearKindControl.getValue(),'document-date');
 assert.deepEqual(d.summaryEl.labels().slice(0,3),['Orbit bounds for paper moons','Aster Vale · Nori Elm','2025 · Local copy']);
 const saved=d.meta();
 assert.equal(saved.yearKind,'document-date');
 assert.deepEqual(saved.author,[{literal:'Aster Vale'},{literal:'Nori Elm'}]);
 assert.equal(saved.importReview.confirmed,false);
});
test('Add paper refreshes status, destination and online controls on type changes and PDF replacement',async t=>{
 const {dialog:d,choose}=await dialogFor(t);
 const picker=d.typeControl.selectEl;
 const change=kind=>{assert(!picker.disabled);picker.value=kind;picker.fire('change');};
 const prompt=/choose a document type/i;
 assert.match(d.status.text,prompt);
 for(const kind of ['reading','draft','reading']){
  change(kind);
  assert.doesNotMatch(d.status.text,prompt);
  assert.doesNotMatch(d.saveFeedback.text,prompt);
  assert.equal(d.lookupButton.buttonEl.disabled,kind==='draft');
  assert.equal(d.destinationControl.getValue(),kind==='draft'?'Work/Study/Drafts/PDFs':'Work/Study/Papers');
 }
 change('unclassified');
 assert.match(d.status.text,prompt);
 change('reading');
 await choose();
 assert.equal(picker.value,'unclassified');
 assert.match(d.status.text,prompt);
 assert(d.lookupButton.buttonEl.disabled);
});

function click(root,label){
 const button=root.all().find(e=>e.tag==='button'&&e.text===label);
 assert(button,'Missing button '+label);
 return button.fire('click');
}
test('Home finishes indexing in a detached tab and keeps the latest panel through repeated switches',async()=>{
 const p=library(),root=new Element();
 root.attached=true;
 let finish;
 const note='Amber orbit comparison',result='Blue orbit bound';
 p.homeState={tab:'Notebook',q:''};
 p.maintenance={healthButton(){}};
 p.searchReview={ready:new Promise(resolve=>{finish=resolve;}),failures:new Set(),
  search:()=>[{m:{type:'research-note'},title:note,file:{}}]};
 p.notebook={categoryLabel:()=>'Idea',order:()=>0};
 p.resultsLibrary={saved:()=>[{heading:result,entry:{m:{source_page:1}},work:{labels:[]}}]};
 await p.render('home',root,'Work/Study/Home.md',{});
 assert(root.labels().includes('Loading library…'));
 click(root,'Results');
 root.attached=false;
 finish();
 await Promise.all(p.jobs);
 root.attached=true;
 for(const panel of ['Results','Notebook','Results','Notebook']){
  const expected=panel==='Results'?result:note;
  assert(!root.labels().includes('Loading library…'));
  assert.deepEqual(root.labels().filter(text=>text===note||text===result),[expected]);
  click(root,panel==='Results'?'Notebook':'Results');
 }
});

test('Result page shows a single toolbar status through checking and editing while retaining the source action',async()=>{
 const p=library(),root=new Element();
 const file={extension:'md',path:'Work/Study/Results/Blue.md',m:{type:'research-result',
  selection:'accepted',result_usage:'direct',result_layout:2,source_page:1,source_pdf:'Work/Study/Papers/Orbit.pdf'}};
 let statement='Every blue orbit has at most seven rings.',opened;
 p.app.vault.getAbstractFileByPath=path=>path===file.path?file:null;
 p.app.vault.read=async()=>`# Blue\n\n## Statement\n\n${statement}\n\n## My work\n\nCompare rings.`;
 Object.assign(p,{annotationWorkflow:{ensureQuestionWidget:async()=>{}},proofs:{renderAssumptions(){}},
  resultConnections:{render(){}},related:{action:()=>({})},resultCopyAction:()=>[],citationMenu:()=>({}),
  reviewMenuItems:()=>[],openPdf:(...args)=>{opened=args;}});
 async function check(state){
  await p.render('result',root,file.path,{});
  const summary='Your note · Saved · Transcription '+state+' · Use directly';
  assert.deepEqual(root.labels().filter(text=>text.includes(' · Transcription ')),[summary]);
  assert(root.all().find(e=>e.cls.includes('rl-page-meta')).labels().includes(summary));
  assert.equal(root.labels().filter(text=>text==='Details').length,1);
  assert.equal(root.labels().includes('I checked the transcription'),state!=='checked');
 }
 await check('unchecked');
 Object.assign(file.m,Status.checkUpdates(statement,true));
 await check('checked');
 statement='Every blue orbit has at most eight rings.';
 await check('recheck');
 assert(root.labels().some(text=>text.includes('source statement changed')));
 await click(root,'Open original passage');
 assert.deepEqual(opened,[file.m.source_pdf+'#page=1',file.path]);
 for(const [source,local] of [['Other/Orbit.pdf',true],['Work/Study/Drafts/PDFs/Orbit.pdf',true],['Work/Study/Papers/Orbit.pdf',false]]){
  file.m.source_pdf=source;
  await p.render('result',root,file.path,{});
  const status=root.labels().find(text=>text.includes(' · Transcription '));
  assert.equal(status.includes('Local only'),local,source);
 }
});

test('Home restores search counts and pending highlights across tab detachment',async()=>{
 const p=library(),root=new Element(),file={path:'Work/Study/Papers/Orbit.pdf'};
 let finish;
 const marks=new Promise(resolve=>{finish=resolve;});
 p.homeState={tab:'Notebook',q:'orbit'};
 p.references=()=>[{m:{source_sha256:'v1'}}];
 p.projects.contains=()=>true;
 p.maintenance={healthButton(){}};
 p.searchReview={ready:Promise.resolve(),failures:new Set(),search:()=>[]};
 p.previews={bind(){}};
 p.pdfAnnotations={data:{pdfStates:{}}};
 p.paperInfo=()=>({file,path:file.path});
 p.annotationWorkflow={paperNoteLookup:()=>()=>[],highlightRows:()=>marks};
 await p.render('home',root,'Work/Study/Home.md',{});
 await p.jobs[0];
 const status=()=>root.all().find(e=>e.attrs.role==='status').text;
 assert.equal(status(),'Searching…');
 finish([{text:'orbit',page:1}]);
 await Promise.all(p.jobs);
 root.attached=true;
 assert.equal(status(),'1 match');
 assert(root.labels().includes('Highlights · 1'));
});

test('failed PDF replacements discard both filenames and prevent saving the old plan',async t=>{
 const {dialog:d,choose}=await dialogFor(t);
 for(const read of [async()=>{throw Error('Unreadable file');},async()=>new ArrayBuffer(2)]){
  d.changeRecordKind('reading');
  await new Promise(resolve=>setTimeout(resolve,150));
  await Promise.all(d.service.plugin.jobs);
  assert(d.plan&&d.pathText.text&&d.previewEl.dataset.pdf,d.previewText.text);
  const task=d.loadFile({name:'Broken.pdf',arrayBuffer:read});
  assert.equal(d.previewText.text,'');
  assert.equal(d.pathText.text,'');
  assert.deepEqual(d.previewEl.dataset,{});
  await task;
  assert.match(d.status.text,/Unreadable file|not a PDF/);
  assert(!d.plan&&!d.bytes&&d.saveButton.buttonEl.disabled);
  await choose();
 }
});

test('a failed confirmation keeps prior field decisions and a retry sends a confirmed receipt',async t=>{
 const {dialog:d}=await dialogFor(t);
 d.changeRecordKind('reading');
 d.fields.title.confirmed=true;
 const plan={pdf:'Papers/Orbit.pdf',reference:'References/Orbit.md'};
 const attempts=[];
 d.service.preview=async()=>plan;
 d.service.save=async({meta})=>{attempts.push(meta.importReview);throw Error('Write failed');};
 for(let i=0;i<2;i++){
  d.plan=plan;
  await d.save();
  assert.match(d.status.text,/Write failed/);
  assert.equal(attempts[i].confirmed,true);
  assert.equal(d.fields.title.confirmed,true);
  assert.equal(d.fields.year.confirmed,false);
  assert(!d.plan);
 }
});

test('Find missing details honors cleared and edited IDs and ignores stale results',async t=>{
 const {dialog:d}=await dialogFor(t);
 d.changeRecordKind('reading');
 d.localEvidence.identifier='10.1234/ignored';
 const seen=[];
 d.service.lookup=async id=>{seen.push(id);return {title:d.fields.title.value,author:d.meta().author};};
 d.service.get=async()=>({json:{message:{items:[]}},text:''});
 d.changeIdentifier('');
 await d.enrich();
 assert.deepEqual(seen,[]);
 d.changeIdentifier('10.1234/edited');
 await d.enrich();
 assert.deepEqual(seen,['10.1234/edited']);
 d.changeRecordKind('draft');
 assert(!d.enrichmentMessage);
 d.changeRecordKind('reading');
 d.service.enrich=async()=>({message:'Obsolete response'});
 const task=d.enrich();
 d.changeIdentifier('');
 d.changeIdentifier('10.1234/edited');
 await task;
 assert(!d.summaryEl.labels().join(' ').includes('Obsolete response'));
 assert.doesNotMatch(d.status.text,/Obsolete|Finding citation/);
});

test('loading PDF bytes for an identifier retains the match prompt and blocks unconfirmed saving',async t=>{
 const {dialog:d}=await dialogFor(t);
 const bytes=d.bytes;
 d.reset();
 d.changeRecordKind('reading');
 d.changeIdentifier('10.1234/orbit');
 d.service.lookup=async()=>({identifier:d.identifier,title:'Orbit bounds for paper moons',
  pdfUrl:'https://example.invalid/Orbit.pdf'});
 d.service.get=async()=>({arrayBuffer:bytes});
 await d.lookup();
 assert.equal(d.bytes,bytes,d.status.text);
 assert.match(d.status.text,/Confirm that it belongs/);
 assert.match(d.saveFeedback.text,/Confirm that the identifier matches/);
 assert(d.saveButton.buttonEl.disabled);
 d.changeRecordKind('draft');
 assert(d.lookupButton.buttonEl.disabled);
 assert(d.saveButton.buttonEl.disabled);
 d.changeIdentifier('');
 assert(!d.registry);
 assert.doesNotMatch(d.status.text,/Record found/);
});

test('citation preferences distinguish vaults and roots and skip storage without a vault path',()=>{
 const p=library(),service=new Citations(p);
 p.app.vault.adapter={getBasePath:()=>'/fiction/A'};
 assert.equal(service.storagePath(),'/fiction/A/Work/Study');
 p.app.vault.adapter={getBasePath:()=>'/fiction/B'};
 assert.equal(service.storagePath(),'/fiction/B/Work/Study');
 p.app.vault.adapter={basePath:'/fiction/B'};
 assert.equal(service.storagePath(),'/fiction/B/Work/Study');
 p.libraryScope=inFolder('Archive');
 assert.equal(service.storagePath(),'/fiction/B/Archive');
 p.app.vault.adapter={};
 assert.equal(service.storagePath(),null);
});

function homeFixture(){
 const p=library();
 p.homeState={tab:'Notebook',q:''};
 p.maintenance={healthButton(){}};
 p.notebook={};
 p.searchReview={failures:new Set(),search:()=>[]};
 return p;
}
test('registered Home processor ignores out-of-scope notes and pending work after child unload',async()=>{
 const p=homeFixture(),root=new Element(),file={path:'Work/Study/Home.md'};
 let processor,child,finish,reads=0;
 p.registerMarkdownCodeBlockProcessor=(name,fn)=>{assert.equal(name,'research-library');processor=fn;};
 p.app.workspace=p.app.metadataCache={on(){}};
 p.app.vault.on=()=>{};
 p.app.vault.getAbstractFileByPath=path=>{reads++;return path===file.path?file:null;};
 p.searchReview.ready=new Promise(resolve=>{finish=resolve;});
 p.registerLibraryBlocks();
 const render=sourcePath=>processor('home',root,{sourcePath,addChild:c=>{child=c;}});
 render('Other/Home.md');
 assert.equal(reads,0);
 assert.equal(child,undefined);
 render(file.path);
 assert(root.labels().includes('Loading library…'));
 child.unload();
 finish();
 await Promise.all(p.jobs);
 assert(!root.labels().includes('New note'));
 render(file.path);
 await Promise.all(p.jobs);
 assert(root.labels().includes('New note'));
 child.unload();
});

test('Home recovers from failed index initialization and coalesces concurrent retries',async()=>{
 const p=homeFixture(),root=new Element();
 let attempts=0;
 p.app.vault.getMarkdownFiles=()=>{if(++attempts===1)throw Error('Unavailable');return [];};
 p.app.workspace={trigger(){}};
 p.annotationWorkflow={};
 const search=p.searchReview=new SearchReview(p);
 search.search=()=>[];
 const errors=[];
 const run=p.run;
 p.run=fn=>run(async()=>{try{await fn();}catch(e){errors.push(e.message);}});
 search.startIndex();
 await p.render('home',root,'Work/Study/Home.md',{});
 await Promise.all(p.jobs);
 assert(!root.labels().includes('Loading library…'));
 assert(root.labels().includes('Retry indexing'));
 click(root,'Retry indexing');
 const pending=search.ready;
 search.startIndex();
 assert.equal(search.ready,pending);
 await pending;
 await Promise.all(p.jobs);
 assert.equal(attempts,2);
 assert(root.labels().includes('New note'));
 assert(!root.labels().includes('Retry indexing'));
 assert.deepEqual(errors,['Unavailable']);
});

test('Home describes one unavailable highlight source in the singular',async()=>{
 const p=homeFixture(),root=new Element();
 p.homeState.q='orbit';
 p.references=()=>[{}];
 p.projects.contains=()=>true;
 p.paperInfo=()=>({});
 await p.render('home',root,'Work/Study/Home.md',{});
 await Promise.all(p.jobs);
 assert(root.labels().some(text=>text.includes('1 source unavailable')));
});

test('Home stops rendering when its source moves outside the shared library during indexing',async()=>{
 const p=homeFixture(),root=new Element(),file={path:'Work/Study/Home.md'};
 let processor,child,finish,rename,refresh,searches=0;
 p.registerMarkdownCodeBlockProcessor=(_,fn)=>{processor=fn;};
 p.app.workspace={on(name,fn){if(name==='research-home-filter')refresh=fn;}};
 p.app.metadataCache={on(){}};
 p.app.vault.on=(name,fn)=>{if(name==='rename')rename=fn;};
 p.app.vault.getAbstractFileByPath=path=>path===file.path?file:null;
 p.searchReview.ready=new Promise(resolve=>{finish=resolve;});
 p.searchReview.search=()=>{searches++;return [];};
 p.registerLibraryBlocks();
 processor('home',root,{sourcePath:file.path,addChild:c=>{child=c;}});
 const previous=file.path;
 file.path='Outside/Home.md';
 rename(file,previous);
 finish();
 await Promise.all(p.jobs);
 assert.equal(searches,0);
 assert.deepEqual(root.labels(),[]);
 await refresh();
 assert.deepEqual(root.labels(),[]);
 file.path=previous;
 await refresh();
 await Promise.all(p.jobs);
 assert(root.labels().includes('New note'));
 child.unload();
});

function passageFixture(){
 const p=library(),opened=[],pdf={extension:'pdf',path:'Work/Study/Papers/Moons.pdf'};
 const file={extension:'md',path:'Work/Study/Results/Moons.md',m:{type:'research-result',
  source_pdf:pdf.path,source_page:3,source_sha256:'orbit-v1',selection:'accepted',result_layout:2}};
 const files=new Map([[file.path,file],[pdf.path,pdf]]);
 const reader={openFile:async(f,options)=>opened.push([f.path,options.eState.subpath])};
 p.app.vault.getAbstractFileByPath=path=>files.get(path);
 p.app.vault.read=async f=>'---\n'+JSON.stringify(f.m)+'\n---\n## Statement\n\nEvery moon has an orbit.';
 p.app.metadataCache={on(){},getFirstLinkpathDest:()=>null};
 p.app.workspace={on(){},revealLeaf(){},setActiveLeaf(){}};
 p.app.vault.on=()=>{};
 Object.assign(p,{reading:{pause(){}},readingLeaf:()=>reader,
  pdfAnnotations:{queues:new Map(),deletions:{inspect:async()=>({version:'orbit-v1'}),versionForState:(_,state)=>state.version}},
  annotationWorkflow:{ensureQuestionWidget:async()=>{}},proofs:{renderAssumptions(){}},
  resultConnections:{render(){}},related:{action:()=>({})},resultCopyAction:()=>[],citationMenu:()=>({}),reviewMenuItems:()=>[]});
 return {p,file,pdf,files,opened};
}

test('registered Result view preserves unchanged controls, updates status and opens the exact saved page',{timeout:5000},async()=>{
 const {p,file,pdf,opened}=passageFixture(),root=new Element();
 let processor,child,updated;
 p.app.workspace.on=(name,fn)=>{if(name==='research-library-search-updated')updated=fn;};
 p.registerMarkdownCodeBlockProcessor=(_,fn)=>{processor=fn;};
 p.registerLibraryBlocks();
 processor('result',root,{sourcePath:file.path,addChild:c=>{child=c;}});
 await Promise.all(p.jobs);
 const button=()=>root.all().find(e=>e.text==='Open original passage');
 const original=button();
 assert(original);
 const redraw=()=>new Promise((resolve,reject)=>{
  const run=p.run;
  p.run=fn=>{p.run=run;const job=run(fn);job.then(resolve,reject);return job;};
  updated();
 });
 await redraw();
 assert.equal(button(),original);
 Object.assign(file.m,Status.checkUpdates('Every moon has an orbit.',true));
 await redraw();
 assert.notEqual(button(),original);
 assert.deepEqual(root.labels().filter(s=>s.includes(' · Transcription ')),['Your note · Saved · Transcription checked']);
 await click(root,'Open original passage');
 assert.deepEqual(opened,[[pdf.path,'#page=3']]);
 child.unload();
});

test('mixed-case Markdown enforces the saved PDF edition before opening a passage',async()=>{
 const {p,file,pdf,files,opened}=passageFixture();
 files.delete(file.path);
 file.extension='Md';file.path='Work/Study/Results/Moons.Md';files.set(file.path,file);
 file.m.source_sha256='other-edition';
 await assert.rejects(p.openPdf(pdf.path+'#page=3',file.path),/different saved PDF version/);
 assert.deepEqual(opened,[]);
 file.m.source_sha256='orbit-v1';
 await p.openPdf(pdf.path+'#page=3',file.path);
 assert.deepEqual(opened,[[pdf.path,'#page=3']]);
});
test('uppercase Markdown references are available for citations only in the active library',()=>{
 const {p,files,pdf}=passageFixture();
 const paper={extension:'MD',path:'Work/Study/References/Orbit.MD',m:{source_pdf:pdf.path}};
 files.set(paper.path,paper);p.fields=f=>f.m;
 assert.equal(p.referenceFor(paper.path),paper);
 assert.equal(p.referenceFor('References/Orbit.MD'),null);
});
test('passage lookup skips a later mixed-case annotation that moved outside while reading an earlier candidate',async()=>{
 const {p,file,pdf,files,opened}=passageFixture(),vault=p.app.vault;
 file.m.excerpt_image='Work/Study/Assets/Excerpts/Moon.PNG';
 const notes=['First','Second'].map(name=>({path:'Work/Study/Annotations/'+name+'.Md',extension:'Md',m:{}}));
 for(const f of notes)files.set(f.path,f);
 vault.getMarkdownFiles=()=>notes;
 const reads=[],read=vault.read;
 p.fields=f=>{reads.push(f.path);return f.m;};
 vault.read=async f=>{
  reads.push(f.path);
  if(f===notes[0]){
   files.delete(notes[1].path);notes[1].path='Other/Second.Md';files.set(notes[1].path,notes[1]);
  }
  return read(f);
 };
 await p.openPdf(pdf.path+'#page=3',file.path);
 assert(reads.includes(notes[0].path));assert(!reads.includes(notes[1].path));
 assert.deepEqual(opened,[[pdf.path,'#page=3']]);
});
test('passage navigation refuses missing and mismatched saved PDF versions',async()=>{
 const {p,file,pdf,files,opened}=passageFixture();
 const open=()=>p.openPdf(file.m.source_pdf+'#page=3',file.path);
 file.m.source_sha256='orbit-v2';
 await assert.rejects(open(),/different saved PDF version/);
 files.delete(pdf.path);
 await assert.rejects(open(),/not available locally/);
 assert.deepEqual(opened,[]);
});

test('passage navigation stops if the PDF moves or is replaced during version inspection',async()=>{
 for(const change of ['move','replace','unload']){
  const {p,file,pdf,files,opened}=passageFixture();
  p.pdfAnnotations.deletions.inspect=async()=>{
   if(change==='move'){files.delete(pdf.path);pdf.path='Outside/Moons.pdf';files.set(pdf.path,pdf);}
   if(change==='replace')files.set(pdf.path,{...pdf});
   if(change==='unload')p.disposed=true;
   return {version:'orbit-v1'};
  };
  await assert.rejects(p.openPdf(file.m.source_pdf+'#page=3',file.path),/changed|moved|closed/i,change);
  assert.deepEqual(opened,[]);
 }
});

test('annotation focus stops before reading bytes if the PDF leaves the library while opening',async()=>{
 const {p,file,pdf,files}=passageFixture();
 let reads=0;
 p.readingLeaf=()=>({openFile:async()=>{files.delete(pdf.path);pdf.path='Outside/Moons.pdf';files.set(pdf.path,pdf);}});
 p.app.vault.readBinary=async()=>{reads++;throw Error('Unexpected read');};
 await assert.rejects(p.openPdf(file.m.source_pdf+'#page=3&annotation=blue',file.path),/changed|moved/i);
 assert.equal(reads,0);
});

test('opening a passage reveals clipped highlights without scrolling a visible or stale layer',async()=>{
 for(const mode of ['offscreen','partial','visible','stale','switched','detached','wide','scrollbar','vertical']){
  const {p,file,pdf}=passageFixture(),bytes=Buffer.from('fictional moon pages');
  const reader={view:{file:pdf},openFile:async()=>{}};
  p.readingLeaf=()=>reader;
  p.app.vault.readBinary=async()=>bytes;
  p.app.workspace.activeLeaf=reader;
  const container={scrollLeft:560,scrollTop:100,isConnected:true,
   getBoundingClientRect:()=>({left:10,right:360,top:20,bottom:420,width:350,height:400})};
  if(mode==='scrollbar')Object.assign(container,{clientWidth:335,clientLeft:0,clientHeight:385});
  const left=mode==='partial'?290:mode==='scrollbar'?178:mode==='visible'||mode==='vertical'?65:-330;
  const width=mode==='wide'?419:180,top=mode==='vertical'?390:80;
  const mark={isConnected:mode!=='detached',getBoundingClientRect:()=>({
   left,right:left+width,top,bottom:top+50,width,height:50})};
  const layer={getAnnotation:id=>id==='blue'?{container:mark}:null};
  const page={div:{dataset:{loaded:'true'}},annotationLayer:{annotationLayer:layer}};
  const pdfViewer={container,getPageView:()=>page},pdfDocument={getData:async()=>bytes};
  reader.view.viewer={child:{pdfViewer:{pdfDocument,pdfViewer},highlightAnnotation(){
   if(mode==='stale')page.annotationLayer.annotationLayer=null;
   if(mode==='switched')p.app.workspace.activeLeaf={};
  }}};
  await p.openPdf(pdf.path+'#page=3&annotation=blue',file.path);
  const after=left+560-container.scrollLeft;
  if(['offscreen','partial','scrollbar'].includes(mode))assert(after>=10&&after+width<=10+(container.clientWidth||350),mode);
  else if(mode==='wide')assert.equal(after+width/2,185);
  else assert.equal(container.scrollLeft,560,mode);
  if(mode==='vertical')assert.equal(top+100-container.scrollTop+25,220);
  else assert.equal(container.scrollTop,100);
 }
});
test('delayed source navigation cannot take focus back from another pane or a newer request',async()=>{
 for(const during of ['source','opening','reveal','return','hash','newer']){
  const {p,file,pdf}=passageFixture(),w=p.app.workspace,editor={},other={},calls=[];
  const bytes=Buffer.from('fictional orbit pages');
  const reader={view:{file:pdf},openFile:async()=>{
   calls.push('open');w.activeLeaf=during==='opening'?other:reader;
  }};
  w.activeLeaf=editor;p.readingLeaf=()=>reader;
  w.revealLeaf=()=>{if(during==='reveal')w.activeLeaf=other;if(during==='return')w.activeLeaf=editor;};
  w.setActiveLeaf=leaf=>{w.activeLeaf=leaf;};
  const read=p.app.vault.read;
  p.app.vault.read=async f=>{if(during==='source')w.activeLeaf=other;return read(f);};
  p.app.vault.readBinary=async()=>bytes;
  const page={div:{dataset:{loaded:'true'}},annotationLayer:{annotationLayer:{getAnnotation:()=>true}}};
  reader.view.viewer={child:{pdfViewer:{pdfViewer:{getPageView:()=>page},pdfDocument:{getData:async()=>{
   if(during==='hash')w.activeLeaf=other;
   if(during==='newer')await p.openPdf(pdf.path+'#page=1',file.path);
   return bytes;
  }}},highlightAnnotation:()=>calls.push('highlight')}};
  await p.openPdf(pdf.path+'#page=3&annotation=blue',file.path);
  assert.equal(w.activeLeaf,during==='newer'?reader:during==='return'?editor:other,during);
  assert.equal(calls.includes('highlight'),false,during);
  if(during==='source')assert.deepEqual(calls,[]);
 }
});
test('annotation focus only targets the reader that still displays the validated document',async()=>{
 for(const switchFile of [false,true]){
  const {p,file,pdf}=passageFixture(),bytes=Buffer.from('fictional moon pages'),focused=[];
  const reader={view:{file:pdf},openFile:async()=>{}};
  p.readingLeaf=()=>reader;
  p.app.vault.readBinary=async()=>bytes;
  const pdfDocument={getData:async()=>{
   if(switchFile)reader.view.file={path:'Work/Study/Papers/Sun.pdf'};
   return bytes;
  }};
  const layer={getAnnotation:id=>id==='blue'};
  const pdfViewer={getPageView:()=>({div:{dataset:{loaded:'true'}},annotationLayer:{annotationLayer:layer}})};
  reader.view.viewer={child:{pdfViewer:{pdfDocument,pdfViewer},highlightAnnotation:(...args)=>focused.push(args)}};
  const task=p.openPdf(pdf.path+'#page=3&annotation=blue',file.path);
  if(switchFile)await assert.rejects(task,/reader changed/i);
  else assert.equal(await task,reader);
  assert.deepEqual(focused,switchFile?[]:[[3,'blue']]);
 }
});
