const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),{availability}=require('../src/setup-policy');
test('Existing notes cannot be initialized as a new collection',()=>{assert.equal(availability({platform:'darwin',files:['Notes/Existing.md'],ready:false,pdfAvailable:true,pdfCompatible:true}).ok,false);});
test('Blocked setup names the default Welcome note without ignoring or deleting it',()=>{const files=['Welcome.md'],result=availability({platform:'darwin',files,ready:false,pdfAvailable:true,pdfCompatible:true});assert.equal(result.ok,false);assert.deepEqual(result.blockedFiles,['Welcome.md']);assert.match(result.reason,/Finder/);assert.deepEqual(files,['Welcome.md']);});
test('Missing and incompatible PDF dependencies block startup without auto-installation',()=>{for(const flags of [{pdfAvailable:false,pdfCompatible:false},{pdfAvailable:true,pdfCompatible:false}])assert.equal(availability({platform:'darwin',files:[],ready:false,...flags}).ok,false);});
test('Only Mac and Windows desktop are accepted',()=>{for(const platform of ['linux','android','ios'])assert.equal(availability({platform,files:[],ready:false,pdfAvailable:true,pdfCompatible:true}).ok,false);for(const platform of ['darwin','win32'])assert.equal(availability({platform,files:[],ready:false,pdfAvailable:true,pdfCompatible:true}).ok,true);});
test('Configured collections may contain research after setup',()=>assert.equal(availability({platform:'darwin',files:['References/Paper.md'],ready:true,pdfAvailable:true,pdfCompatible:true}).ok,true));
test('Every maintained guide links only to installed guide/page targets and valid headings',()=>{const guides=require('../src/guide-assets'),files={...guides,'Home.md':'# Research library','Search and review.md':'# Search and review'};for(const [name,raw]of Object.entries(guides))for(const m of raw.replace(/\\\|/g,'|').matchAll(/\[\[([^\]]+)\]\]/g)){const [target,anchor]=m[1].split('|')[0].split('#'),dest=target?(target.endsWith('.md')?target:target+'.md'):name;assert(Object.hasOwn(files,dest),name+' -> '+dest);if(anchor)assert([...files[dest].matchAll(/^#{1,6}\s+(.+?)\s*$/gm)].some(x=>x[1]===anchor),name+' -> '+m[1]);}});
function distribution(){
  const files=new Map(),deleted=[],mod={exports:{}};
  const modules={
    './accessibility':require('../src/accessibility'),
    './library-writes':require('../src/library-writes'),
    './library-scope':require('../src/library-scope'),
    obsidian:{Modal:class{},PluginSettingTab:class{},Notice:class{}},
    './setup-policy':require('../src/setup-policy'),'./main':class{},
    './guide-assets':{'Help/A.md':'A','Help/B.md':'B','Help/C.md':'C','Help/D.md':'D'}
  };
  require('vm').runInNewContext(fs.readFileSync(require.resolve('../src/entry'),'utf8'),{module:mod,require:id=>modules[id]});
  const vault={
    adapter:{exists:async path=>files.has(path)},getAbstractFileByPath:path=>files.get(path),
    createFolder:async path=>files.set(path,{path}),
    create:async(path,text)=>{assert(!files.has(path));const file={path,text};files.set(path,file);return file;},
    read:async file=>file.text,
    delete:async file=>{deleted.push(file.path);files.delete(file.path);}
  };
  const plugin=new mod.exports();
  plugin.app={vault};plugin.setupStatus=async()=>({ok:true,ready:false});
  plugin.manifest={version:"0.2.1"};plugin.loadData=async()=>null;plugin.saveData=async()=>{};plugin.activate=async()=>{};
  return {plugin,vault,files,deleted};
}
test('Failed setup skips edited and replaced notes and continues past read and delete failures',async()=>{
  const {plugin,vault,files,deleted}=distribution();
  plugin.saveData=async()=>{
    files.get('Help/A.md').text='User edit';
    files.set('Help/C.md',{...files.get('Help/C.md')});
    const remove=vault.delete;
    vault.delete=async file=>{if(file.path==='Home.md')throw Error('busy');await remove(file);};
    vault.read=async file=>{if(file.path==='Help/D.md')throw Error('offline');return file.text;};
    throw Error('setup save failed');
  };
  await assert.rejects(plugin.initializeCollection(),/setup save failed/);
  assert.equal(plugin.initializing,false);
  assert.equal(files.get('Help/A.md').text,'User edit');
  assert(files.has('Help/C.md')&&files.has('Help/D.md')&&files.has('Home.md'));
  assert.deepEqual(deleted,['Search and review.md','Help/B.md']);
});
test('Replacing the file during rollback read preserves its replacement',async()=>{
  const {plugin,vault,files}=distribution();
  vault.read=async file=>{if(file.path==='Home.md')files.set(file.path,{path:file.path,text:'new'});return file.text;};
  plugin.saveData=async()=>{throw Error('failed');};
  await assert.rejects(plugin.initializeCollection(),/failed/);
  assert.equal(files.get('Home.md').text,'new');
});
test('Clean rollback permits retry and post-save activation failure keeps the configured notes',async()=>{
  const {plugin,files,deleted}=distribution();
  plugin.saveData=async()=>{throw Error('setup save failed');};
  await assert.rejects(plugin.initializeCollection(),/setup save failed/);
  assert.equal(deleted.length,6);
  plugin.saveData=async()=>{};
  plugin.activate=async()=>{throw Error('activation failed');};
  await assert.rejects(plugin.initializeCollection(),/activation failed/);
  assert(files.has('Home.md')&&files.has('Help/A.md'));
  assert.equal(deleted.length,6);
});
test('Rollback preserves open editor changes that have not reached disk',async()=>{
  const {plugin,files}=distribution();
  plugin.app.workspace={getLeavesOfType:()=>[{view:{file:files.get('Home.md'),editor:{getValue:()=> 'My new work'}}}]};
  plugin.saveData=async()=>{throw Error('offline')};
  await assert.rejects(plugin.initializeCollection(),/offline.*Home.md/);
  assert(files.has('Home.md'));
  assert(!files.has('Help/A.md'));
});

test('Setup checks the actual PDF writing and geometry interfaces, including a throwing provider',()=>{
 const {pdfCompatible}=require('../src/setup-policy');
 const noop=()=>{},io={read:noop,process:noop,addAnnotation:noop,getContentsFromAnnotation:noop,
  setContentsToAnnotation:noop,setAuthorToAnnotation:noop,deleteAnnotation:noop,findAnnotationRef:noop};
 const geometry={rectsToQuadPoints:noop,mergeRectangles:noop};
 const plus={settings:{},saveSettings:noop,lib:{isEditable:()=>true,highlight:{writeFile:{getPdfIo:()=>io},geometry},
  copyLink:{getPageAndTextRangeFromSelection:noop}}};
 assert.equal(pdfCompatible(plus),true);
 delete plus.lib.isEditable;
 assert.equal(pdfCompatible(plus),false,'editing permission check is required');
 plus.lib.isEditable=()=>true;
 plus.lib.highlight.writeFile.getPdfIo=()=>({...io});
 assert.equal(pdfCompatible(plus),false,'a different writer per call cannot stay guarded');
 plus.lib.highlight.writeFile.getPdfIo=()=>io;
 for(const obj of [io,geometry,plus.lib.copyLink]){
  for(const key of Object.keys(obj)){
   obj[key]=undefined;
   assert.equal(pdfCompatible(plus),false,key);
   obj[key]=noop;
  }
 }
 for(const key of ['process','deleteAnnotation']){
  const locked=Object.defineProperty({...io},key,{value:noop,writable:false});
  plus.lib.highlight.writeFile.getPdfIo=()=>locked;
  assert.equal(pdfCompatible(plus),false,'cannot install '+key+' hook');
  assert.equal(locked[key],noop);
  const accessor=Object.defineProperty({...io},key,{get:()=>noop,set(){}});
  plus.lib.highlight.writeFile.getPdfIo=()=>accessor;
  assert.equal(pdfCompatible(plus),false,'cannot verify that '+key+' can be replaced without side effects');
 }
 const instance=Object.create(io);
 plus.lib.highlight.writeFile.getPdfIo=()=>instance;
 assert.equal(pdfCompatible(plus),true,'can wrap inherited methods on the instance');
 assert.deepEqual(Object.keys(instance),[],'setup must not install hooks');
 Object.preventExtensions(instance);
 assert.equal(pdfCompatible(plus),false,'cannot override inherited methods on a sealed instance');
 plus.lib.highlight.writeFile.getPdfIo=()=>{throw Error('not ready');};
 assert.equal(pdfCompatible(plus),false);
 assert.equal(pdfCompatible(undefined),false);
});

test('Fresh setup records the installed version once and keeps the daily backup choice',async()=>{
  const {plugin}=distribution();
  let written;
  plugin.saveData=async value=>{written=value;};
  await plugin.initializeCollection(true);
  assert.equal(written.distributionSetup.pluginVersion,plugin.manifest.version);
  assert.equal(written.distributionSetup.backupsEnabled,true);
  assert.equal(require('../src/upgrade').plan(written,true,plugin.manifest.version).kind,'current');
});
test('backup choices preserve existing settings, default to keep all and roll back a failed save',async()=>{
 const {plugin}=distribution();
 const {mode}=require('../src/backup-retention');
 const setup={version:1,backupsEnabled:true,preference:'keep'};
 assert.equal(mode(setup),'all');
 assert.equal(mode({}),'off');
 const data={distributionSetup:setup};
 plugin.activeCore=true;
 plugin.pdfAnnotations={data,deletions:{async save(){}}};
 await plugin.setBackups('automatic');
 assert.equal(mode(data.distributionSetup),'automatic');
 assert.equal(data.distributionSetup.preference,'keep');
 await plugin.setBackups(false);
 assert.equal(mode(data.distributionSetup),'off');
 await plugin.setBackups(true);
 assert.equal(mode(data.distributionSetup),'all');
 plugin.pdfAnnotations.deletions.save=async()=>{throw Error('full');};
 await assert.rejects(plugin.setBackups('automatic'),/full/);
 assert.equal(mode(data.distributionSetup),'all');
 await assert.rejects(plugin.setBackups('invalid'),/option/);
});
test('Settings appearing during fresh setup abort it without overwriting synced state',async()=>{
  const {plugin,files}=distribution();
  plugin.loadData=async()=>({distributionSetup:{version:1,pluginVersion:'99.0.0'}});
  plugin.saveData=async()=>assert.fail('unexpected settings write');
  await assert.rejects(plugin.initializeCollection(),/appeared/);
  assert(!files.has('Home.md'));
});

test('a settings mirror failure after commit keeps the library intact',async()=>{
 const {plugin,files}=distribution();
 plugin.manifest.dir='.obsidian/plugins/example';
 plugin.saveData=async()=>{files.set(plugin.manifest.dir+'/data.json',{});throw Error('mirror failed');};
 await assert.rejects(plugin.initializeCollection(),/Setup files kept/);
 assert.ok(files.has('Home.md'));
});
