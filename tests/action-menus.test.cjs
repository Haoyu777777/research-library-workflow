const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),vm=require('vm');
function fixture(){const menus=[],cleanup=[],listeners=new Map();class Element{constructor(doc,parent){this.ownerDocument=doc;this.parent=parent;this.handlers=new Map();this.attrs={};this.isConnected=true;}contains(target){for(let p=target;p;p=p.parent)if(p===this)return true;return false;}createEl(tag,options){const e=new Element(this.ownerDocument,this);Object.assign(e.attrs,options?.attr);return e;}createSpan(){return this.createEl('span');}addEventListener(type,fn){this.handlers.set(type,fn);}setAttribute(k,v){this.attrs[k]=v;}getBoundingClientRect(){return {left:5,bottom:20};}}
 const doc={addEventListener(type,fn){listeners.set(type,fn);},removeEventListener(type,fn){if(listeners.get(type)===fn)listeners.delete(type);},defaultView:{}};class Menu{constructor(){menus.push(this);this.items=[];this.dom={addClass(){}};}setUseNativeMenu(){}onHide(fn){this.hideCallback=fn;}addSeparator(){}addItem(fn){const item={setTitle(){},setIcon(){},dom:{addClass(){}},onClick(fn){this.action=fn;}};fn(item);this.items.push(item);}showAtPosition(){this.shown=true;}hide(){if(!this.shown)return;this.shown=false;this.hideCallback?.();}}
 const module={exports:{}};vm.runInNewContext(fs.readFileSync(require.resolve('../src/action-menus'),'utf8'),{module,require:id=>id==='obsidian'?{Menu,setIcon(){}}:{observeDocuments:(_plugin,open,close)=>{open(doc);return ()=>close(doc);}}});const controller=new module.exports({register:fn=>cleanup.push(fn),run:fn=>fn()}),el=new Element(doc),a=controller.create(el,[{title:'Read',action:()=>{a.actions=(a.actions||0)+1;}}],'More actions'),arrow=a.createSpan(),b=controller.create(el,[],'Other actions');function nativeHide(){for(const m of menus)if(m.shown)m.hide();}function pointer(button,target=button){listeners.get('pointerdown')?.({button:0,target});nativeHide();listeners.get('pointerup')?.({target});button.handlers.get('click')();}return {controller,menus,listeners,a,b,arrow,cleanup,pointer,nativeHide};}
