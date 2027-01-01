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
test('ordinary comparisons keep adaptation work out of source columns even after returning to direct use',()=>{
 const raw='## Statement\nOrbit lemma\n## My work\nDraft notes\n### Proposed statement\nDraft theorem\n### Proof\nDraft proof\n### Open questions\nDraft question\n## Source\n### Assumptions and conventions\nFinite';
 for(const result_usage of ['adaptation','direct']){
  const row={...e,m:{...e.m,result_usage},hasQuestions:true,originalComment:'Draft comment'};
  assert.deepEqual(column(row,raw,g),{Statement:'Orbit lemma',Assumptions:'Finite',Proof:'',Conclusion:'',Notes:'',Questions:'',Dependencies:''});
  assert.equal(column(row,raw,g,true,true).Questions,'Draft question\n\nOpen');
 }
});
test('a nested adaptation statement cannot reappear through the indexed statement fallback',()=>{
 const row={...e,m:{...e.m,result_usage:'adaptation'},statement:'Draft only'};
 const raw='## My work\n### Statement\nDraft only';
 assert.equal(column(row,raw,g).Statement,'');
 assert.equal(column(row,raw,g,false,true).Statement,'');
});
test('direct comparison keeps headings under My work out of a checked source',()=>{
 const raw=['## Statement','Even walks preserve $c$.','### Assumptions','Opposite colors.',
  '### Proof','Pair edges.','## My work','My conjecture.',
  '### Statement','One edge preserves $c$.','### Assumptions','Equal colors allowed.',
  '### Conclusion','Try all walks.','### Proof','Still unproved.','## Source','Original passage'].join('\n');
 const row={...e,m:{...e.m,result_usage:'direct',transcription_status:'checked'}};
 const a=column(row,raw,g);
 assert.equal(a.Statement,'Even walks preserve $c$.');
 assert.equal(a.Assumptions,'Opposite colors.');
 assert.equal(a.Proof,'Pair edges.');
 assert.equal(a.Conclusion,'');
 for(const text of ['My conjecture.','One edge preserves $c$.','Equal colors allowed.','Try all walks.','Still unproved.']){
  assert.equal(a.Notes.split(text).length,2,text);
 }
 assert.doesNotMatch(a.Notes,/Pair edges|Original passage|Even walks/);
});
test('direct comparison never fills a missing source with a nested personal statement',()=>{
 for(const parent of ['My work','Notes','My understanding','My thoughts']){
  const raw='## '+parent+'\n### Statement\nMy draft\n### Hypotheses\nMaybe finite';
  const a=column({...e,statement:'My draft'},raw,g);
  assert.equal(a.Statement,'');
  assert.equal(a.Assumptions,'');
  assert.match(a.Notes,/My draft/);
 }
});
