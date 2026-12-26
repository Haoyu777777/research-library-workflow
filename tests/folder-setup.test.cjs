const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {preview,layout}=require('../src/folder-setup');
const {dedicated}=require('../src/library-scope'),guides=require('../src/guide-assets');
const {availability}=require('../src/setup-policy');
function fixture(t){
 const base=fs.mkdtempSync(path.join(os.tmpdir(),'rl-preview-'));
 t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
 const entries=new Map();
 function add(name,body){
  const dest=path.join(base,name);
  if(body===undefined)fs.mkdirSync(dest);
  else fs.writeFileSync(dest,body);
  entries.set(name,{path:name,children:body===undefined?[]:undefined});
 }
 add('Work');add('Work/Algebra.md','An unrelated note');add('Home.md','My personal dashboard');
 const vault={configDir:'Settings',getAbstractFileByPath:p=>entries.get(p),
  adapter:{getBasePath:()=>base,exists:async p=>fs.existsSync(path.join(base,p))}};
 const check=(name,platform)=>preview(vault,name,guides,platform);
 return {base,vault,entries,add,check};
}
test('preview mirrors dedicated setup under a new folder without creating it or editing existing files',async t=>{
 const {base,check}=fixture(t),initial=fs.readdirSync(base,{recursive:true}).sort();
 const source=layout(dedicated,guides);
 for(const root of ['Reading','Work/Research Library','Work/数学']){
  const plan=await check(root);
  assert.equal(plan.root,root);
  assert.deepEqual(plan.notes,source.notes.map(n=>root+'/'+n));
  assert.deepEqual(plan.folders,source.folders.map(n=>root+'/'+n));
  assert.equal(plan.notes.length,Object.keys(guides).length+2);
 }
 assert.deepEqual(fs.readdirSync(base,{recursive:true}).sort(),initial);
 assert.equal(fs.readFileSync(path.join(base,'Home.md'),'utf8'),'My personal dashboard');
 assert.equal(fs.readFileSync(path.join(base,'Work/Algebra.md'),'utf8'),'An unrelated note');
});
test('preview refuses ambiguous, hidden, reserved and configuration paths',async t=>{
 const {check,add}=fixture(t);
 add('Work/Café');
 for(const name of ['','..','Work/../A','/Home','Work\\A','Work//A','Work/.hidden','settings/Library',
  'Settings','AUX','Work/COM1.txt','Work/ABC.','Work/ New','Work/A#B','Work/[x]','Work/\u202eA','Work/Cafe\u0301',
  'Work','work','Work/ALGEBRA.MD','Home.md/Notes','Unknown/Library','a'.repeat(256)]){
  assert.ok((await check(name)).error,name);
 }
 assert.match((await check('a'.repeat(205),'win32')).error,/shorter/);
});
test('rechecking catches sync collisions, including unindexed files and stale index entries',async t=>{
 const {check,base,entries}=fixture(t);
 assert.equal((await check('Work/New')).root,'Work/New');
 fs.writeFileSync(path.join(base,'Work','NEW'),'synced');
 assert.match((await check('Work/New')).error,/already/);
 entries.set('Work/Cloud',{path:'Work/Cloud'});
 assert.match((await check('Work/Cloud')).error,/already/);
});
test('a junction cannot redirect the proposed library',async t=>{
 const {base,entries,check}=fixture(t);
 fs.symlinkSync(path.join(base,'Work'),path.join(base,'Alias'),'junction');
 entries.set('Alias',{path:'Alias',children:[]});
 assert.match((await check('Alias/Reading')).error,/symbolic/);
 assert(!fs.existsSync(path.join(base,'Work','Reading')));
});
test('a blocked dedicated setup does not list unrelated note names or suggest emptying the vault',()=>{
 const status=availability({platform:'darwin',files:['Work/Personal.md','Home.md'],pdfAvailable:true,pdfCompatible:true});
 assert(!status.ok);
 assert.doesNotMatch(JSON.stringify(status),/Personal|Home\.md|move all/);
});
test('Windows preview reserves space for nested annotation names and rename staging',async t=>{
 const {check,base}=fixture(t);
 const length=240-base.length-'/Annotations'.length-2-52-24;
 assert(!(await check('x'.repeat(length),'win32')).error);
 assert.match((await check('x'.repeat(length+1),'win32')).error,/shorter/);
});
