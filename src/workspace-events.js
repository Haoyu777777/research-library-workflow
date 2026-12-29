// Obsidian pop-outs have their own Document. Subscribe once per window,
// including windows that existed before the plugin was enabled.
const subscriptions=new WeakMap();
function observe(plugin,workspace){
 const main=document,documents=new Set(),listeners=[];
 const attach=doc=>{
  if(!doc||doc===main||documents.has(doc))return;
  documents.add(doc);
  for(const args of listeners)doc.addEventListener(...args);
 };
 const detach=doc=>{
  if(!documents.delete(doc))return;
  for(const args of listeners)doc.removeEventListener(...args);
 };
 plugin.registerEvent(workspace.on('window-open',(container,win)=>attach(win?.document||container?.doc)));
 plugin.registerEvent(workspace.on('window-close',(container,win)=>detach(win?.document||container?.doc)));
 plugin.register(()=>{
  for(const doc of documents)detach(doc);
  subscriptions.delete(plugin);
 });
 workspace.iterateAllLeaves(leaf=>attach(leaf.view?.containerEl?.ownerDocument));
 const add=args=>{
  listeners.push(args);
  for(const doc of documents)doc.addEventListener(...args);
 };
 subscriptions.set(plugin,add);
 return add;
}
module.exports=function onDocument(plugin,...args){
 plugin.registerDomEvent(document,...args);
 const workspace=plugin.app?.workspace;
 if(workspace?.iterateAllLeaves)(subscriptions.get(plugin)||observe(plugin,workspace))(args);
};
