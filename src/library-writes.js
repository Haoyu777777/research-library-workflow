// Local to the plugin. Never patch Obsidian's vault or another plugin's APIs.
const fs=require('fs');
const path=require('path');
const discover=require('./library-discovery');
const created=new WeakMap();
const stop=reason=>{throw Error(reason+' Reopen the library item and try again.');};
const moved='The file moved or was replaced.';
function physical(vault,name,creating,folder=false){
 const base=vault.adapter?.getBasePath?.()||vault.adapter?.basePath;
 if(!base)return; // In-memory vault
 let current=base;
 const parts=name.split('/');
 for(const [i,part] of parts.entries()){
  current=path.join(current,part);
  const stat=fs.lstatSync(current,{throwIfNoEntry:false});
  if(!stat){
   if(creating&&i===parts.length-1)return;
   stop(moved);
  }
  if(stat.isSymbolicLink()||stat.isFile()&&stat.nlink>1)stop('Linked files and folders are protected.');
  if(i<parts.length-1&&!stat.isDirectory())stop(moved);
  if(i===parts.length-1){
   if(creating)stop('The destination already exists.');
   if(folder?!stat.isDirectory():!stat.isFile())stop('Only individual files can be changed.');
  }
 }
}
function writes(plugin){
 const lib=discover(plugin),{vault,scope}=lib,manager=plugin.app.fileManager;
 function check(name,creating=false){
  if(discover(plugin)!==lib)stop('The active library changed.');
  if(!scope.contains(name))stop('This path is outside the writable library.');
  if(creating&&(vault.getAbstractFileByPath(name)||vault.getAbstractFileByPathInsensitive?.(name)))
   stop('The destination already exists.');
  physical(vault,name,creating);
 }
 function live(file,name){
  if(!file||file.children||file.path!==name||vault.getAbstractFileByPath(name)!==file)stop(moved);
  check(name);
 }
 function owned(file,m){
  if(!scope.ownsNote(file.path,m)||!lib.validSources(m))stop('This note does not belong to the library.');
 }
 function metadata(raw){
  return require('obsidian').parseYaml(raw.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1]||'')||{};
 }
 async function create(method,name,data){
  check(name,true);
  if(scope.root){
   const folder=method==='createFolder';
   const allowed=Object.values(scope.paths).some(dir=>!dir.endsWith('.md')&&
    (name.startsWith(dir+'/')||folder&&(name===dir||dir.startsWith(name+'/'))));
   if(!allowed)stop('Choose a managed library folder.');
   if(!folder){
    if(method!=='create'||!name.endsWith('.md'))stop('Binary and export writes require a dedicated vault.');
    owned({path:name},metadata(data));
   }
  }
  const file=method==='createFolder'?await vault.createFolder(name):await vault[method](name,data);
  if(file&&typeof file==='object')created.set(file,{vault,name,method});
  return file;
 }
 function editorTarget(file,raw,name=file.path){
  live(file,name);
  if(!name.endsWith('.md'))stop('Choose a Markdown note.');
  if(scope.root)owned(file,metadata(raw));
 }
 function process(file,change){
  const name=file.path;live(file,name);
  return vault.process(file,raw=>{
   live(file,name);
   if(scope.root)owned(file,metadata(raw));
   const next=change(raw);
   if(scope.root)owned(file,metadata(next));
   return next;
  });
 }
 function processFrontMatter(file,change){
  const name=file.path;live(file,name);
  return manager.processFrontMatter(file,m=>{
   live(file,name);
   if(scope.root)owned(file,m);
   const result=change(m);
   if(scope.root)owned(file,m);
   return result;
  });
 }
 async function renameFile(file,to){
  const name=file.path;live(file,name);
  if(scope.root){
   if(!name.endsWith('.md'))stop('Only managed notes can move within a folder library.');
   const m=metadata(await vault.read(file));
   live(file,name);owned(file,m);owned({path:to},m);
   check(to,true);
   // FileManager can rewrite backlinks in unrelated notes.
   return vault.rename(file,to);
  }
  check(to,true);
  return manager.renameFile(file,to);
 }
 async function trash(file,expected,link){
  const name=file.path;live(file,name);
  if(!scope.under(name,'annotations')||!name.endsWith('.md'))stop('Only annotation notes can be trashed here.');
  const raw=await vault.read(file);
  live(file,name);
  if(raw!==expected)stop('The annotation changed and was kept.');
  const m=metadata(raw);
  if(link&&(link.note!==name||link.pdf!==m.source_pdf||link.version!==m.source_sha256||
    (link.nm?link.nm!==(m.pdf_annotation_nm||m.annotation_external_id):String(m.annotation_id)!==link.id)))
   stop('The linked highlight changed.');
  if(!['research-annotation','imported-annotation'].includes(m.type)||!lib.validSources(m))stop('This is not a library annotation.');
  return vault.trash(file,false);
 }
 async function rollback(file,expected){
  const receipt=created.get(file);
  if(!receipt||receipt.vault!==vault||receipt.method==='createFolder'||(receipt.method==='create'&&typeof expected!=='string'))stop('Cannot verify the newly created file.');
  const name=receipt.name;
  live(file,name);
  if(expected!==undefined){
   if(await vault.read(file)!==expected)stop('The new file changed and was kept.');
   live(file,name);
  }
  created.delete(file);
  return vault.delete(file);
 }
 async function removeStaging(folder){
  const receipt=created.get(folder);
  if(scope.root||!receipt||receipt.method!=='createFolder'||receipt.vault!==vault||
     receipt.name!==folder.path||!/^_Naming staging(?:\/[\da-f-]{36})?$/.test(folder.path)||
     vault.getAbstractFileByPath(folder.path)!==folder||folder.children?.length!==0)return;
  physical(vault,folder.path,false,true);
  await vault.adapter.rmdir(folder.path,false);
  created.delete(folder);
 }
 function modifyBinary(file,bytes){
  live(file,file.path);
  if(scope.root)stop('Binary edits require a dedicated vault.');
  return vault.modifyBinary(file,bytes);
 }
 function replace(file,expected,text){
  return process(file,raw=>{
   if(raw!==expected)stop('The file changed and was kept.');
   return text;
  });
 }
 return {editorTarget,create:(n,data)=>create('create',n,data),createBinary:(n,data)=>create('createBinary',n,data),
  createFolder:n=>create('createFolder',n),process,processFrontMatter,modifyBinary,replace,renameFile,trash,rollback,removeStaging};
}
module.exports=writes;
