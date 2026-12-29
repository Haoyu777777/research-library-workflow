// Rebuild a folder library from an explicitly selected, already extracted
// backup. Only File objects selected by the user are read. No ZIP extraction,
// ambient directory scans, overwrites or writes to the source are needed.
const {Modal,Notice,parseYaml}=require('obsidian');
const {inFolder}=require('./library-scope');
const {MARKER}=require('./setup-policy');
const header=require('./front-matter');
const Folder=require('./folder-setup');
const Backup=require('./folder-backup');
const Recovery=require('./recovery-journal');
const Desktop=require('./desktop');
const Protected=require('./protected-data');
const writes=require('./library-writes');
const {onlyRestoredFiles}=require('./library-discovery');

const fresh='Use a new, empty local vault with PDF++ enabled. Move any Welcome note out first.';
const mismatch='Choose the matching manifest and extracted folder containing library.json.';
const changed='The destination changed. Keep the original backup and retry in a new empty vault.';
const hex=/^[a-f0-9]{64}$/;
const normalized=s=>s.normalize('NFC');
const digest=bytes=>Backup.digest(Buffer.from(bytes));
const parse=text=>parseYaml(text.match(header)?.[1]||'')||{};
function json(text){
 try{return JSON.parse(text);}catch{throw Error(mismatch);}
}
async function empty(p){
 const state=await p.setupStatus();
 if(!state.ok||state.ready||!state.canCreateFolder||p.disposed||p.activeCore||p.libraryScope||p.activating||
    p.app.vault.getRoot().children.length||(await p.storage().inspect()).value)throw Error(fresh);
}
function selected(files){
 const map=new Map();let top;
 for(const file of files){
  const [root,...parts]=file.webkitRelativePath.split('/');
  top??=root;
  if(!root||root!==top||!parts.length||parts.some(s=>!s||s==='..'||s==='.'))throw Error(mismatch);
  if(parts.some(s=>s.startsWith('.')||s==='__MACOSX'))continue;
  const name=normalized(parts.join('/'));
  if(map.has(name))throw Error('The extracted folder has duplicate filenames.');
  map.set(name,file);
 }
 return map;
}
async function preview(p,manifestFile,selection,progress=()=>{}){
 await empty(p);
 const manifest=json(await manifestFile.text()),files=selected(selection);
 if(manifest?.format!=='library-folder-v1'||!manifest.files||typeof manifest.files!=='object'||Array.isArray(manifest.files)||
    !hex.test(manifest.archiveSha256)||!files.has('library.json'))throw Error(mismatch);
 const entries=Object.entries(manifest.files);
 if(entries.length!==files.size)throw Error('The number of files differs from the manifest. '+mismatch);
 const paths=new Set();
 function take(name,hash){
  const key=normalized(name),file=files.get(key);
  if(!file||!hex.test(hash)||paths.has(key.toLowerCase()))throw Error(mismatch);
  paths.add(key.toLowerCase());
  return file;
 }
 async function checked(name,hash){
  const bytes=await take(name,hash).arrayBuffer();
  if(digest(bytes)!==hash)throw Error('The backup failed verification at '+name+'. '+mismatch);
  return bytes;
 }
 const info=json(Buffer.from(await checked('library.json',manifest.files['library.json'])).toString());
 if(info?.format!==1||typeof info.libraryRoot!=='string'||!info.libraryRoot||typeof info.recovery!=='string')throw Error(mismatch);
 if(info.pluginVersion!==p.manifest.version)throw Error('Use the same plugin version that created this backup, then upgrade the restored copy.');
 const scope=inFolder(info.libraryRoot,p.app.vault.configDir||'.obsidian');
 const journalHash=manifest.files[info.recovery];
 if(!hex.test(journalHash)||info.recovery!==Recovery.namespace(scope)+'/'+journalHash+'.json')throw Error(mismatch);
 const journal=Buffer.from(await checked(info.recovery,journalHash)).toString();
 const history=Recovery.verifyBackup(scope,journal,journalHash);
 const items=[];
 let id,pdfs=0,notes=0;
 for(const [name,hash] of entries){
  if(name==='library.json'||name===info.recovery)continue;
  if(!name.startsWith('files/'))throw Error(mismatch);
  const path=scope.path(name.slice(6));
  if(!Backup.included(scope,path))throw Error('The manifest contains an unsupported library path.');
  const blob=take(name,hash);
  items.push({path,hash,blob});
  if(/\.pdf$/i.test(path))pdfs++;
  if(/\.md$/i.test(path))notes++;
 }
 for(const [i,{path,blob,hash}] of items.entries()){
  progress('Checking '+(i+1)+' of '+items.length+'…');
  const bytes=await blob.arrayBuffer();
  if(digest(bytes)!==hash)throw Error('File verification failed for '+path+'. Choose an intact backup.');
  if(path===scope.paths.home){
   const m=parse(Buffer.from(bytes).toString());
   if(m.type!=='research-home'||m.research_library_distribution!==MARKER||!/^rl-[a-f0-9]{32}$/.test(m.research_library_id))throw Error('The backup is missing its library identity.');
   id=m.research_library_id;
  }
 }
 if(!id)throw Error('The backup has no library Home.');
 await empty(p);
 const setup={version:1,mode:'folder',libraryRoot:scope.root,libraryId:id,pluginVersion:p.manifest.version,backupsEnabled:false};
 return {setup,items,journal,history,pdfs,notes,key:info.recovery,created:manifest.created};
}

