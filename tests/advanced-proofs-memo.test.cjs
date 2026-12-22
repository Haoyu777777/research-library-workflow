const test=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module');
test('the editable dependency field typesets saved math and hides the preview for plain text',async()=>{
 const original=Module._load,rendered=[];
 Module._load=function(id,...args){
  if(id==='obsidian')return {Modal:class{open(){}},renderMath:(tex,display)=>{rendered.push([tex,display]);return {};},finishRenderMath(){}};
  return original.call(this,id,...args);
 };
 try{
  const ProofTracker=require('../src/proof-tracker');
  const file={path:'Notes/Proof.md'},entry={type:'note',m:{type:'research-note',id:'proof'},file};
  const tracker=new ProofTracker({app:{vault:{getAbstractFileByPath:()=>file}},addCommand(){},register(){},
   pdfAnnotations:{deletions:{flushNote(){}}},searchReview:{indexFile(){},references:()=>[],records:new Map([[file.path,entry]]),entry:()=>entry}});
  await tracker.open(file);
  const preview={empty(){},addClass(){},appendChild(){},ownerDocument:{createTextNode:x=>x}};
  const box={createEl:()=>({createEl:()=>({})}),createDiv:()=>preview};
  tracker.modal.editMemo(box,{assumptions:'Bound $x$.\n$$y$$'},'Test');
  assert.equal(preview.hidden,false);
  assert.deepEqual(rendered,[['x',false],['y',true]]);
  tracker.modal.editMemo(box,{assumptions:'Check the hypotheses'},'Test');
  assert.equal(preview.hidden,true);
 }finally{Module._load=original;}
});
