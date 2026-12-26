const test=require('node:test'),assert=require('node:assert/strict');
const G=require('../src/proof-graph'),build=require('../src/proof-map');
const node=(id,...links)=>({type:'note',title:id,kind:'lemma',m:{id,proof_dependencies:links}});
const edge=(e,status='direct')=>({target:G.key(e.m),status,stamp:G.stamp(e),assumptions:'finite'});
const map=(root,...others)=>build(root,G.graph([root,...others]));
test('two uses of one result can have different assumptions and review status',()=>{
 const x=node('x'),a=node('a',edge(x,'adapt')),b=node('b',edge(x)),r=node('r',edge(a),edge(b));
 const v=map(r,a,b,x);assert.equal(v.issues,1);assert.deepEqual(v.rows.filter(t=>t.show).map(t=>t.entry.title),['r','a','x']);
 assert.equal(v.rows[4].shared,v.rows[2]);
});
test('a gap below a shared result affects both paths',()=>{
 const y=node('y'),x=node('x',edge(y,'check')),a=node('a',edge(x)),b=node('b',edge(x)),r=node('r',edge(a),edge(b));
 const v=map(r,a,b,x,y);assert.equal(v.issues,1);assert(v.rows.every(t=>t.show));
});
test('cycles terminate and do not mutate the source',()=>{
 const a=node('a'),b=node('b',edge(a,'check'));a.m.proof_dependencies=[edge(b)];
 const before=JSON.stringify([a,b]),v=map(a,b);assert.equal(v.rows.length,3);assert.equal(v.rows[2].state,'Circular link');assert.equal(JSON.stringify([a,b]),before);
});
test('stale and unresolved sources flag separate issues',()=>{
 const x=node('x'),y=node('y'),z=node('z'),r=node('r',edge(x),edge(y),edge(z));
 x.statement='revised';const v=map(r,x,y,y);assert.equal(v.issues,3);
 assert.deepEqual(v.rows.slice(1).map(n=>n.state),['Source changed','Ambiguous source','Missing source']);
});
test('empty and unsaved claims work without ids',()=>{
 const claim={m:{}},x=node('x');assert.equal(map(claim).rows.length,1);
 assert.equal(build(claim,G.graph([x]),[edge(x,'check')]).issues,1);assert.deepEqual(claim.m,{});
});
test('changed adaptations keep their status and memo in review',()=>{
 const a=node('a'),root=node('root',edge(a,'adapt'));
 a.statement='Revised';const before=structuredClone(root),view=map(root,a);
 assert.match(view.rows[1].state,/Source changed.*Needs adaptation/);
 assert.equal(view.rows[1].memo,'finite');assert.deepEqual(root,before);
});
test('malformed root and nested links leave intact paths visible',()=>{
 const leaf=node('leaf'),a=node('a',null,edge(leaf)),root=node('root',null,edge(a));
 const view=map(root,a,leaf);
 assert.ok(view.root.problem);assert.ok(view.rows[1].problem);
 assert.equal(view.rows[2].entry,leaf);assert.equal(view.issues,2);
});
