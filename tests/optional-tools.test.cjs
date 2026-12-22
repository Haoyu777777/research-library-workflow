const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
const {createRequire}=require('node:module');
const Vision=require('../src/local-vision');
function load(name,mocks,globals={}){
 const file=require.resolve('../src/'+name),native=createRequire(file),module={exports:{}};
 vm.runInNewContext(fs.readFileSync(file,'utf8'),{module,Buffer,AbortController,...globals,require:k=>mocks[k]||native(k),process:{platform:'darwin'}});
 return module.exports;
}

test('Only the fixed sample can acquire packages, exports always use offline isolation',async t=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'typeset-'));
 t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
 const bin=path.join(tmp,'.local','bin');fs.mkdirSync(bin,{recursive:true});
 const fake=path.join(bin,'tectonic');fs.writeFileSync(fake,'fixture',{mode:0o700});
 const calls=[];
 const c=load('tex-compile',{os:{homedir:()=>tmp,tmpdir:()=>tmp},child_process:{execFile(exe,args,opts,cb){
  const text=fs.readFileSync(path.join(opts.cwd,'main.tex'),'utf8');
  calls.push({exe,args,text});
  fs.writeFileSync(path.join(opts.cwd,'main.pdf'),'%PDF-1.7\n%%EOF');
  cb(null,'','');
 }}});
 await c.prepare();
 await c.compile({text:'Private example',images:[],setup:true},undefined,true);
 assert.equal(calls.length,3);
 // Windows can expose a short alias for the same temporary directory.
 assert.equal(calls[0].exe,await fs.promises.realpath(fake));
 assert.equal(calls[0].text,calls[1].text);
 assert(!calls[0].text.includes('Private example'));
 assert.equal(calls[2].text,'Private example');
 for(const {exe,args} of calls.slice(1)){
  assert.equal(exe,'/usr/bin/sandbox-exec');
  assert(args.includes('--only-cached')&&args.includes('--untrusted'));
 }
 assert.deepEqual(fs.readdirSync(tmp),['.local']);
});
test('Local OCR is opt-in and never requests inference for a remote or non-vision model',async()=>{
 const model='sample:1',calls=[];let chosen,info;
 const v=new Vision({loadLocalStorage:()=>chosen,saveLocalStorage:(_,m)=>{chosen=m}},async(k,b)=>{
  calls.push(k);
  if(k==='tags')return {models:[{name:model},{name:'sample:cloud'},{name:'external',remote_host:'remote'}]};
  if(k==='show')return info;
  assert.deepEqual(Object.keys(b).sort(),['format','images','model','options','prompt','stream']);
  return {done:true,response:'example'};
 });
 assert.equal(v.model(),'');assert.deepEqual(calls,[]);
 assert.deepEqual(await v.list(),[model]);
 v.set(model);
 for(info of [{capabilities:['text']},{capabilities:['vision'],remote_model:'hosted'}]){
  await assert.rejects(v.transcribe(model,'text',[0]),/vision model/);
 }
 assert(!calls.includes('generate'));
 info={capabilities:['vision']};
 assert.equal(await v.transcribe(model,'text',[0]),'example');
 assert.equal(calls.filter(k=>k==='generate').length,1);
});
test('Unverified references and private drafts cannot send passages to the model',async()=>{
 const T=load('transcription',{obsidian:{Modal:class{}}});
 const tx=Object.create(T.prototype);
 let contacted=0;
 tx.auth={model(){contacted++;return 'model'}};
 for(const s of [{reference:'p',localOnly:true},{reference:''},{reference:'other'}]){
  tx.validateSnapshot=async()=>({readingSource:true,...s});
  await assert.rejects(tx.generate({reference:'p',readingSource:true}),/manual transcription/);
 }
 assert.equal(contacted,0);
});
test('Missing compiler and empty TeX cache have actionable, different messages',()=>{
 const c=require('../src/tex-compile');
 assert.notEqual(c.unavailable,c.missing);
 assert.equal(c.problem('failed to create directory TectonicProject.Tectonic/bundles/hashes',true),c.missing);
 assert.equal(c.problem('! Font missing: Metric (TFM) file or installed font not found.',true),c.missing);
});
test('Opting out also blocks direct and scheduled backup creation',async()=>{
 const Maintenance=load('library-maintenance',{obsidian:{}});
 const m=new Maintenance({app:{},pdfAnnotations:{data:{distributionSetup:{backupsEnabled:false}}}});
 m.createBackup=()=>assert.fail('Unexpected backup');
 await m.dailyBackup();
 await assert.rejects(m.backup(),/Enable local backups/);
});

