const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm');
const {createRequire}=require('node:module'),{execFileSync}=require('node:child_process');
const {inFolder}=require('../src/library-scope'),Desktop=require('../src/desktop');
const Folder=require('../src/folder-backup'),{Journal,namespace}=require('../src/recovery-journal');
const scope=inFolder('Work/Library'),other=inFolder('Work/Library Two');
const pdf=scope.path('Papers/Tree.pdf'),note=scope.path('Annotations/Leaf.md');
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
