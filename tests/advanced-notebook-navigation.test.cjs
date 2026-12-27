const test=require('node:test'),assert=require('node:assert/strict');
const {groups}=require('../src/library-folders');
const {scoped,reviewItems}=require('../src/home');
const {index,filter,counts}=require('../src/math-library');
const paper=(title,path,folder,ids=['A'])=>({title,path,folder,type:'paper',projectIDs:ids,m:{title}});
const papers=[paper('Duplicate','2','Papers/Sub'),paper('Duplicate','1','Papers/Sub'),paper('Root','3','Papers'),paper('Other','4','Papers/Else',['B']),{...paper('Draft','5','Drafts/PDFs'),type:'draft'}];
test('Folders preserve versions, separate private drafts and apply scope before filtering',()=>{
 const before=structuredClone(papers);
 assert.deepEqual(groups(papers,'A','').map(({folder,items})=>[folder,items.map(v=>v.path)]),[['Drafts',['5']],['Papers',['3']],['Papers/Sub',['1','2']]]);
 assert.deepEqual(groups(papers,'A','Other',()=>true).flatMap(g=>g.items).map(v=>v.path),['5','3','1','2']);
 assert.equal(groups(papers,'*','sub',()=>false)[0].items.length,2);
 assert.deepEqual(papers,before);
});
test('Review shows each recently edited note once and preserves independent memberships',()=>{
 const item={projectIDs:['A'],m:{},pinned:true,hasQuestions:true,modified:5};
 const resolved={...item,modified:2,resolved:true};
 const list=[item,resolved,{...item,m:{selection:'dismissed'}},{...item,projectIDs:['B']}];
 assert.deepEqual(reviewItems(scoped(list,'A')),{questions:[item],pinned:[item,resolved],recent:[item,resolved]});
});
test('Transcribed passages are reachable in Suggestions then Library without promoting ordinary comments',()=>{
 const result=selection=>({title:'Passage',kind:'comment',m:{selection},type:'result'});
 const entries=[result('accepted'),result('suggested'),result('dismissed'),{...result(),type:'annotation'}];
 assert.deepEqual(counts(entries),{saved:1,review:1});
 assert.equal(filter(index(entries),{view:'review'})[0].entry,entries[1]);
 assert.equal(filter(index(entries),{kind:'passage'})[0].entry,entries[0]);
});
const {supportPaths}=require('../src/library-folders');
const files=paths=>paths.map(path=>({path}));
test('Only known support trees disappear, extra personal files restore their folder',()=>{
 const roots=['Assets','Templates','Inbox','Sources'];
 const contents=files([...roots,'Assets/Excerpts','Assets/Excerpts/0123456789abcdef0123.png','Assets/Excerpts/0123456789abcdef0123456789abcdef.png','Templates/Paper note.md','Inbox/Review inbox.md','Sources/Original files','Sources/Original files/Book - protected original.pdf.zip','Projects','Notes','References','Papers','Drafts','Results']);
 assert.deepEqual(supportPaths(contents,()=>null).folders.sort(),roots.sort());
 assert.deepEqual(supportPaths([...contents,...files(roots.map(f=>f+'/Private.md'))],()=>null).folders,[]);
});
test('Only generated indexes can hide and folders with real comments stay visible',()=>{
 const parent='Annotations/Test (2)',index=parent+'/_Comments.md',paths=files(['Annotations',parent,index]);
 assert.deepEqual(supportPaths(paths,()=>null),{folders:[],indexes:[]});
 const check=()=> 'paper-annotation-index';
 assert.deepEqual(supportPaths(paths,check),{folders:[parent],indexes:[index]});
 assert.deepEqual(supportPaths([...paths,{path:parent+'/p0001 - Proof.md'}],check),{folders:[],indexes:[index]});
});
test('Staging is visible while a move has outstanding data',()=>{
 const path='_Naming staging',dir={path:path+'/'+'1'.repeat(36),children:[]};
 assert.deepEqual(supportPaths([{path},dir],()=>null).folders,[path]);
 assert.deepEqual(supportPaths([{path},dir,{path:dir.path+'/work.pdf'}],()=>null).folders,[]);
});

