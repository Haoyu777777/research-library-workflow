const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm');
const {createRequire}=require('node:module'),{execFileSync}=require('node:child_process');
const {inFolder}=require('../src/library-scope'),Desktop=require('../src/desktop');
const Folder=require('../src/folder-backup'),{Journal,namespace}=require('../src/recovery-journal');
const scope=inFolder('Work/Library'),other=inFolder('Work/Library Two');
const pdf=scope.path('Papers/Tree.pdf'),note=scope.path('Annotations/Leaf.md');
test('folder backup and journal merge retain only a valid popup baseline for the same deletion',()=>{
 const {batchFor,merge}=require('../src/recovery-journal');
 const old={key:'orbit',status:'deleted',reason:'comment-only',at:'2026-01-01',link:{note,pdf,version,page:1,id:'9R'}};
 for(const value of [null,'c'.repeat(64),'not a digest',{foreign:'text'},['d'.repeat(64)]]){
  const valid=value===null||typeof value==='string'&&value.length===64;
  const [stored]=batchFor(scope,{annotationDeletionHistory:[{...old,commentBaseline:value}]}).records;
  assert.equal(Object.hasOwn(stored,'commentBaseline'),valid);
  const copy={...old};merge([copy],[stored]);
  assert.equal(copy.commentBaseline,valid?value:undefined);
  const unrelated={...old,link:{...old.link,id:'12R'}};
  merge([unrelated],[stored]);
  assert(!Object.hasOwn(unrelated,'commentBaseline'));
 }
});
const version='a'.repeat(64),contentHash='b'.repeat(64);
function fixture(t){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'rl-scope-')),base=path.join(home,'PrivateVault');
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
 const destination=path.join(home,'Output'),disk=p=>path.join(base,p);
 function put(p,text){fs.mkdirSync(path.dirname(disk(p)),{recursive:true});fs.writeFileSync(disk(p),text);}
 for(const p of ['Home.md','.obsidian/workspace.json','.obsidian/plugins/test/data.json','Notes/Personal.md',
  other.path('Papers/Tree.pdf'),scope.path('Personal.md'),scope.path('Unrelated/Notes.md'),scope.path('Inbox/New.pdf'),
  scope.path('Notes/Secret.txt'),scope.root+'/.hidden/private.md',scope.path('Exports/unrelated.pdf')])put(p,'FOREIGN');
 for(const p of [scope.paths.home,pdf,note,scope.path('Drafts/PDFs/Draft.pdf'),scope.path('Help/Math commands.md'),
  scope.path('Templates/Paper note.md'),scope.path('Results/Claim.md'),scope.path('Assets/Excerpts/a.png'),
  scope.path('Exports/Trees - 2026-01-01/main.tex'),scope.path('Exports/Trees.bib')])put(p,'fictional '+p);
 put(scope.paths.home,'---\ntype: research-home\nresearch_library_distribution: research-library-workflow\n---\n# Library');
 const record={key:'one',status:'deleted',at:'2026-01-01',link:{note,pdf,version,page:1,id:'1R',extra:'FOREIGN'},
  body:'saved thoughts',snapshot:{root:{kind:'dict',entries:[]}},settings:'FOREIGN'};
 const foreign=other.path('Papers/Tree.pdf');
 const data={distributionSetup:{mode:'folder',libraryRoot:scope.root,backupsEnabled:true},
  annotationDeletionHistory:[record,{...record,key:'two',link:{note,pdf:foreign},body:'FOREIGN'},
   {...record,key:'three',link:{pdf,note:'Notes/Personal.md'},body:'FOREIGN'}],
  pdfStates:{[pdf]:{version,contentHash},[foreign]:{version,contentHash}},credentials:'FOREIGN',
  pendingAnnotationDeletes:{[note]:record.link},pendingCommentSync:{[note]:1}};
 const storage=new Map(),saved=[];
 const adapter={getBasePath:()=>base,exists:p=>fs.existsSync(disk(p)),mkdir:p=>fs.mkdirSync(disk(p),{recursive:true}),
  list:p=>({files:fs.readdirSync(disk(p)).map(f=>p+'/'+f)}),read:p=>fs.readFileSync(disk(p),'utf8'),write:put};
 const plugin={libraryScope:scope,manifest:{dir:'.obsidian/plugins/test',version:'0.4.1'},
  app:{vault:{adapter},workspace:{getLeavesOfType:()=>[note,'Notes/Personal.md',scope.path('Personal.md')].map(p=>({
   view:{file:{path:p},save:()=>saved.push(p)}}))}},annotationWorkflow:{},pdfAnnotations:{data,deletions:{idle:async()=>{}}}};
 const filename=require.resolve('../src/library-maintenance'),native=createRequire(filename),mod={};
 const mocks={obsidian:{},os:{homedir:()=>home,tmpdir:()=>home},'./desktop':{...Desktop,backupFolder:()=>destination}};
 vm.runInNewContext(fs.readFileSync(filename,'utf8'),{module:mod,process,require:id=>mocks[id]||native(id),
  localStorage:{setItem:(k,v)=>storage.set(k,v),getItem:k=>storage.get(k)}});
 return {base,home,disk,put,plugin,data,service:new mod.exports(plugin),destination,storage,saved};
}
test('folder inventory includes research and private drafts, excluding foreign notes, settings and active queues',async t=>{
 const {base,home,plugin}=fixture(t),out=path.join(home,'copy');
 const inventory=await Folder.collect(plugin,scope,base,out);
 assert.equal(Object.keys(inventory).length,12);
 for(const [p,hash] of Object.entries(inventory)){
  const bytes=fs.readFileSync(path.join(out,p));
  assert.equal(Folder.digest(bytes),hash);
  assert.doesNotMatch(bytes.toString(),/FOREIGN|pendingAnnotationDeletes|pendingCommentSync|credentials/);
 }
 assert(inventory['files/Drafts/PDFs/Draft.pdf']);
 assert(inventory['files/Exports/Trees.bib']);
 const info=JSON.parse(fs.readFileSync(path.join(out,'library.json')));
 const recovery=JSON.parse(fs.readFileSync(path.join(out,info.recovery)));
 assert.deepEqual(recovery.records.map(r=>r.key),['one']);
 assert.deepEqual(recovery.editions,[[pdf,contentHash,version]]);
});
test('shared recovery keeps mixed-case Markdown after restart and in folder backups',async t=>{
 const {plugin,base,home,data}=fixture(t);
 const saved=scope.path('Annotations/Leaf.MD');
 data.annotationDeletionHistory[0].link.note=saved;
 await new Journal(plugin).persist(data);
 const fresh={annotationDeletionHistory:[]};
 await new Journal(plugin).read(fresh);
 assert.deepEqual(fresh.annotationDeletionHistory.map(r=>r.link.note),[saved]);
 const out=path.join(home,'copy');
 await Folder.collect(plugin,scope,base,out);
 const {recovery}=JSON.parse(fs.readFileSync(path.join(out,'library.json')));
 assert.deepEqual(JSON.parse(fs.readFileSync(path.join(out,recovery))).records.map(r=>r.link.note),[saved]);
});
test('regular snapshots include recently arrived journal events without changing active recovery',async t=>{
 const {plugin,base,home,data}=fixture(t),out=path.join(home,'snapshot');
 const live=plugin.pdfAnnotations.deletions.journal=new Journal(plugin);
 live.index([[pdf,'c'.repeat(64),'d'.repeat(64)]]);
 const original=structuredClone(data);
 const incoming={...data.annotationDeletionHistory[0],key:'late',body:'Silver orbit'};
 const sibling=new Journal(plugin);
 await sibling.persist({annotationDeletionHistory:[incoming],pdfStates:{[pdf]:{version,contentHash:'f'.repeat(64)}}});
 await Folder.collect(plugin,scope,base,out);
 const info=JSON.parse(fs.readFileSync(path.join(out,'library.json')));
 const batch=JSON.parse(fs.readFileSync(path.join(out,info.recovery)));
 assert.deepEqual(batch.records.map(r=>r.key).sort(),['late','one']);
 assert.equal(batch.editions.length,3);
 assert.doesNotMatch(JSON.stringify(batch),/FOREIGN|pendingCommentSync/);
 assert.deepEqual(data,original);
 assert.equal(live.version(pdf,'f'.repeat(64)),null);
});
test('recovery reads and backups reject linked journal files and folders before reading outside the plugin',async t=>{
 const {plugin,data,base,home,disk}=fixture(t);
 const journal=new Journal(plugin);
 await journal.persist(data);
 const folder=disk(journal.dir),event=path.join(folder,fs.readdirSync(folder)[0]),outside=path.join(home,'control.json');
 fs.linkSync(event,outside);
 let reads=0,lists=0;
 const adapter=plugin.app.vault.adapter,read=adapter.read,list=adapter.list;
 adapter.read=name=>{reads++;return read(name);};
 adapter.list=name=>{lists++;return list(name);};
 await assert.rejects(new Journal(plugin).read({annotationDeletionHistory:[]}),/linked/i);
 await assert.rejects(Folder.collect(plugin,scope,base),/linked/i);
 assert.equal(reads,0);
 fs.unlinkSync(outside);
 const other=path.join(home,'elsewhere');
 fs.renameSync(folder,other);fs.symlinkSync(other,folder,process.platform==='win32'?'junction':'dir');
 lists=0;
 await assert.rejects(new Journal(plugin).read({annotationDeletionHistory:[]}),/linked/i);
 await assert.rejects(new Journal(plugin).persist(data),/linked/i);
 assert.equal(lists,0);assert.equal(reads,0);assert.equal(fs.readdirSync(other).length,1);
});
test('a redirected backup directory cannot receive library files',async t=>{
 const {service,home,destination}=fixture(t),other=path.join(home,'Other files');
 fs.mkdirSync(other);fs.symlinkSync(other,destination,'junction');
 await assert.rejects(service.createBackup(true),/linked|redirect/i);
 assert.deepEqual(fs.readdirSync(other),[]);
});
test('a damaged journal after startup prevents publishing an incomplete backup',async t=>{
 const {plugin,data,put,service,destination}=fixture(t);
 const journal=plugin.pdfAnnotations.deletions.journal=new Journal(plugin);
 await journal.persist(data);
 const [file]=journal.seen;
 put(file,'{');
 await assert.rejects(service.createBackup(true),/Incomplete recovery/);
 assert.deepEqual(fs.readdirSync(destination),[]);
});
test('backup status is isolated and a mismatched or missing scope cannot select a whole-vault backup',async t=>{
 const {service,plugin,data,destination}=fixture(t);
 const keys=[service.backupKey(),service.backupKey(false)];
 await assert.rejects(service.createBackup(true,'0.5.0'),/not enabled/);
 plugin.libraryScope=other;
 assert(!keys.includes(service.backupKey())&&!keys.includes(service.backupKey(false)));
 await assert.rejects(service.createBackup(true),/changed/);
 plugin.libraryScope=undefined;
 await assert.rejects(service.createBackup(true),/changed/);
 assert(!fs.existsSync(destination));
 assert.equal(data.distributionSetup.libraryRoot,scope.root);
});
test('hard links and redirected library ancestors fail closed before publishing',async t=>{
 const {base,service,disk,destination}=fixture(t);
 const alias=disk(scope.path('Notes/Copy.md'));
 fs.linkSync(disk('Notes/Personal.md'),alias);
 await assert.rejects(service.createBackup(true),/linked/);
 fs.unlinkSync(alias);
 fs.renameSync(disk('Work'),disk('Original'));
 fs.symlinkSync(disk('Original'),path.join(base,'Work'),'junction');
 await assert.rejects(service.createBackup(true),/linked/);
 assert.deepEqual(fs.readdirSync(destination),[]);
});
test('recovery journals separate roots and reject a valid batch copied from another library',async t=>{
 const {plugin,data,disk,put}=fixture(t),journal=new Journal(plugin);
 await journal.persist(data);
 const [file]=fs.readdirSync(disk(journal.dir)),raw=fs.readFileSync(disk(journal.dir+'/'+file),'utf8');
 assert(!raw.includes('FOREIGN'));
 plugin.libraryScope=other;
 const sibling=new Journal(plugin);
 assert.notEqual(sibling.dir,journal.dir);
 const state={annotationDeletionHistory:[]};
 await sibling.read(state);
 assert.equal(sibling.version(pdf,contentHash),null);
 put(sibling.dir+'/'+file,raw);
 await assert.rejects(sibling.read(state),/another library/);
 await assert.rejects(journal.persist(data),/changed/);
 await assert.rejects(sibling.persist(data),/another library/);
 assert.deepEqual(state.annotationDeletionHistory,[]);
});
test('real ZIP restores only the chosen library and loads passive history on a clean adapter',
 {skip:!['darwin','win32'].includes(process.platform)},async t=>{
 const {service,plugin,saved,home,storage}=fixture(t);
 const journal=plugin.pdfAnnotations.deletions.journal=new Journal(plugin);
 journal.index([[pdf,'c'.repeat(64),'d'.repeat(64)]]);
 const {zip,manifest}=await service.createBackup(true);
 assert.deepEqual(saved,[note]);
 assert(storage.has(service.backupKey(false)));
 const info=JSON.parse(fs.readFileSync(manifest));
 assert.equal(info.format,'library-folder-v1');
 assert(!JSON.stringify(info).includes('PrivateVault'));
 const extracted=path.join(home,'Recovered');
 fs.mkdirSync(extracted);
 if(process.platform==='win32')execFileSync(Desktop.archiveTool(process.env.SystemRoot),['-xf',zip],{cwd:extracted});
 else{
  const names=execFileSync('/usr/bin/unzip',['-Z1',zip],{encoding:'utf8'}).split('\n');
  assert(!names.some(n=>n.split('/').some(part=>part.startsWith('._')||part==='__MACOSX')));
  execFileSync('/usr/bin/ditto',['-x','-k',zip,extracted]);
 }
 const root=path.join(extracted,info.vault);
 assert.deepEqual({...await service.inventory(root,true)},info.files);
 assert.deepEqual(fs.readdirSync(root).sort(),['files','library.json',namespace(scope)].sort());
 const local=p=>path.join(root,p);
 const restored=new Journal({...plugin,manifest:{dir:'.'},app:{vault:{adapter:{
  exists:p=>fs.existsSync(local(p)),read:p=>fs.readFileSync(local(p),'utf8'),
  list:p=>({files:fs.readdirSync(local(p)).map(f=>p+'/'+f)})}}}});
 const state={annotationDeletionHistory:[]};
 await restored.read(state);
 assert.equal(restored.version(pdf,contentHash),version);
 assert.equal(restored.version(pdf,'c'.repeat(64)),'d'.repeat(64));
 assert.equal(state.annotationDeletionHistory[0].body,'saved thoughts');
 assert.equal(state.pendingAnnotationDeletes,undefined);
});
test('an unrelated Home replacing the library marker prevents publication',async t=>{
 const {service,put,destination}=fixture(t);
 put(scope.paths.home,'# Personal home');
 await assert.rejects(service.createBackup(true),/verified library Home/);
 assert.deepEqual(fs.readdirSync(destination),[]);
});
function upgradeFixture(t){
 const f=fixture(t),{plugin,data,put}=f;
 const id='rl-'+'a'.repeat(32);
 Object.assign(data.distributionSetup,{version:1,pluginVersion:'0.4.1',libraryId:id,backupsEnabled:false});
 put(scope.paths.home,'---\ntype: research-home\nresearch_library_distribution: research-library-workflow\nresearch_library_id: '+id+'\n---\n');
 plugin.manifest.version='0.5.0';
 plugin.storage=()=>({inspect:async()=>({value:data,revision:'approved'})});
 const status={folder:{scope,identity:{root:scope.root,id}},revision:'approved',upgrade:{from:'0.4.1',target:'0.5.0'}};
 // Simulate the pre-activation state. No core services or active folder yet.
 delete plugin.libraryScope;
 delete plugin.pdfAnnotations;
 return {...f,status};
}
test('stale folder consent and corrupt recovery history stop before publishing',async t=>{
 const {service,status,put,plugin,destination}=upgradeFixture(t);
 await assert.rejects(service.folderUpgrade({...status,revision:'other'}),/changed/);
 put(plugin.manifest.dir+'/'+namespace(scope)+'/'+'a'.repeat(64)+'.json','broken');
 await assert.rejects(service.folderUpgrade(status),/Incomplete recovery/);
 assert(!fs.existsSync(destination)||!fs.readdirSync(destination).length);
});
test('folder upgrade produces an isolated rollback vault for the previous version',
 {skip:!['darwin','win32'].includes(process.platform)},async t=>{
 const {service,status,home,data,plugin,saved}=upgradeFixture(t);
 plugin.app.vault.configDir='.custom-config';plugin.manifest.dir='.custom-config/plugins/alternate';
 const before=JSON.stringify(data);
 const {zip,revision}=await service.folderUpgrade(status);
 assert.equal(revision,status.revision);
 assert.equal(JSON.stringify(data),before);
 assert.deepEqual(saved,[note]);
 assert.equal(plugin.libraryScope,undefined);
 const dest=path.join(home,'Rollback');
 fs.mkdirSync(dest);
 if(process.platform==='win32')execFileSync(Desktop.archiveTool(process.env.SystemRoot),['-xf',zip],{cwd:dest});
 else execFileSync('/usr/bin/ditto',['-x','-k',zip,dest]);
 const root=path.join(dest,fs.readdirSync(dest)[0]);
 const restored=p=>fs.readFileSync(path.join(root,p),'utf8');
 const dir=plugin.manifest.dir+'/';
 const info=JSON.parse(fs.readFileSync(zip+'.manifest.json'));
 assert.equal(info.format,'folder-upgrade-v1');
 for(const file of Object.keys(info.files)){
  assert(file.startsWith(scope.root+'/')||file.startsWith(dir));
  assert(!restored(file).includes('FOREIGN'));
 }
 assert.equal(restored(note),'fictional '+note);
 assert.equal(restored(pdf),'fictional '+pdf);
 assert.deepEqual(JSON.parse(restored(dir+'data.json')),{distributionSetup:data.distributionSetup});
 const history=Object.keys(info.files).find(n=>n.startsWith(dir+namespace(scope)+'/'));
 assert.deepEqual(JSON.parse(restored(history)).records.map(r=>r.key),['one']);
 assert(!fs.existsSync(path.join(root,'Home.md')));
});

