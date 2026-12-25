const {test}=require('node:test');
const assert=require('node:assert/strict');
const {dedicated,inFolder}=require('../src/library-scope');
const {related}=require('../src/similarity');
const {plan}=require('../src/upgrade');
const nested=inFolder('Work/Library');
test('Dedicated paths remain unchanged and a nested layout round-trips without rewriting names',()=>{
 assert.deepEqual(dedicated.initialFolders,['Papers','References','Annotations','Results','Assets','Projects']);
 assert.equal(dedicated.paths.home,'Home.md');
 assert.equal(nested.paths.home,'Work/Library/Home.md');
 assert.equal(nested.referenceRoot('draft'),'Work/Library/References/Drafts');
 assert.equal(nested.paperRoot('draft'),'Work/Library/Drafts/PDFs');
 for(const scope of [nested,dedicated]){
  assert(Object.isFrozen(scope)&&Object.isFrozen(scope.paths)&&Object.isFrozen(scope.initialFolders));
  for(const path of ['Papers/Cafe\u0301/Trees.pdf','Notes/葉.md',...Object.values(dedicated.paths)]){
   assert.equal(scope.relative(scope.path(path)),path);
  }
 }
});
test('Reject unsafe roots and path components without falling back to vault-wide access',()=>{
 for(const bad of [null,undefined,{},false,'',' ','/abs','D:/Docs','D:Docs','\\\\server\\share',
  '../A','A/../B','./A','A/.','A//B','A/','A\\B','A/.obsidian/data','A/.git','A/.trash',
  'NUL','Lpt1.txt','A./B','A /B','A/CON.txt','A/\x00x','test:stream']){
  assert.throws(()=>inFolder(bad));
  assert.throws(()=>nested.path(bad));
  assert.equal(dedicated.contains(bad),false);
 }
 for(const path of ['Work/Library','Work/Library copy/Home.md','work/library/Home.md','Other/Home.md',
  'Work/Library/../Home.md','Work/Library/.obsidian/workspace.json','Work/Library\\Papers\\A.pdf']){
  assert.equal(nested.relative(path),null);
 }
 assert.throws(()=>nested.paperRoot('unclassified'));
 assert.throws(()=>nested.referenceRoot(null));
 assert.throws(()=>inFolder('Settings/Library','settings'));
 const s=inFolder('Work','work/Settings');
 assert(!s.contains('Work/SETTINGS/plugins/plugin.json'));
 assert.throws(()=>s.path('Settings/a'));
 assert(!inFolder('Café').contains('Cafe\u0301/Notes/A.md'));
});
test('The active upgrade path cannot silently load a nested or unknown library as dedicated',()=>{
 const setup={version:1,pluginVersion:'0.4.0'};
 for(const extra of [{libraryRoot:'Library'},{libraryRoot:null},{mode:'folder'},{mode:'unknown'}]){
  assert.equal(plan({distributionSetup:{...setup,...extra}},true,'0.4.1').kind,'blocked');
 }
 assert.equal(plan({distributionSetup:setup},true,'0.4.1').kind,'upgrade');
});
test('An ordinary note or a copied marker outside the expected area does not establish ownership',()=>{
 const m={type:'research-note'};
 assert(nested.ownsNote(nested.path('Notes/Tree.md'),m));
 assert(!nested.ownsNote('Notes/Tree.md',m));
 assert(!nested.ownsNote(nested.path('Notes/Tree.md'),{}));
 assert(!nested.ownsNote(nested.path('Papers/Tree.md'),m));
 assert(!nested.ownsNote(nested.paths.home,{type:'research-home'}));
 assert(nested.ownsNote(nested.paths.home,{type:'research-home',research_library_distribution:'research-library-workflow'}));
 assert(!nested.ownsNote(nested.path('References/Tree.md'),{source_pdf:'Papers/Tree.pdf'}));
});
test('Incoming PDFs are distinct from registered, uniquely owned PDFs',()=>{
 for(const scope of [dedicated,nested]){
  const pdf=scope.path('Papers/Graphs/Tree.pdf'),path=scope.path('References/Graphs/Tree.md');
  const record={path,m:{source_pdf:pdf,record_kind:'reading'}};
  assert(scope.importablePDF(scope.path('Incoming/Tree.pdf')));
  assert(!scope.importablePDF(scope.path('Exports/Tree.pdf')));
  assert.equal(scope.pdfOwner(pdf,[]),null);
  assert.equal(scope.pdfOwner(pdf,[record]),record);
  assert.equal(scope.pdfOwner(pdf,[record,{...record,path:scope.path('References/Copy.md')}]),null);
  assert.equal(scope.pdfOwner(pdf,[{...record,file:{path:'Moved.md'}}]),null);
  assert.equal(scope.pdfOwner(pdf,[{...record,path:scope.path('Notes/Tree.md')}]),null);
  for(const full of [scope.path('Inbox/Tree.pdf'),scope.path('Exports/Tree.pdf'),'Other/Tree.pdf']){
   assert.equal(scope.pdfOwner(full,[{path,m:{...record.m,source_pdf:full}}]),null);
  }
 }
});
test('Draft evidence wins over public metadata in notes, linked files and delayed parent records',()=>{
 for(const row of [{m:{record_kind:'draft'}},{m:{type:'research-draft'}},{m:{source_kind:'draft'}},
  {m:{type:'research-note'}},{m:{source_link:'Library/Drafts/PDFs/Tree.pdf#page=4'}},
  {m:{local_processing_only:true}},{parent:{localOnly:true}},{parent:{path:'References/Drafts/A.md'}},
  {m:{attachment:['[[Papers/A.pdf]]','[[Drafts/PDFs/A.pdf#page=2|Tree]]']}},
  {m:{reference:'[[Work/Library/References/Drafts/Tree|Tree]]'}},{m:{source_pdf:'Drafts\\PDFs\\Tree.pdf'}},
  {m:{source_pdf:'../Other/A.pdf'}},{m:{source_pdf:42}},{m:{source_pdf:'Archive/dRaFtS/A.pdf'}}]){
   assert(dedicated.isPrivate({...row,m:{record_kind:'reading',...row.m}}));
 }
 assert(!dedicated.isPrivate({m:{source_pdf:'Papers/Draftsman/A.pdf',reference:'References/A.md'}}));
 assert(nested.isPrivate({m:{source_pdf:'Papers/A.pdf'}}));
 assert(!nested.isPrivate({m:{source_pdf:'Work/Library/Papers/A.pdf'}}));
});
test('Related research excludes the nested private passage until explicit local opt-in',()=>{
 const source={path:'Annotations/Tree.md',type:'annotation',title:'Rooted tree coloring',m:{}};
 const passage={...source,path:'Annotations/Proof.md',m:{source_pdf:'Work/Library/Drafts/PDFs/Tree.pdf'}};
 assert.deepEqual(related(source,[passage]),[]);
 assert.equal(related(source,[passage],true)[0].private,true);
});
test('reference ownership requires matching draft and paper areas',()=>{
 const pub=nested.path('References/A.md'),draft=nested.path('References/Drafts/B.md');
 const a={source_pdf:nested.path('Papers/A.pdf')},b={source_pdf:nested.path('Drafts/PDFs/B.pdf')};
 assert(nested.ownsNote(pub,a)&&nested.ownsNote(draft,b));
 assert(!nested.ownsNote(draft,a)&&!nested.ownsNote(pub,b));
 assert(!nested.contains(nested.root+'/References/A\u202e.md'));
});
