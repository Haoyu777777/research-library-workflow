const test=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module');
const orig=Module._load;
Module._load=function(id,...args){return id==='obsidian'?{Modal:class{}}:orig.call(this,id,...args)};
const Workflow=require('../src/annotations');
Module._load=orig;
const mark=(page,id,nm)=>({subtype:'/Highlight',page,id,nm});
function fixture(annotations){
 const state={version:'one',annotations};
 const plugin={fields:m=>m,pdfAnnotations:{data:{pdfStates:{paper:state}}}};
 return {aw:new Workflow(plugin),state};
}
test('Counts and the combined list exclude linked highlights, including renumbered ones',()=>{
 const {aw,state}=fixture([mark(1,'7R','a'),mark(2,'8R'),mark(3,'9R','b'),{subtype:'/Text'}]);
 const notes=[{source_page:1,annotation_id:'2R',pdf_annotation_nm:'a'},{source_page:2,annotation_id:'8R'}];
 assert.deepEqual(aw.bareHighlights(state,notes).map(a=>a.id),['9R']);
 assert.equal(aw.counts('paper','one',notes),'2 comments · 1 highlight');
 assert.equal(aw.counts('paper','one',[]),'3 highlights');
});
test('Only the matching edition supplies counts, missing data keeps the index accessible',()=>{
 const {aw}=fixture([mark(1,'9R','old')]);
 assert.equal(aw.counts('paper','two',[]),'Comments and highlights');
 assert.equal(aw.counts('missing','one',[]),'Comments and highlights');
 assert.equal(aw.counts('paper','one',[{source_page:1,annotation_external_id:'old'}]),'1 comment');
 assert.equal(fixture([]).aw.counts('paper','one',[]),'');
});
