const test=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module');
const orig=Module._load;
Module._load=function(id,...args){return id==='obsidian'?{Modal:class{},loadPdfJs:async()=>{}}:orig.call(this,id,...args)};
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
test('Dense PDFs index notes once and distinguish named, legacy and page-local marks',()=>{
 let reads=0;
 const annotations=Array.from({length:600},(_,i)=>mark(1+i%20,i+'R','name-'+i));
 const notes=annotations.map((a,i)=>({get source_page(){reads++;return a.page;},
  annotation_id:a.id,pdf_annotation_nm:i%2?'new-'+i:a.nm}));
 const {aw,state}=fixture(annotations);
 assert.deepEqual(aw.bareHighlights(state,notes),annotations.filter((_,i)=>i%2));
 assert(reads<=2*notes.length,'read page '+reads+' times');
 const extra=[mark(1,'7R','new'),mark(1,'8R','old'),mark(1,'9R'),mark(2,'7R','new'),mark(2,'9R')];
 const linked=[{source_page:1,pdf_annotation_nm:'new',annotation_external_id:'old',annotation_id:'8R'},
  {source_page:1,annotation_id:'9R'},{source_page:2,annotation_external_id:'new'}];
 assert.deepEqual(aw.bareHighlights({annotations:extra},linked),[extra[1],extra[4]]);
});
function pdfFixture(t,n){
 const before=global.window;
 t.after(()=>{if(before===undefined)delete global.window;else global.window=before;});
 const file={path:'Papers/Orbit.pdf',extension:'pdf'};
 const stats={pageLookups:0,opened:[],cleaned:0,closed:0,loads:0};
 const marks=Array.from({length:n},(_,i)=>({subtype:'/Highlight',get page(){stats.pageLookups++;return n-i;},id:(n-i)+'R'}));
 const {aw,state}=fixture(marks),bytes=Buffer.from('Fictional PDF');
 aw.app=aw.plugin.app={vault:{getAbstractFileByPath:path=>path===file.path?file:null,readBinary:async()=>bytes}};
 state.currentHash=require('node:crypto').createHash('sha256').update(bytes).digest('hex');
 aw.plugin.pdfAnnotations.data.pdfStates[file.path]=state;
 aw.plugin.pdfAnnotations.deletions={versionForState:()=>state.version};
 const doc={destroy:async()=>stats.closed++,getPage:async page=>{
  stats.opened.push(page);
  return {getAnnotations:async()=>[{subtype:'Highlight',id:page+'R',rect:[0,0,10,10]}],
   getTextContent:async()=>({items:[]}),cleanup:()=>stats.cleaned++};
 }};
 global.window={pdfjsLib:{getDocument(){stats.loads++;return {promise:Promise.resolve(doc)};}}};
 return {stats,aw,file,doc};
}
test('A many-page highlight list groups IDs once, releases pages and preserves order',async t=>{
 const {stats,aw,file}=pdfFixture(t,160);
 const rows=await aw.highlightRows(file,'one',[],true);
 assert.deepEqual(rows.map(r=>r.page),Array.from({length:160},(_,i)=>i+1));
 assert.equal(stats.opened.length,160);assert.equal(stats.closed,1);
 assert(stats.pageLookups<=160*4,'scanned marker pages '+stats.pageLookups+' times');
 assert.equal(stats.cleaned,160);
});
test('Cancelling a highlight search stops the next page and frees the document',async t=>{
 const {stats,aw,file}=pdfFixture(t,24);
 const result=await aw.highlightRows(file,'one',[],true,()=>stats.opened.length<2);
 assert.equal(stats.opened.length,2);assert.equal(result,undefined);
 assert.equal(stats.cleaned,2);assert.equal(stats.closed,1);
});
test('Cancelling during a file read skips PDF.js and a page error releases both resources',async t=>{
 const {aw,file,stats,doc}=pdfFixture(t,3);
 let active=true;const original=aw.app.vault.readBinary;
 aw.app.vault.readBinary=async()=>{active=false;return original();};
 await aw.highlightRows(file,'one',[],true,()=>active);
 assert.equal(stats.loads,0);
 const page=doc.getPage;
 doc.getPage=async n=>({...await page(n),getTextContent:async()=>{throw Error('Broken text stream');}});
 await assert.rejects(aw.highlightRows(file,'one',[],true),/Broken text stream/);
 assert.equal(stats.cleaned,1);assert.equal(stats.closed,1);
});
test('A rejected PDF load releases its task while preserving the original failure',async t=>{
 const {aw,file}=pdfFixture(t,2);
 const invalid=Error('Truncated test PDF');let cleaned=0;
 window.pdfjsLib.getDocument=()=>({promise:Promise.reject(invalid),destroy:async()=>{cleaned++;throw Error('worker already closed');}});
 await assert.rejects(aw.readPdf(file),e=>e===invalid);
 await assert.rejects(aw.highlightRows(file,'one',[],true),e=>e===invalid);
 assert.equal(cleaned,2);
});
