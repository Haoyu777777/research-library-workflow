const {test}=require('node:test'),assert=require('node:assert/strict'),status=require('../src/result-status'),layout=require('../src/result-layout');
const raw='# Lemma\n\n## Statement\n\nFor $n>2$, $f(n)>0$.\n\n## My work\n\nMy proof.\n';
test('A changed source statement requires rechecking but personal work does not',()=>{const m=status.checkUpdates(layout.published(raw),true);assert.equal(status.transcriptionState(m,layout.published(raw)),'checked');assert.equal(status.transcriptionState(m,layout.published(raw.replace('n>2','n>1'))),'changed');assert.equal(status.transcriptionState(m,layout.published(raw.replace('My proof.','### Proposed statement\nChanged assumptions.\n### Proof changes\nNew proof.'))),'checked');});
test('Legacy checked records remain untouched and are not silently bound to current text',()=>{const m={transcription_status:'checked',mathematical_status:'not-verified'},before=JSON.stringify(m);assert.equal(status.transcriptionState(m,'Current statement'),'legacy');assert.match(status.summary(m,'Current statement'),/recheck/);assert.equal(JSON.stringify(m),before);});
test('Legacy Published statement headings and line endings have the same checking semantics',()=>{const old=raw.replace('## Statement','## Published statement').replace('## My work','## Notes'),m=status.checkUpdates(layout.published(old),true);assert.equal(status.transcriptionState(m,layout.published(old.replace(/\n/g,'\r\n'))),'checked');});
test('An empty statement cannot be marked checked and clearing a check removes its binding',()=>{assert.throws(()=>status.checkUpdates('  ',true),/Write the source statement/);assert.deepEqual(status.checkUpdates('Text',false),{transcription_status:'unchecked',transcription_statement_hash:null});});

test('result details do not repeat the toolbar summary and retain warnings',()=>{
 const labels=[];
 const el={createEl(tag,{text}={}){if(text)labels.push(text);return this;}};
 const meta={selection:'accepted',origin:'ai-transcription',ai_uncertainties:['Check the exponent']};
 status.render(el,meta,'sample');
 assert(!labels.includes(status.summary(meta,'sample')));
 assert(labels.includes('Details')&&labels.includes('Check the exponent'));
});
