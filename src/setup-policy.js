const MARKER='research-library-workflow';
// A class method may be inherited. Check that the instance can be wrapped
// without writing to PDF++ during setup or disturbing another plugin's hook.
function canWrap(io,key){
 for(let obj=io;obj;obj=Object.getPrototypeOf(obj)){
  const descriptor=Object.getOwnPropertyDescriptor(obj,key);
  if(!descriptor)continue;
  if(!Object.hasOwn(descriptor,'value'))return false;
  return descriptor.writable&&(obj===io||Object.isExtensible(io));
 }
 return Object.isExtensible(io);
}
// Check the operations used by the annotation writer before creating any files.
function pdfCompatible(plus,expected){
 try{
  const highlight=plus?.lib?.highlight,io=highlight?.writeFile?.getPdfIo();
  const methods=['read','process','addAnnotation','getContentsFromAnnotation',
   'setContentsToAnnotation','setAuthorToAnnotation','deleteAnnotation','findAnnotationRef'];
  return !!plus?.settings&&typeof plus.saveSettings==='function'&&typeof plus.lib.isEditable==='function'&&
   io===(expected||highlight.writeFile.getPdfIo())&&
   methods.every(key=>typeof io?.[key]==='function')&&
   canWrap(io,'process')&&canWrap(io,'deleteAnnotation')&&
   typeof highlight?.geometry?.rectsToQuadPoints==='function'&&
   typeof highlight?.geometry?.mergeRectangles==='function'&&
   typeof plus.lib.copyLink?.getPageAndTextRangeFromSelection==='function';
 }catch{return false;}
}
function availability({platform,files,ready,pdfAvailable,pdfCompatible}){
 if(!['darwin','win32'].includes(platform))return {ok:false,reason:'Use Obsidian Desktop on macOS or the Windows preview.'};
 if(!pdfAvailable)return {ok:false,reason:'Install and enable PDF++ from Obsidian Community plugins, then retry setup. This plugin does not install other plugins.'};
 if(!pdfCompatible)return {ok:false,reason:'This PDF++ version does not expose the required annotation interface. Keep your files unchanged and report the version shown below.'};
 if(!ready&&files.length)return {ok:false,reason:'This vault contains '+files.length+(files.length===1?' file.':' files.')+' Keep your files here. For a working library, create a separate empty vault using '+(platform==='win32'?'File Explorer':'Finder')+' and open it in Obsidian.',blockedFiles:files.length===1&&files[0]==='Welcome.md'?['Welcome.md']:[],blockedFileCount:files.length};
 return {ok:true};
}
module.exports={MARKER,availability,pdfCompatible};