function backupFixture(t){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'library-backup-test-'));
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
 const root=path.join(home,'Library'),output=require('../src/desktop').backupFolder(home,null,false);
 fs.mkdirSync(path.join(root,'.obsidian'),{recursive:true});
 const Maintenance=load('library-maintenance',{
  obsidian:{},os:{homedir:()=>home,tmpdir:()=>home}
 },{localStorage:{setItem(){}}});
 const app={vault:{adapter:{getBasePath:()=>root}},workspace:{getLeavesOfType:()=>[]}};
 const service=new Maintenance({app,annotationWorkflow:{},pdfAnnotations:{deletions:{idle:async()=>{}}}});
 return {root,output,service};
}
test('Backup refuses aliases of the vault and symbolic links in a snapshot',async t=>{
 const {root,output,service}=backupFixture(t);
 fs.mkdirSync(path.dirname(output),{recursive:true});
 fs.symlinkSync(root,output,process.platform==='win32'?'junction':'dir');
 await assert.rejects(service.createBackup(true),/outside each other/);
 fs.symlinkSync(path.join(root,'.obsidian'),path.join(root,'alias'),process.platform==='win32'?'junction':'dir');
 await assert.rejects(service.inventory(root),/symbolic link/);
});
test('Large file inventory streams bytes, skips workspace state and detects edits',async t=>{
 const {root,service}=backupFixture(t);
 const file=path.join(root,'paper.pdf'),bytes=Buffer.alloc(2000000,42);
 fs.writeFileSync(file,bytes);
 fs.writeFileSync(path.join(root,'.obsidian','workspace.json'),'{}');
 const before=await service.inventory(root);
 assert.deepEqual(Object.keys(before),['paper.pdf']);
 assert.equal(before['paper.pdf'],require('node:crypto').createHash('sha256').update(bytes).digest('hex'));
 fs.appendFileSync(file,'change');
 assert.notEqual((await service.inventory(root))['paper.pdf'],before['paper.pdf']);
});
test('Desktop creates a verified, restorable ZIP and publishes no partial files',{skip:!['win32','darwin'].includes(process.platform)},async t=>{
 const {root,output,service}=backupFixture(t);
 fs.writeFileSync(path.join(root,'Notes δ.md'),'Example text');
 fs.writeFileSync(path.join(root,'.obsidian','workspace.json'),'{}');
 const {zip,manifest}=await service.createBackup(true);
 const record=JSON.parse(fs.readFileSync(manifest,'utf8'));
 assert.deepEqual(Object.keys(record.files),['Notes δ.md']);
 assert.equal(record.archiveSha256,require('node:crypto').createHash('sha256').update(fs.readFileSync(zip)).digest('hex'));
 assert.equal(fs.readdirSync(output).length,2);
 const restore=path.join(path.dirname(root),'Recovered');
 if(process.platform==='win32'){
  fs.mkdirSync(restore);
  require('node:child_process').execFileSync(require('../src/desktop').archiveTool(process.env.SystemRoot),['-xf',zip],{cwd:restore});
 }else require('node:child_process').execFileSync('/usr/bin/ditto',['-x','-k',zip,restore]);
 assert.equal(fs.readFileSync(path.join(restore,'Library','Notes δ.md'),'utf8'),'Example text');
});