test('strict recovery is transactional and startup can isolate damaged batches',async t=>{
 const {plugin,data,put}=fixture(t),journal=new Journal(plugin);
 await journal.persist(data);
 const bad=journal.dir+'/'+'f'.repeat(64)+'.json';
 put(bad,'{');
 const reader=new Journal(plugin),state={annotationDeletionHistory:[]};
 await assert.rejects(reader.read(state));
 assert.equal(reader.version(pdf,contentHash),null);
 assert.deepEqual(state.annotationDeletionHistory,[]);
 assert.deepEqual(await reader.read(state,{skipDamaged:true}),[bad]);
 assert.ok(reader.version(pdf,contentHash));
});
test('renamed recovery links survive either journal ordering',()=>{
 const {merge}=require('../src/recovery-journal');
 const event={key:'a',status:'deleted',at:'2026',link:{note:'a.md',pdf:'a.pdf'},body:'first'};
 const moved={...event,link:{note:'b.md',pdf:'b.pdf'},pathRevision:1,body:'second'};
 for(const sequence of [[event,moved],[moved,event]]){
  const history=[];merge(history,structuredClone(sequence));
  assert.equal(history[0].link.pdf,'b.pdf');assert.equal(history[0].body,'second');
 }
});
test('two editions of one page digest stay ambiguous after restart',async t=>{
 const {plugin,data}=fixture(t),journal=new Journal(plugin);
 plugin.app.vault.adapter.rename=()=>assert.fail('expected filesystem staging');
 await journal.persist(data);
 data.pdfStates[pdf].version='c'.repeat(64);
 await journal.persist(data);
 const reader=new Journal(plugin);
 await reader.read({annotationDeletionHistory:[]});
 assert.equal(reader.version(pdf,contentHash),null);
 assert.equal(reader.editions.get(JSON.stringify([pdf,contentHash])).size,2);
 assert(reader.hasPaper(pdf));assert(!reader.hasPaper('Other.pdf'));
});
test('a truncated batch at the intended hash cannot block saving local evidence',async t=>{
 const {plugin,data,disk,put}=fixture(t),journal=new Journal(plugin);
 await journal.persist(data);
 const [file]=journal.seen;
 put(file,'{');
 const reader=new Journal(plugin);
 await reader.read(data,{skipDamaged:true});
 assert(reader.damaged.has(file));
 await reader.persist(data);
 assert.equal(fs.readFileSync(disk(file),'utf8'),'{');
 const fresh={annotationDeletionHistory:[]};
 await new Journal(plugin).read(fresh,{skipDamaged:true});
 assert.equal(fresh.annotationDeletionHistory[0].body,'saved thoughts');
});
test('a folder library skips unchanged snapshots and unrelated edits but catches a changed note',
 {skip:!['darwin','win32'].includes(process.platform)},async t=>{
 const {service,put}=fixture(t);
 const first=await service.createBackup(true);
 const previous=service.lastBackup;
 put('Notes/Personal.md','Unrelated fictional edits');
 const next=await service.createBackup(true,null,null,{previous});
 assert.equal(next.skipped,true);
 put(note,'Edited fictional result');
 const changed=await service.createBackup(true,null,null,{previous});
 assert(changed.zip&&changed.zip!==first.zip);
});
test('daily backup ignores invalid and future timestamps but honors the latest successful save',async t=>{
 const {service,storage}=fixture(t),key=service.backupKey(false);
 let count=0;
 service.backup=async options=>{assert.equal(options.quiet,true);count++;};
 for(const at of ['bad',Date.now()+86400000,null,Date.now()-86401000]){
  storage.set(key,JSON.stringify({at}));await service.dailyBackup();
 }
 assert.equal(count,4);
 storage.set(key,JSON.stringify({at:Date.now()}));await service.dailyBackup();
 storage.set(key,'{"at":"bad"}');service.lastBackup={at:Date.now()};await service.dailyBackup();
 assert.equal(count,4);
});
test('upgrade backup falls back to the installed ID and retains its passive journal',async t=>{
 const {plugin,data,base,home,put}=fixture(t);
 plugin.app.vault.configDir='.alternate';plugin.manifest={id:'example-plugin',version:'0.5.0'};
 const folder=plugin.app.vault.configDir+'/plugins/'+plugin.manifest.id;
 const previous='d'.repeat(64),batch=JSON.stringify({schema:1,libraryRoot:scope.root,records:[],editions:[[pdf,contentHash,previous]]});
 put(folder+'/'+namespace(scope)+'/'+Folder.digest(batch)+'.json',batch);
 const dest=path.join(home,'snapshot');
 const files=await Folder.collect(plugin,scope,base,dest,true);
 assert(files[folder+'/data.json']);
 const journal=Object.keys(files).find(p=>p.startsWith(folder+'/'+namespace(scope)+'/'));
 assert(JSON.parse(fs.readFileSync(path.join(dest,journal),'utf8')).editions.some(row=>row[2]===previous));
 assert.equal(data.distributionSetup.backupsEnabled,true);
});
test('invalid plugin directory stops upgrade before reading any recovery batches',async t=>{
 const {plugin,base}=fixture(t);
 plugin.manifest.dir='.obsidian/plugins/../escape';
 let reads=0;plugin.app.vault.adapter.exists=()=>{reads++;return false;};
 await assert.rejects(Folder.collect(plugin,scope,base,null,true),/Invalid plugin folder/);
 assert.equal(reads,0);
});
