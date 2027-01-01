const test=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module');
const native=Module._load,obsidian=new Proxy({},{get:(_,key)=>key==='setIcon'?()=>{}:class{}});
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
 const HighlightEditing=require('../src/highlight-editing');
 assert.equal(flow.readSelection()?.text,'日月山川');
 assert.equal(new HighlightEditing(flow).activeSelection()?.text,'日月山川');
 assert.equal(flow.readSelection(pop)?.page,3);assert.equal(flow.readSelection(main)?.page,1);
 pop.view.containerEl.ownerDocument.defaultView.getSelection=()=>null;
 assert.equal(flow.readSelection(pop),null);assert.equal(flow.readSelection(),null);
});
test('PDF capture retries safely until its viewer and current page are ready',async t=>{
 browser(t);
 const {p}=fixture(),file={path:'Papers/Orbit.pdf',extension:'pdf'},w=p.app.workspace;
 const leaf={view:{file,getViewType:()=> 'pdf',containerEl:{ownerDocument:{defaultView:{getSelection:()=>null}},contains:()=>false}}};
 w.activeLeaf=leaf;w.getLeavesOfType=()=>[leaf];p.app.vault.getAbstractFileByPath=path=>path===file.path?file:null;
 const flow=new Annotations(p),calls=[];
 flow.annotations=()=>[];
 p.pdfAnnotations.versionFor=async()=>{calls.push('version');return 'edition';};
 p.pdfAnnotations.ensure=async()=>calls.push('pdf write');
 p.pdfAnnotations.deletions.remember=async()=>calls.push('pending operation');
 p.app.fileManager={processFrontMatter:async()=>calls.push('metadata')};
 p.app.vault.create=async()=>calls.push('note');
 p.app.vault.modifyBinary=async()=>calls.push('excerpt');
 for(const viewer of [undefined,{}, {child:{}}, {child:{pdfViewer:{}}}, {child:{pdfViewer:{pdfViewer:{}}}}]){
  leaf.view.viewer=viewer;
  await assert.rejects(flow.capture(),/PDF is still loading/i);
 }
 assert.equal(flow.inFlight,null);
 assert.deepEqual(calls,[]);
});
test('PDF capture rejects invalid and out-of-range current pages before side effects',async t=>{
 browser(t);
 const {p}=fixture(),file={path:'Papers/Orbit.pdf',extension:'pdf'},w=p.app.workspace;
 const leaf={view:{file,getViewType:()=> 'pdf',containerEl:{ownerDocument:{defaultView:{getSelection:()=>null}},contains:()=>false}}};
 w.activeLeaf=leaf;w.getLeavesOfType=()=>[leaf];p.app.vault.getAbstractFileByPath=path=>path===file.path?file:null;
 const flow=new Annotations(p),calls=[];
 flow.annotations=()=>[];
 p.pdfAnnotations.versionFor=async()=>{calls.push('version');return 'edition';};
 p.pdfAnnotations.ensure=async()=>calls.push('pdf write');
 p.pdfAnnotations.deletions.remember=async()=>calls.push('pending operation');
 p.app.fileManager={processFrontMatter:async()=>calls.push('metadata')};
 p.app.vault.create=async()=>calls.push('note');
 p.app.vault.modifyBinary=async()=>calls.push('excerpt');
 for(const page of [undefined,null,0,-1,1.5,NaN,6]){
  leaf.view.viewer={child:{pdfViewer:{pdfViewer:{currentPageNumber:page,pagesCount:5}}}};
  await assert.rejects(flow.capture(),/PDF is still loading/i);
 }
 assert.deepEqual(calls,[]);
});
test('A pending passage selection does not fall back to a page comment while PDF++ initializes',async t=>{
 browser(t);
 const {p}=fixture(),file={path:'Papers/Orbit.pdf',extension:'pdf'},w=p.app.workspace;
 const page={nodeType:1,dataset:{pageNumber:'2'},closest:()=>page},otherPage={nodeType:1,dataset:{pageNumber:'3'},closest:()=>otherPage};
 const selected={anchorNode:page,focusNode:page,rangeCount:1,isCollapsed:false,toString:()=> 'Passage',getRangeAt:()=>({})};
 const leaf={view:{file,getViewType:()=> 'pdf',containerEl:{ownerDocument:{defaultView:{getSelection:()=>selected}},contains:el=>el===page||el===otherPage},
  viewer:{child:{pdfViewer:{pdfViewer:{currentPageNumber:2,pagesCount:5}}}}}};
 w.activeLeaf=leaf;w.getLeavesOfType=()=>[leaf];p.app.vault.getAbstractFileByPath=path=>path===file.path?file:null;
 p.app.plugins={plugins:{'pdf-plus':{lib:{copyLink:{getPageAndTextRangeFromSelection:()=>({selection:[1,2,3,4]})}}}}};
 const flow=new Annotations(p),calls=[];
 flow.selectionRects=()=>[[1,2,3,4]];flow.annotations=()=>[];
 p.pdfAnnotations.versionFor=async()=>{calls.push('version');return 'edition';};
 assert.equal(flow.readSelection(),null);
 await assert.rejects(flow.capture(),/PDF is still loading/i);
 selected.focusNode=otherPage;
 assert.equal(flow.readSelection(),null);
 await assert.rejects(flow.capture(),/PDF is still loading/i);
 assert.deepEqual(calls,[]);
});
test('Current-page comments and explicit capture sources still use valid pages',async t=>{
 browser(t);
 const {p}=fixture(),file={path:'Papers/Orbit.pdf',extension:'pdf'},w=p.app.workspace,note={path:'Annotations/existing.md'};
 const leaf={view:{file,getViewType:()=> 'pdf',containerEl:{ownerDocument:{defaultView:{getSelection:()=>null}},contains:()=>false},
  viewer:{child:{pdfViewer:{pdfViewer:{currentPageNumber:3,pagesCount:8}}}}}};
 w.activeLeaf=leaf;w.getLeavesOfType=()=>[leaf];p.app.vault.getAbstractFileByPath=path=>path===file.path?file:path===note.path?note:null;
 const flow=new Annotations(p),captured=[];let versionCalls=0;
 flow.editingIssue=()=> '';
 const setExisting=async sourceLink=>{
  const key=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(`edition:${sourceLink}`)))).map(x=>x.toString(16).padStart(2,'0')).join('');
  flow.annotations=()=>[note];p.fields=()=>({capture_key:key});
  p.pdfAnnotations.versionFor=async()=>{versionCalls++;return 'edition';};
  p.pdfAnnotations.backfill=async()=>captured.push('backfill');
  flow.openForWriting=async()=>captured.push('open');
 };
 flow.activePdf=()=>leaf;
 await setExisting('Papers/Orbit.pdf#page=3');
 await flow.capture();
 assert.deepEqual(captured,['backfill','open']);
 captured.length=0;
 leaf.view.viewer=undefined;
 await setExisting('Papers/Orbit.pdf#page=4&selection=1,2,3,4');
 await flow.capture({file,page:4,rect:[1,2,3,4],rects:[[1,2,3,4]],text:'A passage',sourceLink:'Papers/Orbit.pdf#page=4&selection=1,2,3,4'});
 assert.deepEqual(captured,['backfill','open']);
 captured.length=0;leaf.view.viewer={child:{pdfViewer:{pdfViewer:{pagesCount:8}}}};
 await assert.rejects(flow.capture({file,page:9,rect:null,text:'',sourceLink:'Papers/Orbit.pdf#page=9'}),/page is unavailable/i);
 assert.deepEqual(captured,[]);assert.equal(versionCalls,2);
});
test('Retry after PDF loading succeeds once and releases the in-flight capture',async t=>{
 browser(t);
 const {p}=fixture(),file={path:'Papers/Orbit.pdf',extension:'pdf'},w=p.app.workspace,note={path:'Annotations/existing.md'};
 const leaf={view:{file,getViewType:()=> 'pdf',containerEl:{ownerDocument:{defaultView:{getSelection:()=>null}},contains:()=>false}}};
 w.activeLeaf=leaf;w.getLeavesOfType=()=>[leaf];p.app.vault.getAbstractFileByPath=path=>path===file.path?file:path===note.path?note:null;
 const flow=new Annotations(p),calls=[];
 const key=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('edition:Papers/Orbit.pdf#page=2')))).map(x=>x.toString(16).padStart(2,'0')).join('');
 flow.annotations=()=>[note];p.fields=()=>({capture_key:key});
 p.pdfAnnotations.versionFor=async()=> 'edition';p.pdfAnnotations.backfill=async()=>calls.push('backfill');
 flow.openForWriting=async()=>calls.push('open');
 await assert.rejects(flow.capture(),/PDF is still loading/i);
 assert.equal(flow.inFlight,null);
 leaf.view.viewer={child:{pdfViewer:{pdfViewer:{currentPageNumber:2,pagesCount:4}}}};
 const [first,second]=await Promise.all([flow.capture(),flow.capture()]);
 assert.equal(first,note);assert.equal(second,note);
 assert.deepEqual(calls,['backfill','open']);
 assert.equal(flow.inFlight,null);
});
test('readSelection safely ignores a missing getPageView during initialization',t=>{
 browser(t);
 const {p}=fixture(),file={path:'Papers/Orbit.pdf',extension:'pdf'},page={nodeType:1,dataset:{pageNumber:'1'},closest:()=>page};
 const leaf={view:{file,getViewType:()=> 'pdf',containerEl:{ownerDocument:{defaultView:{getSelection:()=>({anchorNode:page,focusNode:page,rangeCount:1,isCollapsed:false,toString:()=> 'Orbit',getRangeAt:()=>({})})}},contains:el=>el===page},
  viewer:{child:{pdfViewer:{pdfViewer:{currentPageNumber:1,pagesCount:2}}}}}};
 p.app.workspace.activeLeaf=leaf;p.app.workspace.getLeavesOfType=()=>[leaf];
 p.app.vault.getAbstractFileByPath=()=>file;
 p.app.plugins={plugins:{'pdf-plus':{lib:{copyLink:{getPageAndTextRangeFromSelection:()=>({selection:[1,2,3,4]})}}}}};
 assert.doesNotThrow(()=>assert.equal(new Annotations(p).readSelection(),null));
});
test('Capture without an active PDF keeps the existing selection-first message',async t=>{
 browser(t);
 const {p}=fixture(),flow=new Annotations(p);
 p.app.workspace.activeLeaf={view:{getViewType:()=> 'markdown',containerEl:{ownerDocument:{defaultView:{getSelection:()=>null}}}}};
 p.app.workspace.getLeavesOfType=()=>[];
 await assert.rejects(flow.capture(),/Select a passage in the PDF first/);
 assert.equal(flow.inFlight,null);
});
test('Highlight selection prefers live text and recovers only a recent selection from the active leaf',t=>{
 browser(t);
 const HighlightEditing=require('../src/highlight-editing'),{p}=fixture(),w=p.app.workspace,file={path:'Papers/Orbit.pdf'},other={path:'Papers/Other.pdf'};
 const pane=f=>({view:{file:f,getViewType:()=> 'pdf',containerEl:{ownerDocument:{defaultView:{getSelection:()=>null}}}}});
 const main=pane(file),pop=pane(file),live={file,page:2,text:'live'},remembered={file,page:1,text:'remembered'};
 const flow=new Annotations(p);w.getLeavesOfType=()=>[main,pop];flow.readSelection=()=>live;
 flow.selections.set(main,{source:remembered,at:1000});w.activeLeaf=main;
 const editing=new HighlightEditing(flow);t.mock.method(Date,'now',()=>5000);
 assert.equal(editing.activeSelection(),live);
 flow.readSelection=()=>null;
 assert.equal(editing.activeSelection(),remembered);
 w.activeLeaf=pop;assert.equal(editing.activeSelection(),null);
 flow.selections.set(pop,{source:{...remembered,file:other},at:1000});
 assert.equal(editing.activeSelection(),null);
});
test('Remembered highlight selections expire at 15 seconds and cannot survive file replacement',t=>{
 browser(t);
 const HighlightEditing=require('../src/highlight-editing'),{p}=fixture(),file={path:'Papers/Orbit.pdf'},replacement={path:'Papers/Orbit.pdf'};
 const leaf={view:{file,getViewType:()=> 'pdf',containerEl:{ownerDocument:{defaultView:{getSelection:()=>null}}}}};
 p.app.workspace.activeLeaf=leaf;p.app.workspace.getLeavesOfType=()=>[leaf];
 const flow=new Annotations(p),source={file,page:1,rects:[[1,2,3,4]]};flow.readSelection=()=>null;
 flow.selections.set(leaf,{source,at:1000});
 const editing=new HighlightEditing(flow);let now=15999;t.mock.method(Date,'now',()=>now);
 assert.equal(editing.activeSelection(),source);
 now=16000;
 assert.equal(editing.activeSelection(),null);
 now=999;
 assert.equal(editing.activeSelection(),null);
 now=1001;
 leaf.view.file=replacement;
 assert.equal(editing.activeSelection(),null);
});
function capturePanes(t){
 browser(t);
 const {p}=fixture(),w=p.app.workspace,file={path:'Papers/Orbit.pdf',extension:'pdf'},flow=new Annotations(p);
 const page={nodeType:1,dataset:{pageNumber:'2'},closest:()=>page};
 const selected={anchorNode:page,focusNode:page,rangeCount:1,toString:()=> 'New text',getRangeAt:()=>({})};
 const win={getSelection:()=>selected},handlers={};
 const toolbar={querySelector:()=>null,createEl:(_,opts)=>({addEventListener:(name,fn)=>{
  if(opts.cls.includes('research-comment-button')){handlers[name]=fn;handlers.attr=opts.attr;}
 }})};
 const pane=active=>({view:{file,getViewType:()=> 'pdf',containerEl:{
  ownerDocument:{defaultView:win},contains:el=>active&&el===page,querySelector:()=>active?toolbar:null
 },viewer:{child:{file,pdfViewer:{pdfViewer:{currentPageNumber:2,pagesCount:5}}}}}});
 const other=pane(false),leaf=pane(true),reader=leaf.view.viewer.child.pdfViewer.pdfViewer;
 w.activeLeaf=leaf;w.getLeavesOfType=()=>[other,leaf];
 p.app.vault.getAbstractFileByPath=path=>path===file.path?file:null;
 p.app.plugins={plugins:{'pdf-plus':{lib:{copyLink:{getPageAndTextRangeFromSelection:()=>({selection:[1,2,3,4]})}}}}};
 flow.selectionRects=()=>[[1,2,3,4]];
 p.reading={current:()=>({path:file.path,page:2})};
 return {p,w,file,flow,leaf,other,reader,handlers,win};
}
test('After a failed passage capture, retry creates one highlight and one linked note',async t=>{
 const {p,flow,reader}=capturePanes(t),calls=[],note={path:'Annotations/Orbit.md'};
 flow.annotations=()=>[];flow.editingIssue=()=>'';flow.uniquePath=async()=>note.path;
 p.references=()=>[];p.pageLayout={annotationBody:()=>''};
 p.pdfAnnotations.versionFor=async()=>{calls.push('version');return 'edition';};
 p.pdfAnnotations.ensure=async source=>{
  assert.equal(source.sourceLink,'Papers/Orbit.pdf#page=2&selection=1,2,3,4');
  calls.push('highlight');return {id:'7R',nm:'orbit'};
 };
 flow.readPdf=async()=>({getPage:async page=>{assert.equal(page,2);return {};},destroy:noop});
 flow.excerpt=async()=>{calls.push('excerpt');return 'Assets/Excerpts/Orbit.png';};
 p.app.vault.create=async(path,body)=>{
  assert.equal(path,note.path);assert.match(body,/Papers\/Orbit[.]pdf#page=2&annotation=7R/);
  calls.push('note');return note;
 };
 p.pdfAnnotations.deletions.remember=async(n,fields)=>{
  assert.equal(n,note);assert.equal(fields.source_text,'New text');assert.equal(fields.annotation_format,2);
  assert.equal(fields.source_page,2);assert.deepEqual(fields.source_quad_rects,[[1,2,3,4]]);
  calls.push('remember');
 };
 flow.openForWriting=async n=>{assert.equal(n,note);calls.push('open');};
 await assert.rejects(flow.capture(),/PDF is still loading/i);
 assert.deepEqual(calls,[]);assert.equal(flow.inFlight,null);
 reader.getPageView=()=>({});
 const results=await Promise.all([flow.capture(),flow.capture()]);
 assert.deepEqual(results,[note,note]);assert.equal(flow.inFlight,null);
 assert.deepEqual(calls,['version','highlight','excerpt','note','remember','open']);
});
test('Add comment toolbar does not promise an unregistered keyboard shortcut',t=>{
 const {flow,handlers}=capturePanes(t);
 flow.attachToolbars();
 assert.equal(handlers.attr['aria-label'],'Add comment');
 assert.equal(handlers.attr.title,'Add comment');
});
test('Toolbar refuses an unresolved selection even when mouse focus clears it before click',async t=>{
 const {flow,handlers,win}=capturePanes(t),sources=[];
 flow.capture=async source=>sources.push(source);flow.attachToolbars();
 const click=async detail=>handlers.click({detail});
 await assert.rejects(click(0),/passage|selection/i);
 handlers.mousedown({preventDefault:noop});win.getSelection=()=>null;
 await assert.rejects(click(1),/passage|selection/i);
 assert.deepEqual(sources,[]);
 await click(0);
 assert.equal(sources[0].sourceLink,'Papers/Orbit.pdf#page=2');
});
test('An unresolved new selection cannot adjust an older highlight',t=>{
 const {flow,file,leaf}=capturePanes(t),Editing=require('../src/highlight-editing');
 flow.selections.set(leaf,{at:Date.now(),source:{file,page:1,text:'Old text'}});
 assert.equal(new Editing(flow).activeSelection(),null);
});
test('A background PDF selection cannot be captured from a Markdown pane',async t=>{
 const {flow,w,win,reader,p}=capturePanes(t);
 reader.getPageView=()=>({});
 w.activeLeaf={view:{getViewType:()=> 'markdown',containerEl:{ownerDocument:{defaultView:win}}}};
 flow.editingIssue=()=>'';p.pdfAnnotations.versionFor=async()=>assert.fail('used background PDF');
 await assert.rejects(flow.capture(),/Select a passage in the PDF first/);
});
test('Live and remembered comments check editability on their own pane',async t=>{
 const {flow,p,win,leaf,other,reader}=capturePanes(t);
 reader.getPageView=()=>({});
 const live=flow.readSelection(leaf);assert.equal(live.text,'New text');
 flow.selections.set(leaf,{at:Date.now(),source:live});
 flow.editingIssue=child=>child===leaf.view.viewer.child?'':'wrong reader';
 p.pdfAnnotations.versionFor=async()=>{throw Error('reached version check');};
 await assert.rejects(flow.capture(),/reached version check/);
 win.getSelection=()=>null;
 await assert.rejects(flow.capture(),/reached version check/);
 other.view.viewer.child.pdfViewer.pdfViewer.pagesCount=0;
 await assert.rejects(flow.capture(live,leaf),/reached version check/);
});
test('Simultaneous requests in different panes never return the other pane’s note',async t=>{
 const {flow,w,other}=capturePanes(t),note={path:'Annotations/Note.md'};
 flow.createFromSelection=async()=>note;
 const first=flow.capture();w.activeLeaf=other;
 await assert.rejects(flow.capture(),/in progress/i);
 assert.equal(await first,note);assert.equal(flow.inFlight,null);
 assert.equal(await flow.capture(),note);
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
function documentFixture(classes=[],withBody=true){
 const activeObservers=new Set(),handlers=new Map();
 const makeBody=()=>{
  const values=new Set(classes);
  return {classList:{add:value=>values.add(value),remove:value=>values.delete(value),contains:value=>values.has(value)},classes:values};
 };
 const doc={listeners:handlers,documentElement:{},defaultView:{MutationObserver:class{
  constructor(callback){this.callback=callback;this.connected=false;}
  observe(){this.connected=true;activeObservers.add(this);}
  disconnect(){this.connected=false;activeObservers.delete(this);}
  notify(){this.callback();}
 }},addEventListener(type,fn){if(!handlers.has(type))handlers.set(type,new Set());handlers.get(type).add(fn);},
 removeEventListener(type,fn){handlers.get(type)?.delete(fn);if(!handlers.get(type)?.size)handlers.delete(type);}};
 if(withBody)doc.body=makeBody();
 return {doc,activeObservers,makeBody};
}
function documentWorkspace(main,leaves=[]){
 const events={},cleanups=[],workspace={iterateAllLeaves:fn=>leaves.forEach(fn),on:(name,fn)=>{events[name]=fn;return {off(){if(events[name]===fn)delete events[name];}};}};
 const plugin={app:{workspace},register:fn=>cleanups.push(fn),registerEvent:event=>cleanups.push(()=>event?.off?.())};
 return {plugin,events,unload(){for(const fn of cleanups.reverse())fn();},cleanups};
}
function withDocument(doc,fn){
 const previous=global.document;global.document=doc;
 try{return fn();}finally{if(previous===undefined)delete global.document;else global.document=previous;}
}
test('plugin UI styling follows main, existing and opened documents without duplicating setup',t=>{
 const install=require('../src/ui-style'),main=documentFixture(['user-main']),old=documentFixture(['user-old']),next=documentFixture(['user-next']);
 const leaves=[old.doc,old.doc].map(doc=>({view:{containerEl:{ownerDocument:doc}}}));
 const {plugin,events,unload}=documentWorkspace(main.doc,leaves);
 withDocument(main.doc,()=>install(plugin));
 assert(main.doc.body.classList.contains('research-library-ui'));
 assert(old.doc.body.classList.contains('research-library-ui'));
 events['window-open']({}, {document:next.doc});events['window-open']({}, {document:next.doc});
 assert(next.doc.body.classList.contains('research-library-ui'));
 assert.equal(old.activeObservers.size,0);assert.equal(next.activeObservers.size,0);
 events['window-close']({}, {document:next.doc});events['window-close']({}, {document:next.doc});
 assert(!next.doc.body.classList.contains('research-library-ui'));
 assert(next.doc.body.classList.contains('user-next'));
 unload();
 assert(!main.doc.body.classList.contains('research-library-ui'));
 assert(!old.doc.body.classList.contains('research-library-ui'));
 assert(!next.doc.body.classList.contains('research-library-ui'));
 assert.deepEqual([...main.doc.body.classes],['user-main']);
 assert.deepEqual([...old.doc.body.classes],['user-old']);
 assert.deepEqual([...next.doc.body.classes],['user-next']);
});
test('plugin UI styling waits for body and cancels pending setup on close or unload',t=>{
 const install=require('../src/ui-style'),main=documentFixture([],true),late=documentFixture([],false),cancelled=documentFixture([],false);
 const {plugin,events,unload}=documentWorkspace(main.doc);
 withDocument(main.doc,()=>install(plugin));
 events['window-open']({}, {document:late.doc});events['window-open']({}, {document:cancelled.doc});
 assert.equal(late.activeObservers.size,1);assert.equal(cancelled.activeObservers.size,1);
 const pending=[...cancelled.activeObservers][0];
 events['window-close']({}, {document:cancelled.doc});
 assert.equal(cancelled.activeObservers.size,0);
 cancelled.doc.body=cancelled.makeBody();
 pending.notify();
 assert(!cancelled.doc.body.classList.contains('research-library-ui'));
 late.doc.body=late.makeBody();
 for(const observer of [...late.activeObservers])observer.notify();
 assert(late.doc.body.classList.contains('research-library-ui'));
 assert.equal(late.activeObservers.size,0);
 unload();
 assert.equal(late.activeObservers.size,0);
 assert(!late.doc.body.classList.contains('research-library-ui'));
});
test('closing a document removes only its owned class and duplicate close is harmless',t=>{
 const install=require('../src/ui-style'),main=documentFixture(),popout=documentFixture(['research-library-ui','user']);
 const {plugin,events,unload}=documentWorkspace(main.doc);
 withDocument(main.doc,()=>install(plugin));
 events['window-open']({}, {document:popout.doc});
 events['window-close']({}, {document:popout.doc});events['window-close']({}, {document:popout.doc});
 assert.deepEqual([...popout.doc.body.classes],['research-library-ui','user']);
 unload();
 assert(!main.doc.body.classList.contains('research-library-ui'));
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
