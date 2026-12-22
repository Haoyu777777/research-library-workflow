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
  module: pluginModule, Buffer, crypto,
  require: name => name === 'obsidian' ? { Modal: class {} } : localRequire(name),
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
