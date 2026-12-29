const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm'),Module=require('node:module');
const parseYaml=raw=>Object.fromEntries(raw.split('\n').filter(Boolean).map(line=>{
 const i=line.indexOf(':'),v=line.slice(i+1).trim(),k=line.slice(0,i);
 try{return [k,JSON.parse(v)];}catch{return [k,v];}
}));
const mock=new Proxy({parseYaml},{get:(o,k)=>o[k]||class{}});
const native=Module._load;
Module._load=function(id,...args){return id==='obsidian'?mock:native.call(this,id,...args);};
test.after(()=>{Module._load=native;});
const Core=require('../src/main'),Projects=require('../src/projects'),Import=require('../src/paper-import');
const Folder=require('../src/folder-setup'),guides=require('../src/guide-assets');
// Exercise the entry point, protected settings, projects and template without an Electron window.
class Headless extends Core{
 async onload(){
  this.starts=(this.starts||0)+1;
  const data=await this.loadData();
  this.pdfAnnotations={data,deletions:{save:()=>this.saveData(data)}};
  this.annotationWorkflow={};this.searchReview={};
  this.projects=new Projects(this);
  await this.projects.initialize();
  await new Import(this).ensureTemplate();
 }
}
const filename=require.resolve('../src/entry'),req=Module.createRequire(filename),mod={};
vm.runInNewContext(fs.readFileSync(filename,'utf8'),{module:mod,process:{platform:'darwin'},require:k=>k==='./main'?Headless:req(k)});
const Plugin=mod.exports,root='Work/Study',home=root+'/Home.md';
async function fixture(t){
 const base=fs.mkdtempSync(path.join(os.tmpdir(),'rl-shared-'));
 t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
 const disk=p=>path.join(base,p),map=new Map();
 const manifest={dir:'.obsidian/plugins/research-library-workflow',version:'0.4.1'};
 fs.mkdirSync(disk(manifest.dir),{recursive:true});
 const vault={
  configDir:'.obsidian',adapter:{getBasePath:()=>base,exists:async p=>fs.existsSync(disk(p))},
  getAbstractFileByPath:p=>map.get(p),getFiles:()=>[...map.values()].filter(f=>!f.children),
  getMarkdownFiles:()=>vault.getFiles().filter(f=>f.extension==='md'),
  async createFolder(p){fs.mkdirSync(disk(p));const f={path:p,children:[]};map.set(p,f);return f;},
  async create(p,text){
   fs.writeFileSync(disk(p),text,{flag:'wx'});
   const f={path:p,extension:'md',basename:path.basename(p,'.md')};map.set(p,f);return f;
  },
  read:async f=>fs.readFileSync(disk(f.path),'utf8'),
  delete:async f=>{fs.unlinkSync(disk(f.path));map.delete(f.path);}
 };
 await vault.createFolder('Work');
 await vault.create('Home.md','Personal home');
 await vault.create('Work/Other.md','Ordinary note');
 const noop=()=>{},io={read:noop,process:noop,addAnnotation:noop,getContentsFromAnnotation:noop,setContentsToAnnotation:noop,setAuthorToAnnotation:noop,deleteAnnotation:noop,findAnnotationRef:noop};
 const plus={settings:{},saveSettings:noop,lib:{isEditable:()=>true,highlight:{writeFile:{getPdfIo:()=>io},geometry:{rectsToQuadPoints:noop,mergeRectangles:noop}},copyLink:{getPageAndTextRangeFromSelection:noop}}};
 const app={vault,workspace:{getLeavesOfType:()=>[]},metadataCache:{getFileCache:()=>({})},plugins:{plugins:{'pdf-plus':plus}}};
 return {vault,map,disk,make:()=>Object.assign(new Plugin(),{app,manifest})};
}
test('a redirected plugin directory cannot supply settings or receive a protected save',async t=>{
 const {make,disk}=await fixture(t),p=make(),store=p.storage();
 assert.equal(await store.load(),null);
 const folder=disk(p.manifest.dir),other=disk('Other plugin files');
 fs.renameSync(folder,other);fs.symlinkSync(other,folder,'junction');
 await assert.rejects(store.save({title:'Blue orbit'}),/linked/i);
 assert.deepEqual(fs.readdirSync(other),[]);
 fs.writeFileSync(path.join(other,'data.json'),JSON.stringify({title:'Saffron orbit'}));
 await assert.rejects(make().storage().inspect(),/linked/i);
 await assert.rejects(make().storage().load(),/linked/i);
 assert.deepEqual(fs.readdirSync(other),['data.json']);
});
test('activate once, reopen and reject a replacement Home or moved folder',async t=>{
 const {make,disk,map,vault}=await fixture(t),p=make();
 const install=Folder.install(p,root,guides);
 await assert.rejects(Folder.install(p,root,guides),/already/);
 await install;
 assert.equal(p.starts,1);
 assert.equal(p.libraryScope.paths.home,home);
 assert(fs.existsSync(disk(root+'/Templates/Paper note.md')));
 assert(fs.existsSync(disk(root+'/Projects/Research.md')));
 assert.deepEqual(vault.getFiles().filter(f=>!f.path.startsWith(root+'/')).map(f=>f.path),['Home.md','Work/Other.md']);
 const newer=make();
 newer.manifest={...newer.manifest,version:'0.5.0'};
 assert.equal((await newer.setupStatus()).upgrade.from,'0.4.1');
 await assert.rejects(newer.activate(),/setup/);
 assert.equal(newer.starts,undefined);
 const next=make();
 await next.activate();await next.activate();
 assert.equal(next.starts,1);
 assert.equal(next.folderIdentity.id,p.folderIdentity.id);
 assert.equal(fs.readFileSync(disk('Home.md'),'utf8'),'Personal home');
 const original=fs.readFileSync(disk(home),'utf8');
 fs.writeFileSync(disk(home),original.replace(p.folderIdentity.id,'rl-'+'0'.repeat(32)));
 await assert.rejects(make().activate(),/missing or changed/);
 fs.writeFileSync(disk(home),original);
 map.delete(root);
 assert(!next.libraryScope.contains(home));
 await assert.rejects(make().activate(),/missing or changed/);
});
test('an existing library waits for compatible PDF++ hooks and opens on retry without new setup',async t=>{
 const {make,disk}=await fixture(t);
 await Folder.install(make(),root,guides);
 const p=make(),io=p.app.plugins.plugins['pdf-plus'].lib.highlight.writeFile.getPdfIo();
 const settings=disk(p.manifest.dir+'/data.json'),before=fs.readFileSync(settings);
 const find=io.findAnnotationRef;
 delete io.findAnnotationRef;
 const status=await p.setupStatus();
 assert.equal(status.ready,true);assert.equal(status.ok,false);
 await assert.rejects(p.activate(),/PDF\+\+/);
 assert.equal(p.starts,undefined);assert.deepEqual(fs.readFileSync(settings),before);
 io.findAnnotationRef=find;
 assert.equal((await p.setupStatus()).ok,true);
 await p.activate();
 assert.equal(p.starts,1);
});
test('recheck dependency and occupied destination before installation',async t=>{
 const {make,vault}=await fixture(t),p=make();
 assert(!(await Folder.preview(vault,root,guides)).error);
 await vault.createFolder(root);
 await assert.rejects(Folder.install(p,root,guides),/already in use/);
 delete p.app.plugins.plugins['pdf-plus'];
 await assert.rejects(Folder.install(p,'Study',guides),/PDF/);
 assert.equal((await p.storage().inspect()).value,null);
 assert.equal(vault.getFiles().length,2);
});
test('interrupted setup preserves concurrent edits and removes only intact seed notes',async t=>{
 const {make,disk,vault}=await fixture(t),p=make(),create=vault.create;
 let first;
 vault.create=async(name,text)=>{
  if(name===home){fs.writeFileSync(disk(first),'Edited');throw Error('Interrupted');}
  first??=name;return create(name,text);
 };
 await assert.rejects(Folder.install(p,root,guides));
 assert.equal(fs.readFileSync(disk(first),'utf8'),'Edited');
 assert.equal(vault.getFiles().length,3);
 assert.equal((await p.storage().inspect()).value,null);
});
test('folder upgrades recheck Home after backup and never allow an older build to reopen upgraded data',async t=>{
 const {make,disk}=await fixture(t);
 await Folder.install(make(),root,guides);
 const next=make(),upgrade=require('../src/upgrade').upgrade;
 next.manifest={...next.manifest,version:'0.5.0'};
 const consent=await next.setupStatus(),store=next.storage(),before=await store.inspect();
 const text=fs.readFileSync(disk(home),'utf8');
 const result={zip:'fictional.zip',revision:before.revision};
 await assert.rejects(upgrade(next,consent,async()=>{
  fs.writeFileSync(disk(home),'Unrelated');
  return result;
 }),/changed/);
 assert.equal((await store.inspect()).revision,before.revision);
 fs.writeFileSync(disk(home),text);
 await upgrade(next,consent,async(target,status)=>{
  assert.equal(target,'0.5.0');
  assert.equal(status.folder.identity.id,before.value.distributionSetup.libraryId);
  return result;
 });
 before.value.distributionSetup.pluginVersion='0.5.0';
 assert.deepEqual((await store.inspect()).value,before.value);
 assert.match((await make().setupStatus()).reason,/newer/);
 assert.equal((await next.setupStatus()).ready,true);
});
test('failed setup removes only empty created folders and allows a clean retry',async t=>{
 const {vault,make,disk,map}=await fixture(t),p=make(),create=vault.create;
 vault.adapter.rmdir=(name,recursive)=>{
  assert.equal(recursive,false);
  fs.rmdirSync(disk(name));map.delete(name);
 };
 vault.create=async(name,text)=>{
  if(name===home)throw Error('interrupted setup');
  return create(name,text);
 };
 await assert.rejects(Folder.install(p,root,guides),/interrupted setup/);
 assert(!fs.existsSync(disk(root)));assert(fs.existsSync(disk('Work/Other.md')));
 vault.create=create;
 await Folder.install(p,root,guides);
 assert(fs.existsSync(disk(home)));
});
