const discover=require('./library-discovery');
const Folder=require('./folder-backup');
const Retention=require('./backup-retention'),History=require('./backup-history');
const Health=require('./library-health');
const {Notice,Modal,Setting}=require('obsidian');
const fs=require('fs').promises,path=require('path'),os=require('os'),crypto=require('crypto');
const Desktop=require('./desktop'),Archive=require('./backup-archive');
async function hashFile(file){
 const hash=crypto.createHash('sha256');
 for await(const chunk of require('fs').createReadStream(file))hash.update(chunk);
 return hash.digest('hex');
}
function contains(parent,child){
 const rel=path.relative(parent,child);
 return rel===''||(!path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep));
}
async function backupDirectory(destination){
 const parent=path.dirname(destination);
 // The OS may redirect Documents or local application data. Check the
 // plugin-owned directories underneath that location before writing a ZIP.
 const dirs=path.basename(parent)==='Research Library Workflow'?[parent,destination]:[destination];
 const identities=new Map();
 for(const dir of dirs){
  await fs.mkdir(dir,{recursive:true,mode:0o700});
  const stat=await fs.lstat(dir,{bigint:true});
  if(!stat.isDirectory()||stat.isSymbolicLink())
   throw Error('Backup paused. Choose unlinked backup and vault folders outside each other.');
  identities.set(dir,stat);
 }
 const output=await fs.realpath(destination);
 const check=async()=>{
  for(const [dir,prior] of identities){
   const now=await fs.lstat(dir,{bigint:true});
   if(!now.isDirectory()||now.isSymbolicLink()||now.dev!==prior.dev||now.ino!==prior.ino)
    throw Error('The backup folder changed. Check its location and retry.');
  }
  if(await fs.realpath(destination)!==output)throw Error('The backup folder changed. Check its location and retry.');
 };
 return {output,check};
}
// Keep the identity and write time of each completed file. A restore check can
// take minutes, during which a sync client can replace even an identical copy.
async function backupFile(file,prior,links=1n){
 const now=await fs.lstat(file,{bigint:true});
 if(!now.isFile()||now.nlink!==links||prior&&(now.dev!==prior.dev||now.ino!==prior.ino||
    now.mtimeNs!==prior.mtimeNs||now.size!==prior.size))
  throw Error('A backup file changed during verification. Check the backup folder and retry.');
 return now;
}
// A writer can claim the destination between lstat and rename. A link
// publishes the verified bytes atomically and refuses an occupied name.
async function publishBackup(staged,target,identity,checkFolder){
 await checkFolder();await backupFile(staged,identity);
 let published=identity;
 try{
  await fs.link(staged,target);
 }catch(error){
  if(error.code==='EEXIST')throw Error('A backup already exists at this location. Retry to choose a new name.');
  if(!['ENOSYS','ENOTSUP','EOPNOTSUPP'].includes(error.code))throw error;
  // Some removable filesystems only support an exclusive copy.
  await checkFolder();await backupFile(staged,identity);
  await fs.copyFile(staged,target,require('fs').constants.COPYFILE_EXCL);
  await checkFolder();published=await backupFile(target);
  if(await hashFile(target)!==await hashFile(staged))throw Error('Backup verification failed after copying.');
 }
 const links=published===identity?2n:1n;
 await checkFolder();await backupFile(target,published,links);
 await backupFile(staged,identity,links);
 await fs.unlink(staged);
 return backupFile(target,published);
}
const sameFiles=(a,b)=>Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>a[k]===b[k]);