function workspaceFixture(t){
 const menus=[],cleanup=[],events={},leaves=[],documents=[];
 class Element{constructor(doc,parent){this.ownerDocument=doc;this.parent=parent;this.handlers=new Map();this.attrs={};this.isConnected=true;}contains(target){for(let p=target;p;p=p.parent)if(p===this)return true;return false;}createEl(tag,options){const e=new Element(this.ownerDocument,this);Object.assign(e.attrs,options?.attr);return e;}createSpan(){return this.createEl('span');}addEventListener(type,fn){this.handlers.set(type,fn);}setAttribute(k,v){this.attrs[k]=v;}focus(){this.focused=true;}getBoundingClientRect(){return {left:5,bottom:20};}}
 function makeDocument(){
  const activeObservers=new Set(),records=[],listeners=new Map(),body={};
  const doc={body,listeners,records,activeObservers,addEventListener(type,fn,capture){records.push({op:'add',type,fn,capture});if(!listeners.has(type))listeners.set(type,new Set());listeners.get(type).add(fn);},
   removeEventListener(type,fn,capture){records.push({op:'remove',type,fn,capture});listeners.get(type)?.delete(fn);if(!listeners.get(type)?.size)listeners.delete(type);}};
  doc.defaultView={MutationObserver:class{constructor(callback){this.callback=callback;this.connected=false;}observe(){this.connected=true;activeObservers.add(this);}disconnect(){this.connected=false;activeObservers.delete(this);}notify(){this.callback();}}};
  documents.push(doc);return doc;
 }
 class Menu{constructor(){menus.push(this);this.items=[];this.dom={addClass(){}};}setUseNativeMenu(){}onHide(fn){this.hideCallback=fn;}addSeparator(){}addItem(fn){const item={setTitle(){},setIcon(){},dom:{addClass(){}},onClick(fn){this.action=fn;}};fn(item);this.items.push(item);}showAtPosition(){this.shown=true;}hide(){if(!this.shown)return;this.shown=false;this.hideCallback?.();}}
 const module={exports:{}};vm.runInNewContext(fs.readFileSync(require.resolve('../src/action-menus'),'utf8'),{module,require:id=>id==='obsidian'?{Menu,setIcon(){}}:require('../src/workspace-events')});
 const workspace={iterateAllLeaves:fn=>leaves.forEach(fn),on:(name,fn)=>{events[name]=fn;return {off(){if(events[name]===fn)delete events[name];}};}};
 const mainDocument=makeDocument(),preexistingDocument=makeDocument(),previousDocument=global.document;global.document=mainDocument;
 t.after(()=>{if(previousDocument===undefined)delete global.document;else global.document=previousDocument;});
 leaves.push({view:{containerEl:{ownerDocument:preexistingDocument}}},{view:{containerEl:{ownerDocument:preexistingDocument}}});
 const plugin={app:{workspace},register:fn=>cleanup.push(fn),registerEvent:event=>cleanup.push(()=>event?.off?.()),run:fn=>fn()};
 const controller=new module.exports(plugin);
 const button=(doc,items=[])=>controller.create(new Element(doc),items,'More actions');
 const close=(doc)=>events['window-close']?.({}, {document:doc});
 const open=(doc)=>events['window-open']?.({}, {document:doc});
 const nativeHide=()=>{for(const menu of menus)if(menu.shown)menu.hide();};
 const pointer=(doc,button,target=button)=>{const listeners=doc.listeners;listeners.get('pointerdown')?.forEach(fn=>fn({button:0,target}));nativeHide();listeners.get('pointerup')?.forEach(fn=>fn({target}));button.handlers.get('click')();};
 return {controller,menus,cleanup,events,leaves,documents,mainDocument,preexistingDocument,makeDocument,button,close,open,nativeHide,pointer,plugin};
}
test('Second pointer click closes instead of reopening after outside dismissal',()=>{const f=fixture();f.pointer(f.a);assert(f.controller.active);f.pointer(f.a);assert.equal(f.controller.active,null);assert.equal(f.menus.length,1);assert.equal(f.a.attrs['aria-expanded'],'false');f.pointer(f.a);assert.equal(f.menus.length,2);assert(f.controller.active);});
test('Chevron descendant follows the same toggle',()=>{const f=fixture();f.pointer(f.a,f.arrow);assert(f.controller.active);f.pointer(f.a,f.arrow);assert.equal(f.controller.active,null);assert.equal(f.menus.length,1);});
test('Outside and Escape dismissal allow immediate reopening',()=>{for(const kind of ['outside','Escape']){const f=fixture();f.pointer(f.a);if(kind==='outside')f.listeners.get('pointerdown')({button:0,target:{}});else f.listeners.get('keydown')({key:'Escape'});f.nativeHide();assert.equal(f.controller.active,null);f.pointer(f.a);assert(f.controller.active);}});
test('Click activation toggles and another trigger replaces the menu',()=>{const f=fixture();f.a.handlers.get('click')();assert(f.controller.active);f.listeners.get('keydown')({key:'Enter'});f.a.handlers.get('click')();assert.equal(f.controller.active,null);f.pointer(f.a);f.pointer(f.b);assert.equal(f.controller.active.button,f.b);assert.equal(f.a.attrs['aria-expanded'],'false');});
test('Menu actions run once and unload removes document listeners',()=>{const f=fixture();f.pointer(f.a);f.menus[0].items[0].action();assert.equal(f.a.actions,1);assert.equal(f.controller.active,null);f.pointer(f.a);f.cleanup.forEach(fn=>fn());assert.equal(f.controller.active,null);assert.equal(f.listeners.size,0);});
test('Pop-out listeners are unique, removed with exact identities, and reopening works',t=>{
 const f=workspaceFixture(t),doc=f.makeDocument();f.leaves.push({view:{containerEl:{ownerDocument:doc}}});
 assert.equal(f.controller.documents.has(f.preexistingDocument),true);
 assert.deepEqual(f.preexistingDocument.records.filter(record=>record.op==='add').map(({type,capture})=>[type,capture]),[['pointerdown',true],['pointercancel',true],['pointerup',true],['keydown',true]]);
 const button=f.button(doc);f.open(doc);f.open(doc);
 const adds=doc.records.filter(record=>record.op==='add');
 assert.deepEqual(adds.map(({type,capture})=>[type,capture]),[['pointerdown',true],['pointercancel',true],['pointerup',true],['keydown',true]]);
 assert.equal(f.controller.documents.size,3);
 f.pointer(doc,button);assert(f.controller.active);
 f.close(doc);assert.equal(f.controller.active,null);assert.equal(f.controller.documents.has(doc),false);
 const removes=doc.records.filter(record=>record.op==='remove');
 assert.equal(removes.length,4);for(const remove of removes){const add=adds.find(record=>record.type===remove.type);assert.strictEqual(remove.fn,add.fn);assert.strictEqual(remove.capture,true);}
 assert.equal(doc.activeObservers.size,0);f.close(doc);
 f.open(doc);assert.equal(f.controller.documents.has(doc),true);
 const reopened=f.button(doc);f.pointer(doc,reopened);assert.strictEqual(f.controller.active.button,reopened);
});
test('Closing another pop-out preserves the active menu and listeners in its document',t=>{
 const f=workspaceFixture(t),one=f.makeDocument(),two=f.makeDocument();f.open(one);f.open(two);const button=f.button(one);f.button(two);
 f.pointer(one,button);const current=f.controller.active,keydown=two.listeners.get('keydown').values().next().value;
 let stopped=false;keydown({key:'Escape',preventDefault(){stopped=true;},stopImmediatePropagation(){stopped=true;}});
 assert.equal(stopped,false);assert.strictEqual(f.controller.active,current);
 f.close(two);assert.strictEqual(f.controller.active,current);assert(f.controller.documents.has(one));assert(!f.controller.documents.has(two));
 assert(one.listeners.has('pointerdown'));assert.equal(two.listeners.size,0);
 f.pointer(one,button);assert.equal(f.controller.active,null);
 f.pointer(one,button);assert(f.controller.active);
 let escapeStopped=false;one.listeners.get('keydown').forEach(fn=>fn({key:'Escape',preventDefault(){escapeStopped=true;},stopImmediatePropagation(){escapeStopped=true;}}));
 assert.equal(escapeStopped,true);assert.equal(f.controller.active,null);assert.equal(button.focused,true);
});
test('Close clears suppressed buttons, observers, and duplicate or late lifecycle events safely',t=>{
 const f=workspaceFixture(t),doc=f.makeDocument();f.open(doc);const button=f.button(doc);f.pointer(doc,button);f.close(doc);
 assert.equal(f.controller.suppressed.size,0);assert.equal(doc.activeObservers.size,0);assert(!f.controller.documents.has(doc));
 assert.doesNotThrow(()=>f.close(doc));
 const counts=doc.records.length,lateOpen=f.events['window-open'];f.plugin.disposed=true;f.cleanup.slice().reverse().forEach(fn=>fn());lateOpen({}, {document:doc});
 assert.equal(doc.records.length,counts);assert.equal(f.controller.documents.size,0);
});
test('One hundred pop-out lifecycles return listener, observer, and document counts to baseline',t=>{
 const f=workspaceFixture(t),baseline={listeners:[...f.documents].reduce((n,doc)=>n+doc.listeners.size,0),observers:[...f.documents].reduce((n,doc)=>n+doc.activeObservers.size,0),documents:f.controller.documents.size};
 assert.deepEqual(baseline,{listeners:8,observers:0,documents:2});
 for(let i=0;i<100;i++){const doc=f.makeDocument();f.open(doc);const button=f.button(doc);f.pointer(doc,button);f.close(doc);assert.equal(doc.listeners.size,0);assert.equal(doc.activeObservers.size,0);assert(!f.controller.documents.has(doc));}
 const after={listeners:[...f.documents].reduce((n,doc)=>n+doc.listeners.size,0),observers:[...f.documents].reduce((n,doc)=>n+doc.activeObservers.size,0),documents:f.controller.documents.size};
 assert.deepEqual(after,baseline);
 const first=f.documents[0];assert.strictEqual(first,f.mainDocument);
 f.cleanup.slice().reverse().forEach(fn=>fn());
 assert.equal(f.controller.documents.size,0);assert.equal([...f.documents].reduce((n,doc)=>n+doc.listeners.size+doc.activeObservers.size,0),0);
});
test('A late render cannot reattach a closed document or outlive an aborted pop-out',t=>{
 const f=workspaceFixture(t),doc=f.makeDocument();
 f.button(doc);f.close(doc);
 assert.equal(doc.listeners.size,0);
 f.open(doc);f.close(doc);
 const late=f.button(doc);late.handlers.get('click')();
 assert.equal(doc.listeners.size,0);assert(!f.controller.documents.has(doc));assert.equal(f.controller.active,null);
});
test('An action retained by a closed window cannot run or close a different menu',t=>{
 const f=workspaceFixture(t),doc=f.makeDocument();f.open(doc);
 let calls=0;
 f.pointer(doc,f.button(doc,[{title:'Run',action:()=>calls++}]));
 const old=f.menus.at(-1);f.close(doc);
 f.pointer(f.mainDocument,f.button(f.mainDocument));const active=f.controller.active;
 old.items[0].action();
 assert.equal(calls,0);assert.equal(f.controller.active,active);
});
test('A button moved back to the main window follows its current document',t=>{
 const f=workspaceFixture(t),doc=f.preexistingDocument,button=f.button(doc);
 f.pointer(doc,button);button.ownerDocument=f.mainDocument;f.close(doc);
 assert.equal(f.controller.active,null);assert.equal(doc.activeObservers.size,0);
 f.pointer(f.mainDocument,button);assert.equal(f.controller.active?.button,button);
 assert.equal(f.mainDocument.activeObservers.size,1);
});
