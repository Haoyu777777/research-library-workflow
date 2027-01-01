const observeDocuments=require('./workspace-events').observeDocuments;
const CLASS='research-library-ui';

module.exports=function installUiStyle(plugin){
 const documents=new Map();
 const open=doc=>{
  if(documents.has(doc))return;
  const state={observer:null,body:null,hadClass:false,closed:false};
  documents.set(doc,state);
  const apply=()=>{
   if(state.closed||plugin.disposed||state.body)return;
   const body=doc.body;
   if(!body){
    if(!state.observer){
     const Observer=doc.defaultView?.MutationObserver;
     if(Observer){state.observer=new Observer(apply);state.observer.observe(doc.documentElement||doc,{childList:true,subtree:true});}
    }
    return;
   }
   state.observer?.disconnect();state.observer=null;
   state.body=body;state.hadClass=body.classList.contains(CLASS);
   body.classList.add(CLASS);
  };
  apply();
 };
 const close=doc=>{
  const state=documents.get(doc);
  if(!state)return;
  state.closed=true;state.observer?.disconnect();state.observer=null;
  if(state.body&&!state.hadClass)state.body.classList.remove(CLASS);
  documents.delete(doc);
 };
 return observeDocuments(plugin,open,close);
};
