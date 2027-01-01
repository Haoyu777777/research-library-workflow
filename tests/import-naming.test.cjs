const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const rules = require('../src/naming-rules');

const importerPath = require.resolve('../src/paper-import');
const localRequire = createRequire(importerPath);
const pluginModule = { exports: {} };
vm.runInNewContext(fs.readFileSync(importerPath, 'utf8')+'\nObject.assign(module.exports,{ImportModal,pageIdentifier,reviewedAuthors});', {
  // Node 20 Web Crypto requires ArrayBuffer to come from the same realm as crypto.
  module: pluginModule, Buffer, ArrayBuffer, crypto, URL, AbortController, setTimeout, clearTimeout,
  require: name => name === 'obsidian' ? { Modal: class {}, parseYaml: JSON.parse } : localRequire(name),
});
const PaperImport = pluginModule.exports;

test('DOI lookup rejects a different record and malformed replies before metadata review',async()=>{
 const id='10.1234/blue-orbit';
 const lookup=json=>PaperImport.prototype.lookup.call({get:async()=>({json})},id);
 for(const key of ['DOI','doi']){
  await assert.rejects(lookup({title:'Other orbit',[key]:'10.1234/red-orbit'}),/different DOI/);
 }
 for(const json of [null,{}, {title:[]},{title:'   '},{title:{text:'Unknown'}},{title:'Orbit',author:'Unreadable'},{title:'Orbit',author:[null]},{title:'Orbit',author:[{literal:{}}]}]){
  await assert.rejects(lookup(json),/DOI|metadata/);
 }
 const c=await lookup({title:['Blue orbit'],DOI:'https://doi.org/10.1234/BLUE-ORBIT'});
 assert.equal(c.doi,id);assert.equal(c.identifier,id);assert.equal(c.title,'Blue orbit');
});

