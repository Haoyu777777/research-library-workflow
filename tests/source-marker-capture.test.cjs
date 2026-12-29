const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),layout=require('../src/result-layout');
function load(name){const module={exports:{}};vm.runInNewContext(fs.readFileSync(require.resolve('../src/'+name),'utf8'),{module,Buffer,AbortController,require:id=>id==='obsidian'?{Modal:class{},parseYaml:JSON.parse}:id==='./result-layout'?layout:require('node:module').createRequire(require.resolve('../src/'+name))(id)});return module.exports;}
function fixture(stable){const note={path:'Annotations/a.md',basename:'Passage'},pdf={path:'Papers/p.pdf',basename:'Paper'},image={path:'Assets/Excerpts/a.png'},reference={path:'References/p.md'},m={type:'research-annotation',source_pdf:pdf.path,source_sha256:'v1',source_page:1,annotation_id:'5R',source_link:pdf.path+'#page=1&annotation=5R',excerpt_image:image.path,...(stable?{pdf_annotation_nm:stable}:{})},files=[note,pdf,image,reference],saved=[],plugin={app:{vault:{adapter:{},getAbstractFileByPath:p=>files.find(f=>f.path===p),readBinary:async()=>Buffer.from([137,80,78,71,13,10,26,10])}},referenceFor:()=>reference,projects:{ids:()=>['research'],all:()=>[{id:'research'}]},pdfAnnotations:{data:{annotationLinks:{[note.path]:{status:'active'}}},deletions:{flushNote:async()=>{},reconcile:async()=>{}},versionFor:async()=> 'v1',io:{read:async(_p,cb)=>cb({getPageCount:()=>1})}},paperInfo:()=>({file:pdf,path:pdf.path}),naming:{createResult:async(fields)=>{saved.push(fields);return {path:'Results/r.md'};}},searchReview:{indexFile:async()=>{},emit(){}}};plugin.app.vault.read=async()=>`---\n${JSON.stringify({type:'paper'})}\n---\n`;const service=new (load('transcription'))(plugin,{auth:{}});service.fields=async f=>f===note?m:{title:'Paper'};plugin.transcription=service;return {plugin,service,note,reference,saved};}
for(const stable of [null,'stable-a'])test('New result captures '+(stable?'a genuine stable marker':'no false stable marker from a PDF object ID'),async()=>{const {plugin,service,note,reference,saved}=fixture(stable),snapshot=await service.snapshot(note);assert.equal(snapshot.marker,stable||'5R');assert.equal(snapshot.stableMarker,stable);await service.saveDraft({snapshot,title:'Lemma',kind:'lemma',text:'A statement.'});const workflow=new (load('result-workflow'))(plugin);await workflow.performSave({id:'r',title:'Lemma',usage:'direct',kind:'lemma',project:'research',reference:reference.path,page:'1',context:{snapshot,reference:reference.path}});assert.equal(saved.length,2);for(const fields of saved)if(stable)assert.equal(fields.source_annotation_marker,stable);else assert(!Object.hasOwn(fields,'source_annotation_marker'));});

test('manual results do not attach a stale reference or a different PDF edition',async()=>{
 for(const change of ['version','move','replace','edit']){
  const {plugin,reference,saved}=fixture('blue'),vault=plugin.app.vault;
  const source={type:'paper',source_pdf:'Papers/p.pdf',source_sha256:'v1'};
  reference.extension='MD';
  vault.read=async()=>'---\n'+JSON.stringify(source)+'\n---\n';
  plugin.pdfAnnotations.versionFor=async pdf=>{
   if(change==='move')reference.path='References/Renamed.MD';
   if(change==='edit')source.source_pdf='Papers/Other.pdf';
   if(change==='replace'){
    const prior=vault.getAbstractFileByPath;
    vault.getAbstractFileByPath=path=>path===pdf.path?{...pdf}:prior(path);
   }
   return change==='version'?'v2':'v1';
  };
  const workflow=new (load('result-workflow'))(plugin);
  await assert.rejects(workflow.performSave({id:'r',title:'Orbit',usage:'direct',kind:'lemma',project:'research',
   reference:reference.path,page:'1'}),/changed|moved|version|edition/i);
  assert.deepEqual(saved,[]);
 }
});
test('a source made private during the last image read cannot reach local generation',async()=>{
 for(const what of ['reference','note']){
  const {plugin,service,note}=fixture('blue'),vault=plugin.app.vault;
  let checking=false,localOnly=false;
  const fields=service.fields,read=vault.readBinary,calls=[];
  service.fields=async file=>{
   const m=file===note?await fields(note):{title:'Orbit',record_kind:'reading',source_pdf:'Papers/p.pdf',source_sha256:'v1'};
   return {...m,...(localOnly&&(what==='note')===(file===note)?{local_processing_only:true}:{})};
  };
  vault.readBinary=async file=>{if(checking)localOnly=true;return read(file);};
  const snapshot=await service.snapshot(note);
  assert(snapshot.readingSource&&!snapshot.localOnly);
  plugin.app.loadLocalStorage=()=> 'orbit';
  service.auth=new (require('../src/local-vision'))(plugin.app,async route=>{
   calls.push(route);
   if(route==='tags')return {models:[{name:'orbit'}]};
   if(route==='show'){checking=true;return {capabilities:['vision']};}
   return {done:true,response:'{}'};
  });
  await assert.rejects(service.generate(snapshot),/private|changed|unverified/i);
  assert.deepEqual(calls,['tags','show']);
 }
});
test('a draft cannot retain an old reference or attach AI output to an unverified edition',async()=>{
 for(const cause of ['moved','unverified']){
  const {service,note,reference,saved}=fixture('blue');
  const fields=service.fields;
  let verified=true;
  service.fields=f=>f===note?fields(f):{record_kind:'reading',source_pdf:'Papers/p.pdf',source_sha256:verified?'v1':'different'};
  const snapshot=await service.snapshot(note);
  if(cause==='moved')reference.path='References/Reassigned.md';
  else verified=false;
  await assert.rejects(service.saveDraft({snapshot,title:'Orbit',kind:'lemma',text:'One statement.',
   generated:cause==='unverified'?{model:'orbit'}:null}),/changed|reopen|unverified/i);
  assert.equal(saved.length,0);
 }
});
test('transcription never reads the image after a source or excerpt moves during edition checks',async()=>{
 for(const what of ['note','image','unload']){
  const {plugin,service,note}=fixture('blue'),vault=plugin.app.vault;
  const image=vault.getAbstractFileByPath('Assets/Excerpts/a.png');
  let reads=0;
  vault.readBinary=async()=>{reads++;return Buffer.from([137,80,78,71,13,10,26,10]);};
  plugin.pdfAnnotations.versionFor=async()=>{
   if(what==='unload')plugin.disposed=true;
   else if(what==='note')note.path='Other/Orbit.md';
   else image.path='Other/Orbit.png';
   return 'v1';
  };
  await assert.rejects(service.snapshot(note),/changed|closed|moved/);
  assert.equal(reads,0);
 }
});
test('a replaced source note cannot be read or flushed from the transcription command',async()=>{
 const {plugin,note,service}=fixture('blue');
 let flushed=0;
 plugin.pdfAnnotations.deletions.flushNote=async()=>{flushed++;};
 await assert.rejects(service.snapshot({...note}),/available|changed/);
 assert.equal(flushed,0);
});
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
