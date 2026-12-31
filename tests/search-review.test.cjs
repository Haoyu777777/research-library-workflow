const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {readFileSync}=require('node:fs');
const {createRequire}=require('node:module');
const {runInNewContext}=require('node:vm');
const SourceLinks=require('../src/source-links');

const filename=require.resolve('../src/search-review');
const localRequire=createRequire(filename);
const loaded={exports:{}};
runInNewContext(readFileSync(filename,'utf8'),{
 module:loaded,
 require:id=>id==='obsidian'?{Modal:class{}}:localRequire(id),
},{filename});
const SearchReview=loaded.exports;
const {makeEntry,enrich}=SearchReview;
const entry=(path,m,body='')=>makeEntry({path,basename:path.split('/').at(-1).replace(/\.md$/,'')},body,m);

test('Search inherits only the metadata of the recorded PDF edition',()=>{
 const sourcePdf='Papers/Article.pdf';
 const replacement=entry('References/Article.md',{source_pdf:sourcePdf,source_sha256:'new',author:'Replacement Author'});
 const original=entry('References/Original.md',{source_pdf:sourcePdf,source_sha256:'old',author:'Original Author'});
 const annotation=entry('Annotations/p0001 - Question.md',{
  type:'research-annotation',reference:replacement.path,source_pdf:sourcePdf,source_sha256:'old',
 });
 const result=entry('Results/Claim.md',{
  type:'research-result',reference:replacement.path,source_pdf:sourcePdf,source_sha256:'old',
 });
 const service=new SearchReview({app:{},projects:{ids:()=>[]}});
 for(const record of [replacement,original,annotation,result])service.records.set(record.path,record);

 assert.equal(service.entry(annotation.path).authors,'Original Author');
 assert.equal(service.entry(result.path).parent,original);
 assert.equal(service.search({q:'replacement',match:'author',target:'notes'}).length,0);
 service.records.delete(original.path);
 assert.equal(service.entry(annotation.path).parent,null);
 assert.equal(service.entry(result.path).parent,null);
});

test('Reference lookup handles legacy links and refuses ambiguous edition matches',()=>{
 const paper={path:'References/Original.md',m:{source_pdf:'Papers/original.pdf',source_sha256:'original'}};
 const duplicate={...paper,path:'References/Duplicate.md'};
 const legacy={path:'References/Legacy.md',m:{}};
 const source={source_pdf:paper.m.source_pdf,source_sha256:paper.m.source_sha256};
 assert.equal(SourceLinks.reference({reference:legacy.path},[legacy]),legacy);
 assert.equal(SourceLinks.reference({...source,reference:legacy.path},[legacy]),null);
 assert.equal(SourceLinks.reference({...source,reference:paper.path},[duplicate,paper]),paper);
 assert.equal(SourceLinks.reference(source,[paper,duplicate]),null);
 assert.equal(SourceLinks.reference({},[paper,legacy]),null);
});

test('Every question section contributes to review in heading order',()=>{
 const first='Why does $C_i$ depend on $i$?';
 const resolved={type:'research-annotation',question_status:'resolved',resolved_question_hash:createHash('sha256').update(first).digest('hex')};
 const review=body=>enrich(entry('Annotations/Question.md',resolved,body),null,[]);
 const ordinary=`## Questions to check\n\n\`\`\`research-library\nquestion-status\n\`\`\`\n\n${first}\n`;
 const examples='## Notes\n\n````md\n```md\n## Questions to check\nExample only.\n```\n````\n\n~~~md\n## Open questions\nAnother example.\n~~~\n';
 const nested='## My notes\n\n### Open questions\n\nCan we weaken the hypotheses?\n';
 const later='## Open questions\n\nHow does the bound change?\n';
 for(const eol of ['\n','\r\n']){
  const normalizeEol=body=>body.replace(/\n/g,eol);
  const sole=review(normalizeEol(ordinary+examples));
  assert.equal(sole.questionText,first);
  assert.equal(sole.resolved,true);
  const combined=review(normalizeEol(nested+ordinary+examples+later));
  assert.equal(combined.questionText,`Can we weaken the hypotheses?\n\n${first}\n\nHow does the bound change?`);
  assert.equal(combined.resolved,false);
 }
});

