const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),geometry=require('../src/highlight-geometry');
const moduleRecovery={exports:{}};vm.runInNewContext(fs.readFileSync(require.resolve('../src/highlight-editing'),'utf8'),{module:moduleRecovery,require:id=>id==='./front-matter'?require('../src/front-matter'):id==='./library-discovery'?require('../src/library-discovery'):id==='./library-writes'?require('../src/library-writes'):id==='./highlight-geometry'?geometry:{Modal:class{},parseYaml:JSON.parse},crypto,TextEncoder});
function fixture(){const pdf={path:'Papers/p.pdf'},note={path:'Annotations/a.md'},image={path:'Assets/new.png'},m={type:'research-annotation',source_pdf:pdf.path,source_sha256:'v1',source_page:1,pdf_annotation_nm:'stable',annotation_id:'5R',excerpt_image:'Assets/old.png',capture_key:'old'},op={id:'op',pdf:pdf.path,note:note.path,version:'v1',page:1,nm:'stable',newNm:'stable',annotationId:'5R',previous:[[0,0,10,10]],rects:[[0,0,20,10]],rect:[0,0,20,10],oldExcerpt:m.excerpt_image,oldCaptureKey:'old',selection:{text:'Expanded passage',sourceLink:'Papers/p.pdf#page=1&selection=0,0,2,0'},stage:'pdf-saved'},state={body:'## Source passage\n![[Assets/old.png]]\n## My thoughts\nOriginal proof.',writes:0,rects:op.rects,saved:null},dict={context:{obj:v=>v},get:key=>key==='Subtype'?'/Highlight':key==='NM'?{decodeText:()=> 'stable'}:{asArray:()=>(state.quads||state.rects.flatMap(r=>[r[0],r[3],r[2],r[3],r[0],r[1],r[2],r[1]])).map(n=>({asNumber:()=>n}))}},owner={data:{highlightUpdateOperations:{op}},deletions:{ready:Promise.resolve(),save:async()=>{state.saved=JSON.parse(JSON.stringify(owner.data));},flushNote:async()=>{},remember:async()=>{}},versionFor:async()=> 'v1',find:()=>({dict}),install:()=>({read:async(_f,cb)=>cb({getPage:()=>({})}),process:async()=>{state.writes++;}})},plugin={pdfAnnotations:owner,app:{workspace:{trigger(){},getLeavesOfType:()=>[]},vault:{getAbstractFileByPath:p=>[pdf,note,image].find(f=>f.path===p),process:async(_n,fn)=>{state.body=fn(state.body);}}},results:()=>[],update:async(_n,fields)=>Object.assign(m,fields)},flow={plugin,app:plugin.app,created:new Map()},service=new moduleRecovery.exports(flow);service.fields=async()=>m;service.renderExcerpt=async()=>image.path;return {service,owner,op,state,m};}
test('A failed preview stays durable and resumes without rewriting the PDF or later thoughts',async()=>{const h=fixture();h.service.renderExcerpt=async()=>{throw Error('render failure');};await assert.rejects(h.service.finishOperation(h.op),/pending/);assert(h.state.saved.highlightUpdateOperations.op);h.state.body+='\nLater proof idea.';h.service.renderExcerpt=async()=> 'Assets/new.png';await h.service.finishOperation(h.op);assert(h.state.body.includes('Later proof idea.'));assert(h.state.body.includes('![[Assets/new.png]]'));assert.equal(h.state.writes,0);assert.equal(h.m.source_text,'Expanded passage');assert(!h.owner.data.highlightUpdateOperations.op);});
test('Retry after a partial note update is idempotent',async()=>{const h=fixture(),original=h.service.plugin.update;h.service.plugin.update=async(n,v)=>{if(v.source_quad_rects)throw Error('metadata failure');return original(n,v);};await assert.rejects(h.service.finishOperation(h.op));assert(h.state.body.includes('Assets/new.png'));h.service.plugin.update=original;await h.service.finishOperation(h.op);assert.equal((h.state.body.match(/Assets\/new.png/g)||[]).length,1);assert.equal(h.state.writes,0);});
test('A newer source version or changed highlight blocks recovery without overwriting it',async()=>{for(const changed of ['version','shape']){const h=fixture();if(changed==='version')h.owner.versionFor=async()=> 'v2';else h.state.rects=[[0,0,99,99]];await assert.rejects(h.service.finishOperation(h.op));assert(h.owner.data.highlightUpdateOperations.op);assert.equal(h.state.writes,0);assert(h.state.body.includes('Assets/old.png'));}});
test('An edited source-image link is kept and recovery remains pending',async()=>{const h=fixture();h.state.body=h.state.body.replace('Assets/old.png','Assets/my-custom.png');await assert.rejects(h.service.finishOperation(h.op),/image link was edited/);assert(h.state.body.includes('Assets/my-custom.png'));assert(h.owner.data.highlightUpdateOperations.op);});
test('Pending source and capture links follow file and folder renames without touching other sources',()=>{const h=fixture();assert(h.service.renamePending({path:'Papers/new.pdf'},'Papers/p.pdf'));assert.equal(h.op.pdf,'Papers/new.pdf');assert.equal(h.op.selection.sourceLink,'Papers/new.pdf#page=1&selection=0,0,2,0');assert(h.service.renamePending({path:'Comments'},'Annotations'));assert.equal(h.op.note,'Comments/a.md');assert(!h.service.renamePending({path:'Other'},'Papers/n'));});
test('Reshaping checks the original quad again inside the PDF writer',async()=>{
  const h=fixture(),io=h.owner.install();
  h.op.stage='prepared';
  h.op.previousQuads=[0,10,10,8,0,2,10,0];
  h.op.nextQuads=[0,10,20,10,0,0,20,0];
  h.state.quads=h.op.previousQuads;
  h.owner.activeVersions=new Map([[h.op.pdf,h.op.version]]);
  h.owner.install=()=>({...io,process:async(file,callback)=>{
    // This concurrent edit keeps the same bounding rectangle.
    h.state.quads=[0,10,10,9,0,1,10,0];
    await io.read(file,callback);
    h.state.writes++;
  }});
  await assert.rejects(h.service.finishOperation(h.op),/current shape was kept/);
  assert.equal(h.state.writes,0);
  assert.deepEqual(h.state.quads,[0,10,10,9,0,1,10,0]);
  assert(h.owner.data.highlightUpdateOperations.op);
});
test('legacy binding reads results separately and tags only the matching capture',async()=>{
 const {service,m}=fixture(),p=service.plugin,note={path:'Annotations/a.md'};
 const result={path:'Results/Same.md',m:{...m,type:'research-result',source_annotation:note.path}};
 const other={path:'Results/Other.md',m:{...result.m,source_page:2}};
 p.results=()=>[other,result];
 p.app.vault.read=f=>'---\n'+JSON.stringify(f.m)+'\n---\n';
 p.app.vault.getAbstractFileByPath=path=>p.results().find(f=>f.path===path);
 p.app.fileManager={processFrontMatter:(file,fn)=>fn(file.m)};
 delete service.fields;
 await service.bindLegacyResults(note,m);
 assert.equal(result.m.source_annotation_marker,'stable');
 assert.equal(other.m.source_annotation_marker,undefined);
 await assert.rejects(service.fields(result),/annotation/);
});
test('legacy object IDs require matching rectangles and cannot cross named identities',()=>{
 const {service,m}=fixture(),note={},source={file:{path:m.source_pdf},page:1,annotationId:'5R',rect:[0,0,1,1]};
 service.flow.paperNotes=()=>[note];service.plugin.fields=()=>m;
 assert.equal(service.noteFor(source,'v1'),undefined);
 delete m.pdf_annotation_nm;
 m.annotation_rect=source.rect;
 assert.equal(service.noteFor({...source,annotationNm:'new'},'v1'),undefined);
 assert.equal(service.noteFor({...source,rect:[1,1,2,2]},'v1'),undefined);
 assert.equal(service.noteFor(source,'v1'),note);
});
test('pending legacy rename rejects recycled IDs and names already used on another page',async()=>{
 for(const change of ['name','subtype','duplicate']){
  const {owner,op,service}=fixture(),io=owner.install(),dict=owner.find().dict,get=dict.get;
  op.nm=null;op.stage='prepared';
  owner.activeVersions=new Map([[op.pdf,op.version]]);
  owner.setString=()=>assert.fail('unexpected stamp');
  let queued=false;
  dict.get=k=>k==='NM'?(queued&&change==='name'?{decodeText:()=> 'foreign'}:undefined):
   k==='Subtype'&&queued&&change==='subtype'?'/Text':get(k);
  owner.install=()=>({...io,process:async(file,cb)=>{
   queued=true;
   const annotations=[{id:op.annotationId,page:1,subtype:'/Highlight'}];
   if(change==='duplicate')annotations.push({id:'9R',nm:op.newNm,page:2,subtype:'/Highlight'});
   return cb({getPage:()=>({})},{annotations});
  }});
  await assert.rejects(service.finishOperation(op),/identity/);
  assert(queued);
 }
});