async function restore(p,plan,progress=()=>{}){
 if(p.initializing||p.activeCore||p.activating)throw Error(fresh);
 p.initializing=true;
 let started=false;
 try{
  await empty(p);
  const {app}=p,{vault}=app,{adapter}=vault,{setup,items}=plan,root=setup.libraryRoot;
  const config=vault.configDir||'.obsidian',base=Desktop.pluginDir(p);
  const recovery=Recovery.namespace(inFolder(root,config)),dir=base+'/'+recovery;
  if(plan.key!==recovery+'/'+Backup.digest(plan.journal)+'.json')throw Error(mismatch);
  await Protected.checkJournalPath(adapter,dir,true);
  if(await adapter.exists(dir))throw Error('A recovery history already exists. '+fresh);
  let folder;
  const active=()=>!p.disposed&&folder?.path===root&&vault.getAbstractFileByPath(root)===folder;
  const scope=inFolder(root,config,active),guard=writes({app,libraryScope:scope});
  const check=()=>{if(!active()||p.activeCore||p.libraryScope||p.activating)throw Error(changed);};
  const parent=root.split('/').slice(0,-1).join('/');
  await empty(p);
  started=true;
  if(parent)await writes({app}).ensureFolder(parent);
  if(p.disposed)throw Error(changed);
  folder=await guard.setupRoot();
  for(const path of scope.initialFolders){check();await guard.ensureFolder(path);}
  // Never overwrite or remove a file. A failure leaves the source intact
  // and any partial copy unconfigured, for inspection outside the library.
  const copies=[];
  for(const [i,{path,hash,blob}] of items.entries()){
   check();progress('Restoring '+(i+1)+' of '+items.length+'…');
   const parentDir=path.slice(0,path.lastIndexOf('/'));
   if(parentDir!==root)await guard.ensureFolder(parentDir);
   const bytes=await blob.arrayBuffer();
   check();
   const file=await guard.restoreFile(path,bytes,hash);
   copies.push({file,path,hash});
  }
  for(const [i,copy] of copies.entries()){
   check();progress('Verifying copy '+(i+1)+' of '+copies.length+'…');
   const {file,path,hash}=copy;
   guard.checkFile(file,path);
   copy.time=file.stat.mtime;copy.size=file.stat.size;
   if(digest(await vault.readBinary(file))!==hash)throw Error(changed);
  }
  await Folder.locate(vault,setup,parse);
  check();
  if(await adapter.exists(dir))throw Error(changed);
  await Protected.checkJournalPath(adapter,dir,true);
  await adapter.mkdir(dir);
  await Protected.writeJournal(adapter,base+'/'+plan.key,plan.journal,null);
  const journal=new Recovery.Journal({app,manifest:p.manifest,libraryScope:scope});
  const data={distributionSetup:setup,annotationDeletionHistory:[]};
  await journal.read(data);
  if(data.annotationDeletionHistory.length!==plan.history)throw Error('The restored recovery history is incomplete.');
  if((await p.storage().inspect()).value)throw Error(changed);
  check();
  if(!onlyRestoredFiles(vault,copies)||copies.some(c=>vault.getAbstractFileByPath(c.path)!==c.file||
   c.file.stat.mtime!==c.time||c.file.stat.size!==c.size))throw Error(changed);
  await p.storage().save({distributionSetup:setup},null);
 }catch(error){
  if(started)throw Error(error.message+' The backup was left intact. Keep this copy separate and reopen setup before retrying.');
  throw error;
 }finally{p.initializing=false;}
}

