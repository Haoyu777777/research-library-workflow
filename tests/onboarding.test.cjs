const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),{createRequire}=require('node:module');
const Start=require('../src/onboarding'),Home=require('../src/home');

class Element{
 constructor(tag='div',options={}){
  this.tag=tag;this.text=options.text||'';this.attrs=options.attr||{};
  this.children=[];this.isConnected=true;
 }
 createEl(tag,options){const el=new Element(tag,options);this.children.push(el);el.parentElement=this;return el;}
 createDiv(options){return this.createEl('div',options);}
 createSpan(options){return this.createEl('span',options);}
 setText(text){this.text=text;}
 setAttribute(k,v){this.attrs[k]=v;}
 addEventListener(key,fn){this['on'+key]=fn;}
 empty(){this.children=[];}
 addClass(){}
 focus(){this.focused=true;}
 all(){return [this,...this.children.flatMap(x=>x.all())];}
 read(){return this.all().map(el=>el.text).join(' ');}
 click(label){
  if(this.tag==='button'&&label===undefined)return this.onclick();
  const found=this.all().filter(x=>x.tag==='button'&&x.read().trim().startsWith(label));
  assert.equal(found.length,1,label);assert(!found[0].disabled);return found[0].onclick();
 }
}
class Modal{
 constructor(app){this.app=app;this.modalEl=new Element();this.titleEl=new Element();this.contentEl=new Element();}
 open(){return this.onOpen();}
 close(){this.onClose?.();}
}
function load(name,mocks={},globals={}){
 const file=require.resolve('../src/'+name),native=createRequire(file),module={exports:{}};
 vm.runInNewContext(fs.readFileSync(file,'utf8'),{module,Buffer,...globals,require:k=>mocks[k]||(k==='obsidian'?{Modal}:native(k))});
 return module.exports;
}
test('Example follows the selected passage, proof link and question without vault access or persistence',()=>{
 const start=load('onboarding');
 const p={app:new Proxy({},{get(){assert.fail('example accessed the app');}})};
 start.example(p);
 const page=p.exampleModal.contentEl;
 assert.match(page.read(),/Fictional example/);
 page.click('Theorem 3');assert.match(page.read(),/even depths/);
 page.click('Open original passage');assert.match(page.read(),/Definition 1/);
 page.click('Proof map');page.click('Depends on Lemma 2');
 assert.match(page.read(),/Deleting an edge/);
 page.click('Next · Result');assert.match(page.read(),/Allow cycles/);
 page.click('Notebook');page.click('Reveal answer');
 page.click('Result');page.click('Notebook');assert.match(page.read(),/Resolved/);
 page.click('Reopen question');assert.match(page.read(),/Open question/);
 page.click('Reveal answer');page.click('Finish example');
 assert.equal(p.exampleModal,null);assert.equal(page.read(),'');
 start.example(p);p.exampleModal.contentEl.click('Notebook');
 assert.match(p.exampleModal.contentEl.read(),/Open question/);
 p.exampleModal.close();
});
test('Example navigation follows Home keyboard shortcuts and tracks the selected view',()=>{
 const p={app:{}};
 load('onboarding').example(p);
 const nav=p.exampleModal.contentEl.all().find(el=>el.attrs['aria-label']==='Example views');
 const [first,second]=nav.children,last=nav.children.at(-1);
 const key=(el,key,extra={})=>{
  el.ownerDocument={defaultView:{getComputedStyle:()=>({direction:'ltr'})}};
  el.onkeydown({key,preventDefault(){},stopPropagation(){},...extra});
 };
 key(first,'ArrowRight',{isComposing:true});assert.equal(first.attrs['aria-pressed'],'true');
 key(first,'ArrowRight');assert.equal(second.attrs['aria-pressed'],'true');assert(second.focused);
 key(second,'End');assert.equal(last.attrs['aria-pressed'],'true');
 key(last,'Home');assert.equal(first.attrs['aria-pressed'],'true');
 p.exampleModal.close();
});
test('Progress reflects actual comments, saved results and notebook links across projects',()=>{
 const {makeEntry}=load('search-review');
 const records=new Map();
 const add=(path,text,m)=>{const e=makeEntry({path,basename:path},text,m);records.set(path,e);return e;};
 const check=(expected,links)=>assert.deepEqual(Start.progress(records,links),expected);
 add('Projects/Reading.md','',{type:'research-project'});
 check([false,false,false,false]);
 add('References/Tree.md','',{record_kind:'draft'});
 const a=add('Annotations/Depth.md','## My thoughts\n',{type:'research-annotation'});
 const r=add('Results/Color.md','',{type:'research-result',id:'tree',selection:'suggested'});
 const n=add('Notes/Parity.md','',{type:'research-note',projects:['Other']});
 const links={[n.path]:{[r.path]:1}};
 check([true,false,false,false],links);
 a.parts['my thoughts']='Use parity';r.m.selection='accepted';
 check([true,true,true,false]);check([true,true,true,true],links);
 n.m.proof_dependencies=[{target:'r:tree',status:'direct',assumptions:'A tree'}];
 check([true,true,true,true]);
 n.m.notebook_archived=true;check([true,true,true,false],links);
 n.m.notebook_archived=false;r.m.selection='dismissed';
 check([true,true,false,false],links);
 a.m.annotation_kind='lemma';check([true,true,false,false],{[n.path]:{[a.path]:1}});
 n.m.proof_dependencies='invalid';check([true,true,false,false]);
 records.delete(a.path);check([true,false,false,false],links);
});
test('Papers first steps survive reopening, hide on dismissal and return from More',async()=>{
 const storage=new Map(),events=[],jobs=[];
 const app={metadataCache:{resolvedLinks:{}},loadLocalStorage:k=>storage.get(k),saveLocalStorage:(k,v)=>storage.set(k,v),workspace:{trigger:e=>events.push(e)}};
 let menu,added,guide;
 const p={app,projects:{active:()=>'*',all:()=>[]},searchReview:{records:new Map(),failures:new Map(),search:()=>[]},
  paperImport:{open:(_,opts)=>added=opts},openHelp:()=>guide=true,maintenance:{healthButton(){}},
  actionMenu:(_,actions)=>menu=actions,button:(host,text,onclick)=>Object.assign(host.createEl('button',{text}),{onclick}),
  run:fn=>jobs.push(fn()),annotationWorkflow:{groups:()=>[]}};
 async function render(){
  const el=new Element();
  Home.render(p,el,el.createDiv(),[],{menu:[]});await Promise.all(jobs);
  return el;
 }
 assert(!Start.visible(p));
 Start.setVisible(p,true);
 const el=await render();
 assert.match(el.read(),/0 of 4/);
 el.click('Add paper');assert.equal(added.project,'*');
 el.click('View guide');assert(guide);
 el.click('Dismiss');assert.equal(events.pop(),'research-home-filter');
 assert(!Start.visible({app}));
 const hidden=await render();assert(!hidden.read().includes('0 of 4'));
 hidden.click('Add paper');hidden.click('Comments');assert.match(hidden.read(),/select text/);
 menu.find(o=>o.title==='Getting started').action();
 assert(Start.visible({app}));assert.match((await render()).read(),/0 of 4/);
 assert.deepEqual([...storage.values()],[true]);
});
test('An empty project links to all papers without silently switching projects or disclosing titles',async()=>{
 const calls=[],jobs=[],el=new Element();
 const p={app:{workspace:{trigger:name=>calls.push(name)}},libraryKind:'unread',libraryFolder:'Spirals',
  projects:{active:()=>'orbit',all:()=>[{id:'orbit',title:'Orbits'}],contains:()=>false,paperFolders:()=>['Spirals'],select:async id=>calls.push(id)},
  renderPaperCards:host=>host.createDiv({text:'No papers in this project yet.'}),
  searchReview:{failures:new Map(),search:()=>[]},maintenance:{healthButton(){}},actionMenu(){},
  run:fn=>jobs.push(fn()),button:(host,text,onclick)=>Object.assign(host.createEl('button',{text}),{onclick}),
  paperImport:{open:(_,options)=>calls.push(options)}};
 Home.render(p,el,el.createDiv(),[{basename:'Blue petals'}],{menu:[]});
 await Promise.all(jobs);
 assert.match(el.read(),/outside this project/);assert.doesNotMatch(el.read(),/Blue petals/);
 assert.deepEqual(calls,[]);
 el.click('Add paper');assert.deepEqual(calls.pop(),{project:'orbit',folder:'Spirals'});
 el.click('Show all projects');await Promise.all(jobs);
 assert.deepEqual(calls,['*','research-home-filter']);assert.equal(p.libraryFolder,'*');assert.equal(p.libraryKind,'*');
});
test('Current public download is consistent across the README and troubleshooting',()=>{
 const {version:build,id}=require('../manifest.json');
 // A local candidate must keep pointing readers at the last published installer.
 const log=fs.readFileSync(require('node:path').join(__dirname,'..','CHANGELOG.md'),'utf8');
 const releases=[...log.matchAll(/^## (\d+\.\d+\.\d+) — (.+)$/gm)];
 assert.equal(releases[0][1],build);
 const version=releases[0][2]==='Unreleased'?releases[1][1]:build;
 for(const file of ['README.md','GUIDE.md','RELEASE_NOTES.md']){
  const body=fs.readFileSync(require('node:path').join(__dirname,'..',file),'utf8');
  const downloads=body.match(/releases\/download\/[^)]+/g);
  assert(downloads?.length);
  for(const name of downloads)assert.equal(name,'releases/download/'+version+'/'+id+'-'+version+'-macos-beta.zip');
 }
});
test('Setup allows the demo but keeps the default welcome file and waits for explicit consent',async()=>{
 const app={},calls=[],toggles={};
 class Setting{
  constructor(host){this.host=host;}
  setName(text){this.name=text;return this;}
  setDesc(){return this;}
  addButton(init){
   const b=this.host.createEl('button');b.buttonEl=b;
   b.setButtonText=t=>{b.text=t;return b;};b.onClick=f=>{b.onclick=f;return b;};
   b.setCta=()=>b;b.setDisabled=v=>{b.disabled=v;return b;};init(b);return this;
  }
  addDropdown(init){
   const c={selectEl:this.host.createEl('select'),addOption:()=>c,setValue:()=>c,onChange:f=>{toggles[this.name]=f;return c;},setDisabled:()=>c};
   init(c);return this;
  }
  addToggle(init){
   const t={toggleEl:this.host.createEl('div'),setValue:()=>t,onChange:f=>{toggles[this.name]=f;return t;}};
   init(t);return this;
  }
 }
 const file={path:'Welcome.md'};
 app.vault={getAbstractFileByPath:()=>file};
 const start=load('onboarding');
 let release;
 const Plugin=load('entry',{obsidian:{Setting,Modal,PluginSettingTab:class{}},
  './folder-setup':{install:async(p,root)=>{calls.push(root);p.libraryScope={paths:{home:root+'/Home.md'}};},preview:async(vault,root)=>{
   if(root==='Slow')return new Promise(resolve=>{release=resolve;});
   return root==='Taken'?{error:'Choose another name'}:{root,folders:[root+'/Papers'],notes:[root+'/Home.md']};
  }},
  './desktop':{fileManager:'Finder',reveal:(_,f)=>calls.push(f)},
  './onboarding':start,'./main':class{},'./library-maintenance':class{}});
 const p=new Plugin();p.app=app;
 p.setupStatus=async()=>({ok:false,canPreview:true,blockedFiles:['Welcome.md'],blockedFileCount:1});
 p.initializeCollection=async b=>calls.push(b);p.open=async dest=>calls.push(dest);
 // A second check during the initial read must not duplicate setup controls.
 p.showSetup();await p.setupModal.draw();
 const el=p.setupModal.contentEl;
 assert(!el.read().includes('Create my research library'));
 el.click('Explore example');p.exampleModal.close();assert.deepEqual(calls,[]);
 await el.click('Preview folder');
 assert.match(el.read(),/Research Library is available/);
 assert.match(el.read(),/enable PDF\+\+.*Back.*Preview folder/);
 assert(!el.read().includes('Create library'));
 assert(!el.read().includes('Create my research library'));
 const input=el.all().find(x=>x.tag==='input');
 input.value='Slow';input.oninput();
 const pending=el.click('Check folder');
 input.value='Taken';input.oninput();
 assert(!el.read().includes('available'));
 await el.click('Check folder');
 release({error:'Stale result'});await pending;
 assert.match(el.read(),/Choose another name/);
 assert(!el.read().includes('Stale result'));
 input.value='Work/New';input.oninput();
 for(const flag of [{keyCode:229},{isComposing:true},{metaKey:true},{defaultPrevented:true},{repeat:true}]){
  await input.onkeydown({key:'Enter',preventDefault(){},stopPropagation(){},...flag});
  assert(!el.read().includes('Work/New/Home.md'),'unexpected preview during composition or shortcut');
 }
 await input.onkeydown({key:'Enter',preventDefault(){},stopPropagation(){}});
 assert.match(el.read(),/Work\/New\/Home.md/);
 await el.click('Back');
 assert(p.setupModal.titleEl.focused,'returning from preview must restore focus inside setup');
 assert.deepEqual(calls,[]);
 el.click('Show in Finder');assert.deepEqual(calls,[file]);
 p.setupStatus=async()=>({ok:true,ready:false,canPreview:true});
 await el.click('Check again');
 assert(p.setupModal.startButton.disabled);
 await toggles['Local backups']('automatic');assert.equal(p.setupModal.backups,'automatic');
 await toggles['Local backups']('all');assert.equal(p.setupModal.backups,true);
 await toggles['Local backups']('off');assert.equal(p.setupModal.backups,false);
 const hint=el.all().find(x=>x.attrs.id===p.setupModal.startButton.attrs['aria-describedby']);
 assert.match(hint.text,/Turn on.*Set up this empty vault/);
 assert.equal(hint.attrs.role,'status');
 toggles['Set up this empty vault'](true);
 assert.match(hint.text,/Ready to create/);
 await el.click('Preview folder');
 await el.click('Back');
 assert(p.setupModal.startButton.disabled);
 toggles['Set up this empty vault'](true);
 await el.click('Create my research library');
 assert.deepEqual(calls,[file,false,'Home.md']);
 assert(start.visible(p));
 calls.length=0;
 p.setupStatus=async()=>({ok:false,canPreview:true,canCreateFolder:true,blockedFiles:['Welcome.md'],blockedFileCount:1});
 p.showSetup();await p.setupModal.draw();
 const setup=p.setupModal.contentEl;
 await setup.click('Preview folder');
 assert(setup.read().includes('Create library'));
 const name=setup.all().find(x=>x.tag==='input');
 name.value='Work/New';name.oninput();
 assert(!setup.read().includes('Create library'));
 await setup.click('Check folder');
 await setup.click('Create library');
 assert.deepEqual(calls,['Work/New','Work/New/Home.md']);
});

test('Paper filter changes keep keyboard focus on the replacement control',async()=>{
 const jobs=[],file={path:'References/Trees.md'},el=new Element();
 const p={app:{},projects:{active:()=>'*',all:()=>[],contains:()=>true,paperFolders:()=>['Papers/Trees']},
  searchReview:{records:new Map(),failures:new Map(),search:()=>[]},reading:{get:()=>null},
  fields:()=>({}),renderPaperCards(){},maintenance:{healthButton(){}},actionMenu(){},
  button:(host,text,onclick)=>Object.assign(host.createEl('button',{text}),{onclick}),
  run:fn=>jobs.push(fn())};
 Home.render(p,el,el.createDiv(),[file],{menu:[]});
 await Promise.all(jobs);
 const filter=name=>el.all().find(e=>e.attrs['aria-label']===name);
 for(const [name,value] of [['Show papers','read'],['Library folder','Papers/Trees']]){
  const before=filter(name);before.value=value;before.onchange();
  assert.equal(filter(name).value,value);
  assert(filter(name).focused);
 }
});

test('PDF menu explains read-only selections and uses the supported writer for editable ones',async()=>{
 const events=[],reader={file:{path:'Papers/Tree.pdf'}};
 const copied=[];let rejectCopy=false;
 const Workflow=load('annotations',{'./highlight-editing':class{},
  obsidian:{Modal,Notice:class{constructor(message){events.push(message);}}}},
  {navigator:{clipboard:{async writeText(text){if(rejectCopy)throw Error('Clipboard unavailable');copied.push(text);}}}});
 let editable=false;
 const owner={data:{pdfStates:{}},plus:{lib:{isEditable:child=>child===reader&&editable}},install:()=>({addAnnotation(){}})};
 const selection={file:reader.file,text:'Fictional observation',sourceLink:'Papers/Tree.pdf#page=1',page:1,rects:[[1,2,3,4]]};
 const flow=Object.assign(Object.create(Workflow.prototype),{
  app:{workspace:{getLeavesOfType:()=>[{view:{file:reader.file,viewer:{child:reader}}}]}},
  plugin:{app:{vault:{getAbstractFileByPath:()=>reader.file}},pdfAnnotations:owner,run:fn=>fn()},readSelection:()=>selection,
  saveHighlight:()=>events.push('highlight'),capture:()=>events.push('comment')
 });
 function actions(){
  const buttons={};
  const menu={child:reader,items:[],sections:[],setUseNativeMenu(){},addItem(fn){
   fn({setTitle(t){this.title=t;return this;},setIcon(){return this;},setSubmenu(){return menu;},onClick(f){buttons[this.title]=f;}});
  }};
  flow.pdfMenu(menu,{pageNumber:1});return buttons;
 }
 const unavailable=actions();
 flow.app.fileManager={generateMarkdownLink:()=> '[[Tree.pdf#page=1]]'};
 await unavailable.Text();await unavailable['Passage link']();
 assert.deepEqual(copied,['Fictional observation','[[Tree.pdf#page=1]]']);
 assert.deepEqual(events.splice(0),['Selected text copied.','Passage link copied.']);
 rejectCopy=true;
 await assert.rejects(unavailable.Text(),/Clipboard unavailable/);
 assert.equal(events.length,0);
 assert(!unavailable.Highlight&&!unavailable['Add comment']);
 unavailable['Why can’t I mark this PDF?']();
 assert.match(events.pop(),/native PDF editing/);
 await assert.rejects(flow.createFromSelection(selection),/read-only/);
 editable=true;
 const available=actions();
 available.Highlight();available['Add comment']();
 assert.deepEqual(events,['highlight','comment']);
 editable=false;
 assert.throws(()=>available.Highlight(),/read-only/);
 owner.plus.lib.isEditable=()=>{throw Error('unsupported API');};
 actions()['Why can’t I mark this PDF?']();
 assert.match(events.pop(),/compatible/);
});
