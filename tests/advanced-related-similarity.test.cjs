const test=require('node:test'),assert=require('node:assert/strict');
const {related}=require('../src/similarity');
const entry=(path,title,m={})=>({path,title,m,type:'annotation'});
test('precise notation outranks generic prose and distinguishes indices',()=>{
 const source=entry('a','Expansion in $\\SL_n(\\ZZ)$');
 const hits=related(source,[entry('b','SLₙ(ℤ)'),entry('c','SL₂(ℤ)'),source]);
 assert.deepEqual(hits.map(h=>h.e.path),['b']);assert.deepEqual(hits[0].reasons,['sln(z)']);
});
test('topic weight, same paper and ranking determinism',()=>{
 const a=entry('a','Lemma 1',{math_topics:['Superapproximation'],source_pdf:'a.pdf'});
 const b=entry('b','Definition 2',{tags:['superapproximation'],source_pdf:'a.pdf'});
 const c=entry('c','Definition 2',{tags:['superapproximation'],source_pdf:'b.pdf'});
 assert.deepEqual(related(a,[b,c]).map(h=>h.e.path),['c','b']);
 assert(related(a,[b])[0].same);
});
test('non-research text and source copies are not evidence',()=>{
 const a=entry('a','Theorem 1',{tags:['literature_note']});
 a.ownText='*No typed comment was attached.*\nWrite freely here. Citation export does not regenerate this note body.';
 assert.equal(related(a,[{...a,path:'b'}]).length,0);
 const source=entry('original','Cheeger inequality');
 assert.equal(related(source,[entry('copy',source.title,{source_annotation:'original'})]).length,0);
});
test('private filtering, review decisions and archives',()=>{
 const a=entry('a','spectral gap'),items=[
  {...a,path:'b',type:'draft'},{...a,path:'c',localOnly:true},{...a,path:'d',dismissed:true},
  {...a,path:'e',type:'result',m:{selection:'suggested'}},{...a,path:'f',m:{notebook_archived:true}}
 ];
 assert.deepEqual(related(a,items),[]);assert.deepEqual(related(a,items,true).map(h=>h.e.path),['b','c']);
});
test('Private counts cover every page, and private-only preserves ranked order',()=>{
 const {scope}=require('../src/similarity');
 const hits=Array.from({length:16},(_,i)=>({private:i===12||i===14,index:i}));
 const mixed=scope(hits,{includePrivate:true});
 assert.equal(mixed.privateCount,2);assert.equal(mixed.matches.length,16);
 assert.equal(mixed.matches.slice(0,6).some(h=>h.private),false);
 assert.deepEqual(scope(hits,{includePrivate:true,privateOnly:true}).matches.map(h=>h.index),[12,14]);
 assert.equal(hits.length,16);
});
test('Private-only cannot bypass opt-in, and empty results reveal no private counts by default',()=>{
 const {scope}=require('../src/similarity'),hits=[{private:false},{private:true}];
 assert.deepEqual(scope(hits,{privateOnly:true}),{matches:[hits[0]],privateCount:null});
 assert.deepEqual(scope([]),{matches:[],privateCount:null});
 assert.deepEqual(scope(hits.slice(0,1),{includePrivate:true,privateOnly:true}),{matches:[],privateCount:0});
});
test('Property T and tau recognize typesetting variants without collapsing distinct properties',()=>{
 for(const [title,expected,other,label] of [
  ['property (T)','Property $T$','property tau','property (T)'],
  ['property ( τ )','Property $\\tau$','property T','property (τ)'],
  ['property tau','property (τ)','property that','property (τ)']
 ]){
  const hits=related(entry('a',title),[entry('b',expected),entry('c',other),entry('d','τ'),entry('e','Property')]);
  assert.deepEqual(hits.map(x=>x.e.path),['b']);assert.deepEqual(hits[0].reasons,[label]);
 }
});
test('Group notation recognizes prime fields and comma forms while preserving the index, group and ring',()=>{
 const source=entry('a','SL₂(𝔽ₚ)');
 const items=['SL(2, ℤ/pℤ)','SL_2(\\mathbb{Z}/p\\mathbb{Z})','SL2(F_p^n)','SL2(Z/p²Z)','SL2(ℤ)','PSL2(Fp)','GL₂(Fₚ)','SL₃(Fₚ)','SL₂(𝔽q)'];
 const hits=related(source,items.map((x,i)=>entry('row'+i,x)));
 assert.deepEqual(hits.map(x=>x.e.path).sort(),['row0','row1']);
 assert.deepEqual(hits[0].reasons,['SL₂(𝔽ₚ)']);
 assert.deepEqual(related(entry('a','SL(3, Z)'),[entry('b','SL₃(ℤ)')])[0].reasons,['SL₃(ℤ)']);
});
test('Plural topic forms match across papers and generic negation is insufficient',()=>{
 assert.equal(related(entry('a','Cayley graph diameter'),[entry('b','Cayley graph diameters')])[0].reasons.includes('graph diameter'),true);
 assert.deepEqual(related(entry('a','spectral gaps'),[entry('b','spectral gap'),entry('c','spectral norms')]).map(h=>h.e.path),['b']);
 assert.equal(related(entry('a','universal lattices'),[entry('b','universal lattice')]).length,1);
 assert.equal(related(entry('a','not finite'),[entry('b','not finite')]).length,0);
});
test('Drafts remain private while their paper record is unavailable, without changing public scores',()=>{
 const source=entry('a','Property (τ)'),visible=entry('b','property tau');
 const hidden=[entry('c','property tau',{source_pdf:'Drafts/PDFs/example.pdf'}),
  entry('d','property tau',{reference:'References/Drafts/note.md'}),
  {...entry('e','property tau'),parent:{m:{local_processing_only:true}}}];
 assert.deepEqual(related(source,[...hidden,visible]),related(source,[visible]));
 assert.deepEqual(related(source,hidden,true).map(h=>h.private),[true,true,true]);
});
