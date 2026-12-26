const test=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module');
test('the editable dependency field typesets saved math and hides the preview for plain text',async()=>{
 const original=Module._load,rendered=[];
 Module._load=function(id,...args){
  if(id==='obsidian')return {Modal:class{open(){} close(){}},renderMath:(tex,display)=>{rendered.push([tex,display]);return {};},finishRenderMath(){}};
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
test('drawing a changed adaptation keeps navigation enabled until explicit review',async()=>{
 const original=Module._load,G=require('../src/proof-graph');
 Module._load=function(id,...args){return id==='obsidian'?{Modal:class{open(){} close(){}}}:original.call(this,id,...args);};
 let Tracker;
 try{Tracker=require('../src/proof-tracker');}finally{Module._load=original;}
 const note=id=>({type:'note',kind:'lemma',title:id,path:id,file:{path:id},m:{type:'research-note',id}});
 const owner=note('proof'),source=note('lemma'),entries=new Map([[owner.path,owner],[source.path,source]]);
 owner.m.proof_dependencies=[{target:'n:lemma',status:'adapt',assumptions:'finite',stamp:G.stamp(source)}];
 source.statement='Changed';
 let select,opened;const labels=[];
 function el(tag,opts={}){
  const element={createEl:el,createDiv:el,empty(){},focus(){},setText(){},addClass(){},remove(){}};
  if(tag==='select')select=element;
  if(tag==='option')labels.push(opts.text);
  return element;
 }
 const tracker=new Tracker({app:{vault:{getAbstractFileByPath:path=>entries.get(path).file}},addCommand(){},register(){},
  keepDialogOpen(){},button:()=>el(),open:path=>{opened=path;},pdfAnnotations:{deletions:{flushNote(){}}},
  searchReview:{indexFile(){},references:()=>[],records:entries,entry:path=>entries.get(path)}});
 async function draw(){
  await tracker.open(owner.file);
  const t=tracker.modal;
  t.modalEl=el();t.titleEl=el();t.contentEl=el();t.editMemo=()=>{};
  t.onOpen();t.draw();return t;
 }
 const first=await draw();
 assert.deepEqual(first.list,owner.m.proof_dependencies);assert.equal(first.saveButton.disabled,true);
 assert.ok(labels.includes('Previously: Needs adaptation'));first.visit(source);assert.equal(opened,source.path);
 const next=await draw();
 select.value='adapt';select.onchange();
 assert.equal(next.list[0].stamp,G.stamp(source));assert.equal(next.saveButton.disabled,false);
 select.value='check';select.onchange();assert.ok(!('stamp' in next.list[0]));
 assert.equal(owner.m.proof_dependencies[0].status,'adapt');
});
test('Connections preserves padded memos and refuses to rewrite orphaned ones',async()=>{
 const original=Module._load;
 Module._load=function(id,...args){return id==='obsidian'?{Modal:class{}}:original.call(this,id,...args);};
 let Connections;
 try{Connections=require('../src/result-connections');}finally{Module._load=original;}
 const file={path:'Results/Cloud.md'},memo={target:' r:rain ',assumptions:'finite',status:'adapt'};
 const m={type:'research-result',id:'cloud',uses_results:['rain '],proof_dependencies:[memo]};
 const service=new Connections({app:{vault:{getAbstractFileByPath:()=>file},fileManager:{processFrontMatter:(_,fn)=>fn(m)}},
  pdfAnnotations:{deletions:{flushNote(){}}},searchReview:{indexFile(){},emit(){}}});
 service.refresh=async()=>{};service.questionGroups=()=>new Map();
 service.rows=()=>[{file,m},{m:{id:'rain',selection:'accepted'}},{m:{id:'fog',selection:'accepted'}}];
 await service.apply(file,['rain'],['rain','fog'],'cloud');
 assert.deepEqual(m.proof_dependencies,[memo]);assert.deepEqual(m.uses_results,['rain','fog']);
 m.uses_results=['fog'];const before=structuredClone(m);
 await assert.rejects(service.apply(file,['fog'],[],'cloud'),/no matching/);
 assert.deepEqual(m,before);
});
