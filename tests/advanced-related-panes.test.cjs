const {target}=require('../src/reading-panes');
const test=require('node:test'),assert=require('node:assert/strict');
const pdf={path:'a.pdf',extension:'pdf'},note={path:'b.md',extension:'md'};
function setup(...cols){
 const root={},leaves=cols.map(([left,file,pinned=false])=>{
  const containerEl={getBoundingClientRect:()=>({left,width:400})};
  return {parent:{containerEl,children:[]},getRoot:()=>root,getViewState:()=>({pinned}),view:{file,containerEl,getViewType:()=>file.extension==='pdf'?'pdf':'markdown'}};
 });
 const w={rootSplit:root,activeLeaf:leaves[0],iterateAllLeaves:fn=>leaves.forEach(fn),createLeafBySplit:(leaf,dir,before)=>({leaf,dir,before}),createLeafInParent:parent=>({parent})};
 return {w,leaves};
}
test('The original pane stays in place when adding a PDF or note',()=>{
 for(const [f,newFile,before] of [[note,pdf,true],[pdf,note,false]]){
  const {w,leaves}=setup([10,f]);
  assert.deepEqual(target(w,newFile),{leaf:leaves[0],dir:'vertical',before});
 }
});
test('Use screen position, reuse the middle PDF pane and send comments to the rightmost group',()=>{
 const {w,leaves:[right,left,middle]}=setup([800,note],[0,note],[400,pdf]);
 assert.equal(target(w,pdf),middle);
 assert.equal(target(w,note),right);
 assert.equal(target(w,note,{fresh:true}).parent,right.parent);
 assert.notEqual(target(w,pdf).parent,left.parent);
});
test('A pinned reader stays open and a reversed layout adds tabs on the desired sides',()=>{
 const {w,leaves:[left,right]}=setup([0,pdf,true],[500,note]);
 const next=target(w,{path:'b.pdf',extension:'pdf'});
 assert.notEqual(next,left);assert.equal(next.parent,left.parent);
 const rev=setup([500,pdf],[0,note]);
 assert.equal(target(rev.w,note).parent,rev.leaves[0].parent);
 assert.equal(target(rev.w,pdf).parent,rev.leaves[1].parent);
});
