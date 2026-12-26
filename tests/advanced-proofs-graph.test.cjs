const {test}=require('node:test'),assert=require('node:assert/strict'),G=require('../src/proof-graph');
const result=(id,...uses_results)=>({type:'result',title:id,m:{type:'research-result',id,selection:'accepted',uses_results}});
const annotation={type:'annotation',kind:'lemma',m:{type:'research-annotation',source_sha256:'edition',pdf_annotation_nm:'source'}};
const edge=e=>({target:G.key(e.m),status:'direct',assumptions:'finite',stamp:G.stamp(e)});
test('existing uses_results and reverse links form a directed chain',()=>{
 const a=result('a','b'),b=result('b','c'),c=result('c'),g=G.graph([a,b,c]);
 assert.deepEqual([...g.walk('r:a')],['r:a','r:b','r:c']);assert.deepEqual(g.incoming('r:c'),[b]);
 assert.throws(()=>g.validate(c,[edge(a)]),/Circular/);assert.throws(()=>g.validate(a,[edge(a)]),/Circular/);
});
test('mixed links update existing connections without changing questions',()=>{
 const a=result('a'),b=result('b');a.m.related_questions=['q'];G.apply(a.m,[edge(b),edge(annotation)]);
 assert.deepEqual(a.m.uses_results,['b']);assert.equal(G.edges(a.m).length,2);
 G.apply(a.m,[]);assert.deepEqual(a.m.related_questions,['q']);assert.equal(G.edges(a.m).length,0);
});
test('missing, duplicate and unaccepted targets cannot be silently bound',()=>{
 const a=result('a'),b=result('b'),c=result('c');c.m.selection='suggested';
 for(const rest of [[],[b,b],[c]])assert.throws(()=>G.graph([a,...rest]).validate(a,[edge(rest[0]||b)]),/ambiguous/);
});
test('annotations use stable mark and edition keys, unrelated paths can change',()=>{
 const m=annotation.m;assert.equal(G.key({...m,source_pdf:'renamed'}),G.key(m));
 assert.notEqual(G.key({...m,source_sha256:'v2'}),G.key(m));
});
test('changes to statement, proposal, writing or dependencies invalidate checked use',()=>{
 const a=result('a'),b=result('b'),g=G.graph([a,b]),d=edge(b);g.validate(a,[d]);
 for(const key of ['statement','proposedStatement','ownText']){b[key]='changed';assert.throws(()=>g.validate(a,[d]),/changed/);delete b[key];}
 b.m.uses_results=['c'];assert.throws(()=>g.validate(a,[d]),/changed/);
});
test('malformed records rejected and historic loops terminate',()=>{
 assert.throws(()=>G.edges({proof_dependencies:[null]}));const a=result('a','b'),b=result('b','a');
 assert.equal(G.graph([a,b]).walk('r:a').size,2);
});
test('a malformed unrelated proof cannot prevent reverse lookup',()=>{
 const a=result('a','b'),b=result('b'),bad=result('bad');
 bad.m.proof_dependencies='invalid';
 assert.deepEqual(G.graph([bad,a,b]).incoming('r:b'),[a]);
 assert.throws(()=>G.edges(bad.m),/Unrecognized/);
});
test('blackboard symbols export both in prose and inside existing math',()=>{
 const {latex}=require('../src/tex-format');
 assert.equal(latex('ℤ and $x∈ℤ$').trim(),'$\\mathbb{Z}$ and $x∈\\mathbb{Z}$');
});
test('trimmed result identities retain one adapted memo and expose duplicate identities',()=>{
 const a=result('a',' b ','b'),b=result(' b '),memo={...edge(b),status:'adapt'};
 a.m.proof_dependencies=[memo];
 const before=structuredClone(a),g=G.graph([a,b]);
 assert.deepEqual(G.edges(a.m),[memo]);assert.deepEqual(g.incoming('r:b'),[a]);
 g.validate(a,G.edges(a.m));assert.deepEqual(a,before);
 assert.equal(G.graph([b,result('b')]).get('r:b'),null);
 assert.throws(()=>G.edges({...a.m,proof_dependencies:[memo,{...memo,target:' r:b '}]}),/Unrecognized/);
 assert.throws(()=>G.edges({...a.m,uses_results:[]}),/no matching/);
});
test('damaged branches do not hide cycles or block unrelated proofs',()=>{
 const root=result('root'),a=result('a','bad','c'),bad=result('bad'),c=result('c','root'),other=result('other');
 bad.m.proof_dependencies=[null];
 const g=G.graph([root,a,bad,c,other]),link={target:'r:a',status:'check',assumptions:''};
 assert.equal(G.stamp(bad),null);assert.throws(()=>G.edges(bad.m),/Unrecognized/);
 assert.ok(g.walk('r:a').has('r:root'));assert.throws(()=>g.validate(root,[link]),/Circular/);
 c.m.uses_results=[];
 assert.throws(()=>g.validate(root,[link]),/Cannot verify/);
 g.validate(root,[edge(other)]);
 root.m.uses_results=['a'];g.validate(root,[link,edge(other)]);g.validate(root,[]);
});
test('long proof chains traverse without exhausting the call stack',()=>{
 const rows=Array.from({length:10000},(_,i)=>result(String(i),String(i+1)));
 assert.equal(G.graph(rows).walk('r:0').size,10001);
});
