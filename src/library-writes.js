const yamlHeader=require('./front-matter');
// Local to the plugin. Never patch Obsidian's vault or another plugin's APIs.
const fs=require('fs');
const path=require('path');
const discover=require('./library-discovery');
const created=new WeakMap(),moves=new WeakMap();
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
  return require('obsidian').parseYaml(raw.match(yamlHeader)?.[1]||'')||{};
 }
 function generatedText(name){return ['source','bib'].includes(scope.exportKind(name));}
 async function ensureFolder(folder,createdFolders){
  const relative=scope.relative(folder);
  if(!relative)stop('Choose a folder inside the library.');
  let current=scope.root;
  for(const bit of relative.split('/')){
   current=current?current+'/'+bit:bit;
   const entry=vault.getAbstractFileByPath(current);
   if(!entry){
    const folder=await create('createFolder',current);
    createdFolders?.push(folder);
   }
   else if(scope.root){
    if(!Array.isArray(entry.children))stop('A file occupies this folder.');
    physical(vault,current,false,true);
   }
  }
 }
 async function setupRoot(){
  if(!scope.root||vault.getAbstractFileByPath(scope.root)||vault.getAbstractFileByPathInsensitive?.(scope.root))
   stop('Choose a new library folder.');
  physical(vault,scope.root,true);
  const folder=await vault.createFolder(scope.root);
  if(!folder||folder.path!==scope.root||vault.getAbstractFileByPath(scope.root)!==folder||folder.children?.length!==0)
   stop('The new folder changed during setup.');
  physical(vault,scope.root,false,true);
  created.set(folder,{vault,name:scope.root,method:'createFolder'});
  return folder;
 }
 async function create(method,name,data,kind){
  check(name,true);
  if(scope.root){
   const folder=method==='createFolder';
   const restored=kind==='restore'&&method==='createBinary'&&require('./folder-backup').included(scope,name);
   const seed=kind==='setup'&&method==='create'&&
    (name===scope.paths.home||name===scope.paths.review||Object.hasOwn(require('./guide-assets'),scope.relative(name)));
   const allowed=seed||restored||Object.values(scope.paths).some(dir=>!dir.endsWith('.md')&&
    (name.startsWith(dir+'/')||folder&&(name===dir||dir.startsWith(name+'/'))));
   if(!allowed)stop('Choose a managed library folder.');
   if(!folder){
    if(method==='createBinary'){
     const allowedBinary=restored||kind==='paper'&&scope.paperPDF(name)||
      ['pdf','image'].includes(scope.exportKind(name))||
      /^Assets\/Excerpts\/(?:[a-f0-9]{20}|[a-f0-9]{32})\.png$/.test(scope.relative(name));
     if(!allowedBinary)stop('Unclassified binary writes require a dedicated vault.');
    }else if(!seed&&!generatedText(name)&&name!==scope.paths.templates+'/Paper note.md'){
     owned({path:name},metadata(data));
    }
   }
  }
  const file=method==='createFolder'?await vault.createFolder(name):await vault[method](name,data);
  if(file&&typeof file==='object')created.set(file,{vault,name,method});
  return file;
 }
 function editorTarget(file,raw,name=file.path){
  live(file,name);
  if(!/[.]md$/i.test(name))stop('Choose a Markdown note.');
  if(scope.root)owned(file,metadata(raw));
 }
 function process(file,change){
  const name=file.path;live(file,name);
  return vault.process(file,raw=>{
   live(file,name);
   if(scope.root&&!generatedText(name))owned(file,metadata(raw));
   const next=change(raw);
   if(scope.root&&!generatedText(name))owned(file,metadata(next));
   return next;
  });
 }
 function processFrontMatter(file,change){
  const name=file.path;live(file,name);
  const apply=m=>{
   live(file,name);
   if(scope.root)owned(file,m);
   const result=change(m);
   if(scope.root)owned(file,m);
   return result;
  };
  const native=()=>manager.processFrontMatter(file,apply);
  if(!vault.cachedRead||!vault.process)return native();
  return vault.cachedRead(file).then(cached=>{
   live(file,name);
   // Obsidian 1.12.7 drops the BOM from cachedRead but exposes the original
   // in Vault.process. The native edit can add a second header or mix EOLs.
   const opening=cached.match(/^---[ \t]*(\r?\n)/);
   const special=cached.startsWith('\uFEFF')||opening&&
    (opening[1]==='\r\n'||file.stat?.size!==Buffer.byteLength(cached));
   if(!special)return native();
   return vault.process(file,raw=>{
    live(file,name);
    const front=raw.match(yamlHeader);
    if(!front)stop('Cannot safely replace the note properties.');
    const {parseYaml,stringifyYaml}=require('obsidian');
    const m=parseYaml(front[1]);
    if(!m||typeof m!=='object'||Array.isArray(m))stop('Cannot safely edit these properties.');
    apply(m);
    const yaml=stringifyYaml(m);
    return writes.rewriteHeader(raw,'---\n'+yaml.replace(/\r?\n$/,'')+'\n---');
   });
  });
 }
 function checkMove(from,to){
  check(to,true);
  plugin.pdfAnnotations?.deletions?.checkRename?.(from,to,{preflight:true});
 }
 // A registered paper can move only within its privacy class. Keep an
 // object-bound receipt so rollback works while its reference is in transit.
 async function movePaper(file,to,restore=false){
  const name=file.path;
  live(file,name);checkMove(name,to);
  if(!scope.root||!scope.paperPDF(name)||!scope.paperPDF(to)||scope.isPrivatePath(name)!==scope.isPrivatePath(to))
   stop('Choose a folder in the same paper or draft area.');
  if(restore){
   const receipt=moves.get(file);
   if(!receipt?.registered||receipt.vault!==vault||receipt.from!==to||receipt.to!==name)stop('Cannot verify this paper move.');
  }else lib.requirePDF(file,name);
  await vault.rename(file,to);
  if(restore)moves.delete(file);else moves.set(file,{vault,from:name,to,registered:true});
 }
 // Bind the entire route while the original reference still owns this PDF.
 // Neither stage nor rollback can authorize an arbitrary third destination.
 function paperRoute(file,paths){
  const route=[...paths],origin=route[0];
  live(file,origin);lib.requirePDF(file,origin);
  if(!scope.root||route.length<2||route.length>3||route.some(name=>
     !scope.paperPDF(name)||scope.isPrivatePath(name)!==scope.isPrivatePath(origin)))
   stop('Choose a folder in the same paper or draft area.');
  return async(from,to)=>{
   if(!route.some((name,i)=>i>0&&((name===from&&route[i-1]===to)||(name===to&&route[i-1]===from))))
    stop('Unexpected paper move.');
   live(file,from);checkMove(from,to);
   await vault.rename(file,to);
  };
 }
 async function renameFile(file,to){
  const name=file.path;live(file,name);
  if(scope.root){
   if(!/[.]md$/i.test(name))stop('Only managed notes can move within a folder library.');
   const m=metadata(await vault.read(file));
   live(file,name);owned(file,m);owned({path:to},m);
   checkMove(name,to);
   // FileManager can rewrite backlinks in unrelated notes.
   return vault.rename(file,to);
  }
  checkMove(name,to);
  return manager.renameFile(file,to);
 }
 async function trash(file,expected,link){
  const name=file.path;live(file,name);
  if(!scope.under(name,'annotations')||!/[.]md$/i.test(name))stop('Only annotation notes can be trashed here.');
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
 async function removeCreatedFolders(folders){
  for(const folder of [...folders].reverse()){
   const receipt=created.get(folder);
   if(!receipt||receipt.method!=='createFolder'||receipt.vault!==vault||discover(plugin)!==lib)continue;
   const {name}=receipt;
   if(!(scope.contains(name)||name===scope.root&&scope.active())||folder.path!==name||
      vault.getAbstractFileByPath(name)!==folder||folder.children?.length!==0)continue;
   try{
    physical(vault,name,false,true);
    // Non-recursive only. A sync client may have added an unindexed file.
    await vault.adapter.rmdir(name,false);
    created.delete(folder);
   }catch{/* Keep any directory that cannot be proven empty. */}
  }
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
 async function moveIncoming(file,to,restore=false){
  if(!scope.root)return renameFile(file,to);
  const name=file.path;
  live(file,name);checkMove(name,to);
  const receipt=moves.get(file);
  if(restore){
   if(receipt?.vault!==vault||receipt.from!==to||receipt.to!==name)stop('Cannot verify this import.');
  }else if(!scope.importablePDF(name)||!scope.paperPDF(to)||
   (scope.isPrivatePath(name)&&!scope.isPrivatePath(to)))stop('Choose a matching PDF folder in the library.');
  if(lib.markdown('references').some(f=>[name,to].includes(plugin.fields(f)?.source_pdf)))stop('This PDF already has a paper note.');
  await vault.rename(file,to);
  if(restore)moves.delete(file);else moves.set(file,{vault,from:name,to});
 }
 function modifyBinary(file,bytes){
  live(file,file.path);
  if(scope.root&&scope.exportKind(file.path)!=='pdf')lib.requirePDF(file);
  return vault.modifyBinary(file,bytes);
 }
 function replace(file,expected,text){
  return process(file,raw=>{
   if(raw!==expected)stop('The file changed and was kept.');
   return text;
  });
 }
 return {paperRoute,movePaper,setupRoot,seed:(name,text)=>create('create',name,text,'setup'),checkFile:live,editorTarget,ensureFolder,moveIncoming,createPaper:(n,data)=>create('createBinary',n,data,'paper'),create:(n,data)=>create('create',n,data),createBinary:(n,data)=>create('createBinary',n,data),
  restoreFile:(name,bytes,hash)=>{
   const backup=require('./folder-backup');
   if(!scope.root||!backup.included(scope,name)||backup.digest(Buffer.from(bytes))!==hash)stop('The backup file changed.');
   return create('createBinary',name,bytes,'restore');
  },
  createFolder:n=>create('createFolder',n),process,processFrontMatter,modifyBinary,replace,renameFile,trash,rollback,removeStaging,removeCreatedFolders};
}
module.exports=writes;

// Existing notes own their BOM, newline style and spacing after the YAML.
writes.rewriteHeader=function(raw,header,edit=body=>body){
 const front=raw.match(yamlHeader);
 if(!front)throw Error('Cannot safely replace the note properties.');
 const bom=raw.startsWith('\uFEFF')?'\uFEFF':'';
 const eol=front[0].match(/\r?\n/)[0];
 const body=edit(raw.slice(front[0].length),eol);
 return bom+header.trimEnd().replace(/\r?\n/g,eol)+(body||front[0].endsWith('\n')?eol:'')+body;
};
