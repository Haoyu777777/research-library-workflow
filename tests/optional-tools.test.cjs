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

test('local model transport stays on loopback and rejects redirects, interrupted or invalid replies offline',async()=>{
 const {EventEmitter}=require('node:events');
 const calls=[],model='orbit:3',replies=[{models:[{name:model}]},{capabilities:['vision']},{done:true,response:'orbit'}];
 let mode='valid',destroyed=0;
 const http={request(options,receive){
  const req=new EventEmitter();
  req.setTimeout=ms=>assert.equal(ms,options.path==='/api/generate'?120000:8000);
  req.end=body=>{
   calls.push([options.path,options.method,body&&JSON.parse(body)]);
   assert.equal(options.hostname,'127.0.0.1');assert.equal(options.port,11434);assert.equal(options.agent,false);
   const res=new EventEmitter();
   res.statusCode=mode==='redirect'?302:200;
   res.headers={location:'https://example.invalid/'};
   res.destroy=()=>{destroyed++;};res.resume=()=>{};
   receive(res);
   if(mode==='redirect')return;
   if(mode==='abort'){res.emit('aborted');return;}
   res.emit('data',mode==='large'?{length:2*1024*1024+1}:Buffer.from(mode==='invalid'?'[':JSON.stringify(replies.shift())));
   res.emit('end');
  };
  return req;
 }};
 const Local=load('local-vision',{http}),vision=new Local({loadLocalStorage:()=>model});
 assert.equal(await vision.transcribe(model,'excerpt',Buffer.from('image')),'orbit');
 assert.deepEqual(calls.map(([p,m])=>[p,m]),[['/api/tags','GET'],['/api/show','POST'],['/api/generate','POST']]);
 assert.deepEqual(calls[1][2],{model});assert.deepEqual(calls[2][2].images,[Buffer.from('image').toString('base64')]);
 mode='redirect';await assert.rejects(vision.list(),/could not process/);
 assert.equal(calls.length,4);assert.equal(destroyed,1);
 mode='abort';await assert.rejects(vision.list(),/Incomplete/);
 mode='invalid';await assert.rejects(vision.list(),/Invalid/);
 mode='large';await assert.rejects(vision.list(),/too large/);
 assert.equal(destroyed,2);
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
test('discovery rejects malformed replies, cloud aliases and ambiguous local names',async()=>{
 let list={models:[null,{name:''},{name:'orbit',model:'orbit:cloud'},{name:'rings'},{name:'rings',remote_model:'x'},
  {name:'moon'},{name:'moon'},{name:17},{model:'unnamed'}]};
 const ai=new Vision({},async route=>route==='tags'?list:{capabilities:'vision'});
 assert.deepEqual(await ai.list(),['moon']);
 await assert.rejects(ai.verify('moon'),/vision model/);
 list={};
 await assert.rejects(ai.list(),/model list/);
});
test('generation checks private classification again after slow model discovery before sending a passage',async()=>{
 const T=load('transcription',{obsidian:{Modal:class{}}});
 const image=Buffer.from('fictional orbit image'),file={path:'Assets/Excerpts/Orbit.png'};
 const s={reference:'References/Orbit.md',readingSource:true,sourceText:'Blue orbit',imagePath:file.path,
  imageHash:require('node:crypto').createHash('sha256').update(image).digest('hex')};
 for(const change of ['draft','different','unchanged']){
  const app={vault:{getAbstractFileByPath:p=>p===file.path?file:null,readBinary:async()=>image},loadLocalStorage:()=>'moon'};
  let latest=s;
  const calls=[],auth=new Vision(app,async(route,body)=>{
   calls.push(route);
   if(route==='tags')return {models:[{name:'moon'}]};
   if(route==='show'){
    if(change==='draft')latest={...s,localOnly:true};
    if(change==='different')latest={...s,reference:'References/Other.md'};
    return {capabilities:['vision']};
   }
   assert.deepEqual(body.images,[image.toString('base64')]);
   return {done:true,response:JSON.stringify({title:'Blue',kind:'lemma',latex:'A blue orbit.',uncertainties:[]})};
  });
  const service=new T({app},{auth});
  service.validateSnapshot=async()=>latest;
  if(change==='unchanged'){
   assert.equal((await service.generate(s)).title,'Blue');
   assert.deepEqual(calls,['tags','show','generate']);
  }else{
   await assert.rejects(service.generate(s),/source|passage/i);
   assert.deepEqual(calls,['tags','show']);
  }
 }
});
test('local transcription refuses a different or remote model in an otherwise complete response',async()=>{
 const run=(model,fields)=>new Vision({loadLocalStorage:()=>model},async route=>{
  if(route==='tags')return {models:[{name:model}]};
  if(route==='show')return {capabilities:['vision']};
  return {done:true,response:'fictional passage',...fields};
 }).transcribe(model,'excerpt',[1]);
 for(const fields of [{model:'orbit:5'},{model:'moon:4'},{model:42},{model:''},
   {model:'orbit:cloud'},{remote_host:'remote.invalid'},{remote_model:'other'}]){
  await assert.rejects(run('orbit:4',fields),/model/i);
 }
 assert.equal(await run('orbit',{model:'orbit:latest'}),'fictional passage');
 assert.equal(await run('orbit:4',{model:'orbit:4'}),'fictional passage');
});
test('an interrupted or failed model reply with partial text is not a completed transcription',async()=>{
 for(const fields of [{error:'interrupted'},{done_reason:'cancelled'},{done_reason:'length'},{done_reason:'error'}]){
  const ai=new Vision({loadLocalStorage:()=>'orbit'},async route=>{
   if(route==='tags')return {models:[{name:'orbit'}]};
   if(route==='show')return {capabilities:['vision']};
   return {done:true,response:'partial',...fields};
  });
  await assert.rejects(ai.transcribe('orbit','excerpt',[1]),/incomplete/i);
 }
});
test('closing transcription while a draft is validating cancels creation and any late navigation',async()=>{
 const T=load('transcription',{obsidian:{Modal:class{close(){this.onClose();}},Notice:class{}}});
 let finish,writes=0,opens=0,repaints=0;
 const service=new T({app:{},naming:{createResult:async()=>{writes++;return {path:'Results/Orbit.md'};}},
  searchReview:{indexFile:async()=>{},emit(){}},open:async()=>{opens++;return {setViewState(){}};}});
 service.validateSnapshot=()=>new Promise(resolve=>{finish=resolve;});
 const modal=new T.TranscriptionModal(service,{});
 Object.assign(modal,{snapshot:{projects:[],path:'Annotations/Orbit.md',reference:''},text:'A finite orbit.',
  title:'Orbit',kind:'lemma',contentEl:{empty(){}},saveButton:{setDisabled(){}},statusEl:{setText(){repaints++;}}});
 const saving=modal.save();modal.close();
 finish({...modal.snapshot});await saving;
 assert.equal(writes,0);assert.equal(opens,0);assert.equal(repaints,0);
});
test('late replies are discarded after cancellation, unload or a change of model',async()=>{
 for(const cause of ['cancel','close','model']){
  let resolve,started,selected='orbit';
  const pending=new Promise(r=>{resolve=r;}),ready=new Promise(r=>{started=r;});
  const ai=new Vision({loadLocalStorage:()=>selected},async route=>{
   if(route==='tags')return {models:[{name:'orbit'}]};
   if(route==='show')return {capabilities:['vision']};
   started();return pending;
  });
  const controller=new AbortController(),task=ai.transcribe('orbit','text',[1],controller.signal);
  await ready;
  if(cause==='model')selected='silver';
  else if(cause==='close')ai.close();
  else controller.abort();
  resolve({done:true,response:'obsolete'});
  await assert.rejects(task,/cancel|changed/i);
  assert.equal(ai.controllers.size,0);
 }
});
test('existing manual transcription needs an explicit choice before replacement or any inference',async()=>{
 const {TranscriptionModal}=load('transcription',{obsidian:{Modal:class{}}});
 const actions=new Map();let calls=0;
 const modal=new TranscriptionModal({plugin:{button:(_,name,fn)=>{actions.set(name,fn);return {focus(){}};}},
  generate:async()=>{calls++;return {title:'Orbit',latex:'New formula',kind:'lemma',uncertainties:[]};}},{});
 const button={setDisabled(){}},field={setValue(){}};
 Object.assign(modal,{snapshot:{readingSource:true,title:'Orbit'},title:'Orbit',text:'My existing formula',kind:'comment',
  confirmation:{empty:()=>actions.clear()},generateButton:button,saveButton:button,kindControl:field,titleControl:field,textControl:field,
  statusEl:{setText(){}},renderPreview:async()=>{}});
 await modal.generate();
 assert.equal(calls,0);assert.equal(modal.text,'My existing formula');
 actions.get('Keep editing')();assert.equal(actions.size,0);
 await modal.generate();
 const stale=actions.get('Replace and generate');
 modal.text='A new edit';await stale();
 assert.equal(calls,0);assert.equal(modal.text,'A new edit');
 await actions.get('Replace and generate')();
 assert.equal(calls,1);assert.equal(modal.text,'New formula');assert.equal(actions.size,0);
});
test('manual edits made while a transcription is generating survive the reply',async()=>{
 const {TranscriptionModal}=load('transcription',{obsidian:{Modal:class{}}});
 let finish;
 const service={generate:()=>new Promise(resolve=>{finish=resolve;})};
 const modal=new TranscriptionModal(service,{});
 const button={setDisabled(){}},field={setValue(){}};
 let status='';
 Object.assign(modal,{snapshot:{readingSource:true,title:'Orbit'},title:'Orbit',text:'',kind:'comment',confirmation:{empty(){}},
  generateButton:button,saveButton:button,kindControl:field,titleControl:field,textControl:field,
  statusEl:{setText:s=>{status=s;}},renderPreview:async()=>{}});
 const generating=modal.generate();
 modal.text='My working statement';modal.kind='proof';modal.title='My proof';
 finish({title:'Generated title',kind:'lemma',latex:'Other statement',uncertainties:[]});
 await generating;
 assert.equal(modal.text,'My working statement');assert.equal(modal.title,'My proof');assert.equal(modal.kind,'proof');
 assert.equal(modal.generated,null);assert.match(status,/kept/i);
});
test('closing the plugin cancels model discovery and late results never repaint settings',async()=>{
 let dialog,dispose,resolve,signal,closed=false;
 const buttons={},statuses=[];
 class Modal{
  constructor(){dialog=this;this.titleEl={setText(){}};this.contentEl={
   createDiv(){return {empty(){}};},createEl(){return {setText:v=>statuses.push(v)};}
  };}
  open(){this.onOpen();}
  close(){closed=true;this.onClose();}
 }
 const T=load('transcription',{obsidian:{Modal}});
 const plugin={app:{},register:fn=>{dispose=fn;},addCommand(){},button:(_,label,fn)=>{buttons[label]=fn;},run:fn=>fn()};
 const auth={model:()=>'',close(){},list:s=>{signal=s;return new Promise(r=>{resolve=r;});}};
 const service=new T(plugin,{auth});service.onload();service.settings();
 assert(dialog);
 const task=buttons['Find local models']();
 dispose();
 resolve(['fictional-local']);
 await task;
 assert(closed);assert(signal.aborted);assert.equal(buttons['fictional-local'],undefined);
 assert.deepEqual(statuses,['Checking Ollama…']);
});
test('Opting out also blocks direct and scheduled backup creation',async()=>{
 const Maintenance=load('library-maintenance',{obsidian:{}});
 const m=new Maintenance({app:{},pdfAnnotations:{data:{distributionSetup:{backupsEnabled:false}}}});
 m.createBackup=()=>assert.fail('Unexpected backup');
 await m.dailyBackup();
 await assert.rejects(m.backup(),/Enable local backups/);
});

function backupFixture(t,globals={},vaultName='Library'){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'library-backup-test-'));
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
 const root=path.join(home,vaultName),output=require('../src/desktop').backupFolder(home,null,false);
 fs.mkdirSync(path.join(root,'.obsidian'),{recursive:true});
 const Maintenance=load('library-maintenance',{
  obsidian:{},os:{homedir:()=>home,tmpdir:()=>home}
 },{localStorage:{setItem(){}},...globals});
 const app={vault:{adapter:{getBasePath:()=>root}},workspace:{getLeavesOfType:()=>[]}};
 const service=new Maintenance({app,annotationWorkflow:{},pdfAnnotations:{deletions:{idle:async()=>{}}}});
 return {root,output,service};
}
test('a long dedicated vault name leaves space for the full staging suffix without changing the archive root',
 {skip:process.platform!=='darwin'},async t=>{
 const label='Orbit '+('a'.repeat(207))+' 日月';
 const {root,output,service}=backupFixture(t,{},label);
 fs.writeFileSync(path.join(root,'Orbit.md'),'Fictional orbit\r\n');
 const result=await service.createBackup(true);
 assert.equal(JSON.parse(fs.readFileSync(result.manifest,'utf8')).vault,label);
 assert.equal(result.fileCount,1);
 assert.equal(fs.readdirSync(output).length,2);
 assert(path.basename(result.zip).startsWith('Orbit '));
 const listing=require('node:child_process').execFileSync('/usr/bin/tar',['-tf',result.zip],{encoding:'utf8'});
 assert(listing.includes(label+'/Orbit.md'));
});
test('a real read-only backup folder cannot publish a partial pair and can be retried',
 {skip:process.platform!=='darwin'||process.getuid?.()===0},async t=>{
 const {root,output,service}=backupFixture(t);
 fs.writeFileSync(path.join(root,'Orbit.md'),'Blue moon');
 fs.mkdirSync(output,{recursive:true,mode:0o700});
 fs.chmodSync(output,0o500);
 try{
  await assert.rejects(service.createBackup(true));
  assert.equal(service.lastBackup,undefined);
  assert.deepEqual(fs.readdirSync(output),[]);
  assert.equal(fs.readFileSync(path.join(root,'Orbit.md'),'utf8'),'Blue moon');
 }finally{fs.chmodSync(output,0o700);}
 const result=await service.createBackup(true);
 assert.equal(result.fileCount,1);
});
test('two verified backups in the same clock tick retain both versions and manifests',async t=>{
 const {root,service}=backupFixture(t,{Date:class extends Date{toISOString(){return '2026-01-02T03:04:05.006Z';}}});
 const note=path.join(root,'Orbit.md');
 t.mock.method(require('../src/backup-archive'),'create',async(snapshot,partial)=>{
  const body=fs.readFileSync(path.join(snapshot,'Orbit.md'));
  fs.writeFileSync(partial,body,{flag:'wx'});
  return async()=>{fs.mkdirSync(snapshot);fs.writeFileSync(path.join(snapshot,'Orbit.md'),body);};
 });
 fs.writeFileSync(note,'First');
 const a=await service.createBackup(true),manifest=fs.readFileSync(a.manifest);
 fs.writeFileSync(note,'Second');
 const b=await service.createBackup(true);
 assert.notEqual(b.zip,a.zip);
 assert.equal(fs.readFileSync(a.zip,'utf8'),'First');assert.equal(fs.readFileSync(b.zip,'utf8'),'Second');
 assert.deepEqual(fs.readFileSync(a.manifest),manifest);
 assert.notDeepEqual(fs.readFileSync(b.manifest),manifest);
});
test('a failed backup cannot publish or clean up another writer’s partial ZIP or manifest',async t=>{
 const {root,output,service}=backupFixture(t);
 fs.writeFileSync(path.join(root,'Orbit.md'),'Orbit');
 let replace,foreign;
 t.mock.method(require('../src/backup-archive'),'create',async(snapshot,partial)=>{
  fs.writeFileSync(partial,'Orbit',{flag:'wx'});
  return async()=>{
   fs.mkdirSync(snapshot);fs.writeFileSync(path.join(snapshot,'Orbit.md'),'Orbit');
   if(replace==='zip'){
    fs.renameSync(partial,partial+'.original');
    foreign=partial;fs.writeFileSync(foreign,'Orbit',{flag:'wx'});
   }else{
    foreign=partial+'.json';fs.writeFileSync(foreign,'Other manifest',{flag:'wx'});
   }
  };
 });
 for(replace of ['zip','manifest']){
  await assert.rejects(service.createBackup(true),/changed|exists|EEXIST/i);
  assert.equal(fs.readFileSync(foreign,'utf8'),replace==='zip'?'Orbit':'Other manifest');
  assert(!fs.readdirSync(output).some(file=>file.endsWith('.zip')||file.endsWith('.manifest.json')));
 }
});
for(const suffix of ['.zip','.zip.manifest.json'])test('a new file arriving during backup publication is never overwritten at '+suffix,async t=>{
 const {root,service}=backupFixture(t);
 fs.writeFileSync(path.join(root,'Orbit.md'),'Orbit');
 t.mock.method(require('../src/backup-archive'),'create',async(snapshot,partial)=>{
  fs.writeFileSync(partial,'Orbit',{flag:'wx'});
  return async()=>{fs.mkdirSync(snapshot);fs.writeFileSync(path.join(snapshot,'Orbit.md'),'Orbit');};
 });
 let other;
 for(const method of ['rename','link','copyFile']){
  const publish=fs.promises[method];
  t.mock.method(fs.promises,method,async(from,to,...args)=>{
   if(!other&&String(to).endsWith(suffix)){
    other=to;
    fs.writeFileSync(to,'Second writer',{flag:'wx'});
   }
   return publish(from,to,...args);
  });
 }
 await assert.rejects(service.createBackup(true),/exists|changed|conflict|EEXIST/i);
 assert.equal(fs.readFileSync(other,'utf8'),'Second writer');
 assert.equal(service.lastBackup,undefined);
});
for(const mode of ['unsupported','locked','denied','collision','replaced'])test('backup publication handles '+mode+' storage without losing another file',async t=>{
 const {root,output,service}=backupFixture(t);
 const content='Orbit\r\n日月山川';
 fs.writeFileSync(path.join(root,'Orbit.md'),content);
 t.mock.method(require('../src/backup-archive'),'create',async(snapshot,partial)=>{
  fs.writeFileSync(partial,content,{flag:'wx'});
  return async()=>{fs.mkdirSync(snapshot);fs.writeFileSync(path.join(snapshot,'Orbit.md'),content);};
 });
 const reason=mode==='locked'?'EBUSY':mode==='denied'?'EACCES':'ENOTSUP';
 t.mock.method(fs.promises,'link',async()=>{throw Object.assign(Error(reason),{code:reason});});
 const {copyFile}=fs.promises;
 let final,copies=0;
 t.mock.method(fs.promises,'copyFile',async(from,to,flags)=>{
  if(!String(to).startsWith(output+path.sep))return copyFile(from,to,flags);
  copies++;
  assert(flags&fs.constants.COPYFILE_EXCL);
  if(to.endsWith('.zip')){
   final=to;
   if(mode==='collision')fs.writeFileSync(to,'Another writer',{flag:'wx'});
  }
  await copyFile(from,to,flags);
  if(mode==='replaced'&&to===final){
   fs.renameSync(to,to+'.original');
   fs.writeFileSync(to,'Another writer',{flag:'wx'});
  }
 });
 if(mode==='unsupported'){
  const result=await service.createBackup(true);
  assert.equal(copies,2);
  assert.equal(fs.readFileSync(result.zip,'utf8'),content);
  assert.equal(JSON.parse(fs.readFileSync(result.manifest,'utf8')).vault,'Library');
 }else{
  await assert.rejects(service.createBackup(true),/EBUSY|EACCES|EEXIST|verification|exists/);
  if(['collision','replaced'].includes(mode))assert.equal(fs.readFileSync(final,'utf8'),'Another writer');
  else assert.equal(copies,0);
  assert.equal(service.lastBackup,undefined);
  assert(!fs.readdirSync(output).some(name=>name.endsWith('.manifest.json')));
 }
 assert(!fs.readdirSync(output).some(n=>n.includes('.partial')));
});
test('a replacement at the final ZIP name cannot count as a successful backup',async t=>{
 const {root,service}=backupFixture(t);
 fs.writeFileSync(path.join(root,'Orbit.md'),'Orbit');
 t.mock.method(require('../src/backup-archive'),'create',async(snapshot,partial)=>{
  fs.writeFileSync(partial,'Orbit',{flag:'wx'});
  return async()=>{fs.mkdirSync(snapshot);fs.writeFileSync(path.join(snapshot,'Orbit.md'),'Orbit');};
 });
 const {rename,link}=fs.promises;
 let final;
 t.mock.method(fs.promises,'link',async(from,to)=>{
  await link(from,to);
  if(to.endsWith('.zip')){
   final=to;
   await rename(to,to+'.original');
   fs.writeFileSync(to,'Other backup',{flag:'wx'});
  }
 });
 await assert.rejects(service.createBackup(true),/changed|verification/i);
 assert.equal(fs.readFileSync(final,'utf8'),'Other backup');
 assert.equal(fs.readFileSync(final+'.original','utf8'),'Orbit');
 assert.equal(service.lastBackup,undefined);
});
test('redirecting an active backup directory stops manifest creation and cleanup at the new location',async t=>{
 const {root,output,service}=backupFixture(t);
 fs.writeFileSync(path.join(root,'Orbit.md'),'Orbit');
 const moved=output+'-moved';
 let saved;
 t.mock.method(require('../src/backup-archive'),'create',async(snapshot,partial)=>{
  saved=path.join(moved,path.basename(partial));
  fs.writeFileSync(partial,'Orbit',{flag:'wx'});
  return async()=>{
   fs.mkdirSync(snapshot);fs.writeFileSync(path.join(snapshot,'Orbit.md'),'Orbit');
   fs.renameSync(output,moved);fs.symlinkSync(moved,output,process.platform==='win32'?'junction':'dir');
  };
 });
 const write=fs.promises.writeFile,attempts=[];
 t.mock.method(fs.promises,'writeFile',async(file,...args)=>{
  if(String(file).startsWith(output+path.sep)&&String(file).endsWith('.json'))attempts.push(file);
  return write(file,...args);
 });
 await assert.rejects(service.createBackup(true),/changed|linked|redirect/i);
 assert.deepEqual(attempts,[]);
 assert.equal(fs.readFileSync(saved,'utf8'),'Orbit');
});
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
  // An independent reader checks the UTF-8 name even on affected tar builds.
  require('node:child_process').execFileSync('python',['-B','-m','zipfile','-e',zip,restore]);
 }else require('node:child_process').execFileSync('/usr/bin/ditto',['-x','-k',zip,restore]);
 assert.equal(fs.readFileSync(path.join(restore,'Library','Notes δ.md'),'utf8'),'Example text');
});
test('mixed-language backups preserve the exact paths and bytes in a separate ZIP reader',
 {skip:!['win32','darwin'].includes(process.platform)},async t=>{
 const {root,output,service}=backupFixture(t);
 const name='Café 日月.MD',body='Orbit\r\n日月\r\n';
 fs.writeFileSync(path.join(root,name),body);
 fs.writeFileSync(path.join(root,'.obsidian','app.json'),'{}\r\n');
 const {zip,manifest}=await service.createBackup(true);
 const record=JSON.parse(fs.readFileSync(manifest,'utf8'));
 assert.deepEqual(Object.keys(record.files).sort(),['.obsidian/app.json',name]);
 assert.equal(record.files[name],require('node:crypto').createHash('sha256').update(body).digest('hex'));
 assert.equal(fs.readdirSync(output).length,2);
 require('node:child_process').execFileSync(process.platform==='win32'?'python':'python3',['-B','-c',String.raw`
import sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as archive:
 paths = sorted(e.filename for e in archive.infolist() if not e.is_dir())
 name = 'Library/Café 日月.MD'
 assert paths == ['Library/.obsidian/app.json', name], paths
 assert archive.getinfo(name).flag_bits & 0x800
 assert archive.read(name) == 'Orbit\r\n日月\r\n'.encode()
 assert archive.read('Library/.obsidian/app.json') == b'{}\r\n'
`,zip]);
});
test('a linked directory stops a dedicated backup before archiving',async t=>{
 const {root,output,service}=backupFixture(t);
 fs.symlinkSync(path.join(root,'.obsidian'),path.join(root,'alias'),process.platform==='win32'?'junction':'dir');
 await assert.rejects(service.createBackup(true),/symbolic link/);
 assert.deepEqual(fs.readdirSync(output),[]);
});
