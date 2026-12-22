const {test}=require('node:test'),assert=require('node:assert/strict');
const parts=require('../src/proof-math'),G=require('../src/proof-graph');
test('Dependency preview recognizes inline and display math without rewriting its source',()=>{
 const text=String.raw`Bound $\kappa(G_p,S_p)$ on $\ZZ$.
$$
\|T\| < 1
$$
Cost \$5. Partial $x`;
 const out=parts(text);
 assert.equal(out.map(p=>p.text).join(''),text);
 assert.deepEqual(out.filter(p=>p.tex).map(p=>[p.tex.trim(),p.display]),[['\\kappa(G_p,S_p)',false],['\\ZZ',false],['\\|T\\| < 1',true]]);
});
test('Non-math input stays literal including embeds, newlines and unfinished delimiters',()=>{
 for(const text of ['![[File.md]]','<img src="x">','note\n\nnext','$$x','\\$unclosed','$ $']){
  assert.equal(parts(text).map(p=>p.text).join(''),text);
  assert(!parts(text).some(p=>p.tex));
 }
});
test('Notebook assumptions and question decisions survive dependency edits independently',()=>{
 const m={type:'research-note',id:'n',question_status:'resolved',resolved_question_hash:'user',notebook_kind:'attempt'};
 const assumptions='Claim $x$.\nSecond line.';
 const d={target:'r:a',assumptions,label:'A',status:'check'};
 G.apply(m,[d]);const copy=G.edges(m);copy[0].assumptions='Unsaved';
 assert.equal(G.edges(m)[0].assumptions,assumptions);
 G.apply(m,[]);assert.deepEqual(m,{type:'research-note',id:'n',question_status:'resolved',resolved_question_hash:'user',notebook_kind:'attempt'});
});
