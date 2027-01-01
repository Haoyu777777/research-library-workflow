const subscriptions=new WeakMap();

function observe(plugin,workspace){
 const main=document,documents=new Set(),listeners=[],subscribers=new Set();
 let disposed=false;
 const notify=(method,doc)=>{for(const subscriber of [...subscribers])subscriber[method]?.(doc);};
 const attach=doc=>{
  if(disposed||!doc||doc===main||documents.has(doc))return;
  documents.add(doc);
  for(const args of listeners)doc.addEventListener(...args);
  notify('open',doc);
 };
 const detach=doc=>{
  if(!documents.delete(doc))return;
  for(const args of listeners)doc.removeEventListener(...args);
  notify('close',doc);
 };
 const onWindowOpen=(container,win)=>attach(win?.document||container?.doc||container?.ownerDocument);
 const onWindowClose=(container,win)=>detach(win?.document||container?.doc||container?.ownerDocument);
 if(workspace?.on){
  plugin.registerEvent(workspace.on('window-open',onWindowOpen));
  plugin.registerEvent(workspace.on('window-close',onWindowClose));
 }
 workspace?.iterateAllLeaves?.(leaf=>attach(leaf.view?.containerEl?.ownerDocument));
 const tracker={
  add(args){if(disposed)return;listeners.push(args);for(const doc of documents)doc.addEventListener(...args);},
  subscribe(open,close){
   if(disposed)return ()=>{};
   const subscriber={open,close};subscribers.add(subscriber);
   open?.(main);
   for(const doc of documents)open?.(doc);
   let active=true;
   const unsubscribe=()=>{
    if(!active)return;
    active=false;
    for(const doc of documents)close?.(doc);
    close?.(main);
    subscribers.delete(subscriber);
   };
   plugin.register(unsubscribe);
   return unsubscribe;
  },
  documents
 };
 subscriptions.set(plugin,tracker);
 plugin.register(()=>{
  if(disposed)return;
  disposed=true;
  for(const doc of [...documents])detach(doc);
  notify('close',main);
  subscribers.clear();
  subscriptions.delete(plugin);
 });
 return tracker;
}

function observeDocuments(plugin,open,close){
 if(plugin.disposed)return ()=>{};
 const workspace=plugin.app?.workspace;
 return (subscriptions.get(plugin)||observe(plugin,workspace)).subscribe(open,close);
}

module.exports=function onDocument(plugin,...args){
 if(plugin.disposed)return;
 plugin.registerDomEvent(document,...args);
 const workspace=plugin.app?.workspace;
 if(workspace?.iterateAllLeaves)(subscriptions.get(plugin)||observe(plugin,workspace)).add(args);
};
module.exports.observeDocuments=observeDocuments;
