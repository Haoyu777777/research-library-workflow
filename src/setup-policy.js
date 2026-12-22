const MARKER='research-library-workflow';
// Check the operations used by the annotation writer before creating any files.
function pdfCompatible(plus){
 try{
  const highlight=plus?.lib?.highlight,io=highlight?.writeFile?.getPdfIo();
  const methods=['read','process','addAnnotation','getContentsFromAnnotation',
   'setContentsToAnnotation','setAuthorToAnnotation'];
  return !!plus?.settings&&typeof plus.saveSettings==='function'&&
   methods.every(key=>typeof io?.[key]==='function')&&
   typeof highlight?.geometry?.rectsToQuadPoints==='function'&&
   typeof highlight?.geometry?.mergeRectangles==='function'&&
   typeof plus.lib.copyLink?.getPageAndTextRangeFromSelection==='function';
 }catch{return false;}
}
function availability({platform,files,ready,pdfAvailable,pdfCompatible}){
 if(!['darwin','win32'].includes(platform))return {ok:false,reason:'This desktop alpha supports macOS and Windows only.'};
 if(!pdfAvailable)return {ok:false,reason:'Install and enable PDF++ from Obsidian Community plugins, then retry setup. This plugin does not install other plugins.'};
 if(!pdfCompatible)return {ok:false,reason:'This PDF++ version does not expose the required annotation interface. Keep your files unchanged and report the version shown below.'};
 if(!ready&&files.length)return {ok:false,reason:'This vault contains '+files.length+(files.length===1?' file.':' files.')+' Setup needs a new empty vault. Create a separate empty vault, or move all existing files outside this vault using '+(platform==='win32'?'File Explorer':'Finder')+', then choose Check again. Files include:',blockedFiles:[...files].sort().slice(0,5),blockedFileCount:files.length};
 return {ok:true};
}
module.exports={MARKER,availability,pdfCompatible};
