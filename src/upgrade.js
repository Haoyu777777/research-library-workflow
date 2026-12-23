// Setup schema 1 predates release tracking. An absent pluginVersion identifies
// a legacy installation, never a specific release or an arbitrary vault.
function version(text){
 if(typeof text!=='string'||!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(text))return null;
 const parts=text.split('.').map(Number);
 return parts.every(Number.isSafeInteger)?parts:null;
}
function plan(data,marked,target,folder){
 const next=version(target),setup=data?.distributionSetup;
 const blocked=reason=>({kind:'blocked',reason});
 if(!next)return blocked('Check the installed plugin version and reopen the vault.');
 if(!data&&!marked)return {kind:'new'};
 if(!setup||!marked)return blocked('Home and the library settings do not match. Finish syncing or restore a backup before continuing.');
 if(setup.mode==='folder'||folder){
  if(!folder||setup.mode!=='folder'||!folder.root||setup.libraryRoot!==folder.root||
     !/^rl-[a-f0-9]{32}$/.test(folder.id)||setup.libraryId!==folder.id||setup.version!==1)
    return blocked('The library folder and its settings do not match. Restore the original folder and reopen setup.');
  if(setup.pluginVersion!==target)return blocked('Use the matching plugin version for this folder library. Folder upgrades are not enabled yet.');
  return {kind:'current'};
 }
 if(Object.hasOwn(setup,'libraryId')||(Object.hasOwn(setup,'libraryRoot')&&setup.libraryRoot!=='')||
    (Object.hasOwn(setup,'mode')&&setup.mode!=='dedicated'))
  return blocked('This plugin version requires a dedicated library vault.');
 if(setup.version!==1)return blocked('Unsupported library format. Check for a compatible plugin release before opening this library.');
 if(!Object.hasOwn(setup,'pluginVersion'))return {kind:'upgrade',from:'legacy',target};
 const previous=version(setup.pluginVersion);
 if(!previous)return blocked('The saved plugin version is invalid. Check the library backup.');
 for(let i=0;i<3;i++){
  if(previous[i]>next[i])return blocked('This library was opened with a newer plugin. Install '+setup.pluginVersion+' or later.');
  if(previous[i]<next[i])return {kind:'upgrade',from:setup.pluginVersion,target};
 }
 return {kind:'current'};
}

// There is only one migration write. Until the atomic replacement succeeds,
// the old setup remains valid. A restart after it succeeds sees "current".
async function upgrade(plugin,consent,backup){
 if(plugin.upgrading)throw Error('An upgrade is already running.');
 plugin.upgrading=true;
 try{
  const recheck=async()=>{
   const status=await plugin.setupStatus();
   if(plugin.disposed||!consent?.revision||!status.ok||!status.upgrade||
      status.revision!==consent.revision||status.upgrade.target!==consent.upgrade?.target)
    throw Error('The library changed. Reopen setup to review the upgrade.');
  };
  await recheck();
  const target=consent.upgrade.target;
  const snapshot=await backup(target);
  if(snapshot.revision!==consent.revision)throw Error('The backup does not match the selected library. Check sync before retrying.');
  await recheck();
  const store=plugin.storage(),{value,revision,recovering}=await store.inspect();
  if(plugin.disposed||recovering||revision!==snapshot.revision)throw Error('Library settings changed during backup. Reopen setup.');
  const distributionSetup={...value.distributionSetup,pluginVersion:target};
  await store.save({...value,distributionSetup},revision);
  return snapshot.zip;
 }finally{plugin.upgrading=false;}
}
module.exports={plan,upgrade};
