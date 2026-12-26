const assert=require('node:assert/strict'),test=require('node:test');
const {tabs,scoped,recent,unified}=require('../src/home');
const math=require('../src/math-search');
test('Home has one shared scope for all five sections and excludes dismissed results',()=>{
 assert.deepEqual(tabs,['Papers','Comments','Results','Notebook','Review']);
 const inScope={projectIDs:['A','B'],m:{}},other={projectIDs:['B'],m:{}},hidden={projectIDs:['A'],m:{selection:'dismissed'}};
 assert.deepEqual(scoped([inScope,other,hidden],'A'),[inScope]);
 assert.deepEqual(scoped([inScope,other,hidden],'*'),[inScope,other]);
});
test('Recent work excludes empty annotations, archived notes and pending suggestions',()=>{
 const note={m:{type:'research-note'},modified:4},comment={type:'annotation',m:{},originalComment:'Observation',modified:5};
 const rows=[note,comment,{...note,m:{...note.m,notebook_archived:true}}, {...comment,originalComment:''},{type:'result',m:{selection:'suggested'}}];
 assert.deepEqual(recent(rows),[comment,note]);
});
test('One search merges paper aliases with formula and highlight matches without duplicating papers',()=>{
 const a={path:'A.md',title:'Representation of SL₂(ℤ)'},b={path:'B.md',title:'Another paper'};
 const index=[math.index({title:a.title,entry:a,values:[[8,a.title]]}),math.index({title:'Highlight',group:'Highlights',values:[[4,'SL₂(ℤ)']]})];
 const rows=unified([a,b],index,'SL_2(\\ZZ)',{math,queryEntries:e=>e});
 assert.equal(rows.filter(h=>h.entry===a).length,1);assert.equal(rows.filter(h=>h.entry===b).length,1);
 assert(rows.some(h=>h.group==='Highlights'));
});
test('a fresh Home search reloads highlights and ignores late results from a cancelled search',async()=>{
 const {render}=require('../src/home'),pending=[],statuses=[],jobs=[];
 let input;
 function node(parentElement){
  return {parentElement,isConnected:true,addClass(){},empty(){},setAttribute(){},
   createDiv(){return node(this);},createSpan(){return node(this);},setText(t){statuses.push(t);},
   createEl(tag){const child=node(this);if(tag==='input')input=child;return child;}};
 }
 const file={path:'Papers/Orbit.pdf'},noop=()=>{};
 const p={projects:{active:()=>'*',all:()=>[],contains:()=>true},homeState:{tab:'Notebook',q:'orbit'},
  maintenance:{healthButton:noop},searchReview:{failures:new Set(),search:()=>[]},notebook:{},previews:{bind:noop},
  actionMenu:noop,button:()=>node(),run:fn=>jobs.push(Promise.resolve(fn())),fields:()=>({source_sha256:'v1'}),
  pdfAnnotations:{data:{pdfStates:{}}},paperInfo:()=>({file,path:file.path}),
  annotationWorkflow:{paperNoteLookup:()=>()=>[],highlightRows:()=>new Promise(resolve=>pending.push(resolve))}};
 render(p,node(),node(),[{}],{Search:{math,queryEntries:()=>[]},menu:[]});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(pending.length,1);
 input.onkeydown({key:'Escape',stopPropagation:noop,preventDefault:noop});
 input.value='orbit';input.oninput();
 await new Promise(resolve=>setTimeout(resolve,190));
 assert.equal(pending.length,2);
 pending[1]([{text:'orbit',page:1}]);pending[0]([{text:'orbit',page:2}]);
 await Promise.all(jobs);
 assert.equal(statuses.at(-1),'1 match');
});