test('support visibility follows recycled explorer rows, scoped folders and unload',()=>{
 const fs=require('node:fs'),vm=require('node:vm'),{createRequire}=require('node:module');
 const file=require.resolve('../src/library-folders'),native=createRequire(file);
 const scope=require('../src/library-scope').inFolder('Library');
 const files=[{path:'Library/Templates',children:[]},{path:'Library/Templates/Paper note.md'}];
 const rows=files.map(({path})=>row(path));rows.push(row('Templates/Paper note.md'));
 function row(path){
  const classes=new Set();
  return {dataset:{path},classList:{toggle:(key,v)=>v?classes.add(key):classes.delete(key),remove:key=>classes.delete(key)},
    hidden:()=>classes.has('rl-support-hidden')};
 }
 let notify,dispose,toggle,disconnected=false;
 const button={setAttribute(){},remove(){}},header={createEl:()=>button};
 const host={nodeType:1,matches:()=>false,classList:{contains:()=>false},querySelector:()=>header,querySelectorAll:()=>rows};
 const workspace={getLeavesOfType:()=>[{view:{containerEl:host}}],onLayoutReady:fn=>fn(),on(){}};
 const p={libraryScope:scope,app:{workspace,vault:{getAllLoadedFiles:()=>files,on(){}},metadataCache:{on(){}},
  loadLocalStorage:()=>false,saveLocalStorage(){}},register:fn=>{dispose=fn;},registerEvent(){},run:fn=>fn(),
  addCommand:c=>{toggle=c.callback;}};
 const mod={exports:{}};
 vm.runInNewContext(fs.readFileSync(file,'utf8')+'\nmodule.exports=installFilter;',{
  module:mod,clearTimeout,setTimeout,require:id=>id==='obsidian'?{setIcon(){},Notice:class{}}:native(id),
  MutationObserver:class{constructor(fn){notify=fn;}observe(){}disconnect(){disconnected=true;}}
 });
 mod.exports(p);
 assert.deepEqual(rows.map(r=>r.hidden()),[true,true,false]);
 rows[1].dataset.path='Library/Notes/Orbit.md';
 notify([{type:'attributes',target:rows[1]}]);assert.equal(rows[1].hidden(),false);
 toggle();assert.equal(rows[0].hidden(),false);
 toggle();assert.equal(rows[0].hidden(),true);
 files.push({path:'Library/Templates/Another.md'});toggle();toggle();assert.equal(rows[0].hidden(),false);
 files.pop();toggle();toggle();assert.equal(rows[0].hidden(),true);
 dispose();assert.equal(rows[0].hidden(),false);assert.ok(disconnected);
});
test('export captions use a separate label, survive repaint and detach without editing native names',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),{createRequire}=require('node:module');
 const file=require.resolve('../src/tex-export'),native=createRequire(file),mod={exports:{}};
 const name='Orbit - 2025-04-03',folder={path:'Exports/'+name,name,children:[]};
 let caption,paint,dispose,pending;
 const row={
  dataset:{path:folder.path},hasAttribute:()=>!!row.dataset.rlExport,
  removeAttribute:key=>{if(key==='data-rl-export')delete row.dataset.rlExport;},
  querySelector:selector=>selector.includes('rl-export-caption')?caption:null,
  createSpan:()=>caption={dataset:{},setText(title){this.text=title;},createEl(_,opt){this.detail=opt.text;},remove(){caption=null;}}
 };
 const host={querySelectorAll:()=>[row],addEventListener(){},removeEventListener(){}};
 const vault={on(){},getAbstractFileByPath:path=>path==='Exports'?{children:[folder]}:null,
  adapter:{stat:()=>({type:'file',size:20,mtime:1}),read:()=> 'Fictional source'}};
 const workspace={on(){},trigger(){},onLayoutReady:fn=>fn(),getLeavesOfType:()=>[{view:{containerEl:host}}]};
 vm.runInNewContext(fs.readFileSync(file,'utf8'),{module:mod,Buffer,clearTimeout,setTimeout:fn=>fn(),
  MutationObserver:class{constructor(fn){paint=fn;}observe(){}disconnect(){}},
  require:id=>id==='obsidian'?{Modal:class{}}:native(id)});
 mod.exports.install({app:{vault,workspace},registerEvent(){},register:fn=>{dispose=fn;},run:fn=>{pending=fn();}});
 await pending;
 assert.equal(caption.text,'Orbit');assert.equal(caption.detail,'TeX · 2025-04-03');
 const previous=caption;paint();assert.equal(caption,previous);
 row.dataset.path='Notes/Other';paint();assert.equal(caption,null);
 row.dataset.path=folder.path;paint();assert.ok(caption);
 dispose();assert.equal(caption,null);assert.equal(row.dataset.path,folder.path);
});

test('export labels are relative to the active library even in nested shared vaults',()=>{
 const {exportLabel}=require('../src/library-folders');
 const {inFolder,dedicated}=require('../src/library-scope');
 for(const scope of [dedicated,inFolder('Work/Study')]){
  const file=(name,extension='tex')=>({path:scope.paths.exports+'/'+name,extension,basename:'Orbit'});
  assert.equal(exportLabel(scope,file('Orbit/main.tex')),'Orbit');
  assert.equal(exportLabel(scope,file('Orbit/Appendix.tex')),'Orbit/Appendix.tex');
  assert.equal(exportLabel(scope,file('Orbit.bib','bib')),'Orbit');
 }
});
