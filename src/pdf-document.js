// On success the caller owns the document and must destroy it. On a failed
// load PDF.js can still have a running worker, even for a truncated file.
module.exports=async function openDocument(pdfjsLib,data){
 const task=pdfjsLib.getDocument({data,cMapPacked:true,cMapUrl:'/lib/pdfjs/cmaps/',standardFontDataUrl:'/lib/pdfjs/standard_fonts/',isEvalSupported:false});
 try{return await task.promise;}
 catch(error){
  try{await task.destroy();}catch{/* Keep the original PDF error. */}
  throw error;
 }
};
