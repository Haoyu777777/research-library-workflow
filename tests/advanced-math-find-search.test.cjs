const test=require('node:test'),assert=require('node:assert/strict');
const {canonical,index,find,record}=require('../src/math-search');
const make=(title,text)=>index({title,values:[[8,title],[4,text]]});
test('group notation and distinct index',()=>{
 const rows=[make('Example','SL n ( Z )'),make('Other','SL₂(ℤ)')];
 for(const q of ['\\SL_n(\\ZZ)','SLₙ(ℤ)','\\mathrm{SL}_{n}(\\mathbb{Z})'])assert.deepEqual(find(rows,q).map(h=>h.title),['Example']);
});
test('common symbols and exponents',()=>{
 assert.equal(canonical('\\lambda_{2} \\leq x^2'),canonical('λ₂ ≤ x²'));
 assert.notEqual(canonical('x²'),canonical('x₂'));
});
test('phrases, multiple terms and relevance',()=>{
 const rows=[make('Graph','spectral graph gap'),make('spectral gap','estimate'),make('Example','A spectral gap')];
 assert.equal(find(rows,'spectral gap')[0].title,'spectral gap');
 assert.equal(find(rows,'"spectral gap"').length,2);
 assert.equal(find(rows,'gap estimate').length,1);
 for(const q of ['','  ','$$','""'])assert.equal(find(rows,q).length,0);
});
test('definitions, drafts, comments and dismissed records',()=>{
 const e={type:'result',m:{selection:'suggested'},title:'A',statement:'weak bound'};
 assert.equal(record(e).group,'Results');assert.match(record(e).source,/Draft/);
 assert.equal(record({...e,dismissed:true}),null);
 assert.equal(record({...e,kind:'definition'}).group,'Definitions');
 assert.equal(find([record({...e,type:'annotation',originalComment:'Try product theorem'})],'product')[0].group,'Comments');
});
test('a single blackboard symbol does not match letters buried in words',()=>{
 const rows=[make('Zero','factorization'),make('Group','SL₂(ℤ)')];
 for(const q of ['\\ZZ','ℤ','\\mathbb{Z}'])assert.deepEqual(find(rows,q).map(r=>r.title),['Group']);
});
test('Unicode powers, Greek letters and comparison aliases match their TeX forms',()=>{
 for(const [raw,tex] of [['xⁿ','x^{n}'],['x⁻¹','x^{-1}'],['Γ','\\Gamma'],['a ≠ b','a \\ne b']]){
  assert.equal(canonical(raw),canonical(tex));
  assert.equal(find([make('Example',raw)],tex).length,1);
 }
});
test('single variable queries find indexed variables and distinguish blackboard symbols',()=>{
 const rows=[make('Word','extra'),make('Index','$x_1$'),make('Plain','z'),make('Ring','ℤ')];
 assert.deepEqual(find(rows,'x').map(h=>h.title),['Index']);
 assert.equal(find([make('Indexed','x₁')],'x').length,1);
 assert.notEqual(canonical('Γ'),canonical('γ'));
 for(const q of ['\\ZZ','\\mathbb{Z}','ℤ'])assert.deepEqual(find(rows,q).map(h=>h.title),['Ring']);
 assert.deepEqual(find(rows,'z').map(h=>h.title),['Plain']);
});
test('private search and highlight captions do not affect matching or scores',()=>{
 const {highlight}=require('../src/math-search');
 const mark={text:'orbit',page:2},entry={type:'result',title:'Orbit',m:{selection:'accepted'},parent:{title:'Atlas'}};
 const rows=[false,true].flatMap(localOnly=>[record({...entry,localOnly}),highlight(mark,'Atlas',localOnly)]);
 assert.deepEqual(rows.map(r=>r.source),['Atlas','','Private · Local only · Atlas','Private · Local only']);
 assert.deepEqual(find(rows,'private'),[]);
 assert.deepEqual(find(rows.slice(0,2),'orbit').map(h=>h.score),find(rows.slice(2),'orbit').map(h=>h.score));
});

test('math highlight search checks later editions of one path without repeating a version',()=>{
 const {distinctEditions}=require('../src/math-search');
 const ref=(source_pdf,source_sha256)=>({m:{source_pdf,source_sha256}});
 const stale=ref('Papers/Orbit.pdf','old'),current=ref('Papers/Orbit.pdf','current');
 const other=ref('Papers/Amber.pdf','current');
 assert.deepEqual([...distinctEditions([stale,current,{...current},ref(null,'old'),other])],[stale,current,other]);
});