test('A checked statement with an embedded diagram stays checked until the statement changes',()=>{
 const statement='Neighbors have opposite colors.\n![[tree.png]]';
 const m={type:'research-result',selection:'accepted',...require('../src/result-status').checkUpdates(statement,true)};
 for(const heading of ['Statement','Published statement']){
  const review=text=>enrich(entry('Results/Color.md',m,'## '+heading+'\n'+text+'\n## My work\nOther work'),null,[]);
  assert.equal(review(statement).needsReview,false);
  assert.equal(review(statement.replace('tree.png','cycle.png')).needsReview,true);
 }
});

test('Saved results and suggestions are distinct even when dismissed drafts are visible',()=>{
 const rows=['accepted','suggested','dismissed'].map(selection=>enrich(entry('Results/'+selection+'.md',
  {type:'research-result',selection,title:'Coloring'}),null,[]));
 const show=(scope,includeDismissed=false)=>Array.from(SearchReview.queryEntries(rows,{q:'coloring',scope,includeDismissed}),e=>e.m.selection);
 assert.deepEqual(show('result',true),['accepted']);
 assert.deepEqual(show('suggestion'),['suggested']);
 assert.deepEqual(show('suggestion',true),['suggested','dismissed']);
 assert.deepEqual(show('*').sort(),['accepted','suggested']);
});

test('Search respects explicit sort order with keywords and still ranks by default',()=>{
 const rows=[['Graph coloring',5,4],['New note',3,9],['Early note',1,1]].map(([title,source_page,modified])=>
  ({...enrich(entry('Annotations/'+title+'.md',{type:'research-annotation',title,source_page},'## My thoughts\nColoring'),
    {title:'Trees',m:{title:'Trees'}},[]),modified}));
 const pages=(sort,q='coloring')=>Array.from(SearchReview.queryEntries(rows,{q,sort}),e=>e.m.source_page);
 assert.deepEqual(pages('recent'),[3,5,1]);
 assert.deepEqual(pages('source'),[1,3,5]);
 assert.equal(pages('relevance')[0],5);
 assert.equal(pages(undefined)[0],5);
 assert.deepEqual(pages('relevance',''),[1,3,5]);
});
test('multiline questions keep both legacy Windows and LF resolutions until wording changes',()=>{
 const lines=['Is the bound sharp?','Does it depend on $n$?'];
 for(const saved of ['\r\n','\n'])for(const eol of ['\r\n','\n']){
  const m={type:'research-annotation',question_status:'resolved',resolved_question_hash:createHash('sha256').update(lines.join(saved)).digest('hex')};
  const text=['## Questions to check','',...lines].join(eol);
  const review=body=>enrich(entry('Annotations/Orbits.md',m,body),null,[]);
  assert(review(text).resolved);
  assert(!review(text+' Edited').resolved);
 }
});

test('Migrated source assumptions remain searchable and invalidate direct proof review',()=>{
 const layout=require('../src/result-layout'),G=require('../src/proof-graph'),map=require('../src/proof-map');
 const m={type:'research-result',id:'lemma',selection:'accepted',result_usage:'direct'};
 const raw=layout.normalizeResult('---\ntype: research-result\n---\n## Statement\nClaim\n## Assumptions and conventions\nFinite\n## Source\nCitation',m);
 const read=body=>entry('Results/Claim.md',m,body);
 const a=read(raw),b=read(raw.replace('Finite','Infinite'));
 const owner={type:'note',m:{type:'research-note',id:'proof'}};
 G.apply(owner.m,[{target:G.key(m),status:'direct',assumptions:'finite',stamp:G.stamp(a)}]);
 const review=e=>map(owner,G.graph([owner,e]));
 assert.equal(review(a).issues,0);
 assert.equal(review(b).rows[1].state,'Source changed');
 assert.equal(review(read(raw.replace('Citation','Moved'))).issues,0);
 assert.equal(SearchReview.math.find([SearchReview.math.record(b)],'Infinite').length,1);
 assert.equal(enrich(b,null,[]).fields.writing.includes('infinite'),true);
});
