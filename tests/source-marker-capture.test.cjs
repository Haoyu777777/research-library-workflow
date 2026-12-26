const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),layout=require('../src/result-layout');
function load(name){const module={exports:{}};vm.runInNewContext(fs.readFileSync(require.resolve('../src/'+name),'utf8'),{module,Buffer,AbortController,require:id=>id==='obsidian'?{Modal:class{},parseYaml:JSON.parse}:id==='./result-layout'?layout:require('node:module').createRequire(require.resolve('../src/'+name))(id)});return module.exports;}
function fixture(stable){const note={path:'Annotations/a.md',basename:'Passage'},pdf={path:'Papers/p.pdf',basename:'Paper'},image={path:'Assets/Excerpts/a.png'},reference={path:'References/p.md'},m={type:'research-annotation',source_pdf:pdf.path,source_sha256:'v1',source_page:1,annotation_id:'5R',source_link:pdf.path+'#page=1&annotation=5R',excerpt_image:image.path,...(stable?{pdf_annotation_nm:stable}:{})},files=[note,pdf,image,reference],saved=[],plugin={app:{vault:{adapter:{},getAbstractFileByPath:p=>files.find(f=>f.path===p),readBinary:async()=>Buffer.from([137,80,78,71,13,10,26,10])}},referenceFor:()=>reference,projects:{ids:()=>['research'],all:()=>[{id:'research'}]},pdfAnnotations:{data:{annotationLinks:{[note.path]:{status:'active'}}},deletions:{flushNote:async()=>{},reconcile:async()=>{}},versionFor:async()=> 'v1',io:{read:async(_p,cb)=>cb({getPageCount:()=>1})}},paperInfo:()=>({file:pdf,path:pdf.path}),naming:{createResult:async(fields)=>{saved.push(fields);return {path:'Results/r.md'};}},searchReview:{indexFile:async()=>{},emit(){}}};plugin.app.vault.read=async()=>`---\n${JSON.stringify({type:'paper'})}\n---\n`;const service=new (load('transcription'))(plugin,{auth:{}});service.fields=async f=>f===note?m:{title:'Paper'};plugin.transcription=service;return {plugin,service,note,reference,saved};}
for(const stable of [null,'stable-a'])test('New result captures '+(stable?'a genuine stable marker':'no false stable marker from a PDF object ID'),async()=>{const {plugin,service,note,reference,saved}=fixture(stable),snapshot=await service.snapshot(note);assert.equal(snapshot.marker,stable||'5R');assert.equal(snapshot.stableMarker,stable);await service.saveDraft({snapshot,title:'Lemma',kind:'lemma',text:'A statement.'});const workflow=new (load('result-workflow'))(plugin);await workflow.performSave({id:'r',title:'Lemma',usage:'direct',kind:'lemma',project:'research',reference:reference.path,page:'1',context:{snapshot,reference:reference.path}});assert.equal(saved.length,2);for(const fields of saved)if(stable)assert.equal(fields.source_annotation_marker,stable);else assert(!Object.hasOwn(fields,'source_annotation_marker'));});

test('foreign PNG is rejected before any bytes are read',async()=>{
 const {plugin,service,note}=fixture();
 (await service.fields(note)).excerpt_image='Personal/unrelated.png';
 plugin.app.vault.readBinary=()=>assert.fail('foreign image read');
 await assert.rejects(service.snapshot(note),/Assets\/Excerpts/);
});
test('transcription refuses resource links and executable fences while accepting formulas',()=>{
 const {validateText}=load('transcription');
 for(const raw of ['<meta http-equiv="refresh">','[x]( https://example.org)','[x](<https://example.org>)','[x](obsidian://open)','[x](file:///example)','[x](vbscript:foo)','<https://example.org>','~~~\nresearch-library\nhome\n~~~'])
  assert.throws(()=>validateText(raw),/Markdown/);
 assert.equal(validateText('$x<y$'),'$x<y$');
});

test('math function types remain valid while hidden resources fail closed',()=>{
 const {validateText}=load('transcription'),formula='$x < f: A \\to B$';
 assert.equal(validateText(formula),formula);
 for(const raw of ['[ref]: https://example.org','[x](https&#58;//example.org)','[x](ht\ttps://example.org)','&lt;img src=x&gt;'])
  assert.throws(()=>validateText(raw),/Markdown/);
});
test('inequalities, set builders and link functions remain valid mathematical prose',()=>{
 const {validateText}=load('transcription');
 for(const formula of ['$x<f: A \\to B$','$\\{k<n: k \\text{ odd}\\}$','For $x<y$, let $one = 1$.','$d<link(v)$','$x<y, y>z$'])
  assert.equal(validateText(formula),formula);
});
test('transcription rejects disguised URLs, HTML sources and reference definitions',()=>{
 const {validateText}=load('transcription');
 for(const text of ['[click][1]\n\n[1]: https://example.invalid','[x](&#x68;ttps://example.invalid)',
  '[x](java\tscript:alert(1))','[x](java&#10;script&colon;alert(1))','<picture><source srcset="a"></picture>',
  '<base href="other">','<form></form>','https://example.invalid','> [r]: local.png',
  '$\\href{local}{label}$','&lt;picture&gt;','<source>'])
  assert.throws(()=>validateText(text),/Markdown/,text);
});
