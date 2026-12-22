const {column,graph}=require('../src/comparison');
const G=require('../src/proof-graph');
const test=require('node:test'),assert=require('node:assert/strict');
const e={m:{type:'research-result',selection:'accepted',id:'first'},type:'result',title:'First'};
const g=graph([e]);
test('adaptation separates the published source and proposed theorem',()=>{
 const raw='## Statement\n$x<y$\n## My work\n### Proposed statement\n$x<z$\n### Changed assumptions\nCompact\n### Proof changes\nHaar';
 const a=column(e,raw,g,false,true),b=column(e,raw,g,true,true);
 assert.equal(a.Statement,'$x<y$');assert.equal(a.Assumptions,'');assert.equal(b.Statement,'$x<z$');assert.equal(b.Assumptions,'Compact');assert.equal(b.Proof,'Haar');
});
test('legacy notation, fenced headings and explicit conclusions',()=>{
 const raw='## Published statement\nA\n~~~\n## Conclusion\nB\n~~~\n## Conclusion\nC\n## Modified statement and assumptions\nD\n## My proof or argument\nE';
 assert.equal(column(e,raw,g).Conclusion,'C');assert.equal(column(e,raw,g,true).Statement,'D');assert.equal(column(e,raw,g,true).Proof,'E');
});
test('missing fields are not inferred and notes are preserved',()=>{
 const a=column({...e,originalComment:'Original'},'## My thoughts\nText\n## Remaining gaps\nCheck bound',g);
 assert.equal(a.Notes,'Original\n\nText');assert.equal(a.Assumptions,'');assert.equal(a.Questions,'Check bound');
});
test('proof dependency status follows current source and handles missing links',()=>{
 const edge={target:'r:first',status:'direct',stamp:G.stamp(e),assumptions:'finite'};
 const entry={m:{type:'research-result',uses_results:['first'],proof_dependencies:[edge]}};
 assert.match(column(entry,'',g).Dependencies,/Use directly/);
 assert.match(column(entry,'',graph([{...e,statement:'changed'}])).Dependencies,/Check assumptions/);
 assert.match(column(entry,'',graph([])).Dependencies,/unavailable/);
});
