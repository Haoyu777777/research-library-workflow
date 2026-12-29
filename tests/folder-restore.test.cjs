const test=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module');
const original=Module._load;
Module._load=function(id,...args){return id==='obsidian'?{Modal:class{},parseYaml:JSON.parse}:original.call(this,id,...args);};
const Restore=require('../src/folder-restore');
const {onlyRestoredFiles}=require('../src/library-discovery');
Module._load=original;
const Backup=require('../src/folder-backup'),Recovery=require('../src/recovery-journal');
const {MARKER}=require('../src/setup-policy'),scope=require('../src/library-scope').inFolder('Work/Study');

function fixture(){
 const version='0.5.1',root=scope.root,history=JSON.stringify({schema:1,libraryRoot:root,records:[],editions:[]});
 const recovery=Recovery.namespace(scope)+'/'+Backup.digest(history)+'.json';
 const id='rl-'+'3'.repeat(32);
 const files={
  'library.json':JSON.stringify({format:1,libraryRoot:root,pluginVersion:version,recovery}),
  [recovery]:history,
  'files/Home.md':'---\n'+JSON.stringify({type:'research-home',research_library_distribution:MARKER,research_library_id:id})+'\n---\n',
  'files/Notes/研究.md':'\uFEFF---\r\n---\r\nΩ\r\n','files/Papers/Orbit.pdf':'%PDF-fictional'
 };
 const manifest={format:'library-folder-v1',archiveSha256:'a'.repeat(64),files:{}};
 const refresh=()=>{manifest.files=Object.fromEntries(Object.entries(files).map(([k,v])=>[k,Backup.digest(v)]));};
 refresh();
 const children=[],vault={configDir:'.obsidian',getRoot:()=>({children})};
 const p={app:{vault},manifest:{version,id:'research-library-workflow'},storage:()=>({inspect:async()=>({value:null})}),
  setupStatus:async()=>({ok:true,ready:false,canCreateFolder:true})};
 const preview=()=>Restore.preview(p,new Blob([JSON.stringify(manifest)]),Object.entries(files).map(([name,bytes])=>
  Object.assign(new Blob([bytes]),{webkitRelativePath:'Orbit/'+name})));
 return {files,preview,p,children,refresh,id};
}
test('folder recovery previews the verified identity and journal without touching the destination',async()=>{
 const {preview,id,children}=fixture(),plan=await preview();
 assert.equal(plan.setup.libraryId,id);assert.equal(plan.setup.libraryRoot,'Work/Study');
 assert(!plan.setup.backupsEnabled);assert.equal(plan.notes,2);assert.equal(plan.pdfs,1);
 assert.equal(plan.history,0);assert.equal(children.length,0);
});
test('mismatches, path escapes, a different recovery root and ambiguous file names stop before setup',async()=>{
 const {preview,files}=fixture();
 files['files/Home.md']+='Different';await assert.rejects(preview,/verification/);
 for(const name of ['files/../Other.md','files/.obsidian/settings.json','files/Notes/研究.MD','files/Papers/Run.js']){
  const f=fixture();f.files[name]='foreign';f.refresh();await assert.rejects(f.preview);assert(!f.children.length);
 }
 const f=fixture(),key=Object.keys(f.files).find(k=>k.startsWith('recovery-'));
 f.files[key]=f.files[key].replace('Work/Study','Work/Other');f.refresh();
 await assert.rejects(f.preview);assert(!f.children.length);
});
test('a vault populated after preview cannot be overwritten or configured',async()=>{
 const {preview,p,children}=fixture(),plan=await preview();
 children.push({path:'Welcome.md'});
 await assert.rejects(Restore.restore(p,plan),/empty/);
 assert(!p.initializing);assert.equal(children[0].path,'Welcome.md');
});
test('restore refuses extra or replaced files at activation without reading them',()=>{
 const a={path:'Work/Study/Home.md'},b={path:'Work/Study/Notes/Idea.md'};
 const matches=(...files)=>onlyRestoredFiles({getFiles:()=>files},[{file:a},{file:b}]);
 assert(matches(b,a));
 assert(!matches(a,{...b}));
 assert(!matches(a,a));
 assert(!matches(a,b,{get path(){throw Error('foreign file inspected');}}));
});
