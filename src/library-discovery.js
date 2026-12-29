// The host may enumerate the whole vault. Filter paths before touching file
// contents, metadata, editor buffers or hashes. Never change Obsidian's vault.
const {dedicated,forConfig}=require('./library-scope');
const instances=new WeakMap();
const indexAreas=['references','annotations','results','projects','notes','proofs'];
class Discovery {
 constructor(vault,scope,plugin){
  this.plugin=plugin;
  this.vault=vault;
  this.scope=scope;
 }
 files(){return this.vault.getFiles().filter(f=>this.scope.contains(f.path));}
 loaded(){return this.vault.getAllLoadedFiles().filter(f=>this.scope.contains(f.path));}
 markdown(area){
  return (this.vault.getMarkdownFiles?.()||[]).filter(f=>area?this.scope.under(f.path,area):this.scope.contains(f.path));
 }
 indexPath(path){
  const name=this.scope.relative(path);
  return !!name&&/\.md$/i.test(name)&&indexAreas.some(area=>path.startsWith(this.scope.paths[area]+'/'));
 }
 pdf(file){return file?.extension?.toLowerCase()==='pdf'&&this.scope.importablePDF(file.path);}
 // Discovery includes inbox PDFs. Annotation editing has a narrower boundary.
 annotationPDF(name){
  const s=this.scope;
  if(!s.importablePDF(name))return false;
  const paper=s.under(name,'papers')||s.under(name,'drafts');
  if(!s.root&&paper)return true;
  if(s.root&&!paper||s.under(name,'inbox'))return false;
  const refs=this.markdown('references').map(file=>({file,path:file.path,m:this.plugin.fields(file)}));
  if(!s.root)return refs.some(row=>row.m?.source_pdf===name);
  const owner=s.pdfOwner(name,refs);
  return !!owner&&this.validSources(owner.m)&&this.current(owner.file,owner.path);
 }
 annotationPath(name){return this.scope.under(name,'annotations')&&/\.md$/i.test(name);}
 annotationLink(link){return this.annotationPath(link?.note)&&this.annotationPDF(link.pdf);}
 manages(file){return this.annotationPDF(file?.path)&&this.current(file,file.path);}
 requirePDF(file,path=file?.path){
  if(!this.annotationPDF(path)||!this.current(file,path))throw Error('The PDF moved or is outside the library. Open the saved paper again.');
 }
 editors(workspace){
  return (workspace?.getLeavesOfType?.('markdown')||[]).filter(leaf=>this.scope.contains(leaf.view.file?.path));
 }
 current(file,path){
  return file?.path===path&&this.scope.contains(path)&&
   (!this.vault.getAbstractFileByPath||this.vault.getAbstractFileByPath(path)===file);
 }
 touches(path){
  const root=this.scope.root;
  return this.scope.contains(path)||!!root&&(path===root||typeof path==='string'&&root.startsWith(path+'/'));
 }
 watch(callback){
  return (file,old)=>{if(this.touches(file?.path)||this.touches(old))callback(file,old);};
 }
 healthData(data){
  if(!this.scope.root)return data;
  const inside=link=>this.scope.paperPDF(link?.pdf)&&(!link.note||this.annotationPath(link.note));
  const filter=items=>Object.fromEntries(Object.entries(items||{}).filter(([,link])=>inside(link)));
  return {
   annotationLinks:Object.fromEntries(Object.entries(data.annotationLinks||{}).filter(([path,link])=>this.annotationPath(path)&&inside(link))),
   annotationDeletionHistory:(data.annotationDeletionHistory||[]).filter(item=>inside(item.link)),
   pendingAnnotationDeletes:filter(data.pendingAnnotationDeletes),
   highlightUpdateOperations:filter(data.highlightUpdateOperations),
  };
 }
 // Never follow an explicit foreign source into another library.
 validSources(m){
  if(!this.scope.root)return true;
  for(const field of ['source_pdf','reference','source_annotation','excerpt_image']){
   const value=m?.[field];
   if(value!=null&&value!==''&&!this.scope.contains(value))return false;
  }
  for(const field of ['source_link','attachment','attachments']){
   const values=m?.[field];
   for(const value of Array.isArray(values)?values:[values]){
    if(value==null||value==='')continue;
    if(typeof value!=='string'||!this.scope.contains(value.replace(/^!?\[\[/,'').split(/[#|\]]/)[0]))return false;
   }
  }
  return true;
 }
}
module.exports=function discovery(plugin){
 const vault=plugin.app?.vault;
 const config=vault?.configDir||'.obsidian';
 const old=instances.get(plugin);
 if(old&&old.vault===vault&&old.config===config&&old.override===plugin.libraryScope)return old;
 // Folder scopes are installed only after matching the saved settings and Home.
 const scope=plugin.libraryScope??(config==='.obsidian'?dedicated:forConfig(config));
 const value=Object.freeze(Object.assign(new Discovery(vault,scope,plugin),{config,override:plugin.libraryScope}));
 instances.set(plugin,value);
 return value;
};

// Setup starts in an empty vault. Before connecting the restored library,
// reject any foreign or replaced files without reading their contents.
module.exports.onlyRestoredFiles=function(vault,copies){
 const expected=new Set(copies.map(c=>c.file)),actual=vault.getFiles();
 return expected.size===copies.length&&actual.length===copies.length&&actual.every(f=>expected.delete(f));
};
