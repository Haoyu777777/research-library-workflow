const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const rules = require('../src/naming-rules');

const importerPath = require.resolve('../src/paper-import');
const localRequire = createRequire(importerPath);
const pluginModule = { exports: {} };
vm.runInNewContext(fs.readFileSync(importerPath, 'utf8')+'\nObject.assign(module.exports,{ImportModal,pageIdentifier});', {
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

function arxivReply({record,title='Orbit lemma',history='',pdf='',landing}){
 const module={exports:{}};
 const text=value=>({textContent:value,getAttribute:()=>value});
 class DOMParser{
  parseFromString(_raw,type){
   if(type==='text/html'){
    const values={citation_arxiv_id:record,citation_title:title,citation_pdf_url:pdf};
    return {querySelector:q=>text(q==='.submission-history'?history:values[q.match(/name="(.*?)"/)?.[1]]),
     querySelectorAll:()=>[text('Aster Vale')]};
   }
   const fields={id:'https://arxiv.org/abs/'+record,title,author:'Aster Vale'};
   const entry={getElementsByTagName:k=>k==='author'?[{getElementsByTagName:()=>[text(fields.author)]}]:[text(fields[k])]};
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
