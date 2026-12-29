// Only visit designated library areas. Never copy the vault and prune it later.
const fs=require('fs').promises,path=require('path'),crypto=require('crypto');
const {pipeline}=require('stream/promises');
const Recovery=require('./recovery-journal');
const {MARKER}=require('./setup-policy');
const discover=require('./library-discovery');
const guides=require('./guide-assets');
const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const changed='The active library changed. Reopen it before backing up.';
const unsafe='Backup paused. A library path is linked, missing or unsafe.';
const areas=['references','annotations','results','notes','proofs','projects','citations'];
function check(plugin,scope){
 const setup=plugin.pdfAnnotations?.data?.distributionSetup;
 if(!scope.active()||discover(plugin).scope!==scope||(setup?.libraryRoot??'')!==scope.root||
    (setup?.mode&&setup.mode!==(scope.root?'folder':'dedicated')))throw Error(changed);
}
function included(scope,full){
 const rel=scope.relative(full);
 if(!rel)return false;
 if(full===scope.paths.home||full===scope.paths.review||scope.paperPDF(full)||scope.exportKind(full))return true;
 if(areas.some(k=>scope.under(full,k))&&/\.md$/i.test(rel))return true;
 return Object.hasOwn(guides,rel)||rel==='Templates/Paper note.md'||
  /^Assets\/Excerpts\/[^/]+\.(png|jpe?g|webp)$/i.test(rel)||
  /^Sources\/Original files\/[^/]+ - protected original\.pdf\.zip$/.test(rel);
}
async function directory(dir){
 const s=await fs.lstat(dir);
 if(!s.isDirectory()||s.isSymbolicLink())throw Error(unsafe);
}
async function transfer(file,dest,home=false){
 const info=await fs.lstat(file);
 if(!info.isFile()||info.nlink!==1)throw Error(unsafe);
 const handle=await fs.open(file,'r');
 try{
  const current=await handle.stat();
  if(current.dev!==info.dev||current.ino!==info.ino||current.nlink!==1||!current.isFile())throw Error(unsafe);
  if(home){
   const header=Buffer.alloc(8192);
   const {bytesRead}=await handle.read(header,0,header.length,0);
   const lines=header.toString('utf8',0,bytesRead).replace(/^\uFEFF/,'').split(/\r?\n/);
   const end=lines.indexOf('---',1);
   const field=key=>lines.slice(1,end).find(s=>s.startsWith(key+':'))?.slice(key.length+1).trim().replace(/^(['"])(.*)\1$/,'$2');
   if(lines[0]!=='---'||end<0||field('type')!=='research-home'||field('research_library_distribution')!==MARKER||
      (home!==true&&field('research_library_id')!==home))
    throw Error('The selected folder has no verified library Home. Check the location before backing up.');
  }
  const hash=crypto.createHash('sha256');
  if(dest){
   await fs.mkdir(path.dirname(dest),{recursive:true,mode:0o700});
   const output=require('fs').createWriteStream(dest,{flags:'wx',mode:0o600});
   const stream=handle.createReadStream();
   stream.on('data',chunk=>hash.update(chunk));
   await pipeline(stream,output);
  }else for await(const chunk of handle.createReadStream())hash.update(chunk);
  return hash.digest('hex');
 }finally{await handle.close();}
}
async function collect(plugin,scope,base,snapshot,upgrade=false){
 check(plugin,scope);
 if(!scope.root)throw Error(changed);
 let source=base;
 for(const part of scope.root.split('/')){
  source=path.join(source,part);
  await directory(source);
 }
 const allowed=new Set(Object.values(scope.paths).map(p=>scope.relative(p).split('/')[0]));
 const inventory=Object.create(null);
 const pluginFolder=require('./desktop').pluginDir(plugin);
 const outputRoot=upgrade?scope.root:'files';
 inventory[outputRoot+'/Home.md']=await transfer(path.join(source,'Home.md'),snapshot&&path.join(snapshot,outputRoot,'Home.md'),plugin.pdfAnnotations.data.distributionSetup.libraryId??true);
 async function visit(dir,prefix=''){
  for(const entry of await fs.readdir(dir,{withFileTypes:true})){
   if(entry.name.startsWith('.')||!prefix&&!allowed.has(entry.name))continue;
   const rel=prefix?prefix+'/'+entry.name:entry.name,full=scope.root+'/'+rel;
   if(!scope.contains(full)||full===scope.paths.home)continue;
   const file=path.join(dir,entry.name);
   if(entry.isSymbolicLink())throw Error(unsafe);
   if(entry.isDirectory()){
    await directory(file);
    await visit(file,rel);
   }else if(included(scope,full)){
    const key=outputRoot+'/'+rel;
    inventory[key]=await transfer(file,snapshot&&path.join(snapshot,key));
   }
  }
 }
 await visit(source);
 check(plugin,scope);
 const data=plugin.pdfAnnotations.data;
 // Always re-read the journal. Sync may add or truncate an event between
 // startup and a backup, or between the snapshot and its verification.
 const journalState=new Recovery.Journal({...plugin,manifest:{...plugin.manifest,dir:pluginFolder}});
 const history={...data,annotationDeletionHistory:structuredClone(data.annotationDeletionHistory||[])};
 await journalState.read(history);
 check(plugin,scope);
 const batch=Recovery.batchFor(scope,history,journalState,upgrade?null:plugin.pdfAnnotations.deletions?.journal);
 const raw=JSON.stringify(batch),journal=Recovery.namespace(scope)+'/'+digest(raw)+'.json';
 // Regular backups remain passive. Upgrade copies get only a minimal setup record.
 const settings=JSON.stringify({format:1,libraryRoot:scope.root,pluginVersion:plugin.manifest.version,recovery:journal});
 const files=[[journal,raw],['library.json',settings]];
 if(upgrade){
  const dir=pluginFolder+'/';
  const {libraryId,pluginVersion}=data.distributionSetup;
  const distributionSetup={version:1,mode:'folder',libraryRoot:scope.root,libraryId,pluginVersion,backupsEnabled:false};
  files[0]=[dir+journal,raw];
  files[1]=[dir+'data.json',JSON.stringify({distributionSetup})];
 }
 for(const [key,text] of files){
  inventory[key]=digest(text);
  if(snapshot){
   const target=path.join(snapshot,key);
   await fs.mkdir(path.dirname(target),{recursive:true,mode:0o700});
   await fs.writeFile(target,text,{flag:'wx',mode:0o600});
  }
 }
 return inventory;
}
module.exports={collect,check,included,digest};
