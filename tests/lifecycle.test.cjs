const test=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module');
const native=Module._load,obsidian=new Proxy({},{get:()=>class{}});
Module._load=function(id,...args){return id==='obsidian'?obsidian:native.call(this,id,...args);};
const Core=require('../src/main'),Entry=require('../src/entry'),Reading=require('../src/reading-progress');
const Search=require('../src/search-review'),Import=require('../src/paper-import'),Annotations=require('../src/annotations');
const Maintenance=require('../src/library-maintenance'),Related=require('../src/related'),Pdf=require('../src/pdf-annotations');
Module._load=native;
const noop=()=>{},tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(){
 const ready=[],cleanup=[],events={},calls=[];
 const workspace={onLayoutReady:fn=>ready.push(fn),on:(name,fn)=>{events[name]=fn;},trigger:()=>calls.push('trigger')};
 const vault={on:noop,getName:()=>'Fiction',getMarkdownFiles(){calls.push('scan');return [];}};
 const p=Object.assign(new Core(),{
  app:{workspace,vault,metadataCache:{on:noop},loadLocalStorage:noop},
  addCommand:noop,addSettingTab:noop,addRibbonIcon:noop,registerEvent:noop,registerDomEvent:noop,
  register:fn=>cleanup.push(fn),registerInterval:()=>calls.push('interval'),run:fn=>fn(),
  pdfAnnotations:{deletions:{ready:Promise.resolve()},data:{}}
 });
 return {p,events,calls,layout:()=>ready.forEach(fn=>fn()),unload(){p.disposed=true;cleanup.reverse().forEach(fn=>fn());}};
}
function browser(t){
 const storage=Object.getOwnPropertyDescriptor(global,'localStorage');
 Object.defineProperty(global,'localStorage',{configurable:true,value:{getItem:()=>null}});
 t.after(()=>{if(storage)Object.defineProperty(global,'localStorage',storage);else delete global.localStorage;});
 for(const [key,value] of Object.entries({window:{},document:{body:{}},MutationObserver:class{observe(){}disconnect(){}},
  requestAnimationFrame:()=>1,cancelAnimationFrame:noop})){
  const prior=global[key];global[key]=value;
  t.after(()=>{if(prior===undefined)delete global[key];else global[key]=prior;});
 }
}
test('layout after unload cannot reopen setup, register intervals or start services',async t=>{
 browser(t);
 const {p,layout,unload,calls}=fixture();
 p.setupStatus=()=>calls.push('setup');
 await Entry.prototype.onload.call(p);
 new Reading(p);
 Object.assign(p.app.workspace,{readWorkspaceFile:noop,getLayout:noop});
 p.app.saveLocalStorage=noop;p.keepReadingSession();
 new Maintenance(p).onload();
 p.annotationWorkflow=new Annotations(p);p.annotationWorkflow.onload();
 const search=new Search(p),imports=new Import(p);
 search.onload();imports.onload();
 unload();layout();await tick();
 assert.deepEqual(calls,[]);assert.equal(search.ready,undefined);assert.equal(imports.ready,undefined);
 assert.equal(p.annotationWorkflow.organizationReady,undefined);
});
test('unload while awaiting projects stops indexing, organization, recovery and import setup',async t=>{
 browser(t);
 const {p,layout,unload,calls}=fixture();
 let resume;p.projectReady=new Promise(resolve=>{resume=resolve;});
 const flow=p.annotationWorkflow=new Annotations(p),search=new Search(p),imports=new Import(p);
 flow.onload();search.onload();imports.onload();
 flow.organizeAll=()=>calls.push('organize');flow.highlightEditing.recoverAll=()=>calls.push('recover');
 imports.ensureTemplate=()=>calls.push('template');
 imports.dialogs.add({close:()=>calls.push('close import')});search.mathPanel={close:()=>calls.push('close search')};
 layout();await tick();unload();resume();
 await Promise.all([search.ready,imports.ready,flow.organizationReady]);await tick();
 assert.deepEqual(calls.sort(),['close import','close search']);
});
test('startup rechecks transient PDF++ readiness before activating a restored library',async()=>{
 const {p,layout,calls}=fixture();
 p.app.plugins={plugins:{'pdf-plus':{}}};
 p.setupStatus=async()=>{
  calls.push('check');
  return {ready:true,ok:calls.length>1,pdfCheck:'Checking PDF++'};
 };
 p.activate=async()=>calls.push('activate');p.showSetup=()=>calls.push('setup');
 await Entry.prototype.onload.call(p);layout();await p.startupTask;
 assert.deepEqual(calls,['check','check','activate']);
});
test('startup skips retries for disabled PDF++ and stops during unload',async()=>{
 for(const installed of [false,true]){
  const {p,layout,calls,unload}=fixture();
  p.app.plugins={plugins:installed?{'pdf-plus':{}}:{}};
  p.setupStatus=async()=>{calls.push('check');return {ready:true,ok:false,pdfCheck:'Unavailable'};};
  p.showSetup=()=>calls.push('setup');
  await Entry.prototype.onload.call(p);layout();await tick();if(installed)unload();await p.startupTask;
  assert.deepEqual(calls,installed?['check']:['check','setup']);
 }
});
test('unload during PDF settings read skips recovery and event registration',async()=>{
 const {p,unload}=fixture();
 p.loadData=async()=>({});p.registerEvent=()=>assert.fail('late event registration');
 const pending=new Pdf(p).onload();unload();await pending;
});
test('startup organization finishes before automatic highlight recovery',async t=>{
 browser(t);
 const {p,layout,calls,unload}=fixture(),flow=new Annotations(p);
 let resume;flow.onload();
 flow.organizeAll=()=>new Promise(resolve=>{resume=resolve;});
 flow.highlightEditing.recoverAll=()=>calls.push('recovered');
 layout();await tick();assert.deepEqual(calls,[]);resume();await tick();
 assert.deepEqual(calls,['recovered']);unload();
});
test('result actions flush edits, reject stale content or status, and refresh the index',async()=>{
 const {p,calls}=fixture(),file={path:'Results/Orbit.md'},m={type:'research-result',id:'orbit',selection:'suggested'};
 let raw='Original';
 Object.assign(p.app.vault,{getAbstractFileByPath:()=>file,read:()=>raw});
 p.app.fileManager={processFrontMatter:(_,fn)=>{calls.push('write');fn(m);}};
 p.pdfAnnotations.deletions.flushNote=()=>calls.push('flush');
 p.searchReview={indexFile:()=>calls.push('index'),emit:()=>calls.push('emit')};
 const change=(selection='suggested')=>p.changeResultSelection(file,'orbit',selection,'Original');
 await change();assert.equal(m.selection,'accepted');assert.deepEqual(calls,['flush','write','index','emit']);
 await assert.rejects(change(),/changed/);assert.equal(m.selection,'accepted');
 await change('accepted');assert.equal(m.selection,'suggested');
 p.pdfAnnotations.deletions.flushNote=()=>{raw='Edited';};
 await assert.rejects(change(),/changed/);assert.equal(m.selection,'suggested');
 assert.equal(calls.filter(c=>c==='emit').length,2);
});
test('element PDF selections work and partially initialized PDF++ is ignored',t=>{
 browser(t);
 const {p}=fixture(),file={path:'Papers/Orbit.pdf'},page={nodeType:1,dataset:{pageNumber:'2'},closest:()=>page};
 const leaf={view:{file,containerEl:{contains:()=>true},viewer:{child:{pdfViewer:{pdfViewer:{getPageView:()=>({})}}}}}};
 p.app.workspace.getLeavesOfType=()=>[leaf];p.app.vault.getAbstractFileByPath=()=>file;
 window.getSelection=()=>({anchorNode:page,focusNode:page,getRangeAt:noop,toString:()=>'Orbit'});
 const flow=new Annotations(p);flow.selectionRects=()=>[[1,2,3,4]];
 const plus={};p.app.plugins={plugins:{'pdf-plus':plus}};
 assert.equal(flow.readSelection(),null);plus.lib={};assert.equal(flow.readSelection(),null);
 plus.lib.copyLink={getPageAndTextRangeFromSelection:()=>({selection:[1,2,3,4]})};
 assert.equal(flow.readSelection().sourceLink,'Papers/Orbit.pdf#page=2&selection=1,2,3,4');
});
test('PDF selections come from their own pane and never from another window displaying the same file',t=>{
 browser(t);
 const {p}=fixture(),file={path:'Papers/Orbit.pdf'},w=p.app.workspace;
 const pane=(pageNumber,value)=>{
  const page={nodeType:1,dataset:{pageNumber},closest:()=>page};
  const doc={defaultView:{getSelection:()=>({anchorNode:page,focusNode:page,getRangeAt:noop,toString:()=>value})}};
  return {view:{file,containerEl:{ownerDocument:doc,contains:el=>el===page},
   getViewType:()=>'pdf',viewer:{child:{pdfViewer:{pdfViewer:{getPageView:()=>({})}}}}}};
 };
 const main=pane('1','Orbit'),pop=pane('3','日月山川');
 w.activeLeaf=pop;w.getLeavesOfType=()=>[main,pop];
 window.getSelection=main.view.containerEl.ownerDocument.defaultView.getSelection;
 p.app.vault.getAbstractFileByPath=()=>file;
 p.app.plugins={plugins:{'pdf-plus':{lib:{copyLink:{getPageAndTextRangeFromSelection:()=>({selection:[1,2,3,4]})}}}}};
 const flow=new Annotations(p);flow.selectionRects=()=>[[1,2,3,4]];
 assert.equal(flow.readSelection()?.text,'日月山川');
 assert.equal(flow.readSelection(pop)?.page,3);assert.equal(flow.readSelection(main)?.page,1);
 pop.view.containerEl.ownerDocument.defaultView.getSelection=()=>null;
 assert.equal(flow.readSelection(pop),null);assert.equal(flow.readSelection(),null);
});
test('existing and new popouts get one set of listeners and release them on close and unload',t=>{
 browser(t);
 const {p,events,unload}=fixture(),w=p.app.workspace,flow=new Annotations(p);
 const win=()=>{const listeners=new Map();return {document:{
  listeners,addEventListener(type,fn){assert(!listeners.has(type));listeners.set(type,fn);},
  removeEventListener(type,fn){assert.equal(listeners.get(type),fn);listeners.delete(type);}
 }};};
 const old=win(),next=win(),leaf={view:{containerEl:{ownerDocument:old.document}}};
 w.iterateAllLeaves=fn=>[leaf,leaf].forEach(fn);
 let clicks=0;flow.onPdfClick=()=>clicks++;flow.onload();
 assert(old.document.listeners.has('selectionchange'));
 events['window-open']({},next);events['window-open']({},next);
 next.document.listeners.get('click')();
 assert.equal(clicks,1);
 events['window-close']({},next);assert.equal(next.document.listeners.size,0);
 unload();assert.equal(old.document.listeners.size,0);
});
test('focus during window teardown waits for a stable window, coalesces refreshes and cancels on unload',async t=>{
 browser(t);
 const {p,unload}=fixture(),Sync=require('../src/deletion-sync');
 p.manifest={dir:'.obsidian/plugins/research-library-workflow'};
 p.app.vault.adapter={};p.maintenance={scheduleHealth:()=>calls.push('health')};
 const calls=[];let focus;
 p.registerDomEvent=(_,name,handler)=>{if(name==='focus')focus=handler;};
 t.mock.method(require('../src/recovery-journal').Journal.prototype,'read',async()=>[]);
 const sync=new Sync({plugin:p,app:p.app,data:{}});
 sync.save=async refresh=>{calls.push(refresh);};
 await sync.loadJournal();
 const timers=new Set();
 t.mock.method(global,'setTimeout',(fn,ms)=>{assert(ms>=300);timers.add(fn);return fn;});
 t.mock.method(global,'clearTimeout',fn=>timers.delete(fn));
 focus();focus();await tick();
 assert.deepEqual(calls,[],'file checks started while the window was closing');
 assert.equal(timers.size,1);
 const [run]=timers;timers.clear();await run();
 assert.deepEqual(calls,[true,'health']);
 focus();unload();
 assert.equal(timers.size,0);
 assert.deepEqual(calls,[true,'health'],'refresh after unload');
});
test('Related research only puts its return shortcut on the actual attached library destination',()=>{
 const {p,unload}=fixture(),related=new Related(p);
 p.libraryScope=require('../src/library-scope').inFolder('Library');
 const source={path:'Library/References/Orbits.md'},file={path:'Library/Papers/Orbit.PDF'};
 let bars=0;
 const containerEl={isConnected:true,querySelector:()=>null,createDiv:()=>{bars++;return {remove(){}};},insertBefore(){}};
 p.button=()=>({setAttribute(){}});
 const leaf={view:{file,containerEl}};
 assert.doesNotThrow(()=>related.offerReturn(source,false,null));
 p.app.workspace.activeLeaf=leaf;
 related.offerReturn(source,false,undefined);
 related.offerReturn(source,false,{view:{file:{path:'Outside/Orbit.PDF'},containerEl}});
 containerEl.isConnected=false;related.offerReturn(source,false,leaf);
 assert.equal(bars,0);assert.equal(related.back,null);
 containerEl.isConnected=true;related.offerReturn(source,false,leaf);
 assert.equal(bars,1);assert.equal(related.destination,file);unload();
});
test('leaving a related match releases its shortcut, view and modal on unload',async()=>{
 const {p,events,unload,calls}=fixture(),related=new Related(p);
 Object.assign(related,{bar:{remove:()=>calls.push('removed')},back:noop,destination:{},destinationView:{file:{}},modal:{close:()=>calls.push('closed')}});
 events['file-open']();assert.equal(related.back,null);assert.equal(related.destinationView,null);
 p.searchReview={ready:Promise.resolve()};
 const pending=related.open({extension:'md'});unload();await pending;
 assert.deepEqual(calls,['removed','closed']);
});
test('file explorer handles library guides, search, citations and uppercase PDFs only inside the root',t=>{
 browser(t);
 const {p,calls}=fixture();let click;
 p.libraryScope=require('../src/library-scope').inFolder('Library');
 p.registerDomEvent=(_,name,fn)=>{if(name==='click')click=fn;};
 p.app.vault.getAbstractFileByPath=path=>({path,extension:path.split('.').pop()});
 require('../src/reading-panes').install(p);
 p.open=path=>calls.push(path);p.openReadingTab=file=>calls.push('pdf '+file.path);
 for(const path of ['Library/Help/Intro.md','Library/Search and review.md','Library/Citation lists/Orbit.md','Library/Papers/Orbit.PDF','Help/Intro.md','Library/Other/Note.md']){
  click({button:0,target:{closest:()=>({dataset:{path},querySelector:()=>null})},preventDefault:noop,stopPropagation:noop});
 }
 assert.deepEqual(calls,['Library/Help/Intro.md','Library/Search and review.md','Library/Citation lists/Orbit.md','pdf Library/Papers/Orbit.PDF']);
});
test('question navigation ignores fenced examples and never focuses a replacement editor',async()=>{
 const {p,calls}=fixture(),file={path:'Notes/Orbit.md'},flow=new Annotations(p);
 const raw=['~~~md','## Open questions','~~~','## Questions to check','','```research-library','question-status','```','','Which orbit?'].join('\n');
 const leaf={view:{file,getMode:()=> 'preview',editor:{getValue:()=>raw,setCursor:pos=>calls.push(pos.line),focus:()=>calls.push('focused')}},setViewState:noop};
 p.app.workspace.activeLeaf=leaf;p.app.vault.getAbstractFileByPath=()=>file;
 flow.ensureQuestionWidget=noop;flow.openNote=async()=>leaf;
 await flow.writeQuestion(file);assert.deepEqual(calls,[9,'focused']);
 leaf.setViewState=async()=>{leaf.view.file={path:'Notes/Another.md'};};
 await flow.writeQuestion(file);assert.deepEqual(calls,[9,'focused']);
});
test('a tab reused while its previous editor saves is not overwritten',async()=>{
 const {p,calls}=fixture(),flow=new Annotations(p),file={path:'Notes/Orbit.md'};
 const leaf={view:{file:{path:'Notes/First.md'},getViewType:()=> 'markdown',save:async()=>{leaf.view.file={path:'Notes/Next.md'};}},openFile:()=>calls.push('opened')};
 p.app.workspace.onLayoutReady=fn=>fn();p.app.vault.getAbstractFileByPath=()=>file;
 flow.ensureQuestionWidget=noop;flow.editorLeaf=()=>leaf;
 await assert.rejects(flow.openNote(file),/tab changed/);
 assert.deepEqual(calls,[]);
});
test('toolbar observation follows PDF containers and disconnects when the last pane closes',t=>{
 browser(t);
 const {p,unload}=fixture(),observed=new Set(),host={querySelector:()=>null};
 global.MutationObserver=class{
  observe(node){observed.add(node);}
  disconnect(){observed.clear();}
 };
 const file={path:'Papers/Cloud.pdf',extension:'pdf'};
 let panes=[{view:{file,containerEl:host}}];
 p.app.workspace.getLeavesOfType=()=>panes;
 const flow=new Annotations(p);flow.onload();assert.equal(observed.size,0);
 flow.attachToolbars();assert.deepEqual([...observed],[host]);
 panes=[];flow.attachToolbars();assert.equal(observed.size,0);
 panes=[{view:{file,containerEl:host}}];flow.attachToolbars();unload();assert.equal(observed.size,0);
});

