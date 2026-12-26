const test=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module');
const orig=Module._load;
Module._load=function(id,...args){return id==='obsidian'?{Notice:class{}}:orig.call(this,id,...args)};
const Reading=require('../src/reading-progress');
Module._load=orig;
const {latest,valid,state}=Reading.helpers;
const page={edition:'one',page:9,total:22,time:20},m={source_sha256:'one',reading_place:page};
test('most recent valid page wins across devices even when reading backwards',()=>{
 const local={...page,page:3,time:22};
 assert.equal(latest(m,local),local);assert.equal(latest(m,{...local,time:19}),page);
 assert.equal(latest(m,null),page);
});
test('other editions and corrupt positions are ignored',()=>{
 assert.equal(latest({...m,source_sha256:'two'},page),undefined);
 for(const data of [{page:0},{page:3.1},{page:23},{time:-1},{total:0},{total:'22'}])assert(!valid({...page,...data},'one'));
});
test('last page never marks a paper read and drafts stay separate',()=>{
 assert.equal(state(m,{...page,page:22}),'progress');
 assert.equal(state({...m,reading_status:'read'},page),'read');
 assert.equal(state({...m,record_kind:'draft'},page),'draft');
 assert.equal(state({reading_status:'reading'}),'progress');assert.equal(state({}),'unread');
});
test('quick jumps and paused sessions cannot replace progress',()=>{
 const r=Object.create(Reading.prototype),reader={},called=[];
 const cur={path:'a',page:8,total:22,reader};
 Object.assign(r,{p:{fields:()=>({...m,source_pdf:'a'})},sessions:new Map([['a',{id:'one'}]]),local:{},current:()=>cur,remember:x=>called.push(x)});
 r.sample();cur.page=13;r.sample();assert.equal(called.length,0);
 r.pending.since-=2000;r.sample();r.sample();assert.equal(called.length,1);
 r.pause('a');cur.page=3;r.sample();assert.equal(called.length,1);
});
const fs=require('node:fs');
const source=fs.readFileSync(require.resolve('../src/main'),'utf8');
const statusAction=Function('libraryWrites','discover','return ({'+source.slice(source.indexOf('  readingStatusAction(file){'),source.indexOf('  resultCopyAction('))+'}).readingStatusAction')(require('../src/library-writes'),require('../src/library-discovery'));
function devices(saved){
 const ref={path:'References/Example.md'},live={source_pdf:'book.pdf',source_sha256:'one',reading_status:'read'};
 if(saved)live.reading_place={...saved};
 function open(){
  const cached=structuredClone(live),local={},app={vault:{getAbstractFileByPath:()=>ref},fileManager:{processFrontMatter:async(f,change)=>{assert.equal(f,ref);change(live)}},saveLocalStorage(){},workspace:{trigger(){}}};
  const p={app,fields:()=>cached},reader=Object.assign(Object.create(Reading.prototype),{app,p,local,sessions:new Map(),ref:()=>ref,current:()=>({path:'book.pdf',page:12,total:22})});
  p.reading=reader;
  return {reader,local,cached,menu:()=>statusAction.call(p,ref)[0]};
 }
 return {live,open};
}
test('In progress on A stays in progress on B without sharing a local bookmark',async()=>{
 const {live,open}=devices(),a=open();a.local.one=page;
 assert.equal(a.menu().title,'Mark as in progress');
 await a.menu().action();
 assert.equal(live.reading_status,'reading');assert(!live.reading_place);
 const b=open();assert.equal(state(b.cached,b.reader.get(b.cached)),'progress');
 await b.menu().action();assert.equal(live.reading_status,'read');
 await open().menu().action();assert.equal(live.reading_status,'unread');
});
test('An open menu cannot overwrite another device’s changed status or edition',async()=>{
 for(const patch of [{reading_status:'reading'},{source_sha256:'two'},{source_pdf:'other.pdf'}]){
  const {live,open}=devices(page),a=open(),action=a.menu().action;
  Object.assign(live,patch);Object.assign(a.cached,patch);
  const before=structuredClone(live);await assert.rejects(action(),/changed/);assert.deepEqual(live,before);
 }
});
test('Only an explicit share copies the position and it is available on another device',async()=>{
 const {live,open}=devices(page),a=open();a.local.one={...page,page:4,time:50};
 assert.equal(open().reader.get(live).page,9);await a.reader.share();
 const b=open();assert.equal(b.reader.get(b.cached).page,12);assert.equal(live.reading_status,'read');
 assert.deepEqual(b.local,{});
});
test('An arriving, removed or newer shared place cannot be overwritten from stale metadata',async()=>{
 for(const [before,after] of [[undefined,page],[page,null],[page,{...page,page:8}],[page,{...page,time:22}]]){
  const {live,open}=devices(before),a=open();
  live.reading_place=after;await assert.rejects(a.reader.share(),/changed/);
  assert.deepEqual(live.reading_place,after);assert.deepEqual(a.local,{});
 }
 const {open}=devices({...page,time:Date.now()+60000});await assert.rejects(open().reader.share(),/clock/);
});
test('The PDF toolbar uses its own page even with the same paper open twice',async()=>{
 const leaf=page=>({view:{file:{path:'book.pdf'},getViewType:()=>'pdf',viewer:{child:{pdfViewer:{pdfViewer:{currentPageNumber:page,pagesCount:22,container:{clientWidth:640}}}}}}});
 const {open,live}=devices(),{reader}=open();
 delete reader.current;
 reader.app.workspace.activeLeaf=leaf(15);
 assert.equal(reader.current().page,15);
 await reader.share(leaf(8));assert.equal(live.reading_place.page,8);
 await assert.rejects(reader.share(leaf(0)),/page to load/);assert.equal(live.reading_place.page,8);
});
test('a shared reading menu excludes references to PDFs outside its own folder',()=>{
 const libraryScope=require('../src/library-scope').inFolder('Study');
 const plugin={libraryScope,app:{vault:{}},fields:()=>({source_pdf:'Papers/Other.pdf'})};
 assert.deepEqual(statusAction.call(plugin,{path:'Study/References/Tree.md'}),[]);
});
