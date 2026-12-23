// Planning only. This module never installs a scope or calls a vault writer.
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
  scope=inFolder(root,vault.configDir||'.obsidian');
  if(/[\u202a-\u202e\u2066-\u2069]/.test(root)||root.split('/').some(name=>Buffer.byteLength(name)>255))
   return {error:invalid};
 }catch{return {error:invalid};}
 const plan=layout(scope,guides);
 const base=vault.adapter?.getBasePath?.()||vault.adapter?.basePath;
 if(!base||!path.isAbsolute(base))return {error:'Use a local desktop vault to check folders.'};
 if(platform==='win32'&&plan.notes.some(n=>base.length+1+n.length>240))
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
module.exports={layout,preview,guideFiles};