module.exports=class LibraryMaintenance {
 constructor(plugin){this.plugin=plugin;this.app=plugin.app;}
 onload(){
  this.startHealth();
  this.plugin.addCommand({id:'backup-library',name:'Create a local library backup',callback:()=>this.plugin.run(()=>this.backup())});
  this.plugin.addCommand({id:'check-library-sync',name:'Library Health',callback:()=>this.plugin.run(()=>this.showStatus())});
  this.app.workspace.onLayoutReady(()=>{if(this.closed||this.plugin.disposed)return;this.plugin.registerInterval(setInterval(()=>this.plugin.run(()=>this.dailyBackup()),60*60*1000));this.plugin.run(()=>this.dailyBackup());});
 }
 excludedFiles(){
  const config=this.app.vault.configDir||'.obsidian';
  return ['.DS_Store',config+'/workspace.json',config+'/workspace-mobile.json'];
 }
 skipBackupPath(rel){rel=Desktop.relative(rel);return path.basename(rel)==='.DS_Store'||this.excludedFiles().includes(rel);}
 async inventory(root,exact=false){
  const result=Object.create(null);const visit=async(dir,prefix='')=>{for(const item of await fs.readdir(dir,{withFileTypes:true})){
   const rel=prefix?prefix+'/'+item.name:item.name,absolute=path.join(dir,item.name);
   if(!exact&&this.skipBackupPath(rel))continue;
   if(item.isSymbolicLink())throw new Error('Backup paused: the library contains a symbolic link ('+rel+').');
   if(item.isDirectory())await visit(absolute,rel);
   else if(item.isFile()){
    const stat=await fs.lstat(absolute);
    if(!stat.isFile()||stat.nlink!==1)throw Error('Backup paused: a file changed or has a hard link ('+rel+').');
    result[rel]=await hashFile(absolute);
   }else throw Error('Backup paused: unsupported file ('+rel+').');
  }};await visit(root);return result;
 }
 async backup({quiet=false,daily=null}={}){
  if(!this.plugin.pdfAnnotations?.data?.distributionSetup?.backupsEnabled)throw Error('Enable local backups in Research Library setup first.');
  if(this.backupTask){
   // A manual request must never be satisfied by a skipped or rotating daily job.
   if(!daily&&this.runningDaily){
    await this.backupTask;
    return this.backup({quiet});
   }
   return this.backupTask;
  }
  this.runningDaily=!!daily;
  this.backupTask=this.createBackup(quiet,null,null,daily).then(result=>{
   if(!result.skipped)this.recordBackupFailure(false);
   return result;
  },error=>{this.recordBackupFailure(true);throw error;}).finally(()=>{
   this.runningDaily=false;this.backupTask=null;
  });
  return this.backupTask;
 }
 async browseHistory(){
  try{
   const destination=Desktop.backupFolder(os.homedir(),process.env?.LOCALAPPDATA,false);
   const adapter=this.app.vault.adapter,base=adapter.getBasePath?.()||adapter.basePath;
   if(!base||contains(base,destination)||contains(destination,base))throw Error();
   const root=await fs.realpath(base);
   try{await fs.lstat(destination);}catch(e){if(e.code==='ENOENT'){new Notice('No compact backup history on this computer.');return;}throw e;}
   const {output,check}=await backupDirectory(destination);
   if(contains(root,output)||contains(output,root))throw Error();
   const all=await History.list(destination,check);
   const choices=all.filter(r=>!r.damaged);
   if(!all.length){new Notice('No compact backup history on this computer.');return;}
   const modal=new Modal(this.app),el=modal.contentEl;
   modal.titleEl.setText('Recover an older backup');
   if(all.length!==choices.length)el.createEl('p',{text:'Some history records could not be verified. Keep the History folder intact.'});
   if(choices.length){
    let selected=choices[0].name;
    new Setting(el).setName('Automatic backup').addDropdown(c=>{
     c.selectEl.setAttribute('aria-label','Automatic backup');
     for(const item of choices)c.addOption(item.name,item.vault+' · '+new Date(item.created).toLocaleString());
     c.setValue(selected).onChange(value=>{selected=value;});
    });
    const message=el.createEl('p',{attr:{role:'status'},text:'Create a verified copy in a new folder outside the vault.'});
    new Setting(el).addButton(b=>b.setButtonText('Recover ZIP').setCta().onClick(async()=>{
     b.setDisabled(true);message.setText('Checking and copying the backup…');
     try{
      const zip=await History.recover(destination,check,selected);
      message.setText('Recovered ZIP and manifest in '+path.dirname(zip));
      require('electron').shell.showItemInFolder(zip);
     }catch{message.setText('Recovery incomplete. Check free space and keep the entire History folder together.');}
     finally{b.setDisabled(false);}
    }));
   }
   modal.open();
  }catch{new Notice('Cannot access backup history. Check the local backup folder.');}
 }
 upgradeFolder(){
  return Desktop.backupFolder(os.homedir(),process.env?.LOCALAPPDATA,true);
 }
 async folderUpgrade({folder,revision,upgrade}){
  // Core has not started. Bind an isolated reader to the reviewed folder only.
  const {app,manifest}=this.plugin;
  const state=await this.plugin.storage().inspect();
  const setup=state.value?.distributionSetup;
  if(!revision||revision!==state.revision||state.recovering||!folder.scope.root||
     folder.identity.root!==folder.scope.root||setup?.mode!=='folder'||setup.libraryRoot!==folder.scope.root||
     setup.libraryId!==folder.identity.id||upgrade.target!==manifest.version||upgrade.from!==setup.pluginVersion)
   throw Error('Folder settings changed. Reopen setup before upgrading.');
  const reader={app,manifest,libraryScope:folder.scope,pdfAnnotations:{data:state.value}};
  const service=new LibraryMaintenance(reader);
  service.upgradeFolder=()=>this.upgradeFolder();
  return service.createBackup(true,upgrade.target,revision);
 }
 async createBackup(quiet,upgradeTo=null,folderRevision=null,daily=null){
  const lib=discover(this.plugin),{scope}=lib;
  Folder.check(this.plugin,scope);
  if(scope.root&&upgradeTo&&!folderRevision)throw Error('Folder upgrade is not enabled without reviewed settings.');
  if(folderRevision&&(!scope.root||!upgradeTo))throw Error('Missing upgrade folder.');
  const base=this.app.vault.adapter.getBasePath?.() || this.app.vault.adapter.basePath;
  if(!base)throw new Error('A local vault is required for this backup.');
  const settingsPath=upgradeTo&&!folderRevision?Desktop.pluginDir(this.plugin)+'/data.json':null;
  const destination=upgradeTo?this.upgradeFolder():Desktop.backupFolder(os.homedir(),process.env?.LOCALAPPDATA,false);
  const overlap='Choose a backup location and vault outside each other.';
  if(contains(base,destination)||contains(destination,base))throw Error(overlap);
  const root=await fs.realpath(base),{output,check:checkFolder}=await backupDirectory(destination);
  const collect=snapshot=>Folder.collect(this.plugin,scope,root,snapshot,!!folderRevision);
  if(contains(root,output)||contains(output,root)||contains(root,await fs.realpath(os.tmpdir())))throw Error(overlap);
  if(!upgradeTo){
   await this.plugin.projectReady;
   await this.plugin.annotationWorkflow.organizationReady;
  }
  for(const leaf of lib.editors(this.app.workspace)){
   if(scope.root&&!Folder.included(scope,leaf.view.file?.path))continue;
   if(typeof leaf.view.save==='function')await leaf.view.save();
  }
  if(!upgradeTo){await this.plugin.pdfAnnotations.deletions.ready;await this.plugin.pdfAnnotations.deletions.idle();}
  // Concurrent or repeated clock ticks must never publish over an earlier backup.
  const started=Date.now(),stamp=new Date(started).toISOString().replace(/[:.]/g,'-'),id=crypto.randomUUID();
  const name=scope.root?'Library-'+Folder.digest(JSON.stringify([root,scope.root])).slice(0,16):path.basename(base);
  const suffix=(upgradeTo?' - before '+upgradeTo+' - ':' - ')+stamp+'-'+id.slice(0,8)+'.zip';
  const temporarySuffix='.'+id.slice(9)+'.partial';
  const label=Desktop.backupLabel(name,destination,suffix+temporarySuffix+'.json');
  const zip=path.join(destination,label+suffix);
  const setup=()=>this.plugin.pdfAnnotations?.data?.distributionSetup;
  const enabled=()=>!this.closed&&!this.plugin.disposed&&Retention.mode(setup())==='automatic';
  let owner=null;
  if(daily&&!upgradeTo&&enabled()){
   const identity=await fs.stat(root,{bigint:true});
   owner=History.hash(JSON.stringify([root,String(identity.dev),String(identity.ino),scope.root||'',setup().libraryId||'']));
  }
  if(daily&&!upgradeTo){
   const revision=this.changeCount;
   const unchanged=await this.unchanged(daily.previous,name,destination,checkFolder,
    ()=>scope.root?collect():this.inventory(root));
   if(unchanged&&revision===this.changeCount){
    this.idleUntil=Date.now()+86400000;
    return {skipped:true};
   }
   if(this.closed||this.plugin.disposed||!setup()?.backupsEnabled)return {skipped:true};
  }
  const temporary=await fs.mkdtemp(path.join(os.tmpdir(),'research-library-backup-')),snapshot=path.join(temporary,name);
  const partial=zip+temporarySuffix,metadata=zip+'.manifest.json';
  let archive,sidecar;
  const cleanup=async(file,identity)=>{
   if(!identity)return;
   try{await checkFolder();await backupFile(file,identity);await fs.unlink(file);}
   catch{/* Keep anything that cannot be identified as our own staging file. */}
  };
  try{
   let inventory,stable=false;
   for(let attempt=0;attempt<3;attempt++){
    await fs.rm(snapshot,{recursive:true,force:true});
    Folder.check(this.plugin,scope);
    if(scope.root){
     inventory=await collect(snapshot);
     if(!sameFiles(inventory,await this.inventory(snapshot,true)))throw Error('Incomplete folder snapshot.');
     stable=sameFiles(inventory,await collect());
    }else{
     await fs.cp(root,snapshot,{recursive:true,filter:async src=>{
      const rel=path.relative(root,src);
      if(this.skipBackupPath(rel))return false;
      const stat=await fs.lstat(src);
      if(stat.isSymbolicLink())throw Error('Backup paused: the library contains a symbolic link ('+rel+').');
      if(stat.isFile()&&stat.nlink!==1)throw Error('Backup paused: the library contains a hard link ('+rel+').');
      if(!stat.isDirectory()&&!stat.isFile())throw Error('Backup paused: unsupported file ('+rel+').');
      return true;
     }});
     inventory=await this.inventory(snapshot,true);
     stable=sameFiles(inventory,await this.inventory(base));
    }
    if(stable)break;
   }
   if(!stable)throw new Error('The library changed during backup. Try again after your edits finish saving.');
   if(settingsPath&&!Object.hasOwn(inventory,settingsPath))throw Error('Backup is missing the plugin settings. Check the plugin folder.');
   await checkFolder();
   const restore=await Archive.create(snapshot,partial,inventory);
   await checkFolder();
   archive=await backupFile(partial);
   const archiveSha256=await hashFile(partial);
   await fs.rm(snapshot,{recursive:true});
   await checkFolder();await backupFile(partial,archive);
   await restore();
   await checkFolder();await backupFile(partial,archive);
   if(!sameFiles(inventory,await this.inventory(snapshot,true))||await hashFile(partial)!==archiveSha256)
    throw Error('Backup verification failed. The restored files differ from the snapshot.');
   if(upgradeTo&&!sameFiles(inventory,scope.root?await collect():await this.inventory(base)))
    throw Error('The library changed during backup. Finish syncing and retry the upgrade.');
   Folder.check(this.plugin,scope);
   const manifest={created:new Date().toISOString(),vault:name,files:inventory,archiveSha256,
    ...(owner?{automaticFor:owner,automaticFile:path.basename(zip)}:{}),
    ...(scope.root?{format:folderRevision?'folder-upgrade-v1':'library-folder-v1'}:{excludedVolatileFiles:this.excludedFiles()})};
   const text=JSON.stringify(manifest,null,2)+'\n';
   await checkFolder();await backupFile(partial,archive);
   await fs.writeFile(partial+'.json',text,{flag:'wx',mode:0o600});
   sidecar=await backupFile(partial+'.json');
   if(await fs.readFile(partial+'.json','utf8')!==text)throw Error('Backup manifest could not be verified.');
   // Publish the archive last. A failed manifest write must never expose a finished ZIP.
   await checkFolder();
   const requireFree=async target=>{
    try{await fs.lstat(target);}catch(error){if(error.code==='ENOENT')return;throw error;}
    throw Error('A backup already exists at this location. Retry to choose a new name.');
   };
   await requireFree(zip);await requireFree(metadata);
   await backupFile(partial+'.json',sidecar);
   Folder.check(this.plugin,scope);
   sidecar=await publishBackup(partial+'.json',metadata,sidecar,checkFolder);
   try{
    await checkFolder();await backupFile(metadata,sidecar);await backupFile(partial,archive);
    await requireFree(zip);
    Folder.check(this.plugin,scope);
    archive=await publishBackup(partial,zip,archive,checkFolder);
    // An upgrade can proceed only after the verified pair reaches its final paths.
    await checkFolder();await backupFile(metadata,sidecar);await backupFile(zip,archive);
   }catch(error){await cleanup(metadata,sidecar);throw error;}
   const currentArchive=archive,currentSidecar=sidecar;
   archive=sidecar=null;
   if(upgradeTo)return {zip,revision:folderRevision||inventory[settingsPath]};
   const manifestHash=History.hash(text);
   this.idleUntil=0;
   this.lastBackup={at:Date.now(),zip,manifestHash};
   try{localStorage.setItem(this.backupKey(false),JSON.stringify(this.lastBackup));}
   catch{new Notice('Backup saved. The next automatic backup time could not be stored.');}
   if(owner&&enabled()){
    try{
     const guard=async()=>{
      if(!enabled())throw Error('Backup retention was disabled.');
      await checkFolder();await backupFile(zip,currentArchive);await backupFile(metadata,currentSidecar);
     };
     await Retention.rotate({storage:localStorage,owner,base:destination,guard,enabled,
      current:{created:started,file:path.basename(zip),vault:name,owner,zipHash:archiveSha256,manifestHash}});
    }catch{new Notice('Backup saved. Could not finish organizing older backups. Keep the History folder and check free space.',10000);}
   }
   if(!quiet)new Notice('Backup saved in '+destination);
   return {zip,manifest:metadata,fileCount:Object.keys(inventory).length};
  }finally{
   await cleanup(partial,archive);await cleanup(partial+'.json',sidecar);
   await fs.rm(temporary,{recursive:true,force:true});
  }
 }
 async unchanged(previous,name,destination,guard,inventory){
  const zip=previous?.zip;
  if(typeof zip!=='string'||path.dirname(zip)!==destination||!zip.endsWith('.zip'))return false;
  const file=zip+'.manifest.json';
  let m,z,data;
  try{
   await guard();
   m=await backupFile(file);z=await backupFile(zip);
   if(m.size>64n*1024n*1024n)return false;
   const bytes=await fs.readFile(file);
   if(previous.manifestHash&&History.hash(bytes)!==previous.manifestHash)return false;
   data=JSON.parse(bytes);
   if(data.vault!==name||!data.files||typeof data.files!=='object'||Array.isArray(data.files))return false;
  }catch{return false;}
  if(!sameFiles(await inventory(),data.files))return false;
  try{
   await guard();await backupFile(zip,z);
   if(await hashFile(zip)!==data.archiveSha256)return false;
   await guard();await backupFile(zip,z);await backupFile(file,m);
   return true;
  }catch{return false;}
 }
 async dailyBackup(){
  if(this.closed||this.plugin.disposed||!this.plugin.pdfAnnotations?.data?.distributionSetup?.backupsEnabled)return;
  let previous;try{previous=JSON.parse(localStorage.getItem(this.backupKey(false)));}catch{}
  if(!Number.isFinite(previous?.at)||previous.at>Date.now())previous=null;
  if(Number.isFinite(this.lastBackup?.at)&&this.lastBackup.at<=Date.now()&&(!previous||this.lastBackup.at>previous.at))previous=this.lastBackup;
  if(previous&&this.idleUntil>Date.now()&&this.idleUntil-Date.now()<=86400000)return;
  if(!previous||Date.now()-previous.at>=86400000)await this.backup({quiet:true,daily:{previous}});
 }
 async status(){
  const base=this.app.vault.adapter.getBasePath?.() || this.app.vault.adapter.basePath,files=discover(this.plugin).files(),conflicts=files.filter(f=>/conflicted copy|sync conflict|conflict(ed)? \d{4}[-/]/i.test(f.name)).map(f=>f.path);
  const missing=this.plugin.references().filter(f=>!this.plugin.paperInfo(f).file).map(f=>f.path);let backup;try{backup=JSON.parse(localStorage.getItem(this.backupKey(false)));}catch{}
  return {vault:base,insideGoogleDrive:/\/(?:GoogleDrive-[^/]+|Google Drive|My Drive)(?:\/|$)/i.test(Desktop.relative(base||'')),conflicts,missingPdfs:missing,lastBackup:backup?.zip || null};
 }
 startHealth(){
  const plugin=this.plugin,{workspace,vault,metadataCache}=this.app;
  this.alerts=new Set();
  const schedule=()=>this.scheduleHealth();
  plugin.register(()=>{this.closed=true;clearTimeout(this.healthTimer);this.alerts.clear();this.modal?.close();});
  workspace.onLayoutReady(()=>{
   if(this.closed)return;
   for(const event of ['delete','create','rename','modify'])plugin.registerEvent(vault.on(event,()=>{
    this.changeCount=(this.changeCount||0)+1;this.idleUntil=0;
   }));
   for(const event of ['delete','create','rename'])plugin.registerEvent(vault.on(event,discover(plugin).watch(schedule)));
   plugin.registerEvent(vault.on('modify',f=>{if(discover(plugin).pdf(f))schedule();}));
   plugin.registerEvent(metadataCache.on('changed',discover(plugin).watch(schedule)));
   plugin.registerEvent(workspace.on('research-library-comment-sync-updated',schedule));
   plugin.registerInterval(setInterval(schedule,15*60*1000));
   schedule();
  });
 }
 scheduleHealth(){
  if(this.closed)return;
  clearTimeout(this.healthTimer);
  this.healthTimer=setTimeout(async()=>{
   try{
    if(this.plugin.naming?.applying||this.fullScan)return;
    const scan=await this.checkHealth();
    if(!this.closed&&!this.fullScan)this.publishHealth(scan);
   }catch{if(!this.closed)this.publishHealth(null);}
  },1800);
 }
 publishHealth(scan){
  this.health=scan;
  for(const button of this.alerts){
   if(!button.isConnected){this.alerts.delete(button);continue;}
   this.paintAlert(button);
  }
 }
 paintAlert(button){
  const n=this.health?.issues.reduce((sum,item)=>sum+(item.notes?.length||1),0);
  button.hidden=!n&&this.health!==null;
  button.setText(n?'Library Health · '+n+' to review':this.health===null?'Library Health · Check incomplete':'');
 }
 healthButton(parent){
  const button=parent.createEl('button',{cls:'rl-health-alert'});
  button.addEventListener('click',()=>this.plugin.run(()=>this.showStatus()));
  for(const old of this.alerts)if(!old.isConnected)this.alerts.delete(old);
  this.alerts.add(button);this.paintAlert(button);
 }
 backupKey(failure=true){
  const adapter=this.app.vault.adapter,base=adapter.getBasePath?.()||adapter.basePath;
  const {scope}=discover(this.plugin);
  const suffix=scope.root?'folder:'+Folder.digest(JSON.stringify([base,scope.root])):base;
  return (failure?'research-library-backup-failed:':'research-library-backup:')+suffix;
 }
 recordBackupFailure(failed){
  this.lastBackupFailed=failed;
  try{if(failed)localStorage.setItem(this.backupKey(),String(Date.now()));else localStorage.removeItem(this.backupKey());}catch{}
  this.scheduleHealth();
 }
 async checkHealth({deep=false,progress=()=>{},cancelled=()=>false}={}){
  const p=this.plugin,v=this.app.vault,pa=p.pdfAnnotations,ds=pa.deletions;
  await Promise.all([ds.ready,p.annotationWorkflow?.organizationReady,p.projectReady]);
  if(p.naming?.applying)throw Error('A file move is in progress. Check again when it finishes.');
  const lib=discover(p),files=lib.files().map(f=>f.path),records=[];
  for(const f of lib.markdown()){
   if(!lib.indexPath(f.path))continue;
   const m=p.fields(f);
   if(!lib.validSources(m))continue;
   const kind=['research-annotation','imported-annotation'].includes(m.type)?'annotation':
    m.type==='research-result'?'result':m.type==='paper-annotation-index'?'index':lib.scope.isReference(f.path)?'paper':null;
   if(!kind)continue;
   const pdf=typeof m.source_pdf==='string'&&m.source_pdf?m.source_pdf:kind==='paper'?p.paperInfo(f).path:null;
   records.push({kind,m,path:f.path,pdf});
  }
  const dir=p.manifest.dir||v.configDir+'/plugins/'+p.manifest.id,log=lib.scope.root?p.naming?.journalPath?.():dir+'/naming-journal.json';
  let journal=null,backupFailed=this.lastBackupFailed;
  try{if(log&&await v.adapter.exists(log))journal=JSON.parse(await v.adapter.read(log))||{};}catch{journal={};}
  try{backupFailed??=!!localStorage.getItem(this.backupKey());}catch{}
  const states=Object.fromEntries(Object.entries(ds.states||{}).filter(([path])=>!lib.scope.root||lib.scope.paperPDF(path))),unavailable=[];
  const input={files,records,states,damagedRecovery:ds.journal?.damaged?.size,data:lib.healthData(pa.data),blocked:[...(pa.syncProblems?.keys()||[])].filter(path=>!lib.scope.root||lib.annotationPath(path)),journal,backupFailed,unavailable};
  const quick=Health.inspect(input);
  if(!deep)return quick;
  // Never call reconcile, retry, accept, or an annotation writer from a scan.
  for(const [i,path] of quick.pdfs.entries()){
   if(cancelled()||this.closed)return null;
   progress(i+1,quick.pdfs.length);
   if(!lib.scope.importablePDF(path)){unavailable.push(path);continue;}
   const file=v.getAbstractFileByPath(path);
   try{
    if(!file||file.path!==path||pa.queues.has(path))throw Error();
    const state=await ds.inspect(file);
    if(v.getAbstractFileByPath(path)!==file||pa.queues.has(path))throw Error();
    states[path]={version:ds.versionForState(file,state),currentHash:state.currentHash,pageCount:state.pageCount,
      annotations:state.annotations};
   }catch{unavailable.push(path);}
   await new Promise(resolve=>setTimeout(resolve,10));
  }
  return Health.inspect(input);
 }
 async showStatus(){
  if(this.plugin.libraryScope?.root){
   const Naming=require('./naming'),naming=new Naming(this.plugin),pending=await naming.interrupted();
   if(pending)return naming.reviewInterrupted(pending);
  }
  this.modal?.close();
  const modal=this.modal=new Modal(this.app),p=this.plugin;
  let closed=false,generation=0;
  const button=(parent,label,fn)=>{
   const b=parent.createEl('button',{text:label});b.addEventListener('click',()=>p.run(fn));return b;
  };
  modal.onClose=()=>{closed=true;generation++;if(this.modal===modal)this.modal=null;};
  modal.onOpen=()=>{
   modal.modalEl.addClass('research-dialog','rl-health');
   modal.titleEl.setText('Library Health');
   const body=modal.contentEl,summary=body.createEl('p',{cls:'research-meta',attr:{'aria-live':'polite'}});
   const controls=body.createDiv({cls:'rl-health-actions'}),list=body.createDiv({cls:'rl-health-list'});
   const info=body.createEl('details'),footer=body.createDiv({cls:'rl-health-actions'});
   info.createEl('summary',{text:'Backup and sync'});
   const details=info.createDiv();
   const refresh=async deep=>{
    const token=++generation,stale=()=>closed||generation!==token;
    if(deep)this.fullScan=modal;
    quick.disabled=full.disabled=backup.disabled=true;
    summary.setText('Checking library…');list.empty();
    try{
     const scan=await this.checkHealth({deep,cancelled:stale,progress:(n,total)=>summary.setText('Checking PDF '+n+' of '+total+'…')});
     if(stale()||!scan)return;
     const status=await this.status();if(stale())return;
     this.publishHealth(scan);
     const n=scan.issues.reduce((sum,item)=>sum+(item.notes?.length||1),0);
     const count=(n,name)=>n+' '+name+(n===1?'':'s');
     summary.setText([n?n+' to review':scan.unchecked?'Check incomplete':'No issues found',count(scan.papers,'paper'),count(scan.comments,'comment'),count(scan.results,'result')].join(' · '));
     list.createEl('p',{cls:'research-meta',text:(deep?'Checked saved files.':'Quick check uses the local index.')+(scan.unchecked?' '+(scan.unchecked===1?'1 PDF needs checking.':scan.unchecked+' PDFs need checking.'):'')});
     for(const issue of scan.issues){
      const row=list.createDiv({cls:'rl-health-item'});
      row.createEl('strong',{text:issue.title});
      row.createEl('p',{text:issue.detail,cls:'research-meta'});
      for(const target of issue.targets){
       const f=this.app.vault.getAbstractFileByPath(target);
       if(!f?.extension)continue;
       const a=button(row,target,()=>{modal.close();return this.app.workspace.getLeaf('tab').openFile(f);});
       a.addClass('rl-health-link');a.title=target;
      }
      if(issue.notes)button(row,'Review saved copies',()=>{
       modal.close();p.pdfAnnotations.deletions.showRecovery(new Set(issue.notes));
      });
     }
     details.empty();
     backup.hidden=!p.pdfAnnotations.data.distributionSetup?.backupsEnabled;
     if(backup.hidden)details.createEl('p',{text:'Local backups are off. Enable them in Research Library setup.'});
     details.createEl('p',{text:status.vault});
     details.createEl('p',{text:status.lastBackup?'Last backup on this computer · '+status.lastBackup:'No local backup recorded on this computer.'});
     details.createEl('p',{text:(status.insideGoogleDrive?'Check Google Drive Desktop before switching computers. ':'')+'This check cannot verify cloud uploads or receipt on another device.'});
     recovery.hidden=!scan.issues.some(i=>i.recovery&&!i.notes);
    }catch(error){if(!stale())summary.setText('Check incomplete. Try again after files finish syncing.');}
    finally{
     if(deep&&this.fullScan===modal)this.fullScan=null;
     if(!stale())quick.disabled=full.disabled=backup.disabled=false;
    }
   };
   const quick=button(controls,'Refresh',()=>refresh(false)),full=button(controls,'Check PDFs',()=>refresh(true));
   button(controls,'Housekeeping',()=>{modal.close();p.openHousekeeping();});
   const recovery=button(footer,'Review recovery',()=>{modal.close();p.pdfAnnotations.deletions.showRecovery();});
   recovery.hidden=true;
   const backup=button(footer,'Create local backup',async()=>{
    backup.disabled=true;
    try{await this.backup();}finally{if(!closed)await refresh(false);}
   });
   button(footer,'Close',()=>modal.close());
   modal.ready=refresh(false);
  };
  modal.open();await modal.ready;return modal;
 }
};
