// The host may enumerate the whole vault. Filter paths before touching file
// contents, metadata, editor buffers or hashes. Never change Obsidian's vault.
const {dedicated,forConfig}=require('./library-scope');
const instances=new WeakMap();
const indexAreas=['references','annotations','results','projects','notes','proofs'];
class Discovery {
 constructor(vault,scope){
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
  const inside=link=>this.scope.importablePDF(link?.pdf)&&(!link.note||this.scope.contains(link.note));
  const filter=items=>Object.fromEntries(Object.entries(items||{}).filter(([,link])=>inside(link)));
  return {
   annotationLinks:Object.fromEntries(Object.entries(data.annotationLinks||{}).filter(([path,link])=>this.scope.contains(path)&&inside(link))),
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
 // Production setup still uses the dedicated layout. Folder scopes are injected
 // by isolated tests, never inferred from settings or a folder name.
 const scope=plugin.libraryScope??(config==='.obsidian'?dedicated:forConfig(config));
 const value=Object.freeze(Object.assign(new Discovery(vault,scope),{config,override:plugin.libraryScope}));
 instances.set(plugin,value);
 return value;
};
