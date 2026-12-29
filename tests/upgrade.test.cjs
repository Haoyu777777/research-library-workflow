const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
const {createRequire}=require('node:module'),{execFileSync}=require('node:child_process');
const Upgrade=require('../src/upgrade'),Store=require('../src/protected-data');
const {version:target,id}=require('../manifest.json');
const {MARKER}=require('../src/setup-policy');

function load(name,mocks){
 const file=require.resolve('../src/'+name),native=createRequire(file),module={exports:{}};
 vm.runInNewContext(fs.readFileSync(file,'utf8'),{
  module,Buffer,process:{platform:'darwin'},require:k=>mocks[k]||native(k)
 });
 return module.exports;
}
function fixture(t,config='.obsidian'){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'upgrade-test-'));
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
 const root=path.join(home,'Reading Vault'),dir=config+'/plugins/'+id,raw=path.join(root,dir);
 const appFile=f=>path.join(root,f);
 const write=(f,text)=>{fs.mkdirSync(path.dirname(appFile(f)),{recursive:true});fs.writeFileSync(appFile(f),text);};
 const records={
  'Home.md':'\uFEFF---\r\nresearch_library_distribution: '+MARKER+'\r\n---\r\n# Custom home',
  'Templates/Paper note.md':'# {{title}}\n\nMy own template\n{{bibtex}}',
  'Annotations/Example.md':'## My thoughts\n\n$\\ZZ$ remains unchanged.',
  'Papers/Example.pdf':'synthetic bytes',
  'Help/Library setup.md':'Edited guide',
  'Results/Example.md':'## My proof\n\nOriginal notes',
  'Macros.md':'\\newcommand{\\ZZ}{\\mathbb{Z}}'
 };
 for(const [f,text] of Object.entries(records))write(f,text);
 const data={distributionSetup:{version:1,backupsEnabled:false,preference:'keep'},
  activeProject:'example',annotationDeletionHistory:[{id:'one'}],pendingCommentSync:{note:1},
  annotationLinks:{example:{pdf:'Papers/Example.pdf'}},custom:{unknown:[3,2,1]}};
 const initial=JSON.stringify(data);
 write(dir+'/data.json',initial);
 const store=new Store(raw,()=>{});
 const obsidian={Modal:class{},PluginSettingTab:class{},Notice:class{},
  parseYaml:text=>({research_library_distribution:text.trimEnd().split(': ')[1]})};
 const Maintenance=load('library-maintenance',{obsidian,os:{homedir:()=>home,tmpdir:()=>home}});
 const Core=class{async onload(){throw Error('core should not start before consent');}};
 const Plugin=load('entry',{obsidian,'./main':Core,'./library-maintenance':Maintenance});
 const plugin=new Plugin(),noop=()=>{};
 const io={read:noop,process:noop,addAnnotation:noop,getContentsFromAnnotation:noop,setContentsToAnnotation:noop,setAuthorToAnnotation:noop,deleteAnnotation:noop,findAnnotationRef:noop};
 const plus={settings:{},saveSettings:noop,lib:{isEditable:()=>true,highlight:{writeFile:{getPdfIo:()=>io},
  geometry:{rectsToQuadPoints:noop,mergeRectangles:noop}},copyLink:{getPageAndTextRangeFromSelection:noop}}};
 const vault={configDir:config,adapter:{getBasePath:()=>root},getFiles:()=>[],
  getAbstractFileByPath:f=>fs.existsSync(appFile(f))?{path:f}:null,
  read:async f=>fs.readFileSync(appFile(f.path),'utf8')};
 plugin.app={vault,plugins:{plugins:{'pdf-plus':plus}},workspace:{getLeavesOfType:()=>[]}};
 plugin.manifest={version:target,dir};plugin.storage=()=>store;
 const read=()=>fs.readFileSync(store.file,'utf8');
 const service=new Maintenance(plugin);
 return {plugin,service,root,home,dir,store,records,data,read,write,initial};
}
test('Fresh, legacy, current, future and malformed versions have distinct outcomes',()=>{
 const plan=(pluginVersion,targetVersion='0.2.10')=>Upgrade.plan({distributionSetup:{version:1,pluginVersion}},true,targetVersion).kind;
 assert.equal(Upgrade.plan(null,false,target).kind,'new');
 assert.equal(Upgrade.plan({distributionSetup:{version:1}},true,target).from,'legacy');
 assert.equal(plan('0.2.9'),'upgrade');
 assert.equal(plan('0.2.10'),'current');
 for(const v of ['0.2.11','0.3.0','1.0.0','0.02.0','unknown',null,[],1])assert.equal(plan(v),'blocked');
 for(const value of [null,{}, {distributionSetup:{version:2}}])assert.equal(Upgrade.plan(value,true,target).kind,'blocked');
});
test('Opening a legacy vault does not create a mirror, activate core or allow setup to run again',async t=>{
 const {plugin,store,read,initial}=fixture(t);
 const status=await plugin.setupStatus();
 assert(status.ok&&status.upgrade&&!status.ready);
 await assert.rejects(plugin.activate(),/setup/);
 await assert.rejects(plugin.initializeCollection(),/upgrade/);
 assert.equal(read(),initial);assert(!fs.existsSync(store.copy));
});
test('Missing Home, incomplete PDF++ and newer settings block upgrade without touching either settings file',async t=>{
 const {plugin,store,write,records,data}=fixture(t);
 fs.writeFileSync(store.copy,'previous');
 const status=await plugin.setupStatus();
 write('Home.md','unrelated');
 assert(!(await plugin.setupStatus()).ok);
 write('Home.md',records['Home.md']);
 const plugins=plugin.app.plugins.plugins;
 const pdf=plugins['pdf-plus'];delete plugins['pdf-plus'];
 await assert.rejects(Upgrade.upgrade(plugin,status,()=>assert.fail()),/changed/);
 plugins['pdf-plus']=pdf;
 data.distributionSetup.pluginVersion='99.0.0';
 fs.writeFileSync(store.file,JSON.stringify(data));
 assert.match((await plugin.setupStatus()).reason,/newer/);
 assert.equal(fs.readFileSync(store.copy,'utf8'),'previous');
});
test('Cancellation, failed backup and mismatched backup leave the old state available for retry',async t=>{
 const {plugin,read,initial}=fixture(t);
 const status=await plugin.setupStatus();
 await assert.rejects(Upgrade.upgrade(plugin,status,async()=>{throw Error('full');}),/full/);
 await assert.rejects(Upgrade.upgrade(plugin,status,async()=>({revision:'wrong'})),/does not match/);
 await assert.rejects(Upgrade.upgrade(plugin,status,async()=>{
  plugin.disposed=true;return {revision:status.revision};
 }),/changed/);
 assert.equal(read(),initial);assert(!plugin.upgrading);
});
test('Concurrent attempts and sync changes never overwrite newer settings',async t=>{
 const {plugin,store,read}=fixture(t);
 const status=await plugin.setupStatus(),changed='{"updated":true}';
 await assert.rejects(Upgrade.upgrade(plugin,status,async()=>{
  await assert.rejects(Upgrade.upgrade(plugin,status,()=>assert.fail()),/already running/);
  fs.writeFileSync(store.file,changed);
  return {revision:status.revision};
 }),/changed/);
 assert.equal(read(),changed);
});
test('Interrupted mirror refresh resumes from the atomic commit without repeating migration',async t=>{
 const {plugin,store,read,data}=fixture(t);
 const status=await plugin.setupStatus();
 store.mirror=async()=>{throw Error('interrupted');};
 await assert.rejects(Upgrade.upgrade(plugin,status,async()=>({revision:status.revision})),/interrupted/);
 assert.equal((await plugin.setupStatus()).ready,true);
 const reopened=new Store(path.dirname(store.file),()=>{});
 data.distributionSetup.pluginVersion=target;
 assert.deepEqual(await reopened.load(),data);
 assert.equal(require('node:zlib').gunzipSync(fs.readFileSync(store.copy)).toString(),read());
 await assert.rejects(Upgrade.upgrade(plugin,status,()=>assert.fail()),/changed/);
});
test('Real Desktop pre-upgrade ZIP restores old data and custom files separately, even with daily backups off',{skip:!['win32','darwin'].includes(process.platform)},async t=>{
 const {plugin,service,read,records,initial,data,dir,root,home}=fixture(t,'.custom');
 let activated=0;
 plugin.activate=async()=>{assert((await plugin.setupStatus()).ready);activated++;};
 await plugin.upgradeLibrary(await plugin.setupStatus());
 assert.equal(activated,1);
 data.distributionSetup.pluginVersion=target;
 assert.deepEqual(JSON.parse(read()),data);
 const folder=service.upgradeFolder(),files=fs.readdirSync(folder);
 assert.equal(files.length,2);
 const zip=path.join(folder,files.find(name=>name.endsWith('.zip')));
 const dest=path.join(home,'Restored');
 if(process.platform==='win32'){
  fs.mkdirSync(dest);
  execFileSync(require('../src/desktop').archiveTool(process.env.SystemRoot),['-xf',zip],{cwd:dest});
 }else execFileSync('/usr/bin/ditto',['-x','-k',zip,dest]);
 const restored=path.join(dest,'Reading Vault');
 assert.equal(fs.readFileSync(path.join(restored,dir,'data.json'),'utf8'),initial);
 for(const [f,text] of Object.entries(records)){
  for(const vault of [root,restored])assert.equal(fs.readFileSync(path.join(vault,f),'utf8'),text);
 }
 assert.equal((await plugin.setupStatus()).upgrade,null);
});
test('An interrupted legacy save is inspected without modifying the truncated file or its recovery copy',async t=>{
 const {plugin,store,initial,read}=fixture(t);
 const encoded=require('node:zlib').gzipSync(initial);
 fs.writeFileSync(store.copy,encoded);
 fs.writeFileSync(store.file,initial.slice(0,-3));
 const status=await plugin.setupStatus();
 assert(!status.ok&&!status.ready);
 assert.equal(read(),initial.slice(0,-3));
 assert.deepEqual(fs.readFileSync(store.copy),encoded);
});
test('Rechecking the version at commit protects a sync edit after the backup',async t=>{
 const {store,read}=fixture(t);
 const before=await store.inspect();
 const changed='{"updated":42}';
 fs.writeFileSync(store.file,changed);
 await assert.rejects(store.save(before.value,before.revision),/changed/);
 assert.equal(read(),changed);
});
test('unconfigured vault previews leave unrelated Home and plugin storage alone',async t=>{
 const {plugin}=fixture(t),vault=plugin.app.vault;
 plugin.storage=()=>({inspect:async()=>({value:null})});
 vault.getFiles=()=>[{path:'Home.md'}];
 vault.read=()=>assert.fail('unrelated note read');
 vault.create=()=>assert.fail('unexpected creation');
 const status=await plugin.setupStatus();
 assert(status.canPreview&&!status.ok&&!status.ready);
 await assert.rejects(plugin.initializeCollection(),/separate empty vault/);
 await assert.rejects(plugin.initializeCollection({mode:'folder'}),/Preview folder/);
 vault.getFiles=()=>[];
 vault.getRoot=()=>({children:[{path:'Other project',children:[]}]});
 assert(!(await plugin.setupStatus()).ok);
 plugin.libraryScope=require('../src/library-scope').inFolder('Work/New');
 await assert.rejects(plugin.initializeCollection(),/Preview folder/);
});
test('dedicated snapshots refuse hard-linked files before archiving outside content',async t=>{
 const {service,root,home}=fixture(t);
 const control=path.join(home,'Unrelated.md');
 fs.writeFileSync(control,'Unrelated fictional orbit');
 fs.linkSync(control,path.join(root,'Reference.md'));
 await assert.rejects(service.createBackup(true,target),/hard link|linked file/);
 assert.equal(fs.readFileSync(control,'utf8'),'Unrelated fictional orbit');
 assert.deepEqual(fs.readdirSync(service.upgradeFolder()),[]);
});
test('dedicated upgrade verifies the prior settings revision when manifest.dir is unavailable',
 {skip:!['darwin','win32'].includes(process.platform)},async t=>{
 const {plugin,service}=fixture(t,'.custom-settings');
 plugin.manifest.id=id;
 delete plugin.manifest.dir;
 const status=await plugin.setupStatus();
 const result=await service.createBackup(true,target);
 assert.equal(result.revision,status.revision);
 assert(fs.existsSync(result.zip));
});
