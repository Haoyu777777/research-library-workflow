const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),{createRequire}=require('node:module');
const {submitOnEnter}=require('../src/accessibility');
let focused;
class Element {
 constructor(tag,options={}){
  this.tag=tag;this.attrs=options.attr||{};this.children=[];this.listeners={};this.dataset={};this.style={};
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
 close(){this.closed=true;}
}
class SuggestModal extends Modal {
 constructor(app){super(app);this.inputEl=new Element('input');this.scope={register(){}};}
 setPlaceholder(){} setInstructions(){}
}
function load(source,name,{Notice,navigator}={}){
 const file=require.resolve('../src/'+source),native=createRequire(file),module={exports:{}};
 vm.runInNewContext(fs.readFileSync(file,'utf8')+'\nmodule.exports='+name+';',{
  module,AbortController,navigator,setTimeout:fn=>fn(),
  require:id=>id==='obsidian'?{Notice,Setting,Modal,ButtonComponent:Control,FileView:class{},SuggestModal}:id==='./highlight-editing'?class{}:native(id)
 });
 return module.exports;
}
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
