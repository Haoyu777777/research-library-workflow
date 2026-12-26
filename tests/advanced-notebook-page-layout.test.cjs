const test=require('node:test'),assert=require('node:assert/strict');
const {blankRanges,annotationBody,proofPosition}=require('../src/page-layout');
const {forSource}=require('../src/math-library');
const questions=require('../src/question-status');
const path='Annotations/p.md',body=annotationBody('Example','excerpt.png');
test('Annotation inputs share the same compact template and safely quote an imported comment',()=>{
 assert.match(body,/## Source passage\n\n!\[\[excerpt.png\]\]\n\n## My thoughts/);
 assert.doesNotMatch(body,/typed comment|Questions to check|proof ideas|original comment/);
 const text='First\n```\n## Questions to check\n![[external]]';
 const original=annotationBody('Example','excerpt.png',text);
 assert(original.includes('````text\n'+text+'\n````'));
 assert.deepEqual(blankRanges(path,original),[]);
});
test('Only exact blank legacy sections are hidden, with no change to user prose or fenced examples',()=>{
 const old=body+'## Your original comment\n\n*No typed comment was attached.*\n\n## Questions to check\n\n## Possible changes / proof ideas\n';
 const r=blankRanges(path,old);assert.equal(r.length,3);
 assert.deepEqual(blankRanges('Notes/sample.md',old),[]);
 assert.equal(blankRanges(path,old+'Proof').length,2);
 assert.equal(blankRanges(path,questions.insert(old).text).length,3);
 assert.equal(blankRanges(path,old.replace('attached.*','attached.*\nAdditional note')).length,2);
 assert.equal(blankRanges(path,old.replace('check\n','check\nQuestion\n')).length,2);
 assert.deepEqual(blankRanges(path,body+'```text\n## Questions to check\n```'),[]);
 const paper='# Example\n\n```research-library\npaper\n```\n\n## Notes\n\nAdd your own project-specific reason here.\n\n## Annotations';
 assert.equal(blankRanges('References/a.md',paper).length,1);
 assert.equal(blankRanges('References/a.md',paper.replace('## Annotations','User text')).length,0);
});
test('Proof idea insertion is repeatable and refuses to append inside an unfinished block',()=>{
 for(const s of [body,body.trim(),body+'## Possible changes / proof ideas']){
 const pos=proofPosition(s),next=s+(pos.add||'');
 assert.equal(next.split('## Possible changes / proof ideas').length,2);
 assert(!proofPosition(next).add);
 assert.equal(next.split('\n')[pos.line],'');
 }
 assert.throws(()=>proofPosition(body+'$$\nx+y'));
 assert.throws(()=>proofPosition(body+'```text\nexample'));
});
test('Paper results are restricted to the selected PDF edition',()=>{
 const m={source_pdf:'a.pdf',source_sha256:'A'},a={entry:{m}},b={entry:{m:{...m,source_sha256:'B'}}};
 assert.deepEqual(forSource([a,b],m),[a]);assert.deepEqual(forSource([a,b],{}),[]);
});
test('proof insertion and empty prompts use the note’s existing Windows line endings',()=>{
 const raw=body.replace(/\n/g,'\r\n');
 assert.equal(proofPosition(raw).add,'## Possible changes / proof ideas\r\n\r\n');
 assert.equal(blankRanges(path,raw+'## Open questions\r\n').length,1);
});

test('YAML comments never become question or proof headings with BOM or CRLF',()=>{
 const {rewriteHeader}=require('../src/library-writes');
 for(const bom of ['','\uFEFF'])for(const eol of ['\n','\r\n']){
  const header=bom+['---','## Open questions','## Possible changes / proof ideas','title: Orbit','---',''].join(eol);
  const body=['','# Orbit','','## Open questions','Finite?',''].join(eol);
  const raw=header+body;
  assert.equal(questions.insert(raw).at,raw.indexOf(eol+'Finite?'));
  assert.equal(proofPosition(raw).insertAt.line,raw.split(eol).length-1);
  assert.equal(rewriteHeader(raw,'---\ntitle: Ring\n---\n\n'),bom+['---','title: Ring','---',''].join(eol)+body);
 }
});
