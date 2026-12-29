const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),{createRequire}=require('node:module');
const {submitOnEnter}=require('../src/accessibility');
let focused;
class Element {
 constructor(tag,options={}){
  this.tag=tag;this.text=options.text;this.attrs=options.attr||{};this.children=[];this.listeners={};this.dataset={};this.style={};
  this.ownerDocument={defaultView:{Event,getComputedStyle:b=>({direction:b.direction||'ltr'})}};
 }
 addClass(){}
 setText(text){this.text=text;}
 setAttribute(key,value){this.attrs[key]=value;}
 createEl(tag,options){const el=new Element(tag,options);this.children.push(el);return el;}
 createDiv(options){return this.createEl('div',options);}
 empty(){this.children=[];}
 all(){return [this,...this.children.flatMap(e=>e.all())];}
 querySelectorAll(){return this.all().filter(e=>e.tag==='input');}
 focus(){focused=this;}
 select(){}
 addEventListener(key,fn){this.listeners[key]=fn;}
 dispatchEvent(e){this.listeners[e.type]?.(e);}
 key(key,extra={}){
  let prevented=false;
  this.listeners.keydown({key,preventDefault(){prevented=true;},stopPropagation(){},...extra});
  return prevented;
 }
 click(){if(!this.disabled)return this.onclick();}
}
class Control {
 constructor(host,tag='button'){
  const el=host.createEl(tag);
  this[tag==='button'?'buttonEl':tag==='select'?'selectEl':tag==='input'?'inputEl':'toggleEl']=el;
 }
 setDisabled(value){this.buttonEl.disabled=value;return this;}
 onClick(fn){this.buttonEl.onclick=fn;return this;}
 onChange(fn){this.change=fn;return this;}
}
for(const key of ['setButtonText','setCta','addOption','addOptions','setValue','setPlaceholder'])Control.prototype[key]=function(){return this;};
class Setting {
 constructor(host){this.controlEl=host.createDiv();}
 setName(){return this;}
 setDesc(){return this;}
 addButton(fn){fn(new Control(this.controlEl));return this;}
 addText(fn){fn(new Control(this.controlEl,'input'));return this;}
 addToggle(fn){fn(new Control(this.controlEl,'toggle'));return this;}
 addDropdown(fn){fn(new Control(this.controlEl,'select'));return this;}
}
class Modal {
 constructor(app){this.app=app;this.contentEl=new Element();this.modalEl=new Element();this.titleEl=new Element();}
 setTitle(value){this.titleEl.setText(value);}
 close(){this.closed=true;}
}
class SuggestModal extends Modal {
 constructor(app){super(app);this.inputEl=new Element('input');this.scope={register(){}};}
 setPlaceholder(){} setInstructions(){}
}
function load(source,name,{Notice,navigator}={}){
 const file=require.resolve('../src/'+source),native=createRequire(file),module={exports:{}};
 vm.runInNewContext(fs.readFileSync(file,'utf8')+'\nmodule.exports='+name+';',{
  module,AbortController,navigator,setTimeout:fn=>fn(),clearTimeout(){},
  require:id=>id==='obsidian'?{Notice,Setting,Modal,ButtonComponent:Control,FileView:class{},SuggestModal}:id==='./highlight-editing'?class{}:native(id)
 });
 return module.exports;
}
test('Home search preserves input while Escape belongs to the IME or another shortcut',()=>{
 const root=new Element(),homeState={tab:'Papers',q:'研究'};
 const p={homeState,projects:{active:()=>'*',all:()=>[]},maintenance:{healthButton(){}},actionMenu(){},run(){},button:()=>new Element('button')};
 require('../src/home').render(p,root,root.createDiv(),[],{menu:[]});
 const input=root.all().find(e=>e.attrs['aria-label']==='Search library');
 for(const extra of [{isComposing:true},{keyCode:229},{defaultPrevented:true},{ctrlKey:true},{shiftKey:true}]){
  input.onkeydown({key:'Escape',preventDefault:assert.fail,stopPropagation:assert.fail,...extra});
  assert.equal(input.value,'研究');assert.equal(homeState.q,'研究');
 }
 input.onkeydown({key:'Escape',preventDefault(){},stopPropagation(){}});
 assert.equal(input.value,'');assert.equal(homeState.q,'');
});
function mathFixture(){
 const MathPanel=load('search-review','MathSearchModal');
 const item={title:'Orbit notes',m:{},type:'note'},ref={title:'Orbit paper',m:{source_pdf:'Papers/Orbit.pdf'}};
 const service={app:{vault:{getAbstractFileByPath:path=>({path})}},library:{scope:{isPrivate:()=>false}},
  references:()=>[ref],records:new Map([['Note.md',item]]),entry:()=>item,failures:new Set(),
  plugin:{previews:{bind:()=>()=>{}},annotationWorkflow:{paperNoteLookup:()=>()=>[],highlightRows:async()=>[]},
   button(host,label,fn){const button=host.createEl('button');button.setText(label);button.onclick=fn;return button;}}};
 const modal=new MathPanel(service,'orbit');
 return {modal,service,all:()=>modal.contentEl.all()};
}
test('Mathematical search offers a retry when the index fails and keeps the query',async()=>{
 const {service,modal,all}=mathFixture();let attempts=0;
 service.ready=Promise.reject(Error('offline'));
 service.startIndex=()=>{attempts++;return service.ready=Promise.resolve();};
 await modal.onOpen();
 assert(all().some(el=>el.attrs.role==='alert'&&/index/i.test(el.text)));
 await all().find(el=>el.text==='Retry indexing').onclick();
 assert.equal(attempts,1);assert(all().some(el=>el.text==='Orbit notes'));
 assert.equal(all().find(el=>el.tag==='input').value,'orbit');
 assert(all().some(el=>el.attrs.role==='status'&&/^1 match\b/.test(el.text)));
});
test('Review settings can recover from an unavailable index without editing the note',async()=>{
 const {service}=mathFixture(),Review=load('search-review','ReviewModal');
 service.ready=Promise.reject(Error('index failed'));
 service.startIndex=()=>Promise.resolve();
 let reads=0;
 service.indexFile=()=>{reads++;};
 const dialog=new Review(service,{path:'Note.md'});
 await dialog.onOpen();
 const all=()=>dialog.contentEl.all();
 assert.equal(reads,0);assert(all().some(el=>el.attrs.role==='alert'));
 await all().find(el=>el.text==='Retry indexing').onclick();
 assert.equal(reads,1);assert.equal(dialog.titleEl.text,'Review settings');
 assert.equal(focused,dialog.titleEl);
 assert(!all().some(el=>el.attrs.role==='alert'));
});
test('Closing a search during index startup prevents late PDF reads',async()=>{
 const {service,modal}=mathFixture();let resume,called=false;
 service.ready=new Promise(resolve=>{resume=resolve;});
 service.references=()=>{called=true;return [];};
 const opening=modal.onOpen();modal.onClose();resume();await opening;
 assert.equal(called,false);assert.equal(service.mathPanel,null);
});
test('Late PDF matches preserve a focused note and an expanded preview in mathematical search',async()=>{
 const {service,modal,all}=mathFixture();let finish;
 service.plugin.annotationWorkflow.highlightRows=()=>new Promise(resolve=>{finish=resolve;});
 const opened=modal.onOpen();await new Promise(resolve=>setImmediate(resolve));
 const button=all().find(el=>el.text==='Orbit notes');button.focus();
 const preview=button.createDiv();
 finish([{page:2,text:'Orbit diagram'}]);await opened;
 assert.equal(focused,button);assert(all().includes(button));assert(all().includes(preview));
 assert(all().some(el=>el.text==='Orbit paper · p2'));
 assert(all().some(el=>el.attrs.role==='status'&&el.text==='2 matches'));
});
test('Home section buttons follow arrow, Home and End keys and keep the pressed button focused',()=>{
 const Home=require('../src/home'),root=new Element(),controls=[];
 const p={projects:{active:()=>'*',all:()=>[]},maintenance:{healthButton(){}},actionMenu(){},run(){},
  button(host,text,onclick){
   const el=host.createEl('button');el.onclick=onclick;
   if(host.attrs['aria-label']==='Library sections')controls.push(el);
   return el;
  }};
 Home.render(p,root,root.createDiv(),[],{menu:[]});
 assert.equal(controls.length,Home.tabs.length);
 function check(from,key,to){
  assert(controls[from].key(key));assert.equal(focused,controls[to]);
  assert.equal(p.homeState.tab,Home.tabs[to]);
  assert.deepEqual(controls.filter(el=>el.attrs['aria-pressed']==='true'),[controls[to]]);
 }
 check(0,'ArrowRight',1);check(1,'End',4);check(4,'Home',0);check(0,'ArrowLeft',4);
 assert(!controls[4].key('ArrowLeft',{altKey:true}));
 assert(!controls[4].key('ArrowLeft',{keyCode:229}));
 assert.equal(p.homeState.tab,'Review');
});
test('New research note creates only on fresh, unmodified Enter outside IME composition',()=>{
 const NewNote=load('notebook','NewNote');
 let attempts=0;
 const modal=new NewNote({p:{projects:{all:()=>[]},button(host,label){
  const el=host.createEl('button');el.onclick=()=>{if(label==='Create and write')attempts++;};return el;
 }}},'');
 modal.onOpen();
 const title=focused;
 assert.equal(title.attrs['aria-label'],'Note title');
 for(const extra of [{repeat:true},{isComposing:true},{keyCode:229},{ctrlKey:true},{metaKey:true},{shiftKey:true},{altKey:true},{defaultPrevented:true}]){
  title.key('Enter',extra);
 }
 assert.equal(attempts,0);
 assert(title.key('Enter'));assert.equal(attempts,1);
});
function citations(){
 const Dialog=load('citations','CitationModal');
 const papers=['Cloud','Rain'].map(title=>({title,key:title,kind:'paper',detail:'Fictional'}));
 const plugin={projects:{all:()=>[]},button(parent,label,fn){const b=parent.createEl('button');b.onclick=fn;return b;}};
 const modal=new Dialog({plugin,lastList(){},projectName:()=> 'Weather',catalog:()=>({
  papers,results:[],byKey:new Map(papers.map(row=>[row.key,row])),duplicates:new Set()
 })},{project:'*'},[]);
 modal.onOpen();return modal;
}
test('citation keyboard navigation wraps, follows direction and keeps one tab stop',()=>{
 const modal=citations(),tabs=Object.values(modal.tabs);
 function verify(index){
  assert.equal(modal.rowsEl.attrs.role,'tabpanel');
  assert.equal(modal.rowsEl.attrs['aria-labelledby'],tabs[index].id);
  tabs.forEach((b,i)=>{
   assert.equal(b.attrs['aria-controls'],modal.rowsEl.attrs.id);
   assert.equal(b.attrs['aria-selected'],String(i===index));
   assert.equal(b.tabIndex,i===index?0:-1);
  });
 }
 verify(0);
 for(const [from,key,to]of [[0,'ArrowLeft',2],[2,'ArrowRight',0],[0,'End',2],[2,'Home',0],[0,'ArrowRight',1]]){
  assert.ok(tabs[from].key(key));verify(to);assert.equal(focused,tabs[to]);
 }
 tabs[1].direction='rtl';tabs[1].key('ArrowRight');verify(0);
 assert.equal(tabs[0].key('Tab'),false);
 assert.equal(tabs[0].key('ArrowRight',{ctrlKey:true}),false);verify(0);
 assert.notEqual(citations().rowsEl.attrs.id,modal.rowsEl.attrs.id);
});
test('removing citations restores focus and list name Enter saves without exporting',()=>{
 const modal=citations(),actions=[];modal.perform=exporting=>actions.push(exporting);
 modal.nameControl.inputEl.key('Enter');assert.deepEqual(actions,[]);
 modal.selected=new Set(['Cloud','Rain']);modal.tabs.selected.click();
 modal.nameControl.inputEl.key('Enter');assert.deepEqual(actions,[false]);
 for(const count of [1,0]){
  const first=modal.rowsEl.querySelectorAll()[0];first.checked=false;first.listeners.change();
  assert.equal(modal.selected.size,count);
  assert.equal(focused,count?modal.rowsEl.querySelectorAll()[0]:modal.rowsEl);
 }
});
test('Enter ignores composition, repeat, modifiers and disabled controls',()=>{
 const input=new Element(),button=new Element();let count=0;button.onclick=()=>count++;
 submitOnEnter(input,button);
 for(const flag of ['altKey','shiftKey','ctrlKey','metaKey','isComposing','repeat','defaultPrevented'])input.key('Enter',{[flag]:true});
 input.key('Enter',{keyCode:229});input.key('Escape');
 button.disabled=true;input.key('Enter');assert.equal(count,0);
 button.disabled=false;assert.ok(input.key('Enter'));assert.equal(count,1);
});
test('result form names all dropdowns and binds title and page to the same save',async()=>{
 const Dialog=load('result-workflow','SaveResultModal'),app={vault:{getAbstractFileByPath(){}}};
 const plugin={annotationWorkflow:{},projects:{all:()=>[]},references:()=>[],fields:()=>({})};
 const modal=new Dialog({app,plugin,context:()=>({projects:[]})});
 let count=0;modal.save=()=>count++;await modal.load();
 assert.deepEqual(modal.contentEl.all().filter(e=>e.tag==='select').map(e=>e.attrs['aria-label']),['How will you use it?','Kind','Project','Paper']);
 modal.titleInput.inputEl.key('Enter');modal.pageInput.inputEl.key('Enter');assert.equal(count,2);
});
test('new project and annotation rename share validation and resist duplicate Enter',async()=>{
 const NewProject=load('projects','NewProjectModal'),Rename=load('annotations','TitleModal');
 const actions=[],jobs=[],plugin={run:fn=>jobs.push(fn()),fields:()=>({annotation_title:'Orbit'}),open(){}};
 const project=new NewProject({plugin,create:async()=>{actions.push('create');return {id:'fiction'};},select(){}});
 const rename=new Rename({plugin,rename:async()=>actions.push('rename')},{});
 for(const [modal,label]of [[project,'Project name'],[rename,'Title']]){
  modal.onOpen();const input=modal.contentEl.all().find(e=>e.tag==='input');
  assert.equal(input.attrs['aria-label'],label);input.key('Enter');input.key('Enter');
 }
 await Promise.all(jobs);assert.deepEqual(actions,['create','rename']);
});
test('late highlight arrivals do not reset picker navigation or interrupt composition',()=>{
 const Picker=load('research-links','Picker'),picker=new Picker({}, {}, []),input=picker.inputEl;
 let refreshes=0;input.isConnected=true;input.dispatchEvent=()=>refreshes++;
 picker.refreshHighlights();assert.equal(refreshes,1);
 input.key('ArrowDown');picker.refreshHighlights();assert.equal(refreshes,1);
 input.listeners.input();input.listeners.compositionstart();picker.refreshHighlights();assert.equal(refreshes,1);
 input.listeners.compositionend();picker.refreshHighlights();assert.equal(refreshes,2);
 input.isConnected=false;picker.refreshHighlights();assert.equal(refreshes,2);
});
test('bibliography copy announces success only after the clipboard accepts the text',async()=>{
 const messages=[];
 const copy=load('citations','copyBibtex',{
  Notice:class{constructor(message){messages.push(message);}},
  navigator:{clipboard:{async writeText(text){if(!text)throw Error('Unavailable');messages.push(text);}}}
 });
 await assert.rejects(copy(''),/Unavailable/);assert.deepEqual(messages,[]);
 await copy('Fictional bibliography');
 assert.deepEqual(messages,['Fictional bibliography','BibTeX copied.']);
});
