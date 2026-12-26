// Preview is read-only. Installation repeats the checks after explicit consent.
const {inFolder}=require('./library-scope');
const Desktop=require('./desktop');
const fs=require('fs').promises,path=require('path');

function layout(scope,guides){
 const notes=[scope.paths.home,scope.paths.review,...Object.keys(guideFiles(scope,guides))];
 const folders=new Set(scope.initialFolders);
 for(const note of notes){
  const parts=scope.relative(note).split('/');
  for(let i=1;i<parts.length;i++)folders.add(scope.path(parts.slice(0,i).join('/')));
 }
 return {folders:[...folders],notes};
}

const key=name=>name.normalize('NFC').toLowerCase();
const conflict='That name is already in use. Choose a new folder name.';
const invalid='Use a vault-relative path such as Research Library or Work/Research Library.';
const missing='Choose an existing parent folder and match its spelling. Only the last folder should be new.';
async function preview(vault,root,guides,platform=process.platform){
 let scope;
 try{
  if(/(?:^|\/)drafts(?:\/|$)/i.test(root))return {error:'Choose a library folder outside Drafts to keep reading papers separate from private drafts.'};
  scope=inFolder(root,vault.configDir||'.obsidian');
  if(/[\u202a-\u202e\u2066-\u2069]/.test(root)||root.split('/').some(name=>Buffer.byteLength(name)>255))
   return {error:invalid};
 }catch{return {error:invalid};}
 const plan=layout(scope,guides);
 const base=vault.adapter?.getBasePath?.()||vault.adapter?.basePath;
 if(!base||!path.isAbsolute(base))return {error:'Use a local desktop vault to check folders.'};
 // Reserve a paper folder, a nested comment and the temporary rename stem.
 if(platform==='win32'&&(base.length+scope.paths.annotations.length+2+52+24>240||
    plan.notes.some(n=>base.length+1+n.length>240)))
  return {error:'Choose a shorter path so the library files fit on Windows.'};
 try{
  let current=base,relative='';
  const parts=root.split('/');
  for(const [i,part] of parts.entries()){
   relative=relative?relative+'/'+part:part;
   const indexed=Desktop.lookup(vault,relative);
   const entries=await fs.readdir(current);
   const matches=entries.filter(n=>key(n)===key(part));
   const next=path.join(current,part);
   if(i===parts.length-1){
    if(indexed||matches.length||await vault.adapter.exists(relative))return {error:conflict};
    // Include dangling links, aliases and files absent from Obsidian's index.
    try{await fs.lstat(next);return {error:conflict};}catch(e){if(e.code!=='ENOENT')throw e;}
    break;
   }
   if(matches.length!==1||!indexed||indexed.path!==relative||!Array.isArray(indexed.children))return {error:missing};
   const stat=await fs.lstat(next);
   if(stat.isSymbolicLink()||!stat.isDirectory())return {error:'Choose a local folder without shortcuts or symbolic links.'};
   current=next;
  }
  return {root,...plan};
 }catch{return {error:'Could not check that location. Wait for sync or choose another folder.'};}
}
// Qualify target paths only. Preserve headings, aliases and the user's own notes.
function guideFiles(scope,guides){
 if(!scope.root)return guides;
 return Object.fromEntries(Object.entries(guides).map(([relative,text])=>[
  scope.path(relative),text.replace(/\[\[([^\]#|]+)(?=[#|\]])/g,(match,name)=>{
   if(name!=='Home'&&!Object.hasOwn(guides,name+'.md'))throw Error('Unexpected Help target.');
   return '[['+scope.path(name);
  })
 ]));
}
const writes=require('./library-writes');
const {MARKER}=require('./setup-policy');
const mismatch='The saved library folder or its Home note is missing or changed. Restore the original location, finish syncing and check again.';
async function locate(vault,setup,parse){
 const root=setup.libraryRoot;
 inFolder(root,vault.configDir||'.obsidian');
 const folder=vault.getAbstractFileByPath(root);
 if(!folder||folder.path!==root||!Array.isArray(folder.children))throw Error(mismatch);
 const home=vault.getAbstractFileByPath(root+'/Home.md');
 if(!home||home.path!==root+'/Home.md')throw Error(mismatch);
 const active=()=>folder.path===root&&home.path===root+'/Home.md'&&
  vault.getAbstractFileByPath(root)===folder&&vault.getAbstractFileByPath(home.path)===home;
 const scope=inFolder(root,vault.configDir||'.obsidian',active);
 const guard=writes({app:{vault},libraryScope:scope});
 guard.checkFile(home,scope.paths.home);
 const fields=parse(await vault.read(home));
 guard.checkFile(home,scope.paths.home);
 if(fields.type!=='research-home'||fields.research_library_distribution!==MARKER||
    fields.research_library_id!==setup.libraryId||!/^rl-[a-f0-9]{32}$/.test(setup.libraryId))throw Error(mismatch);
 return {scope,identity:{root,id:setup.libraryId}};
}

async function install(plugin,root,guides){
 if(plugin.initializing||plugin.activeCore||plugin.activating||plugin.libraryScope)throw Error('Setup is already running or a library is active.');
 plugin.initializing=true;
 const vault=plugin.app.vault,created=[],folders=[];
 let guard,committing=false;
 try{
  const status=await plugin.setupStatus();
  if(!status.canCreateFolder||plugin.disposed)throw Error('Reopen setup and check PDF++ before creating the library.');
  const plan=await preview(vault,root,guides);
  if(plan.error)throw Error(plan.error);
  const id='rl-'+require('crypto').randomUUID().replace(/-/g,'');
  let directory;
  const active=()=>!!directory&&directory.path===root&&vault.getAbstractFileByPath(root)===directory;
  const scope=inFolder(root,vault.configDir||'.obsidian',active);
  guard=writes({app:plugin.app,libraryScope:scope});
  const ensure=()=>{if(plugin.disposed||!active())throw Error(mismatch);};
  if(plugin.disposed)throw Error('Setup closed.');
  directory=await guard.setupRoot();folders.push(directory);
  for(const name of plan.folders){ensure();folders.push(await guard.createFolder(name));}
  const files=guideFiles(scope,guides);
  files[scope.paths.review]='---\ntype: research-search\n---\n\n# Search and review\n\n\x60\x60\x60research-library\nsearch-review\n\x60\x60\x60\n';
  files[scope.paths.home]='---\ntype: research-home\nresearch_library_distribution: '+MARKER+'\nresearch_library_id: '+id+'\n---\n\n# Research library\n\n\x60\x60\x60research-library\nhome\n\x60\x60\x60\n';
  for(const [name,text] of Object.entries(files)){
   ensure();
   const file=await guard.seed(name,text);
   created.push({file,path:name,text});
  }
  const setup={version:1,mode:'folder',libraryRoot:root,libraryId:id,pluginVersion:plugin.manifest.version,backupsEnabled:false};
  const fresh=await plugin.setupStatus();
  ensure();
  if(!fresh.canCreateFolder)throw Error('Settings changed during setup. Check sync and reopen the vault.');
  for(const {path,file,text} of created){
   guard.checkFile(file,path);
   if(await vault.read(file)!==text)throw Error('A setup note changed. Your edit was kept.');
  }
  ensure();
  committing=true;
  await plugin.storage().save({distributionSetup:setup},null);
 }catch(error){
  // A failed recovery mirror can follow a successful primary settings write.
  // Keep the collection if we cannot prove the primary write failed.
  if(committing){
   try{if((await plugin.storage().inspect()).value)throw Error('Settings changed. Keep the new folder and reopen setup.');}
   catch{throw Error('Check the new folder and settings before retrying. Setup files were kept.');}
  }
  try{if(created.length)await plugin.rollbackSetup(created,error,guard);}
  finally{if(folders.length)await guard.removeCreatedFolders(folders);}
  throw error;
 }finally{plugin.initializing=false;}
 if(!plugin.disposed)await plugin.activate();
}
module.exports={layout,preview,guideFiles,locate,install,mismatch};