function activation(t,load){
 const p=new Entry(),original=Core.prototype.onload;
 p.setupStatus=async()=>({ready:true,ok:true});
 p.starts=0;p.removals=0;
 p.setupIcon={remove(){p.removals++;}};
 Core.prototype.onload=async function(){this.starts++;await load(this);};
 t.after(()=>{Core.prototype.onload=original;});
 return p;
}
for(const phase of ['registration','index'])test('failed '+phase+' keeps setup available without starting core twice',async t=>{
 const p=activation(t,async plugin=>{
  if(phase==='registration')throw Error('registration failed');
  plugin.annotationWorkflow={};
  plugin.searchReview={ready:Promise.resolve().then(()=>{throw Error('index failed');})};
 });
 await assert.rejects(p.activate(),new RegExp(phase+' failed'));
 await assert.rejects(p.activate(),/reload/i);
 assert.equal(p.starts,1);assert.equal(p.removals,0);assert(!p.activeCore);
});
test('preflight can retry and concurrent activation waits for readiness before removing setup',async t=>{
 let finish;
 const p=activation(t,async plugin=>{
  plugin.annotationWorkflow={};
  plugin.searchReview={ready:new Promise(resolve=>{finish=resolve;})};
 });
 const ready=p.setupStatus;
 p.setupStatus=async()=>({ready:false,reason:'Wait for sync'});
 await assert.rejects(p.activate(),/Wait for sync/);
 p.setupStatus=ready;
 const active=Promise.all([p.activate(),p.activate()]);
 await tick();
 assert.equal(p.starts,1);assert.equal(p.removals,0);
 finish();await active;await p.activate();
 assert(p.activeCore);assert.equal(p.starts,1);assert.equal(p.removals,1);
});
