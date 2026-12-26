// Vault paths always use forward slashes. Resolve native paths only at the OS boundary.
const path=require('path');
const windows=process.platform==='win32';
const fileManager=windows?'File Explorer':'Finder';
const readingCommand='Save reading place for all devices';
function relative(name){return name.replace(/\\/g,'/');}
function pluginDir(plugin){
 const config=plugin.app.vault.configDir||'.obsidian',prefix=config+'/plugins/';
 const {dir,id}=plugin.manifest;
 const folder=relative(dir||(id?prefix+id:'')).replace(/\/+$/,'');
 if(!folder.startsWith(prefix)||!/^[^./][^/]*$/.test(folder.slice(prefix.length))||
    folder.split('/').some(bit=>!bit||bit==='.'||bit==='..'||portable(bit)!==bit))
  throw Error('Invalid plugin folder. Check the vault configuration.');
 return folder;
}
function archiveTool(systemRoot){
 if(!systemRoot||!/^([A-Za-z]):[\\/]/.test(systemRoot))
  throw Error('Cannot locate the Windows system folder. Check the Windows installation.');
 return path.win32.join(systemRoot,'System32','tar.exe');
}
function backupFolder(home,local,upgrade,platform=process.platform){
 if(platform==='win32'){
  const root=local&&path.win32.isAbsolute(local)?local:path.win32.join(home,'AppData','Local');
  return path.win32.join(root,'Research Library Workflow',upgrade?'Upgrade Backups':'Backups');
 }
 return upgrade?path.join(home,'Library','Application Support','Research Library Workflow','Upgrade Backups'):
  path.join(home,'Documents','Research Library Backups');
}
function reserved(name){
 return /^(?:con|prn|aux|nul|conin\$|conout\$|com[1-9¹²³]|lpt[1-9¹²³]) *(?:\.|$)/i.test(name);
}
function portable(text){
 const stem=text.replace(/[\x00-\x1f\x7f\u200b\u202a-\u202e\u2066-\u2069<>:"/\\|?*]/g,' ').replace(/[. ]+$/,'');
 return reserved(stem)?'_'+stem:stem;
}
function lookup(vault,name){
 return vault.getAbstractFileByPath(name)||vault.getAbstractFileByPathInsensitive?.(name);
}
// Budget new names only. Never truncate an existing link or rename a synced file on load.
function room(vault,folder,tail,platform=process.platform){
 if(platform!=='win32')return Infinity;
 const root=vault?.adapter?.getBasePath?.()||vault?.adapter?.basePath||'';
 const n=240-root.length-folder.length-(typeof tail==='number'?tail:tail.length)-2;
 // Shared renames temporarily use rl-move- plus 16 hex digits.
 const minimum=typeof tail==='string'&&/^\.(pdf|md)$/i.test(tail)?24:16;
 if(n<minimum)throw Error('This folder path is too long. Choose a shorter folder or move the vault closer to the drive root.');
 return n;
}
function fit(stem,limit){
 if(stem.length<=limit)return stem;
 return stem.slice(0,limit).replace(/[\uD800-\uDBFF]$/,'').replace(/[. ]+$/,'');
}
function reveal(vault,file){
 if(vault.getAbstractFileByPath(file.path)!==file)throw Error('The file moved. Reopen it and try again.');
 require('electron').shell.showItemInFolder(path.join(vault.adapter.getBasePath(),file.path));
}
module.exports={pluginDir,windows,fileManager,readingCommand,relative,archiveTool,backupFolder,reserved,portable,lookup,room,fit,reveal};
