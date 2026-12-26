const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const rules = require('../src/naming-rules');

const importerPath = require.resolve('../src/paper-import');
const localRequire = createRequire(importerPath);
const pluginModule = { exports: {} };
vm.runInNewContext(fs.readFileSync(importerPath, 'utf8'), {
  module: pluginModule, Buffer, crypto, URL, AbortController, setTimeout, clearTimeout,
  require: name => name === 'obsidian' ? { Modal: class {}, parseYaml: JSON.parse } : localRequire(name),
});
const PaperImport = pluginModule.exports;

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
