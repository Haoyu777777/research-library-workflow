const {test}=require('node:test'),assert=require('node:assert/strict');
const {index,filter,topics}=require('../src/math-library');
const sample={type:'annotation',kind:'definition',title:'Definition of Cᵢ',projectIDs:['exp'],authors:'Example',parent:{title:'Sample article'},m:{source_page:9,math_topics:['Spectral gap','Groups']}};
test('Topic, math notation, author, kind, project and page filters combine',()=>{
 const rows=index([sample]);assert.equal(filter(rows,{query:'C_i Example p9',topic:'spectral gap',project:'exp',kind:'definition'}).length,1);
 for(const q of [{topic:'exp'},{kind:'theorem'},{project:'other'},{view:'pinned'}])assert.equal(filter(rows,q).length,0);
});
test('Untyped title matches and suggestions require review, dismissed drafts stay hidden',()=>{
 const result=selection=>({...sample,type:'result',m:{selection}});
 const rows=index([{...sample,kind:'comment'},{...sample,kind:'question'},result('accepted'),result('suggested'),result('dismissed')]);
 assert.deepEqual(filter(rows).map(x=>x.entry.m.selection),['accepted']);assert.deepEqual(filter(rows,{view:'review'}).map(x=>x.review).sort(),['Suggested result','Title match']);
});
test('No edits or duplicates from metadata, no conversion of unrelated paper titles',()=>{
 const m={math_topics:'Groups, groups, Rings',tags:['#Rings','Graph theory']};
 assert.equal(topics(m).length,3);const items=[{...sample,m,type:'paper'},sample];const copy=structuredClone(items);
 assert.equal(index(items).length,1);assert.deepEqual(items,copy);
});
test('Pinned results retain source page order and adaptation text',()=>{
 const rows=index([14,2].map(source_page=>({...sample,type:'result',pinned:true,proposedStatement:'New hypothesis',m:{selection:'accepted',source_page}})));
 assert.deepEqual(filter(rows,{view:'pinned',query:'hypothesis',topic:':none'}).map(x=>x.entry.m.source_page),[2,14]);
});
test('Title matches avoid fragments and respect an explicit keep-as-comment decision',()=>{
 const items=['Theorem 1.1','lemma will','theorem is','Definition of G','Corollary B','Proof, based on X'].map(title=>({...sample,kind:'comment',title}));
 items.push({...sample,kind:'comment',m:{math_title_ignored:sample.title}});
 assert.deepEqual(index(items).map(x=>x.entry.title).sort(),['Corollary B','Definition of G','Theorem 1.1']);
});
test('Use only the parenthetical attribution of the exact result in its own passage',()=>{
 const {heading}=require('../src/math-library');
 assert.equal(heading('Theorem 9.1','Theorem 9.1 (Zig-Zag Theorem). Let…','theorem'),'Theorem 9.1 · Zig-Zag Theorem');
 for(const s of ['Theorem 9.12 (Wrong)','Definition 9.1 (Other)','Theorem 9.1 holds for (all x)'])assert.equal(heading('Theorem 9.1',s,'theorem'),'Theorem 9.1');
});
test('Home counts include classified comments, separate title matches and omit dismissed results',()=>{
 const {counts}=require('../src/math-library');
 const result=selection=>({...sample,type:'result',m:{selection}});
 assert.deepEqual(counts([]),{saved:0,review:0});
 assert.deepEqual(counts([sample,{...sample,kind:'comment'},result('accepted'),result('suggested'),result('dismissed')]),{saved:2,review:2});
});
