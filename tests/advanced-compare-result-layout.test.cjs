const test=require('node:test'),assert=require('node:assert/strict');
const L=require('../src/result-layout');
const metadata={type:'research-result',source_link:'paper.pdf#page=2',reference:'ref.md'};
const header='---\ntype: research-result\nselection: suggested\ntranscription_status: checked\n---\n';
const legacy=header+'# Example\n\n## Published statement\n\n$A \\implies B$\n\n## Assumptions and conventions\n\nOriginal hypothesis.\n\n## Notes\n\nMy comment.\n';
test('old reference and new transcription use the same top-level headings',()=>{
 const next=L.normalizeResult(legacy,metadata);
 for(const raw of [next,L.create({title:'Example',text:'Test'})]){
  assert.deepEqual(L.sections(raw).filter(h=>h.level===2).map(h=>h.title),['Statement','My work','Source']);
 }
 assert.equal(L.published(next),L.published(legacy));
 assert.match(next,/selection: suggested\ntranscription_status: checked/);
 assert.equal(L.section(next,'My work'),'My comment.');
 assert.match(L.section(next,'Source'),/paper.pdf#page=2/);
 assert.equal(L.section(next,'Assumptions and conventions'),'Original hypothesis.');
});
test('adapting a populated note preserves wording, custom sections and proof text on repeat',()=>{
 const raw=legacy+'\n## Modified statement and assumptions\n\nTry C under A.\n\n## My proof or argument\n\nUse Lemma 4.\n\n## Open questions\n\nWhat if x=0?';
 const next=L.normalizeResult(raw,metadata,'adaptation');
 assert.equal(L.proposed(next),'Try C under A.');
 assert.equal(L.section(next,'Changed assumptions'),'');
 assert.equal(L.section(next,'Proof changes'),'Use Lemma 4.');
 assert.equal(L.section(next,'Open questions'),'What if x=0?');
 assert.equal(L.normalizeResult(next,metadata,'adaptation'),next);
 assert.equal(L.published(next),L.published(raw));
});
test('upgrade preserves fenced headings and avoids silently merging conflicting sections',()=>{
 const raw=legacy.replace('My comment.','~~~\n## Source\n~~~');
 assert.match(L.normalizeResult(raw,metadata,'adaptation'),/~~~\n## Source\n~~~/);
 assert.throws(()=>L.normalizeResult(legacy+'\n## Notes\nMore',metadata),/Duplicate/);
});
test('new and upgraded adaptations keep one editable line below each draft heading',()=>{
 for(const raw of [L.createWorkspace({title:'T',usage:'adaptation'}),L.normalizeResult(legacy,metadata,'adaptation')]){
  const lines=raw.split('\n');
  for(const title of ['Proposed statement','Changed assumptions','Proof changes']){
   const heading='### '+title;
   assert.equal(lines.filter(x=>x===heading).length,1);
   assert.equal(lines[lines.indexOf(heading)+1],'');
  }
 }
});
test('compaction and adaptation preserve BOM, Windows line endings and fenced examples',()=>{
 const raw='\uFEFF'+(legacy+'\n## Open questions\n\n').replace(/\n/g,'\r\n');
 const compact=L.compact(raw),next=L.normalizeResult(raw,metadata,'adaptation');
 for(const result of [compact,next]){
  assert(result.startsWith('\uFEFF---\r\n'));
  assert(!/(?<!\r)\n/.test(result));
  assert.equal(L.published(result),L.published(legacy));
 }
 assert(!compact.includes('## Open questions'));
 assert.equal(L.normalizeResult(next,metadata,'adaptation'),next);
 const example='## Statement\n~~~text\n~~~other\n## Notes\nexample\n~~~\n## My work\n';
 assert.deepEqual(L.sections(example).map(s=>s.title),['Statement','My work']);
 assert(L.published(example).includes('## Notes'));
});
