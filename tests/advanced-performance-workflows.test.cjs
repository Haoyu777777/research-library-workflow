const test=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module');
const load=Module._load;
const mock=new Proxy({parseYaml:()=>({})},{get:(obj,key)=>obj[key]||class{}});
Module._load=function(id,...args){return id==='obsidian'?mock:load.call(this,id,...args)};
const Search=require('../src/search-review'),Library=require('../src/main'),Source=require('../src/source-links'),Workflow=require('../src/annotations');
Module._load=load;

test('Batch reference resolution respects named, ambiguous, private, moved and legacy editions',()=>{
 const refs=[['a','A','1'],['b','A','1'],['c','A','2'],['d','B','1'],['e','C'],['f']].map(([path,source_pdf,source_sha256])=>({path,m:{source_pdf,source_sha256,local_processing_only:path==='d'}}));
 const find=Source.referenceLookup(refs);
 for(const reference of [undefined,'a','c','d','f','moved'])
  for(const source_pdf of [undefined,'A','B','C','gone'])
   for(const source_sha256 of [undefined,'1','2','3']){
    const meta={reference,source_pdf,source_sha256};
    assert.equal(find(meta),Source.reference(meta,refs));
   }
});

test('Paper note lookup respects versions, page order and later note changes',()=>{
 const files=[['x',2,'a'],['x',1,'a'],['x',1,'b'],['y',1,'a']].map(([source_pdf,source_page,source_sha256],i)=>({source_pdf,source_page,source_sha256,type:'research-annotation',path:'Annotations/n'+i+'.md',basename:'n'+i}));
 const flow=new Workflow({app:{vault:{getMarkdownFiles:()=>files}},fields:f=>f});
 const find=flow.paperNoteLookup();
 for(const version of ['a','b','missing',undefined])assert.deepEqual(find('x',version),flow.paperNotes('x',version));
 files.shift();assert.equal(flow.paperNoteLookup()('x','a').length,1);
});

test('Delayed reads cannot replace newer edits or resurrect renamed or deleted notes',async()=>{
 const file={path:'Notes/a.md',extension:'md',basename:'a'};
 const pending=[],vault={getAbstractFileByPath:()=>file,read:()=>new Promise(res=>pending.push(res))};
 const s=new Search({app:{vault}});
 const first=s.indexFile(file),second=s.indexFile(file);
 pending[1]('edited');await second;pending[0]('old');await first;
 assert.equal(s.records.get(file.path).ownText,'edited');
 const old=s.indexFile(file);s.forget(file.path);file.path='Notes/new.md';
 pending[2]('before rename');await old;assert.equal(s.records.size,0);
 const deleted=s.indexFile(file);vault.getAbstractFileByPath=()=>null;
 pending[3]('deleted');await deleted;assert.equal(s.records.size,0);
});

test('A sync burst refreshes search once and an explicit refresh consumes a queued read',async()=>{
 let reads=0,events=0;
 const files=Array.from({length:12},(_,i)=>({extension:'md',path:'Notes/'+i+'.md',basename:String(i)}));
 const s=new Search({run:fn=>fn(),app:{workspace:{trigger(){events++}},vault:{getAbstractFileByPath:path=>files.find(f=>f.path===path),read:async()=>{reads++;return 'text'}}}});
 for(const file of files){s.queue(file);s.queue(file)}
 await s.indexFile(files[0]);
 await new Promise(resolve=>setTimeout(resolve,320));
 assert.equal(reads,files.length);assert.equal(events,1);assert.equal(s.records.size,files.length);
});

test('Home keeps eight initial paper cards and every filtered card remains reachable in order',()=>{
 const refs=Array.from({length:123},(_,i)=>({path:String(i),title:'Graph '+i}));
 const cards=[],more=[];
 const el={empty(){cards.length=more.length=0},closest:()=>true,createDiv(){const card={dataset:{},createEl:()=>card,createDiv:()=>card};cards.push(card);return card}};
 const plugin={fields:f=>f,reading:{get(){}},paperInfo:()=>({}),annotationWorkflow:{paperNoteLookup:()=>()=>[]},
  button(host,title,click){if(host===el)more.push(click);return {addClass(){},remove(){}}},related:{action(){}},organizePaperMenu(){},citationMenu(){},readingStatusAction:()=>[],actionMenu(){}};
 for(const kind of ['*','reading']){
  Library.prototype.renderPaperCards.call(plugin,el,refs,{kind});
  assert.equal(cards.length,kind==='*'?8:40);
  while(more.length)more.shift()();
  assert.deepEqual(cards.map(c=>c.dataset.researchPath),refs.map(f=>f.path));
 }
});