function arxivReply({record,title='Orbit lemma',history='',pdf='',landing,authorNames=['Aster Vale'],primaryClass='math.AG'}){
 const module={exports:{}};
 const text=value=>({textContent:value,getAttribute:()=>value});
 class DOMParser{
  parseFromString(_raw,type){
   if(type==='text/html'){
    const values={citation_arxiv_id:record,citation_title:title,citation_pdf_url:pdf,citation_arxiv_primary_category:primaryClass};
    return {querySelector:q=>text(q==='.submission-history'?history:values[q.match(/name="(.*?)"/)?.[1]]),
     querySelectorAll:()=>authorNames.map(text)};
   }
   const fields={id:'https://arxiv.org/abs/'+record,title,published:'2024-01-01T00:00:00Z'};
   const primary={getAttribute:key=>key==='term'?primaryClass:null};
   const entry={getElementsByTagNameNS:(_ns,k)=>k==='primary_category'&&primaryClass?[primary]:[],
    getElementsByTagName:k=>k==='author'?authorNames.map(name=>({getElementsByTagName:()=>[text(name)]})):k==='arxiv:primary_category'&&primaryClass?[primary]:[text(fields[k])]};
   return {getElementsByTagName:k=>k==='entry'?[entry]:[]};
  }
 }
 vm.runInNewContext(fs.readFileSync(importerPath,'utf8'),{module,Buffer,URL,DOMParser,
  require:name=>name==='obsidian'?{Modal:class{}}:localRequire(name)});
 const service=Object.create(module.exports.prototype);
 service.get=async url=>({text:'Fictional registry reply',url:landing||url});
 return service;
}
test('arXiv feed checks the paper identity even when no particular version was requested',async()=>{
 const id='2310.90001';
 for(const record of ['2310.90002v3','bad-v2','2310.90001v0']){
  await assert.rejects(arxivReply({record}).lookup(id),/arXiv/);
 }
 await assert.rejects(arxivReply({record:id+'v2',title:''}).lookup(id),/arXiv/);
 await assert.rejects(arxivReply({record:id+'v2'}).lookup(id+'v1'),/different version/);
 assert.equal((await arxivReply({record:id+'v3'}).lookup(id)).arxivId,id+'v3');
 assert.equal((await arxivReply({record:'math/1234567v2'}).lookup('math/1234567')).arxivId,'math/1234567v2');
});
test('arXiv fallback refuses mismatched records, redirected editions and unrelated PDF links',async()=>{
 const id='2310.90001',other='2310.90002';
 for(const args of [{record:other+'v2'},{record:other,history:'[v1] [v2]'},
  {record:id+'v2',pdf:'https://arxiv.org/pdf/'+other+'v2.pdf'},
  {record:id+'v2',landing:'https://arxiv.org/abs/'+other+'v2'}]){
  await assert.rejects(arxivReply(args).lookupArxivPage(id),/arXiv/);
 }
 await assert.rejects(arxivReply({record:id+'v2'}).lookupArxivPage(id+'v1'),/different version/);
 const match=await arxivReply({record:id,history:'[v1] [v2]'}).lookupArxivPage(id);
 assert.equal(match.arxivId,id+'v2');
});
test('arXiv metadata preserves structured, institutional and ambiguous authors in both lookup paths',async()=>{
 const names=['John Smith','Smith, John','Paul Erdős','Jean-Pierre Serre','Ludwig van Beethoven',
  'María García López',  'The ATLAS Collaboration','World Health Organization','Orbit Lab','Orbit Labs','Cher',
  'John Paul Smith','A. B. Chen','Institute of Mathematics, Example University'];
 const expected=[
  {given:'John',family:'Smith'},{given:'John',family:'Smith'},{given:'Paul',family:'Erdős'},
  {given:'Jean-Pierre',family:'Serre'},{given:'Ludwig',family:'van Beethoven'},
  {literal:'María García López'},{literal:'The ATLAS Collaboration'},{literal:'World Health Organization'},
  {literal:'Orbit Lab'},{literal:'Orbit Labs'},
  {literal:'Cher'},{literal:'John Paul Smith'},{literal:'A. B. Chen'},
  {literal:'Institute of Mathematics, Example University'}
 ];
 const ambiguous=['María García López','John Paul Smith','A. B. Chen'];
 for(const path of ['feed','page']){
  const service=arxivReply({record:'2310.90001v2',authorNames:names});
  const meta=path==='feed'?await service.lookup('2310.90001v2'):await service.lookupArxivPage('2310.90001v2');
  assert.deepEqual(JSON.parse(JSON.stringify(meta.author)),expected,path);
  assert.deepEqual(JSON.parse(JSON.stringify(meta.authorAmbiguities)),ambiguous,path);
  const bib=PaperImport.bibtex({author:meta.author},'Authors');
  assert.match(bib,/author = \{Smith, John and Smith, John/);
  assert.match(bib,/\{María García López\}/);
  assert.match(bib,/\{The ATLAS Collaboration\}/);
  assert.match(bib,/\{Institute of Mathematics, Example University\}/);
 }
 const structured=[{given:'John',family:'Smith'}];
 assert.strictEqual(PaperImport.reviewedAuthors('Smith, John',structured),structured);
 assert.deepEqual(JSON.parse(JSON.stringify(PaperImport.authors('John Smith\nSmith, John'))),[
  {literal:'John Smith'},{family:'Smith',given:'John'}
 ]);
 let message='';
 const modal=Object.assign(Object.create(PaperImport.ImportModal.prototype),{
  recordKind:'reading',bytes:new Uint8Array([1]),generation:1,identifierRevision:0,identifier:'2310.90001v2',
  fields:{title:{value:'A Fictional Study of Graphs'},authors:{value:'John Paul Smith'}},localEvidence:{},
  service:{enrich:async()=>({meta:{title:'A Fictional Study of Graphs',author:[{literal:'John Paul Smith'}],
   authorAmbiguities:['John Paul Smith'],metadataSource:'fictional metadata'}})},
  status:{setText:value=>message=value},drawButtons(){},draw(){},applyBibliography(){}
 });
 await modal.enrich(1);
 assert.match(message,/kept literal for review/);
});
test('editing another author preserves the untouched institution and structured metadata',()=>{
 const list=[{literal:'Institute of Mathematics, Example University'},{literal:'John Paul Smith'},
  {family:'Green',given:'Rae',ORCID:'fictional'}];
 const edited=PaperImport.reviewedAuthors('Institute of Mathematics, Example University\nSmith, John Paul\nGreen, Rae',list);
 assert.deepEqual(JSON.parse(JSON.stringify(edited)),[list[0],{family:'Smith',given:'John Paul'},list[2]]);
});
test('direct identifier lookup warns about ambiguous authors and keeps them literal until edited',async()=>{
 const metadata={title:'A Fictional Study of Graphs',author:[{given:'John',family:'Smith'}],year:'2024',edition:'arXiv v2'};
 const found={title:metadata.title,author:[{literal:'John Paul Smith'}],authorAmbiguities:['John Paul Smith'],
  year:'2024',edition:'arXiv v2',arxivId:'2310.90001v2',metadataSource:'fictional metadata'};
 let message='';
 const modal=Object.assign(Object.create(PaperImport.ImportModal.prototype),{
  metadata,fields:Review.evidence(metadata,'Fictional PDF'),recordKind:'reading',bytes:new Uint8Array([1]),
  generation:0,identifierRevision:0,identifier:'2310.90001v2',sourceMatched:false,yearKind:'preprint',
  service:{lookup:async()=>found},pdfControl:{setValue(){}},yearKindControl:{setValue(){}},
  status:{setText:value=>message=value},touch(){},draw(){},destination:()=>undefined
 });
 await modal.lookup();
 assert.match(message,/kept literal for review/);
 modal.showInspectionStatus(); // Loading a PDF after lookup redraws the status.
 const submitted=modal.meta({confirm:true});
 assert.deepEqual(JSON.parse(JSON.stringify(submitted.author)),[{literal:'John Paul Smith'}]);
 modal.fields.authors.value='Smith, John';
 assert.deepEqual(JSON.parse(JSON.stringify(modal.meta().author)),[{family:'Smith',given:'John'}]);
 assert.match(message,/kept literal for review/);
});
test('arXiv lookup retains versioned IDs and primary classes only when supplied',async()=>{
 for(const path of ['feed','page']){
  for(const [id,primaryClass] of [['2310.90001v2','math.AG'],['2310.90001v1',null]]){
   const service=arxivReply({record:id,primaryClass});
   const meta=path==='feed'?await service.lookup(id):await service.lookupArxivPage(id);
   assert.equal(meta.arxivId,id);
   assert.equal(meta.primaryClass,primaryClass||undefined,path);
  }
 }
});

test('Capitalization normalizes uppercase prose around lowercase mathematical symbols', () => {
  const title = 'SHORT PATHS IN SL ( F q ) FROM TWO CODES';
  assert.equal(rules.normalCase(title), 'Short Paths in SL(F q) from Two Codes');
  assert.equal(rules.normalCase('GROWTH IN $SL_2(F_q)$ AND PROPERTY ( T )'), 'Growth in $SL_2(F_q)$ and Property (T)');
  assert.equal(rules.normalCase('Expansion of SL(Fq) over finite fields'), 'Expansion of SL(Fq) over finite fields');
});

test('Folder selection mirrors nested paths, keeps drafts separate, and distinguishes folders from files', () => {
  const items = {
    'Papers/Improvement': { children: [] },
    'Papers/Improvement/Techniques': { children: [] },
    'Papers/Not a folder': {},
    'Drafts/PDFs/Current': { children: [] },
  };
  const service = new PaperImport({ app: { vault: {
    getAbstractFileByPath: path => items[path],
    getAllLoadedFiles: () => Object.keys(items).map(path => ({ path })),
  } } });
  assert.equal(Array.from(service.paperFolders('reading')).join('|'), 'Papers|Papers/Improvement|Papers/Improvement/Techniques');
  const meta = { title: 'A Local Paper', year: '2024', author: [{ literal: 'Alice Example' }], edition: 'Local copy' };
  const chosen = service.importPaths({ ...meta, recordKind: 'reading', paperFolder: 'Papers/Improvement/Techniques' });
  assert.equal(chosen.pdf, 'Papers/Improvement/Techniques/Alice Example - 2024 - A Local Paper - Local copy.pdf');
  assert.equal(chosen.reference, 'References/Improvement/Techniques/Alice Example - 2024 - A Local Paper - Local copy.md');
  assert.equal(chosen.collection, 'Improvement/Techniques');
  assert.equal(service.importPaths({ ...meta, recordKind: 'draft', paperFolder: 'Drafts/PDFs/Current' }).referenceFolder, 'References/Drafts/Current');
  assert.equal(service.importPaths({ ...meta, collection: 'Vasta idea' }).paperFolder, 'Papers/Vasta idea');
  for (const paperFolder of ['Papers/Missing', 'Papers/../Assets', 'Papers/Not a folder', 'Drafts/PDFs/Current']) {
    assert.throws(() => service.importPaths({ ...meta, recordKind: 'reading', paperFolder }), /folder is unavailable/);
  }
});

const Review = require('../src/import-review');
test('An explicit unknown date stays unknown despite file creation time', () => {
  const meta={title:'Finite Graphs',edition:'arXiv:1234.56789v3',created:'2026-01-01',author:[{literal:'Équipe X'}]};
  const fields=Review.evidence(meta,'PDF');
  assert.equal(fields.year.status,'missing');
  assert(!Review.confirmed(fields));
  for(const f of Object.values(fields))f.confirmed=true;
  assert.equal(Review.receipt(fields).fields.year.state,'unknown-confirmed');
  assert.equal(rules.paper(meta),'Équipe X - Undated - Finite Graphs - arXiv v3');
});
test('A conflicting lookup cannot overwrite a confirmed title or silently authorize import',()=>{
  const fields=Review.evidence({title:'Finite Graphs',year:2002,author:['A'],edition:'v1'},'PDF');
  for(const f of Object.values(fields))f.confirmed=true;
  Review.merge(fields,{title:'Different Graphs'},'lookup',{verified:true});
  assert.equal(fields.title.value,'Finite Graphs');
  assert(fields.title.conflict);
  assert(!Review.confirmed(fields));
  assert.equal(fields.title.alternatives[0].value,'Different Graphs');
});
test('Changes after confirmation stop a save before any vault access',async()=>{
  const service=new PaperImport({app:{}});
  const meta={title:'Finite Graphs',year:'2021',yearKind:'publication',edition:'v1',author:['X']};
  const fields=Review.evidence(meta,'PDF');
  for(const f of Object.values(fields))f.confirmed=true;
  const receipt=Review.receipt(fields);
  for(const [change,reason] of [
    [{importReview:{...receipt,confirmed:false}},/confirmation is incomplete/],
    [{importReview:{...receipt,identifier:'arXiv:1234.56789'}},/matches the PDF/],
    [{yearKind:'unknown'},/basis/],
    [{title:'Changed'},/Metadata changed/],
    [{edition:'v2'},/Metadata changed/],
    [{importReview:{...receipt,fileHash:'other'}},/PDF changed/]
  ])await assert.rejects(service.savePaper({meta:{...meta,importReview:receipt,...change},bytes:Buffer.from('pdf')}),reason);
});
test('Accented long filenames and collision suffixes preserve version and byte limit',()=>{
  const base=rules.paper({title:'Énergie '.repeat(70),author:['É. Dupont','J. Smith'],year:2003,edition:'arXiv:1234.56789v2'});
  const stem=rules.withNumber(base,12);
  assert(Buffer.byteLength(stem)<=220);
  assert.match(stem,/^É\. Dupont and J\. Smith - 2003 - .* - arXiv v2 \(12\)$/);
  assert.equal(rules.annotation({source_page:7,annotation_title:'Lemma 19.'}),'p0007 - Lemma 19');
  assert.equal(rules.result({source_page:7,kind:'lemma',title:'Bound'}),'p0007 - Lemma - Bound');
});

test('Online importer actions require an explicit reading source even when a PDF contains an identifier', async () => {
  const box = {exports:{}};
  vm.runInNewContext(fs.readFileSync(importerPath, 'utf8')+'\nmodule.exports=ImportModal;', {
    module:box, Buffer, crypto, require: name=>name==='obsidian'?{Modal:class{}}:localRequire(name)
  });
  for (const recordKind of ['unclassified','draft']) {
    const calls=[];
    const modal=Object.assign(Object.create(box.exports.prototype), {
      recordKind, bytes:new Uint8Array([1]), pdfUrl:'https://example.invalid/paper.pdf',
      identifier:'10.0000/example', sourcePage:'https://example.invalid/',
      status:{setText(){}}, draw(){}, drawButtons(){},
      service:new Proxy({}, {get(_,key){return ()=>{calls.push(key);throw Error('Unexpected external action')}}})
    });
    for (const method of ['lookup','download','readSourcePage','enrich']) await modal[method]();
    assert.equal(modal.recordKind,recordKind);
    assert.deepEqual(calls,[]);
  }
});

function importFixture(inbox=false) {
  const files=new Map(), bytes=Buffer.from('synthetic PDF');
  const existingPath=inbox?'Inbox.pdf':undefined;
  const pdf='Papers/Example.pdf', reference='References/Example.md';
  const put=(path,data)=>{const file={path,extension:'pdf',data}; files.set(path,file);return file;};
  if(inbox)put(existingPath,bytes);
  const vault={
    getAbstractFileByPath:path=>files.get(path),
    createFolder:async path=>files.set(path,{path}),
    readBinary:async file=>file.data,
    createBinary:async(path,data)=>put(path,data),
    create:async()=>{throw Error('note failed');},
    delete:async file=>files.delete(file.path)
  };
  const renameFile=async(file,path)=>{files.delete(file.path);file.path=path;files.set(path,file);};
  const service=new PaperImport({app:{vault,fileManager:{renameFile}},references:()=>[]});
  service.inspect=async()=>({pageCount:1});
  service.importPaths=()=>({pdf,reference,paperFolder:'Papers',referenceFolder:'References'});
  service.paperBody=async()=>'';
  const meta={title:'Example',edition:'Local copy',author:[{literal:'Author'}]};
  const expectedHash=require('node:crypto').createHash('sha256').update(bytes).digest('hex');
  return {files,vault,service,renameFile,put,existingPath,pdf,reference,save:()=>service.save({meta,bytes,existingPath,expectedHash})};
}
test('Failed note creation rolls back only the unchanged PDF from this import',async()=>{
  for(const inbox of [true,false]){
    const h=importFixture(inbox);
    await assert.rejects(h.save(),/note failed/);
    assert(!h.files.has(h.pdf));
    if(inbox)assert.equal(String(h.files.get(h.existingPath).data),'synthetic PDF');
  }
});
test('Failed imports preserve edited, moved, replaced and already referenced PDFs',async()=>{
  for(const change of ['edit','move','replace','note','oldPath']){
    const h=importFixture(change==='oldPath');
    h.vault.create=async()=>{
      if(change==='edit')h.files.get(h.pdf).data=Buffer.from('annotated');
      if(change==='move')await h.renameFile(h.files.get(h.pdf),'Elsewhere.pdf');
      if(change==='replace')h.put(h.pdf,Buffer.from('replacement'));
      if(change==='note')h.files.set(h.reference,{path:h.reference});
      if(change==='oldPath')h.put(h.existingPath,Buffer.from('different'));
      throw Error('note failed');
    };
    await assert.rejects(h.save(),/note failed/);
    assert(h.files.has(change==='move'?'Elsewhere.pdf':h.pdf),change);
    if(change==='oldPath')assert.equal(String(h.files.get(h.existingPath).data),'different');
  }
});
test('Inbox changes while metadata is prepared prevent renaming or linking the wrong file',async()=>{
  const h=importFixture(true);
  h.service.paperBody=async()=>{h.files.get(h.existingPath).data=Buffer.from('new');return '';};
  h.vault.create=async()=>assert.fail('stale paper note');
  await assert.rejects(h.save(),/changed/);
  assert.equal(String(h.files.get(h.existingPath).data),'new');
});
test('Large imports bound simultaneous reference reads and preserve all metadata',async()=>{
  const refs=Array.from({length:1000},(_,i)=>({path:i+'.md'}));
  let active=0,peak=0;
  const service=new PaperImport({app:{vault:{read:async file=>{
    peak=Math.max(peak,++active);
    await Promise.resolve();
    active--;
    return '---\n'+JSON.stringify({id:file.path})+'\n---';
  }}}});
  const saved=await service.referenceFields(refs);
  assert(peak<=16);
  assert.equal(saved.size,1000);
  for(const file of refs)assert.equal(saved.get(file.path).id,file.path);
});
test('Inbox scan skips registered and unchanged ignored papers but shows changed copies',async()=>{
  const hash=require('node:crypto').createHash('sha256').update('same').digest('hex');
  const ignored={'old.pdf':hash,'changed.pdf':hash};
  const vault={
    getFiles:()=>['saved','old','changed','new'].map(name=>({path:name+'.pdf',extension:'pdf'})),
    read:async()=>'---\n{"source_pdf":"saved.pdf"}\n---',
    readBinary:async file=>Buffer.from(file.path==='old.pdf'?'same':'changed')
  };
  const service=new PaperImport({app:{vault},references:()=>[{path:'example.md'}],pdfAnnotations:{data:{paperInboxIgnored:ignored}}});
  assert.deepEqual(Array.from(await service.pending(),f=>f.path),['changed.pdf','new.pdf']);
});

test('Conflicting draft evidence blocks online lookup and reserved draft destinations',async()=>{
 const service=new PaperImport({app:{vault:{getAbstractFileByPath:()=>({children:[]})}}});
 let calls=0;
 service.get=service.lookup=async()=>{calls++;throw Error('unexpected request');};
 const local={recordKind:'reading',source_pdf:'Library/Drafts/PDFs/Tree.pdf',identifier:'example'};
 assert.match((await service.enrich(local)).message,/stays local/);
 await assert.rejects(service.sourcePage('https://example.org',local),/classification/);
 assert.equal(calls,0);
 assert.equal(service.folderKind({record_kind:'reading'},'References/Drafts/Tree.md'),'draft');
 assert.throws(()=>service.importFolders({recordKind:'reading',paperFolder:'Papers/Drafts'}));
 assert.throws(()=>service.importFolders({recordKind:'reading',collection:'Drafts'}));
});
test('filename limits terminate and directional overrides cannot disguise extensions',()=>{
 assert.throws(()=>rules.safe('paper',-1),/budget/);
 assert.equal(rules.safe('notes\u202epdf'),'notespdf');
 assert.equal(rules.normalCase('TITLE Ⓜ0Ⓜ'),'TITLE Ⓜ0Ⓜ');
});
test('only public addresses can be selected by the downloader',async()=>{
 for(const ip of ['0.0.0.0','127.0.0.1','192.168.1.3','10.0.0.1','169.254.1.1','172.16.1.1','100.64.0.1','::1'])
  assert.equal(PaperImport.publicAddress(ip),false);
 assert.equal(PaperImport.publicAddress('8.8.8.8'),true);
 for(const url of ['https://localhost','https://127.1/paper','https://[::1]','http://example.org'])
  await assert.rejects(PaperImport.prototype.get(url),/public HTTPS/);
});
test('BibTeX keeps identifier punctuation and rejects structural breakouts',()=>{
 const meta={author:['Alex Example'],doi:'10.1234/a_b',url:'https://example.org/a_b?q=x&n=2#frag'};
 const text=PaperImport.bibtex(meta,'Example_1');
 assert.ok(text.includes(meta.doi)&&text.includes(meta.url)&&text.includes('Alex Example'));
 assert.throws(()=>PaperImport.bibtex(meta,'x},y'),/key/);
 assert.throws(()=>PaperImport.bibtex({...meta,bibtexType:'misc{other'},'x'),/type/);
 assert.throws(()=>PaperImport.bibtex({...meta,bibtexExtras:{note:'{ok}}'}},'x'),/fields/);
});
test('exact title alone cannot override an incomplete or different author list',()=>{
 const {sameWork}=require('../src/bibliography');
 const title='A Fictional Study of Graphs';
 const a={title,author:['Rae Green']};
 assert.equal(sameWork(a,{title,author:['Rae Green','Ali Lake']}),false);
 assert.equal(sameWork(a,{title,author:['Rae Green-Lake']}),false);
 assert.equal(sameWork(a,{title,author:['Green, Rae']}),true);
});
test('broken reference does not poison the healthy import index',async()=>{
 const a={path:'References/A.md'},b={path:'References/B.md'},warnings=[];
 const vault={read:async file=>file===a?'---\n{\n---':'---\n{"title":"Graph"}\n---'};
 const rows=await PaperImport.prototype.referenceFields.call({plugin:{app:{vault}},app:{vault},notice:s=>warnings.push(s)},[a,b]);
 assert.equal(rows.get(b.path).title,'Graph');assert.equal(rows.has(a.path),false);assert.equal(warnings.length,1);
});
test('download rechecks redirect destinations, rejects private DNS and limits response bytes offline',async()=>{
 const m={exports:{}},events=require('node:events');
 let mode='ok',count=0,answer;
 const fake={
  dns:{lookup:(name,opts,cb)=>cb(null,mode==='local'?'127.0.0.1':'8.8.8.8')},
  https:{get:(target,opts,resolve)=>{
   count++;
   const req=new events.EventEmitter();
   assert.equal(opts.headers['Accept-Encoding'],'identity');
   queueMicrotask(()=>opts.lookup(target.hostname,{all:mode==='all'},(err,ip,family)=>{
    if(err)return req.emit('error',err);
    answer=JSON.parse(JSON.stringify({ip,family}));
    if(mode==='follow'&&target.pathname==='/reading')return resolve({statusCode:302,headers:{location:'/reports/index.html'},destroy(){}});
    resolve({statusCode:['redirect','malformed'].includes(mode)?302:200,
     headers:{location:mode==='malformed'?'https://[':'https://127.0.0.1/','content-encoding':mode==='compressed'?'gzip':'identity'},destroy(){},
     async *[Symbol.asyncIterator](){yield mode==='large'?{length:32*1024*1024}:Buffer.from('{"test":true}');}});
   }));
   return req;
  }}
 };
 vm.runInNewContext(fs.readFileSync(importerPath,'utf8'),{
  module:m,Buffer,URL,AbortController,setTimeout,clearTimeout,
  require:id=>id==='obsidian'?{Modal:class{}}:fake[id]||localRequire(id)
 });
 const get=()=>m.exports.prototype.get('https://example.org/reading');
 assert.equal((await get()).json.test,true);
 assert.deepEqual(answer,{ip:'8.8.8.8',family:4});
 mode='redirect';await assert.rejects(get(),/public HTTPS/);assert.equal(count,2);
 mode='follow';assert.equal((await get()).url,'https://example.org/reports/index.html');
 mode='all';await get();assert.deepEqual(answer,{ip:[{address:'8.8.8.8',family:4}]});
 mode='malformed';await assert.rejects(get(),/Invalid download redirect/);
 mode='compressed';await assert.rejects(get(),/compressed data/);
 mode='local';await assert.rejects(get(),/public IPv4/);
 mode='large';await assert.rejects(get(),/30 MB/);
});

test('organizational authors stay balanced and display math keeps subscripts',()=>{
 const meta={title:'$$x_1$$ A^B~C',author:[{literal:'Lab } & Co'}]};
 const out=PaperImport.bibtex(meta,'Example');
 assert.ok(out.includes('$$x_1$$ A\\textasciicircum{}B\\textasciitilde{}C'));
 assert.ok(out.includes('{Lab \\} \\& Co}'));
 for(const note of ['{one}{two}','"one" extra','{one}\n{two}'])
  assert.throws(()=>PaperImport.bibtex({...meta,bibtexExtras:{note}},'Example'));
});
test('BibTeX protects terminal backslashes and unmatched math without altering paired formulas',()=>{
 const out=PaperImport.bibtex({title:'$x_1$ $$y_2$$ and $5_a',author:[{literal:'Orbits & Co\\'}]},'orbits');
 assert(out.includes('author = {{Orbits \\& Co\\textbackslash{}}}'));
 assert(out.includes('$x_1$ $$y_2$$ and \\$5\\_a'));
});
test('BibTeX math recognition keeps boundaries and requires a complete known notation',()=>{
 const output=title=>PaperImport.bibtex({title},'Math');
 assert.match(output('SL_12(Z)'),/title = \{\{\$SL_\{12\}\(Z\)\$\}\}/);
 assert.match(output('GL_2(Q(√2))'),/title = \{\{\$GL_2\(Q\(√2\)\)\$\}\}/);
 assert.match(output('SL_2($F_p$)'),/title = \{\{\$SL_2\(F_p\)\$\}\}/);
 assert.match(output('A price of $5 and GL_2(R)'),/A price of \\\$5 and \{\$GL_2\(R\)\$\}/);
 assert.match(output('ABC_2(version two)'),/ABC\\_2\(version two\)/);
 assert.match(output(String.raw`SL_2(\Example)`),/SL\\_2\(\\textbackslash\{\}Example\)/);
 assert.match(output('On $SL_2(\\mathbb{Z})$ and $GL_2(\\mathbb{Q})$'),/\{\$SL_2\(\\mathbb\{Z\}\)\$\} and \{\$GL_2\(\\mathbb\{Q\}\)\$\}/);
 assert.match(output('A Survey of L-functions'),/L-functions/);
 assert.match(output('The ABC Conjecture'),/The \{ABC\} Conjecture/);
 assert.match(output('A theorem for {ABC} and {GL}'),/\{ABC\} and \{GL\}/);
 assert.doesNotMatch(output('A theorem for {ABC}'),/\{\{ABC\}\}/);
 assert.match(output('The $p$-adic and $q$-adic cases'),/\$p\$-adic and \$q\$-adic/);
 assert(output('literal $$ marker').includes('literal \\$\\$ marker'));
 const deep='SL_2('+'Q('.repeat(12)+'R'+')'.repeat(12)+')';
 assert.match(output(deep),/SL\\_2/);
 assert.doesNotMatch(output(deep),/\$SL_2/);
});
test('BibTeX math retains paired numeric formulas',()=>{
 const output=PaperImport.bibtex({title:'On $2^n$ bounds'},'NumericMath');
 assert.match(output,/title = \{On \$2\^n\$ bounds\}/);
});
test('numeric formulas allow variables, commands and grouped powers without crossing delimiters',()=>{
 for(const expression of ['$2n+1$','$2^{n+1}$','$3\\times 3$','$2x + 1$']){
  const title='On '+expression+' and $x_i$';
  assert(PaperImport.bibtex({title},'Terms').includes('title = {'+title+'}'),title);
 }
 const title='Prices $5 and $10 with $$x_i$$ and $y_j$';
 assert(PaperImport.bibtex({title},'Prices').includes('Prices \\$5 and \\$10 with $$x_i$$ and $y_j$'));
});
test('group notation never nests math delimiters or rewrites an explicit subscript',()=>{
 for(const [title,expected] of [['SL_2( $F_p$ )','{$SL_2(F_p)$}'],['SL_2($F_pq$)','{$SL_2(F_pq)$}'],
  ['GL_2(Q($F_p$))','GL\\_2(Q({$F_p$}))']]){
  assert(PaperImport.bibtex({title},'Fields').includes('title = {'+expected+'}'),title);
 }
});
test('BibTeX math does not pair a number with a later unrelated formula',()=>{
 const output=PaperImport.bibtex({title:'On $3$-manifolds and $x_i$'},'SeparateMath');
 assert.match(output,/title = \{On \$3\$-manifolds and \$x_i\$\}/);
});
test('BibTeX math does not pair a price with a later formula',()=>{
 const output=PaperImport.bibtex({title:'A price of $5 and $x_i$'},'PriceAndMath');
 assert.match(output,/A price of \\\$5 and \$x_i\$/);
});
test('price ranges stay literal next to numeric math',()=>{
 for(const dash of ['-','–','—']){
  const title='Prices $5.50'+dash+'$10 and $2x_i$';
  assert(PaperImport.bibtex({title},'Range').includes('Prices \\$5.50'+dash+'\\$10 and $2x_i$'));
 }
});
test('BibTeX math recognition does not split a prefixed group name',()=>{
 const output=PaperImport.bibtex({title:'PSL_2(R)'},'WholeGroup');
 assert.match(output,/title = \{(?:\$PSL_2\(R\)\$|PSL\\_2\(R\))\}/);
});
test('BibTeX math braces multi-character field subscripts',()=>{
 const output=PaperImport.bibtex({title:'SL_2(F_12)'},'FieldSubscript');
 assert.match(output,/title = \{\{\$SL_2\(F_\{12\}\)\$\}\}/);
});
test('BibTeX protects case at the start of a title exactly once',()=>{
 for(const label of ['ABC','Property (T)','L-functions','$G_i$','$\\Gamma$']){
  for(const input of [label,'{'+label+'}']){
   const output=PaperImport.bibtex({title:input+' and graphs'},'Leading');
   assert(output.includes('title = {{'+label+'} and graphs}'),input);
  }
 }
});
test('BibTeX protects the proper-name capitalization in Property (T)',()=>{
 const output=PaperImport.bibtex({title:"Kazhdan's Property (T)"},'PropertyT');
 assert.match(output,/Kazhdan's \{Property \(T\)\}/);
});
test('BibTeX protects capitalization in L-functions',()=>{
 const output=PaperImport.bibtex({title:'A Survey of L-functions'},'LFunctions');
 assert.match(output,/A Survey of \{L-functions\}/);
});
test('BibTeX leaves uppercase mathematical group names intact',()=>{
 const output=PaperImport.bibtex({title:'The group SL_2(R) acts faithfully'},'UppercaseMath');
 assert.match(output,/The group \{\$SL_2\(R\)\$\} acts faithfully/);
});
test('BibTeX preserves only allowlisted LaTeX accents and escapes ordinary control words',()=>{
 const accents=[String.raw`Erd\H{o}s`,String.raw`Erd\H o`,String.raw`G\"{o}del`,String.raw`Poincar\'{e}`,String.raw`M\"uller`,
  'Erdős','Gödel','Poincaré','François'];
 for(const value of accents){
  const title=PaperImport.bibtex({title:value},'Accent');
  const author=PaperImport.bibtex({author:[{literal:value}]},'Accent');
  assert(title.includes(value),value);
  assert(author.includes(value),value);
 }
 const unsafe=PaperImport.bibtex({title:String.raw`\Hello{Graph} and C:\Home\Test`},'Unsafe');
 assert(unsafe.includes(String.raw`\textbackslash{}Hello{Graph}`));
 assert(unsafe.includes(String.raw`C:\textbackslash{}Home\textbackslash{}Test`));
 const unsafeAuthor=PaperImport.bibtex({author:[{literal:String.raw`\Hello{Graph} and C:\Home\Test`}]},'UnsafeAuthor');
 assert(unsafeAuthor.includes(String.raw`\textbackslash{}Hello{Graph}`));
 assert(unsafeAuthor.includes(String.raw`C:\textbackslash{}Home\textbackslash{}Test`));
 const punctuation=PaperImport.bibtex({title:'50% & x#1, a_b, $5, {unfinished'},'Punctuation');
 for(const expected of ['50\\%','\\&','x\\#1','a\\_b','\\$5','\\{unfinished'])
  assert(punctuation.includes(expected),expected);
 assert.doesNotMatch(unsafe,/\\Hello\{Graph\}|\\Home|\\Test/);
});
test('BibTeX accent allowlist rejects longer H control words in titles',()=>{
 const output=PaperImport.bibtex({title:String.raw`\Ha{Graph} and C:\Hi`},'AccentBoundaries');
 assert.match(output,/\\textbackslash\{\}Ha\{Graph\} and C:\\textbackslash\{\}Hi/);
 assert.doesNotMatch(output,/\\Ha\{Graph\}|C:\\Hi/);
});
test('BibTeX accent allowlist rejects longer H control words in authors',()=>{
 const output=PaperImport.bibtex({author:[{literal:String.raw`\Ha{Graph} and C:\Hi`}]},'AccentAuthorBoundaries');
 assert.match(output,/\\textbackslash\{\}Ha\{Graph\} and C:\\textbackslash\{\}Hi/);
 assert.doesNotMatch(output,/\\Ha\{Graph\}|C:\\Hi/);
});
test('BibTeX extras accept a single value and reject directives, quotes and injected fields',()=>{
 const extra=note=>PaperImport.bibtex({bibtexExtras:{note}},'tree');
 for(const v of ['123\nauthor = {Other}','"ok\\" = 123"','bare=injected','"a" "b"','{one}\n','{'+String.fromCharCode(96).repeat(3)+'}'])
  assert.throws(()=>extra(v),/BibTeX/);
 for(const v of ['123','"An {\\"o} example"','{First, {second}}'])assert(extra(v).includes('note = '+v));
 for(const bibtexType of ['comment','STRING','Preamble'])assert.throws(()=>PaperImport.bibtex({bibtexType},'tree'),/type/);
});
test('historical title pages preserve Unicode authors and suggest the printed date separately',()=>{
 const {titlePage}=require('../src/pdf-metadata');
 const line=(str,y,height)=>({str,height,transform:[1,0,0,height,20,y]});
 for(const year of ['1832','2111']){
  const page=titlePage([line('A fictional ledger of orbits',600,20),line('Łukasz ż',550,11),line('January 1, '+year,530,10)]);
  assert.equal(page.year,year);assert.deepEqual(page.author,[{literal:'Łukasz ż'}]);
 }
});
test('portable names fit their byte limit even when truncation creates reserved device names',()=>{
 for(const [input,limit] of [['CONcept',3],['NUL.ext',3],['𝔊',2],['A\x7f\u200b\u202eB',2],['COM1abc',4]]){
  const output=rules.safe(input,limit);
  assert(output&&Buffer.byteLength(output)<=limit);
  assert.equal(require('../src/desktop').portable(output),output);
 }
 assert.equal(rules.safe('A\x7f\u200b\u202eB'),'AB');
});
test('a pending lookup or download cannot populate a reclassified draft',async()=>{
 const box={};
 vm.runInNewContext(fs.readFileSync(importerPath,'utf8')+'\nmodule.exports=ImportModal;',{
  module:box,Buffer,crypto,require:name=>name==='obsidian'?{Modal:class{}}:localRequire(name)
 });
 for(const method of ['lookup','download']){
  let finish,loaded=false;
  const pending=new Promise(resolve=>{finish=resolve;});
  const modal=Object.assign(Object.create(box.exports.prototype),{generation:0,recordKind:'reading',
   identifier:'10.0000/orbits',pdfUrl:'https://example.invalid/example.pdf',
   status:{setText(){}},draw(){},loadBytes(){loaded=true;},service:{get:()=>pending,lookup:()=>pending}});
  const done=modal[method]();
  modal.recordKind='draft';finish({title:'Orbit example',arrayBuffer:new ArrayBuffer(3)});await done;
  assert.equal(modal.registry,undefined);assert(!loaded);assert.equal(modal.busy,false);
 }
});

const digest=data=>require('node:crypto').createHash('sha256').update(data).digest('hex');
function reviewed(meta,bytes){
 const fields=Review.evidence(meta,'Fictional PDF');
 for(const f of Object.values(fields))f.confirmed=true;
 return Review.receipt(fields,{fileHash:digest(bytes)});
}
const PaperLayout=require('../src/paper-layout');
async function renderedPaper(title,{author=[{literal:'Rae Example'}],edition='Fictional edition',template=PaperLayout.template}={}){
 const service=Object.create(PaperImport.prototype),file={path:'Templates/Paper note.md'};
 service.app={vault:{read:async()=>template}};
 service.ensureTemplate=async()=>file;
 return service.paperBody({title,author,edition},'Fictional2024Paper');
}
function visibleMetadata(value){
 const math=[];
 const literal=value.replace(/(?<!\\)\$(?:\\.|[^$])*(?<!\\)\$/gu,source=>{
  math.push(source);return '\u0000'+(math.length-1)+'\u0000';
 });
 return literal.replace(/&lt;/gu,'<').replace(/&gt;/gu,'>').replace(/&amp;/gu,'&')
  .replace(/\\([\\`*_{}\[\]()#+.!|~+\-?:$^])/gu,'$1')
  .replace(/\u0000(\d+)\u0000/gu,(_,index)=>math[Number(index)]);
}
test('paperBody keeps imported title metadata as one safe Markdown heading',async()=>{
 const titles=[
  'A Fictional Study of Graph Limits',
  '日本語の架空論文 — Étude fictive',
  'Erdős–Rényi graphs',
  'SL₂(𝔽ₚ) and ℤₚ',
  String.raw`$SL_2(\mathbb{F}_p)$`,
  '$x_1^2 + y_2^2$',
  String.raw`$\frac{x_1}{y^2}+\sqrt{n}$`,
  'Mathematical intervals [0,1]',
  'https://example.invalid/fictional-paper',
  'Underscores_like_this, *asterisks*, and `ticks`',
  'Literal \\alpha and C:\\fictional\\path',
  '![fictional](https://example.invalid/paper.png)',
  '![[Fictional image]] and [[Fictional paper|label]]',
  '[Fictional link](https://example.invalid/paper) <img src="https://example.invalid/paper.png">',
  '$[Fictional link](https://example.invalid/paper)$ and $\\href{https://example.invalid}{link}$',
  'Line one\r\n# Injected heading\n```js\rInjected prose\u0085Injected separator\u2028End\u2029',
  'Mix $x_1^2$ with **bold**, ![image](https://example.invalid/x.png), and <b>HTML</b>'
 ];
 for(const title of titles){
  const body=await renderedPaper(title),heading=body.split(/\r?\n/).find(line=>line.startsWith('# '));
  assert(heading,JSON.stringify(title));
  assert.equal(visibleMetadata(heading.slice(2)),title.replace(/[\r\n\u000B\f\u0085\u2028\u2029]+/gu,' '),JSON.stringify(title));
  assert.equal(body.split(/\r?\n/).filter(line=>/^#\s/.test(line)).length,1,JSON.stringify(title));
  assert.equal(body.split(/\r?\n/).filter(line=>/^#{3,}`/.test(line)).length,0,JSON.stringify(title));
  assert.equal(body.split(/\r?\n/).filter(line=>/^```/.test(line)).length,4,JSON.stringify(title));
  assert.doesNotMatch(heading,/(?<!\\)!\[|(?<!\\)\[\[|(?<!\\)\[[^\]]+\]\(/,JSON.stringify(title));
  assert.doesNotMatch(heading,/(?<!\\)\bhttps?:\/\//iu,JSON.stringify(title));
  assert.doesNotMatch(heading,/(?<!\\)<\/?[A-Za-z!]/,JSON.stringify(title));
 }
 const unicode=await renderedPaper(titles[3]);
 assert.match(unicode,/# SL₂\\\(𝔽ₚ\\\) and ℤₚ/);
 const latex=await renderedPaper(titles[4]);
 assert.equal(latex.split('\n')[0],'# '+titles[4]);
 const subscripts=await renderedPaper(titles[5]);
 assert.equal(subscripts.split('\n')[0],'# '+titles[5]);
 assert.equal((await renderedPaper(titles[6])).split('\n')[0],'# '+titles[6]);
 assert.equal(PaperLayout.bibtex(await renderedPaper(titles[10])),PaperImport.bibtex({title:titles[10],author:[{literal:'Rae Example'}],edition:'Fictional edition'},'Fictional2024Paper'));
 const mixed=await renderedPaper(titles.at(-1));
 assert(mixed.includes('$x_1^2$'));
 assert.doesNotMatch(mixed.split(/\r?\n/).find(line=>line.startsWith('# ')),/(?<!\\)\*\*|(?<!\\)<b>/);
});
test('the paper heading retains ordinary inline mathematics, independently of the BibTeX copy',async()=>{
 for(const expression of [
  '$a/b$', '$x<y$', '$x>0$', '$|G|$', '$n!$', '$T^*$', '$[0,1]$', '$x^2+y^2=z^2$',
  String.raw`$\binom{n}{k}$`,String.raw`$\lVert x\rVert_2$`,String.raw`$G/H \cong K$`,
  String.raw`$\{x\in\mathbb{R}:x>0\}$`,String.raw`$SL_2(\mathbb{F}_p)$`
 ]){
  const title='On '+expression+' and $y_2$';
  assert.equal((await renderedPaper(title)).split('\n')[0],'# '+title);
 }
});
test('non-math dollars and rejected commands cannot swallow subsequent safe math',async()=>{
 for(const prefix of ['Cost $5 and ', '$$display$$ then ', '$unterminated ', String.raw`\$5 plus `,
  String.raw`$\href{https://example.invalid}{x}$ `, '$<img src=x>$ ', '$![[cover]]$ ', '$![t](u)$ ']){
  const heading=(await renderedPaper(prefix+'$x_1$')).split('\n')[0];
  assert(heading.endsWith('$x_1$'),heading);
  assert.equal(heading.match(/(?<!\\)\$/g)?.length,2,heading);
  assert.doesNotMatch(heading,/https?:\/\/|<img|\[\[|!\[/i);
 }
});
test('Obsidian comment, highlighting and block ID markers stay literal in metadata',async()=>{
 const heading=(await renderedPaper('==claim== %%hidden%% ^anchor')).split('\n')[0];
 assert.doesNotMatch(heading,/==|%%| \^anchor$/);
 assert.match(heading,/claim.*hidden.*anchor/);
});
test('legacy title matching respects CRLF, prevents partial matches and preserves the rest of the note',()=>{
 const title='Orbit [0,1]\nSecond line',tail='\r\n\r\n## Notes\r\nKeep [[this]] exactly.\r\n';
 const body='\r\n# '+title.replace('\n','\r\n')+tail;
 assert.equal(PaperLayout.updateGeneratedTitle(body,title,'Revised $x_2$'),'\r\n# Revised $x_2$'+tail);
 const padded='# Legacy [0,1]  '+tail;
 assert.equal(PaperLayout.updateGeneratedTitle(padded,'Legacy [0,1]','New'),'# New'+tail);
 const unchanged='# Plain title  '+tail;
 assert.equal(PaperLayout.updateGeneratedTitle(unchanged,'Plain title','Plain title'),unchanged);
 const edited=body.replace('Second line','Second line with notes');
 assert.equal(PaperLayout.updateGeneratedTitle(edited,title,'New'),edited);
});
test('renderTemplate protects metadata placeholders but preserves custom Markdown and BibTeX',()=>{
 const bibtex='@article{FictionalKey,\n  title = {Fictional \\{title\\}},\n  author = {Example, Rae}\n}';
 const template='# {{title}}\n\nAuthors: {{authors}}\n\nEdition: {{edition}}\n\n## Handwritten section\n\n[Personal link](https://example.invalid/notes)\n\n```research-library\npaper\n```\n\n```research-library\npaper-annotations\n```\n\n```bibtex\n{{bibtex}}\n```';
 const rendered=PaperLayout.renderTemplate(template,{
  title:'A title\n# injected ![[image]]',
  authors:'Rae **Example**\n<img src="https://example.invalid/a.png">',
  edition:'Edition `one`\n## injected',
  bibtex
 });
 assert.match(rendered,/## Handwritten section/);
 assert.match(rendered,/\[Personal link\]\(https:\/\/example\.invalid\/notes\)/);
 assert(rendered.includes(bibtex));
 assert.equal(rendered.split(/\r?\n/).filter(line=>/^#\s/.test(line)).length,1);
 assert.equal(rendered.split(/\r?\n/).filter(line=>/^## injected$/.test(line)).length,0);
 assert.doesNotMatch(rendered,/(?<!\\)!\[\[image\]\]/);
 assert.doesNotMatch(rendered,/(?<!\\)<img src=/);
});
test('bibliography updates replace only old generated headings and retain semantic metadata and notes',async()=>{
 async function update({title,headingTitle,priorTitle='![Fictional image](https://example.invalid/old.png)',repeat=false}){
  const {service,vault,put,pdf,reference}=importFixture(),bytes=Buffer.from('fictional PDF');
  put(pdf,bytes);
  const old={id:'FictionalKey',citekey:'FictionalKey',title:priorTitle,author:[{literal:'Rae Example'}],
   source_pdf:pdf,source_sha256:digest(bytes),record_kind:'reading',bibliography_version:1,
   attachment:['[['+pdf+']]'],issued:{'date-parts':[[2024]]},pdf_version:'Fictional edition'};
  let text='---\n'+JSON.stringify(old)+'\n---\n\n# '+headingTitle+
   '\n\n## My notes\n\nPreserve this personal note.\n\n## Reference details\n\n```bibtex\n@article{FictionalKey,\n  title = {Old semantic title}\n}\n```\n';
  const file=put(reference,text),meta={title,author:old.author,year:'2024',yearKind:'publication',
   edition:'Fictional edition',recordKind:'reading'};
  vault.read=async()=>text;
  vault.process=async(_,change)=>{text=change(text);};
  service.plugin.fields=()=>{
   const raw=text.match(/^---\n([\s\S]*?)\n---/)[1];
   if(raw.trimStart().startsWith('{'))return JSON.parse(raw);
   return Object.fromEntries(raw.split('\n').map(line=>{
    const split=line.indexOf(': ');return [line.slice(0,split),JSON.parse(line.slice(split+2))];
   }));
  };
  service.plugin.searchReview={indexFile(){}};
  const save=async()=>{
   const request={reference:file,expectedRaw:text,expectedHash:digest(bytes),
    meta:{...meta,importReview:reviewed(meta,bytes)}};
   await service.updateBibliography(request);
  };
  await save();
  const firstHeading=text.split(/\r?\n/).find(line=>line.startsWith('# '));
  if(repeat){
   const front=text.match(/^---\n[\s\S]*?\n---\n\n/)[0],body=text.slice(front.length);
   text='---\n'+JSON.stringify(service.plugin.fields(file))+'\n---\n\n'+body;
   await save();assert.equal(text.split(/\r?\n/).find(line=>line.startsWith('# ')),firstHeading);
  }
  return {text,firstHeading,saved:service.plugin.fields(file)};
 }
 const manual=await update({title:'Legacy [[paper]]',priorTitle:'Legacy [[paper]]',headingTitle:'My reading notes'});
 assert.equal(manual.firstHeading,'# My reading notes');
 const unchanged='![Fictional image](https://example.invalid/old.png)';
 const refreshed=await update({title:unchanged,headingTitle:unchanged,repeat:true});
 assert.equal(refreshed.firstHeading,PaperLayout.renderTemplate('# {{title}}',{title:unchanged}));
 assert.equal(refreshed.saved.title,unchanged);
 const escapedOld=PaperLayout.renderTemplate('# {{title}}',{title:'![Fictional image](https://example.invalid/old.png)'}).slice(2);
 for(const {headingTitle,priorTitle,manualHeading} of [
  {headingTitle:'![Fictional image](https://example.invalid/old.png)'},
  {headingTitle:escapedOld},
  {headingTitle:'Legacy title\n# old injected heading',priorTitle:'Legacy title\n# old injected heading'},
  {headingTitle:'A heading edited by the reader',manualHeading:true}
 ]){
  const nextTitle='New $x_1^2$ title with [[fictional target]]';
  const result=await update({title:nextTitle,headingTitle,priorTitle,repeat:true});
  if(manualHeading)assert.equal(result.firstHeading,'# A heading edited by the reader');
  else{
   assert.equal(result.firstHeading,PaperLayout.renderTemplate('# {{title}}',{title:nextTitle}));
   assert.doesNotMatch(result.firstHeading,/(?<!\\)!\[|(?<!\\)\[\[|(?<!\\)\[[^\]]+\]\(/);
  }
  assert.equal(result.saved.title,nextTitle);
  assert.equal(result.saved.citekey,'FictionalKey');
  assert.deepEqual(result.saved.attachment,['[[Papers/Example.pdf]]']);
  assert.match(result.text,/Preserve this personal note\./);
  assert(PaperLayout.bibtex(result.text).includes('title = {'+nextTitle+'}'));
 }
});
test('first-page DOI suggestions strip prose punctuation but preserve balanced suffixes',()=>{
 const detect=PaperImport.pageIdentifier;
 assert.equal(detect('See [10.1234/cloud(3)].,;:'),'10.1234/cloud(3)');
 assert.equal(detect('(10.1234/cloud[2]).'),'10.1234/cloud[2]');
 assert.equal(detect('See arXiv:2301.99999v2.'),'2301.99999v2');
 assert.equal(PaperImport.identifier('10.1234/cloud.').id,'10.1234/cloud.');
});
test('a page-one arXiv citation needs confirmation bound to the PDF and both IDs',async()=>{
 const {service,vault,put}=importFixture(),bytes=Buffer.from('fictional');
 const meta={title:'Clouds',author:[{literal:'Rae'}],edition:'v1',arxivId:'2301.99998v1'};
 const pageArxivId='2301.99999v2';
 service.inspect=async()=>({pageCount:1,identifier:pageArxivId});
 vault.create=put;
 const modal=Object.assign(Object.create(PaperImport.ImportModal.prototype),{
  metadata:meta,fields:Review.evidence(meta,'PDF'),localEvidence:{identifier:pageArxivId,fileHash:digest(bytes)},
  bytes,plan:{},saveButton:{setDisabled(){}},recordKind:'reading',destination:()=>undefined
 });
 for(const f of Object.values(modal.fields))f.confirmed=true;
 modal.drawButtons();assert.equal(modal.ready,false);
 modal.sourceMatched=true;modal.drawButtons();assert.equal(modal.ready,true);
 const confirmed=modal.meta();
 assert.equal(confirmed.importReview.pageArxivId,pageArxivId);
 for(const change of [{pageArxivId:'other'},{identifier:'other'},{fileHash:'other'},{sourceMatchConfirmed:false}]){
  await assert.rejects(service.save({bytes,meta:{...confirmed,importReview:{...confirmed.importReview,...change}}}),/Page 1|PDF changed|matches the PDF/);
 }
 assert.equal((await service.save({bytes,meta:confirmed})).duplicate,false);
});
test('source pages resolve safe relative links against the final URL and retain that evidence',async()=>{
 const original=global.DOMParser,bytes=Buffer.from('fictional report'),calls=[];
 let citation='javascript:alert(1)';
 global.DOMParser=class{parseFromString(){return {
  querySelector:key=>key.includes('citation_pdf_url')?{getAttribute:()=>citation}:null,
  querySelectorAll:key=>key==='a[href]'?['http://example.invalid/bad.pdf','report.pdf'].map(href=>({getAttribute:()=>href})):[]
 };}};
 try{
  const service=new PaperImport({app:{vault:{}}}),url='https://example.invalid/news/latest/';
  service.get=async href=>{calls.push(href);return calls.length===1?{text:'',url}:{arrayBuffer:bytes};};
  const meta=await service.sourcePage('https://example.invalid/start',{recordKind:'reading',fileHash:digest(bytes)});
  assert.deepEqual(calls,['https://example.invalid/start',url+'report.pdf']);
  assert.equal(meta.bibliographyEvidence.source,url);
  citation='../download';
  assert.equal(require('../src/bibliography').pageInfo('',url).pdfLinks[0],'https://example.invalid/news/download');
 }finally{if(original===undefined)delete global.DOMParser;else global.DOMParser=original;}
});
test('citation summary renders links only for valid HTTPS sources',()=>{
 const hrefs=[],summaryEl={empty(){},setText(){},createEl(tag,opt){if(tag==='a')hrefs.push(opt.attr.href);return this;},style:{}};
 for(const url of ['javascript:alert(1)','data:text/plain,1','http://example.invalid','https://user@'+'example.invalid','https://example.invalid/paper']){
  PaperImport.ImportModal.prototype.drawSummary.call({summaryEl,bytes:true,metadata:{url},fields:Review.evidence({},'PDF')});
 }
 assert.deepEqual(hrefs,['https://example.invalid/paper']);
});
test('bibliography updates reconcile primary classes from frontmatter, extras and legacy BibTeX',async()=>{
 async function update({oldFields={},bibFields=[],newArxivId='2301.99998v2',freshClass,expectConflict=false}={}){
  const {service,vault,put,pdf,reference}=importFixture(),bytes=Buffer.from('fictional PDF');
  put(pdf,bytes);
  const title='The ABC Conjecture for Fictional Graphs',author=[{given:'Rae',family:'Green'}];
  const old={id:'StableKey',citekey:'StableKey',title,author,source_pdf:pdf,source_sha256:digest(bytes),
   record_kind:'reading',bibliography_version:1,arxiv_id:'2301.99998v2',DOI:'10.5555/fictional',
   'container-title':'Fictional Journal',...oldFields};
  const lines=['  title = {The ABC Conjecture for Fictional Graphs}','  author = {Green, Rae}',
   '  eprint = {2301.99998v2}',...bibFields.map(([name,value])=>'  '+name+' = '+value)];
  let text='---\n'+JSON.stringify(old)+'\n---\n\n# '+title+
   '\n\n## My notes\n\nPreserve this private note.\n\n## Reference details\n\n```bibtex\n@article{StableKey,\n'+
   lines.join(',\n')+'\n}\n```\n';
  const file=put(reference,text),before=text;
  vault.read=async()=>text;vault.process=async(_,change)=>{text=change(text);};
  service.plugin.fields=()=>{
   const raw=text.match(/^---\n([\s\S]*?)\n---/)[1];
   if(raw.trimStart().startsWith('{'))return JSON.parse(raw);
   return Object.fromEntries(raw.split('\n').map(line=>{
    const split=line.indexOf(': ');return [line.slice(0,split),JSON.parse(line.slice(split+2))];
   }));
  };
  service.plugin.searchReview={indexFile(){}};
  const meta={title,author,year:'2024',yearKind:'publication',edition:'arXiv v2',recordKind:'reading',
   arxivId:newArxivId,...(freshClass?{primaryClass:freshClass}:{})};
  const request={reference:file,expectedRaw:before,expectedHash:digest(bytes),
   meta:{...meta,importReview:reviewed(meta,bytes)}};
  if(expectConflict){
   await assert.rejects(service.updateBibliography(request),/primary class.*conflict|conflicting.*primary class/i);
   assert.equal(text,before);
   return {text,saved:old,bib:require('../src/paper-layout').bibtex(text)};
  }
  await service.updateBibliography(request);
  const saved=service.plugin.fields(file),bib=require('../src/paper-layout').bibtex(text);
  return {text,saved,bib};
 }
 for(const existing of [
  {bibFields:[['PrimaryClass','{math.AG}']]},
  {oldFields:{bibtex_extras:{PRIMARYCLASS:'{math.AG}'}}},
  {oldFields:{primary_class:'math.AG'},bibFields:[['primaryClass','{math.AG}'],['PRIMARYCLASS','{math.AG}']]}
 ]){
  const result=await update(existing);
  assert.equal(result.saved.primary_class,'math.AG');
  assert.equal(result.saved.DOI,'10.5555/fictional');
  assert.equal(result.saved['container-title'],'Fictional Journal');
  assert.equal(result.saved.title,'The ABC Conjecture for Fictional Graphs');
  assert.match(result.bib,/@article\{StableKey,/);
  assert.match(result.bib,/title = \{The \{ABC\} Conjecture for Fictional Graphs\}/);
  assert.equal((result.bib.match(/^\s*primaryclass\s*=/gim)||[]).length,1);
  assert(result.bib.includes('eprint = {2301.99998v2}'));
  assert(result.bib.includes('archivePrefix = {arXiv}'));
  assert.match(result.text,/Preserve this private note\./);
 }
 const changed=await update({oldFields:{primary_class:'math.AG'},newArxivId:'2401.11111v1'});
 assert.equal(changed.saved.arxiv_id,'2401.11111v1');
 assert.equal(changed.saved.primary_class,undefined);
 assert.doesNotMatch(changed.bib,/^\s*primaryclass\s*=/im);
 for(const conflict of [
  {bibFields:[['primaryClass','{math.AG}'],['PRIMARYCLASS','{cs.CL}']]},
  {oldFields:{primary_class:'math.AG'},bibFields:[['primaryClass','{math.AG}']],freshClass:'cs.CL'}
 ])await update({...conflict,expectConflict:true});
});
test('direct record export retains a reviewed primary class stored in legacy extras',()=>{
 const service=Object.create(PaperImport.prototype);
 const bib=service.bibtexForRecord({id:'StableKey',citekey:'StableKey',bibliography_version:1,
  title:'A Fictional Study of Primes',author:[{given:'Rae',family:'Green'}],arxiv_id:'2301.99998v1',
  bibtex_extras:{PrimaryClass:'{math.PR}'}});
 assert.match(bib,/primaryClass = \{math\.PR\}/i);
 assert.equal((bib.match(/^\s*primaryclass\s*=/gim)||[]).length,1);
});
test('direct export refuses conflicting legacy arXiv categories instead of choosing the first',()=>{
 const service=Object.create(PaperImport.prototype);
 const entry={id:'StableKey',arxiv_id:'2301.99998v1',bibtex_extras:{PrimaryClass:'{math.PR}'}};
 assert.throws(()=>service.bibtexForRecord({...entry,primary_class:'math.AG'}),/conflicting.*class/i);
 assert.throws(()=>service.bibtexForRecord({...entry,bibtex_extras:{...entry.bibtex_extras,primaryclass:'math.AG'}}),/conflicting.*class/i);
});
for(const path of ['lookup','enrichment'])for(const category of [null,'math.PR'])
test(path+' uses only the new arXiv category after an ID change ('+category+')',async()=>{
 const {service,vault,put,pdf,reference}=importFixture(),bytes=Buffer.from('fictional PDF');
 put(pdf,bytes);
 const title='A Fictional Study of Primes',author=[{given:'Rae',family:'Green'}];
 const old={id:'StableKey',citekey:'StableKey',title,author,source_pdf:pdf,source_sha256:digest(bytes),
  record_kind:'reading',bibliography_version:1,arxiv_id:'2301.99998v2',primary_class:'math.AG',
  issued:{'date-parts':[[2024]]},pdf_version:'arXiv v2'};
 const bib='@article{StableKey,\n  title = {A Fictional Study of Primes},\n  author = {Green, Rae},\n  eprint = {2301.99998v2},\n  primaryClass = {math.AG}\n}';
 let text='---\n'+JSON.stringify(old)+'\n---\n\n# '+title+'\n\n## My notes\n\nPreserve this private note.\n\n## Reference details\n\n```bibtex\n'+bib+'\n```\n';
 const file=put(reference,text),before=text;
 vault.read=async()=>text;vault.process=async(_,change)=>{text=change(text);};
 service.plugin.fields=()=>{
  const raw=text.match(/^---\n([\s\S]*?)\n---/)[1];
  if(raw.trimStart().startsWith('{'))return JSON.parse(raw);
  return Object.fromEntries(raw.split('\n').map(line=>{const split=line.indexOf(': ');return [line.slice(0,split),JSON.parse(line.slice(split+2))];}));
 };
 service.plugin.searchReview={indexFile(){}};
 const newer={title,author,year:'2024',yearKind:'publication',edition:'arXiv v1',recordKind:'reading',
  arxivId:'2401.11111v1',identifier:'2401.11111v1',primaryClass:category};
 service.lookup=async()=>newer;
 const modal=Object.assign(Object.create(PaperImport.ImportModal.prototype),{
  metadata:{...newer,arxivId:'2301.99998v2',primaryClass:'math.AG',edition:'arXiv v2'},
  fields:Review.evidence(newer,'Fictional PDF'),recordKind:'reading',bytes,generation:0,identifierRevision:0,
  identifier:'2401.11111v1',sourceMatched:true,yearKind:'publication',yearKindEdited:false,localEvidence:{fileHash:digest(bytes)},
  service,pdfUrl:'',pdfControl:{setValue(){}},yearKindControl:{setValue(){}},status:{setText(){}},
  touch(){},draw(){},destination:()=>undefined
 });
 if(path==='lookup')await modal.lookup();
 else modal.applyBibliography(newer);
 modal.sourceMatched=true;
 const meta=modal.meta({confirm:true});
 await service.updateBibliography({reference:file,expectedRaw:before,expectedHash:digest(bytes),meta});
 const saved=service.plugin.fields(file),updatedBib=require('../src/paper-layout').bibtex(text);
 assert.equal(meta.primaryClass,category||undefined);
 assert.equal(saved.primary_class,category||undefined);
 assert.equal(saved.arxiv_id,newer.arxivId);
 assert.match(updatedBib,/eprint = \{2401\.11111v1\}/);
 assert.equal((updatedBib.match(/^\s*primaryclass\s*=/gim)||[]).length,category?1:0);
 if(category)assert.match(updatedBib,/primaryClass = \{math\.PR\}/);
 assert.match(text,/Preserve this private note\./);
 if(path==='lookup'){
  modal.changeIdentifier('');
  assert.equal(modal.meta().arxivId,old.arxiv_id);
  assert.equal(modal.meta().primaryClass,old.primary_class);
 }
});
for(const bom of ['','\uFEFF'])for(const eol of ['\n','\r\n'])
test('legacy bibliography clears both years and preserves format '+JSON.stringify([bom,eol]),async()=>{
 const {service,vault,put,pdf,reference}=importFixture(),bytes=Buffer.from('fictional');
 put(pdf,bytes);
 const meta={title:'Clouds',edition:'Local copy',author:[{literal:'Rae'}],year:''};
 const old={id:'Clouds',source_pdf:pdf,'container-title':'Cloud Journal',DOI:'10.1234/cloud',year:1999,issued:{'date-parts':[[2000]]},title:meta.title};
 let text='---\n'+JSON.stringify(old)+'\n---\n\n# Clouds\n\nKeep this paragraph.';
 text=bom+text.replace(/\n/g,eol);
 const file=put(reference,text);
 vault.read=async()=>text;vault.process=async(_,change)=>{text=change(text);};
 service.plugin.fields=()=>Object.fromEntries(text.split(/---\r?\n/)[1].trim().split('\n').map(line=>{
  const split=line.indexOf(': ');return [line.slice(0,split),JSON.parse(line.slice(split+2))];
 }));
 service.plugin.searchReview={indexFile(){}};
 await service.updateBibliography({reference:file,expectedRaw:text,expectedHash:digest(bytes),meta:{...meta,importReview:reviewed(meta,bytes)}});
 assert.doesNotMatch(text,/^(?:metadata_source|year|issued):/m);
 assert(text.startsWith(bom+'---'+eol));
 assert.equal(text.split(eol).join('').includes('\n'),false);
 assert(text.includes(['---','','# Clouds','','Keep this paragraph.'].join(eol)));
 assert.equal(require('../src/bibliography').fromRecord(service.plugin.fields()).year,'');
 assert.equal(require('../src/paper-layout').bibtex(text).replace(/\r\n/g,'\n'),service.bibtexForRecord(service.plugin.fields()));
});
test('busy import dialogs reject replacement files and reset discards prior evidence',async()=>{
 const modal=Object.assign(Object.create(PaperImport.ImportModal.prototype),{
  fileInput:{},busy:true,generation:7,revision:2,localEvidence:{fileHash:'old'},localName:'old.pdf',plan:{pdf:'old'}
 });
 modal.drawButtons();assert.equal(modal.fileInput.disabled,true);
 await modal.loadFile({arrayBuffer(){assert.fail('read while saving');}});
 assert.equal(modal.generation,7);assert.equal(modal.localName,'old.pdf');
 modal.busy=false;modal.drawButtons();assert.equal(modal.fileInput.disabled,false);
 modal.reset();assert.equal(modal.localEvidence,null);assert.equal(modal.localName,'');assert.equal(modal.plan,null);
 modal.reference={};modal.drawButtons();assert.equal(modal.fileInput.disabled,true);
});
test('inventory import rejects linked, oversized, non-file and changed inputs before saving',async t=>{
 const dir=fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'fictional-import-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=dir+'/cloud.pdf',link=dir+'/alias.pdf',data=Buffer.from('%PDF-fictional');
 fs.writeFileSync(file,data);
 const service=new PaperImport({app:{}});let saves=0;
 service.save=async({bytes})=>{saves++;assert.deepEqual(Buffer.from(bytes),data);};
 await service.saveLocalFile(file,{expectedSha256:digest(data)});
 await assert.rejects(service.saveLocalFile(file,{expectedSha256:'changed'}),/changed/);
 await assert.rejects(service.saveLocalFile(dir,{}),/regular/);
 if(process.platform!=='win32'){
  fs.symlinkSync(file,link);
  await assert.rejects(service.saveLocalFile(link,{}),/regular/);
 }
 fs.truncateSync(file,513*1024*1024);
 await assert.rejects(service.saveLocalFile(file,{}),/512 MiB/);
 assert.equal(saves,1);
});
test('uncheckable references stop writes while ordinary notes and BOM headers stay usable',async()=>{
 const {service,vault,files}=importFixture(),ref={path:'References/Cloud.md'};
 service.plugin.references=()=>[ref];
 for(const text of [null,'---\n{\n---','---\n{}','---\n[]\n---']){
  vault.read=async()=>{if(text===null)throw Error('read failed');return text;};
  await assert.rejects(service.save({meta:{},bytes:Buffer.from('fixture')}),/duplicates or citation keys.*Cloud/);
 }
 assert.equal(files.size,0);
 vault.read=async()=>'\uFEFF---\r\n{"citekey":"Cloud"}\r\n---\r\n';
 assert.equal((await service.referenceFields([ref],{saving:true})).get(ref.path).citekey,'Cloud');
 vault.read=async()=>'# Ordinary note';
 await service.referenceFields([ref],{saving:true});
});

test('BibTeX distinguishes literal paths and escaped punctuation from math commands',()=>{
 const title=String.raw`C:\Orbit\leaf foo\bar A \\ B \$5 \& \_ \{x\} $n_1+\mathbb{R}$ $$\Gamma^2$$`;
 const out=PaperImport.bibtex({title},'leaf');
 assert(out.includes('C:\\textbackslash{}Orbit\\textbackslash{}leaf foo\\textbackslash{}bar'));
 assert(out.includes('A \\textbackslash{}\\textbackslash{} B \\$5 \\& \\_ \\{x\\}'));
 assert(out.includes('$n_1+\\mathbb{R}$ $$\\Gamma^2$$'));
});
function identifierFixture(){
 const metadata={journal:'Orbit',volume:'2',issue:'1',pages:'3-7',doi:'10.1234/leaf',url:'https://example.invalid/leaf'};
 const noop=()=>{};
 return Object.assign(Object.create(PaperImport.ImportModal.prototype),{
  metadata,fields:Review.evidence({title:'Leaf'},'Local PDF'),extraEdited:new Set(),sourceMatched:true,
  generation:0,recordKind:'reading',status:{setText:noop},draw:noop,touch:noop,pdfControl:{setValue:noop},
  yearKindControl:{setValue:noop},yearKind:'publication',bytes:new Uint8Array([1]),service:{}
 });
}
test('typing and clearing an identifier preserves saved fields and drops only lookup suggestions',async()=>{
 const dialog=identifierFixture(),original={...dialog.metadata};
 dialog.changeIdentifier('10.');dialog.changeIdentifier('');
 assert.deepEqual(dialog.metadata,original);
 assert(!dialog.sourceMatched&&!dialog.lookupStale);
 dialog.changeIdentifier('10.1234/ring');
 dialog.service.lookup=async()=>({title:'Ring',doi:dialog.identifier,volume:undefined,journal:'Rings',pdfUrl:'https://example.invalid/ring'});
 await dialog.lookup();
 assert.equal(dialog.metadata.volume,'2');
 assert.equal(dialog.metadata.journal,'Rings');
 dialog.extraEdited.add('journal');dialog.metadata.journal='My edit';
 dialog.changeIdentifier('');
 assert.deepEqual({...dialog.metadata},{...original,journal:'My edit'});
 assert.equal(dialog.fields.title.value,'Leaf');
 assert(!dialog.pdfUrl&&!dialog.registry);
});
test('an identifier edited away and back still invalidates an in-flight response',async()=>{
 const dialog=identifierFixture();
 dialog.changeIdentifier('10.1234/ring');
 dialog.service.lookup=async()=>({title:'Stale',doi:dialog.identifier});
 const task=dialog.lookup();
 dialog.changeIdentifier('');dialog.changeIdentifier('10.1234/ring');
 await task;
 assert(!dialog.registry&&dialog.lookupStale&&!dialog.busy);
 assert.equal(dialog.metadata.doi,'10.1234/leaf');
});

test('a failed import releases the loading task and gives PDF.js only a copy of the selected bytes',async()=>{
 const mod={exports:{}},failure=Error('Damaged orbit paper'),captured=[];
 let released=0;
 const pdfjsLib={getDocument({data,isEvalSupported}){
  assert.equal(isEvalSupported,false);
  captured.push(Buffer.from(data).toString());
  structuredClone(data,{transfer:[data.buffer]});
  return {promise:Promise.reject(failure),destroy:async()=>{released++;}};
 }};
 vm.runInNewContext(fs.readFileSync(importerPath,'utf8'),{
  module:mod,Buffer,crypto,URL,window:{pdfjsLib},
  require:name=>name==='obsidian'?{Modal:class{},loadPdfJs:async()=>{}}:localRequire(name)
 });
 const bytes=Buffer.from('xx%PDF-truncatedZZ').subarray(2,-2);
 for(const view of [bytes,new Uint8Array(bytes),new Uint8Array(bytes).buffer]){
  await assert.rejects(mod.exports.prototype.inspect.call({},view,'Orbit.pdf'),error=>error===failure);
  assert.equal(Buffer.from(view).toString(),'%PDF-truncated');
 }
 assert.deepEqual(captured,Array(3).fill('%PDF-truncated'));
 assert.equal(released,3);
});

test('local PDF inspection separates a printed byline date from affiliation and body text',async()=>{
 const line=(str,y,height=13,x=20)=>({str,height,transform:[1,0,0,height,x,y]});
 const title=line('Orbit bounds for paper moons',740,22);
 const body=[line('Lemma 1. Every blue orbit has at most seven rings.',633,16),line('Proof. Count one ring for each fictional day.',578)];
 const mod={exports:{}};
 let items;
 const doc={numPages:2,getMetadata:async()=>({info:{CreationDate:'D:20200101'}}),
  getPage:async()=>({getTextContent:async()=>({items})}),destroy:async()=>{}};
 vm.runInNewContext(fs.readFileSync(importerPath,'utf8'),{
  module:mod,Buffer,crypto,URL,window:{pdfjsLib:{getDocument:()=>({promise:Promise.resolve(doc)})}},
  require:name=>name==='obsidian'?{Modal:class {},loadPdfJs:async()=>{}}:localRequire(name)
 });
 const inspect=()=>mod.exports.prototype.inspect.call({plugin:{references:()=>[]}},Buffer.from('%PDF-test'),'Orbit-named.pdf');
 for(const byline of [[line('Aster Vale and Nori Elm | 2025 | Fictional research',706)],
  [line('Aster Vale and Nori Elm |',706),line('2025',706,13,210),line('| Fictional research',706,13,280)]]){
  items=[title,...byline,...body];
  const result=await inspect();
  assert.equal(result.reviewFields.authors.value,'Aster Vale\nNori Elm');
  assert.equal(result.reviewFields.year.value,'2025');
  assert.equal(result.yearKind,'document-date');
  assert.equal(result.reviewFields.year.confirmed,false);
 }
 items=[title,line('Aster Vale',706),...body,line('2024',100)];
 const result=await inspect();
 assert.equal(result.reviewFields.authors.value,'Aster Vale');
 assert.equal(result.year,'');
 const inspectByline=async(author,printed=author,creators=null)=>{
  items=[title,line(printed,706),line('2025',680),...body];
  doc.getMetadata=async()=>({info:{Author:author},metadata:{get:key=>key==='dc:creator'?creators:null}});
  return (await inspect()).reviewFields.authors;
 };
 const pair='Aster Vale and Nori Elm',suggestion=await inspectByline(pair);
 assert.equal(suggestion.value,'Aster Vale\nNori Elm');
 assert.equal(suggestion.confirmed,false);
 assert.equal(suggestion.status,'suggested');
 assert(suggestion.alternatives.some(a=>a.value===pair&&a.source==='Embedded PDF/XMP'));
 assert.equal((await inspectByline(pair,'Aster Vale')).value,pair);
 assert.equal((await inspectByline(pair,'Aster Vale',['Aster Vale','Nori Elm'])).value,'Aster Vale\nNori Elm');
 for(const organization of ['Research and Development Center','Orbit Lab and River Institute','Blue Research and Green Science']){
  assert.equal((await inspectByline(organization)).value,organization);
 }
});
test('changing document type replaces the inspection prompt and resets the source match',()=>{
 const dialog=identifierFixture();
 let status;
 dialog.status.setText=t=>status=t;
 dialog.changeRecordKind('unclassified');
 assert.match(status,/Choose a document type/);
 for(const kind of ['reading','draft']){
  dialog.changeRecordKind(kind);
  assert.match(status,/Review the summary/);
  assert.equal(dialog.sourceMatched,false);
 }
});

test('a separate date after a byline ends the author list before a numbered section',()=>{
 const {titlePage}=require('../src/pdf-metadata');
 const line=(str,y,height)=>({str,transform:[1,0,0,1,54,y],height});
 const title=line('Parity on Blue Orbits',649,33);
 const names=line('Aster Vale and Nori Elm',613,15);
 const date=line('2025',588,12);
 const page=titlePage([title,names,date,line('1    The alternating cycle',510,18)]);
 assert.deepEqual(page.author,[{literal:'Aster Vale'},{literal:'Nori Elm'}]);
 assert.equal(page.year,'2025');
 const first=titlePage([title,line('2025',625,12),names]);
 assert.deepEqual(first.author,page.author);
});
test('a prominent dated byline stays separate from a multiline title',()=>{
 const {titlePage}=require('../src/pdf-metadata');
 const line=(str,y,height)=>({str,height,transform:[1,0,0,height,20,y]});
 const page=titlePage([line('Fictional bounds',740,20),line('for paper moons',714,19),
  line('Aster Vale | 2025 | Lunar Institute',686,18)]);
 assert.equal(page.title,'Fictional bounds for paper moons');
 assert.deepEqual(page.author,[{literal:'Aster Vale'}]);
 assert.equal(page.year,'2025');
});
test('a dated affiliation after the author is not a second author',()=>{
 const {titlePage}=require('../src/pdf-metadata');
 const line=(str,y,height)=>({str,height,transform:[1,0,0,height,20,y]});
 const page=titlePage([line('Fictional bounds for paper moons',740,20),
  line('Aster Vale',700,13),line('Lunar Institute | 2025',676,12)]);
 assert.deepEqual(page.author,[{literal:'Aster Vale'}]);
});

test('only explicitly public reading imports can fetch missing bytes from a link',async()=>{
 const service=new PaperImport({references:()=>[]});
 let requests=0;
 service.get=async()=>{requests++;throw Error('Unexpected request');};
 const pdfUrl='https://example.invalid/orbit.pdf';
 for(const meta of [{recordKind:'draft'},{recordKind:'unclassified'},{},{recordKind:'reading',local_processing_only:true}]){
  await assert.rejects(service.save({meta:{...meta,pdfUrl}}),/local PDF/i);
 }
 assert.equal(requests,0);
 await assert.rejects(service.save({meta:{recordKind:'reading',pdfUrl}}),/Unexpected request/);
 assert.equal(requests,1);
});

test('dated columns handle year-first names, month dates, suffixes and institution lines',()=>{
 const {titlePage}=require('../src/pdf-metadata');
 const line=(str,y,height=13)=>({str,height,transform:[1,0,0,height,20,y]});
 const title=line('Fictional bounds for paper moons',740,20);
 for(const [byline,name] of [['2025 | Aster Vale | Lunar Institute','Aster Vale'],
  ['Aster Vale | March 2025 | Fictional research','Aster Vale'],
  ['Aster Vale Jr. | 2025 | Lunar Institute','Aster Vale Jr.']]){
  const page=titlePage([title,line(byline,706)]);
  assert.deepEqual(page.author,[{literal:name}]);
  assert.equal(page.year,'2025');
 }
 for(const org of ['Fictional research','Orbital Observatory','Bell Labs']){
  const page=titlePage([title,line('Aster Vale',706),line(org+' | 2025',680)]);
  assert.deepEqual(page.author,[{literal:'Aster Vale'}]);
  assert.equal(page.year,'2025');
 }
});

test('a split Proof title is retained and an isolated footer number is not a date',()=>{
 const {titlePage}=require('../src/pdf-metadata');
 const line=(str,y,height)=>({str,height,transform:[1,0,0,height,20,y]});
 const page=titlePage([line('Proof',740,20),line('complexity of paper moons',716,20),
  line('Aster Vale',680,13),line('1234',35,10)]);
 assert.equal(page.title,'Proof complexity of paper moons');
 assert.equal(page.year,undefined);
});

test('split year runs need adjacent PDF coordinates, and conflicting column dates stay unresolved',()=>{
 const {titlePage}=require('../src/pdf-metadata');
 const line=(str,x,y=700,height=12,width=12)=>({str,height,width,transform:[1,0,0,height,x,y]});
 const title=line('Fictional orbits of paper moons',20,740,20);
 const page=x=>titlePage([title,line('Aster Vale |',20),line('18',110),line('32',x),line('| Lunar Institute',160)]);
 assert.equal(page(122).year,'1832');
 assert.equal(page(145).year,undefined);
 assert.equal(titlePage([title,line('Aster Vale | 2024 | 2025',20)]).year,undefined);
});
