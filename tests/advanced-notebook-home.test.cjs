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
