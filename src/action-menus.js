const {Menu,setIcon}=require('obsidian');
const observeDocuments=require('./workspace-events').observeDocuments;

module.exports=class ActionMenus {
 constructor(plugin){
  this.plugin=plugin;this.active=null;this.suppressed=new Map();this.documents=new Map();this.disposed=!!plugin.disposed;
  if(this.disposed){this.unobserve=()=>{};return;}
  this.unobserve=observeDocuments(plugin,doc=>this.watch(doc),doc=>this.unwatch(doc));
  plugin.register(()=>{
   this.disposed=true;this.close();
   for(const doc of [...this.documents.keys()])this.unwatch(doc);
   this.suppressed.clear();this.unobserve();
  });
 }
 watch(doc){
  if(this.disposed||!doc||this.documents.has(doc))return;
  const live=()=>!this.disposed&&this.documents.get(doc)===remove;
  const down=event=>{
   if(!live())return;
   // Obsidian hides menus after pointerdown; suppress the matching trigger click.
   this.suppressed.delete(doc);
   if(event.button!==0)return;
   const current=this.active;
   if(current?.doc===doc&&current.button.contains(event.target)){
    this.suppressed.set(doc,current.button);this.close();
   }
  };
  const cancel=()=>{if(live())this.suppressed.delete(doc);};
  const up=event=>{
   if(!live())return;
   const button=this.suppressed.get(doc);
   if(button&&!button.contains(event.target))this.suppressed.delete(doc);
  };
  const key=event=>{
   if(!live())return;
   this.suppressed.delete(doc);
   const current=this.active;
   if(current?.doc!==doc||event.key!=='Escape')return;
   event.preventDefault?.();event.stopImmediatePropagation?.();this.close();current.button.focus?.();
  };
  doc.addEventListener('pointerdown',down,true);
  doc.addEventListener('pointercancel',cancel,true);
  doc.addEventListener('pointerup',up,true);
  doc.addEventListener('keydown',key,true);
  const remove=()=>{
   doc.removeEventListener('pointerdown',down,true);
   doc.removeEventListener('pointercancel',cancel,true);
   doc.removeEventListener('pointerup',up,true);
   doc.removeEventListener('keydown',key,true);
  };
  this.documents.set(doc,remove);
 }
 unwatch(doc){
  const remove=this.documents.get(doc);
  if(!remove)return;
  this.documents.delete(doc);
  if(this.active?.doc===doc)this.close();
  this.suppressed.delete(doc);
  remove();
 }
 close(){
  const current=this.active;
  if(!current)return;
  this.active=null;current.button.setAttribute('aria-expanded','false');
  current.observer?.disconnect();current.observer=null;current.menu.hide();
 }
 addItems(menu,items,current){
  for(const item of items){
   if(item.separator){menu.addSeparator();continue;}
   if(item.items&&!item.items.length)continue;
   menu.addItem(entry=>{
    entry.setTitle(item.title);if(item.icon)entry.setIcon(item.icon);
    if(item.items){
     const submenu=entry.setSubmenu();submenu.setUseNativeMenu(false);submenu.dom?.addClass('research-action-menu');
     this.addItems(submenu,item.items,current);return;
    }
    if(item.warning)entry.dom?.addClass('research-destructive-action');
    entry.onClick(()=>{
     if(this.disposed||this.documents.get(current.doc)!==current.registration)return;
     if(this.active===current)this.close();
     this.plugin.run(item.action);
    });
   });
  }
 }
 create(el,items,label){
  const button=el.createEl('button',{cls:'research-button research-more-button',attr:{type:'button','aria-label':label,'aria-haspopup':'menu','aria-expanded':'false',title:label}});
  button.createSpan({text:'More'});setIcon(button.createSpan({cls:'research-button-icon'}),'chevron-down');
  button.addEventListener('click',()=>{
   // A tab can move between windows. Only the workspace lifecycle owns listeners.
   const doc=button.ownerDocument;
   if(this.disposed||!this.documents.has(doc))return;
   if(this.suppressed.get(doc)===button){this.suppressed.delete(doc);return;}
   if(this.active?.button===button){this.close();return;}
   this.close();
   const menu=new Menu();menu.setUseNativeMenu(false);menu.dom?.addClass('research-action-menu');
   const current={button,menu,doc,registration:this.documents.get(doc)};this.active=current;
   menu.onHide(()=>{
    button.setAttribute('aria-expanded','false');current.observer?.disconnect();current.observer=null;
    if(this.active===current)this.active=null;
   });
   this.addItems(menu,items,current);
   const rect=button.getBoundingClientRect();button.setAttribute('aria-expanded','true');menu.showAtPosition({x:rect.left,y:rect.bottom+4},doc);
   const Observer=doc.defaultView?.MutationObserver;
   if(Observer&&doc.body&&this.active===current){current.observer=new Observer(()=>{if(this.active===current&&(!button.isConnected||button.ownerDocument!==doc))this.close();});current.observer.observe(doc.body,{childList:true,subtree:true});}
  });
  return button;
 }
};