class RestoreModal extends Modal{
 constructor(p,parent){super(p.app);this.p=p;this.parent=parent;}
 onOpen(){
  const p=this.p,el=this.contentEl;
  this.titleEl.setText('Restore a folder backup');
  this.modalEl.addClass('rl-restore');
  el.createEl('p',{text:'Extract your own backup ZIP outside sync. Choose its companion manifest and the extracted folder. The originals stay untouched.'});
  const pick=(label,attrs)=>{
   const row=el.createEl('label');
   row.createSpan({text:label});
   return row.createEl('input',{attr:{type:'file',...attrs}});
  };
  const metadata=pick('1. Manifest beside the ZIP (.zip.manifest.json)',{accept:'.json'});
  const directory=pick('2. Extracted folder containing library.json',{webkitdirectory:''});
  const status=el.createDiv({cls:'research-meta',attr:{role:'status','aria-live':'polite'}});
  const footer=el.createDiv({cls:'research-actions'});
  const button=(text,fn)=>{
   const b=footer.createEl('button',{text,attr:{type:'button'}});
   b.onclick=fn;return b;
  };
  const ready=()=>metadata.files.length===1&&directory.files.length>0;
  const update=()=>{this.plan=null;status.empty();check.disabled=!ready();apply.hidden=true;check.hidden=false;};
  const progress=message=>{if(!this.closed)status.setText(message);};
  const run=async commit=>{
   if(this.busy||!ready()||commit&&!this.plan)return;
   this.busy=true;
   check.disabled=apply.disabled=metadata.disabled=directory.disabled=true;
   try{
    if(commit){
     await restore(p,this.plan,progress);
     if(p.disposed)return;
     this.parent.close();this.close();
     await p.activate();
     if(!p.disposed){
      await p.open(p.libraryScope.paths.home);
      new Notice('Folder restored. Check Library Health before you resume work.');
     }
    }else{
     const plan=await preview(p,metadata.files[0],directory.files,message=>{
      if(this.closed||p.disposed)throw Error('Cancelled.');
      progress(message);
     });
     if(this.closed||p.disposed)return;
     this.plan=plan;
     const when=new Date(plan.created);
     progress('Verified '+plan.items.length+' files in '+plan.setup.libraryRoot+' · '+plan.pdfs+' PDFs · '+plan.notes+' notes · '+plan.history+' recovery records.'+
      (Number.isFinite(when.getTime())?' Backup from '+when.toLocaleString()+'.':'')+' Restore into this empty vault with automatic backups off.');
     check.hidden=true;apply.hidden=false;
    }
   }catch(error){
    this.plan=null;apply.hidden=true;check.hidden=false;
    if(!this.closed)progress(error.message);
    else if(commit&&!p.disposed)new Notice(error.message,10000);
   }finally{
    this.busy=false;check.disabled=apply.disabled=metadata.disabled=directory.disabled=false;
   }
  };
  const check=button('Check backup',()=>run(false));
  const apply=button('Restore into empty vault',()=>run(true));
  check.addClass('mod-cta');apply.addClass('mod-cta');
  metadata.onchange=directory.onchange=update;
  update();
 }
 onClose(){this.closed=true;this.contentEl.empty();}
}
module.exports={preview,restore,RestoreModal};
