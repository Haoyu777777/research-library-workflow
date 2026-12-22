const test=require('node:test'),assert=require('node:assert/strict');
const View=require('../src/stable-note-view');
const pos=line=>({position:{start:{line}}});
const cache={headings:[{level:1,heading:'Readable title',...pos(8)}],sections:[{type:'yaml',...pos(0)},{type:'heading',...pos(8)}]};
test('Use leading page titles, including filenames with version or page prefixes',()=>{
 for(const folder of ['References','Annotations','Results','Projects','Notes','Proofs','Citation lists','Inbox','Help','Templates']){
  const f={path:folder+'/p0001 - Longer file name.md'};
  assert.equal(View.hasPageTitle(f,cache),true);
  assert.equal(View.hasPageTitle(f,{}),false);
  assert.equal(View.hasPageTitle(f,{...cache,sections:[{type:'paragraph',...pos(6)},...cache.sections]}),false);
  assert.equal(View.hasPageTitle(f,{...cache,headings:[{level:2,...pos(8)}]}),false);
 }
 assert(View.hasPageTitle({path:'Home.md'},cache));
 assert(!View.hasPageTitle({path:'Other.md',basename:'Other'},cache));
 assert(View.hasPageTitle({path:'Readable title.md',basename:'Readable title'},cache));
});
test('Tabs update independently through switch, cache change, and unload',()=>{
 const listeners={},cleanup=[],events={on:(key,fn)=>{listeners[key]=fn;}};
 const pane=path=>({file:{path,cache},containerEl:{classList:{toggle(k,b){this.on=b},remove(){this.on=false}}}});
 const a=pane('Projects/One.md'),b=pane('Other.md');
 View.trackTitles({app:{workspace:{...events,getLeavesOfType:()=>[{view:a},{view:b}],onLayoutReady:fn=>fn()},vault:events,metadataCache:{...events,getFileCache:file=>file.cache}},registerEvent(){},register:fn=>cleanup.push(fn)});
 const check=(x,y)=>assert.deepEqual([a,b].map(v=>v.containerEl.classList.on),[x,y]);
 check(true,false);
 a.file.cache=null;listeners.changed(a.file);check(false,false);
 b.file={path:'Home.md',cache};listeners['file-open'](b.file);check(false,true);
 cleanup.forEach(fn=>fn());check(false,false);
});
const Questions=require('../src/question-status');
test('Rendering a legacy blank question section never edits the note, but entering a question enables its control',()=>{
 for(const nl of ['\n','\r\n']){
  const raw=['# Result','','## Questions to check','','## Possible changes / proof ideas','My text'].join(nl);
  assert.equal(Questions.forDisplay(raw),raw);
  assert.equal(Questions.forDisplay('## Open questions'+nl),'## Open questions'+nl);
  const written=raw.replace('## Questions to check','## Questions to check'+nl+'Does this extend?');
  const view=Questions.forDisplay(written);
  assert.match(view,/question-status/);assert.match(view,/Does this extend/);
  assert.equal(Questions.forDisplay(view),view);
  assert.match(Questions.addSection(raw),/question-status/);
 }
});
