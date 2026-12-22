const test=require('node:test'),assert=require('node:assert/strict');
const {index,filter}=require('../src/math-library');
const {workIndex}=require('../src/comparison');
const G=require('../src/proof-graph');
const entry=(id,extras={})=>({title:id,type:'result',kind:'lemma',m:{id,type:'research-result',selection:'accepted',...extras}});
const items=entries=>workIndex(index(entries),entries);
test('Work filters ignore empty templates and separate questions from drafts and saved notes',()=>{
 const empty={...entry('empty'),parts:{'my work':'### Notes\n'},ownText:'# Title'};
 const draft=entry('draft',{result_usage:'adaptation'});
 const open={...entry('question'),hasQuestions:true},done={...open,...entry('done'),resolved:true};
 const note={...entry('note'),parts:{'my work':'My argument'}};
 const rows=items([empty,draft,open,done,note]);
 assert.equal(filter(rows,{work:'any'}).length,4);
 for(const [work,expected] of [['notes',note],['open',open],['resolved',done],['draft',draft]])
  assert.deepEqual(filter(rows,{work}).map(r=>r.entry),[expected]);
});
test('Saved dependencies show both directions, stale links and a changed decision without writing notes',()=>{
 const a=entry('A'),b=entry('B');
 G.apply(a.m,[{target:'r:B',status:'direct',assumptions:'compact',stamp:G.stamp(b)}]);
 const before=structuredClone([a,b]);
 const rows=items([a,b]);
 assert.deepEqual(filter(rows,{work:'proof'}).length,2);
 assert.deepEqual(rows[1].work.used,['A']);assert.match(rows[0].work.links[0].text,/Use directly.*compact/);
 assert.equal(filter(rows,{work:'check'}).length,0);
 assert.deepEqual([a,b],before);
 b.statement='different';assert.equal(filter(items([a,b]),{work:'check'}).length,1);
 assert.match(items([a])[0].work.links[0].text,/unavailable/);
 a.m.proof_dependencies='malformed';
 assert.equal(filter(items([a,b]),{work:'check'}).length,1);
});
