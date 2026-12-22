const test=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module');
const keyboard={register(){}};
const element=()=>({createEl:element,createDiv:element,addClass(){},setText(){},empty(){},focus(){}});
class Modal{
 constructor(app){this.app=app;this.scope=keyboard;this.titleEl=this.contentEl=this.modalEl=element();}
 open(){this.onOpen()}
 close(){assert.equal(this.scope,keyboard);this.onClose()}
}
const orig=Module._load;
Module._load=function(id,...args){return id==='obsidian'?{Modal}:orig.call(this,id,...args)};
const {draft,matches,kinds}=require('../src/notebook').helpers;
Module._load=orig;
test('safe paths, local processing, no frontmatter injection',()=>{
 const d=draft('../Idea: $\\ZZ$\nprojects: bad','idea','exp');
 assert.match(d.path,/^Notes\/[^/]+\.md$/);assert(!d.text.includes('\nprojects: bad'));
 assert(d.text.includes('local_processing_only: true'));assert(d.text.includes('projects: ["exp"]'));
 for(const t of ['','...','/','   ','x'.repeat(251)])assert.throws(()=>draft(t,'attempt'));
});
test('categories and unique ids',()=>{
 const ids=Object.keys(kinds).map(k=>draft('A',k).text.split('\n')[2]);assert.equal(new Set(ids).size,5);
 assert.throws(()=>draft('A','invalid'));
});
test('filters, archive and unrelated notes',()=>{
 const e={m:{type:'research-note',notebook_kind:'problem'},title:'Question',ownText:'SL_n',projectIDs:['exp']};
 assert(matches(e,'problem','exp',false,'sln'));
 assert(!matches(e,'idea','exp',false,''));
 assert(!matches(e,'*','other',false,''));
 e.m.notebook_archived=true;assert(!matches(e,'*','*',false,''));assert(matches(e,'*','*',true,''));
 e.m.type='research-project';assert(!matches(e,'*','*',true,''));
});
test('the notebook project selector preserves the Obsidian modal keyboard scope on close',async()=>{
 const Notebook=require('../src/notebook');
 const workspace={on:()=>1,offref:ref=>assert.equal(ref,1)};
 const service=new Notebook({app:{workspace},addCommand(){},register(){},button(){},projects:{all:()=>[]},searchReview:{references:()=>[],records:new Map()}});
 await service.open('*');
 assert.equal(service.modal.scope,keyboard);
 service.modal.close();assert.equal(service.modal,null);
});
test('pinned notes come first, with most recent first within each group',()=>{
 const Notebook=require('../src/notebook');
 const items=[{modified:4},{modified:1,pinned:true},{modified:2,pinned:false},{modified:3,pinned:true}];
 assert.deepEqual(items.sort(Notebook.prototype.order).map(x=>x.modified),[3,1,4,2]);
});
test('filtering a pinned proof attempt does not change its category, pin or project',()=>{
 const e={m:{type:'research-note',notebook_kind:'attempt'},title:'Improving spectral gap estimates',ownText:'',projectIDs:['exp'],pinned:true};
 const original=structuredClone(e);
 for(const [kind,project,visible] of [['attempt','exp',true],['conjecture','exp',false],['attempt','other',false],['*','*',true]]){
  assert.equal(matches(e,kind,project,false,'spectral gap'),visible);
 }
 assert.deepEqual(e,original);
});
