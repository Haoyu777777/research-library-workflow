const {test}=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module');
const load=Module._load;
Module._load=function(id,...args){return id==='obsidian'?{SuggestModal:class{}}:load.call(this,id,...args)};
const {capture,matches,linkText,markerFor}=require('../src/research-links');
Module._load=load;
function fixture(){
 const file={path:'test.md',extension:'md'};
 const from={line:0,ch:1},to={line:0,ch:4};
 const editor={text:'hello',getValue(){return this.text},getCursor(which){return which==='to'?to:from},getSelection(){return 'ell'},replaceRange(value,a,b){this.text=this.text.slice(0,a.ch)+value+this.text.slice(b.ch)},setCursor(p){this.pos=p},focus(){}};
 return {editor,view:{file,editor},from,to};
}
test('research links can be inserted in mixed-case Markdown without changing the path',()=>{
 const {editor,view}=fixture();
 Object.assign(view.file,{path:'Notes/Orbit.mD',extension:'mD'});
 capture(editor,view).insert('[[Orbit]]');
 assert.equal(editor.text,'h[[Orbit]]o');
 assert.equal(view.file.path,'Notes/Orbit.mD');
});
test('link insertion respects selection and puts cursor after it',()=>{
 const {editor,view}=fixture();capture(editor,view).insert('[[target|ell]]');assert.equal(editor.text,'h[[target|ell]]o');assert.equal(editor.pos.ch,15);
});
test('editor changes, tab switches and selection across lines do not overwrite text',()=>{
 const {editor,view,to}=fixture();const t=capture(editor,view);editor.text='later edit';assert.throws(()=>t.insert('x'));assert.equal(editor.text,'later edit');
 const u=capture(editor,view);view.file={};assert.throws(()=>u.insert('y'));to.line=4;assert.throws(()=>capture(editor,view));
});
test('properties and multi-cursor selections protected',()=>{
 const {editor,view}=fixture();editor.text='---\ntitle: My note\n---\n';assert.throws(()=>capture(editor,view));editor.text='test';editor.listSelections=()=>[{},{}];assert.throws(()=>capture(editor,view));
});
test('stable identity follows renumbering but not repeated names, pages or editions',()=>{
 const mark={nm:'a',page:2,id:'1R',subtype:'/Highlight'},row={mark,version:'v',page:2},a={...mark,id:'4R'};
 const state={annotations:[a],version:'v',pageCount:3};assert.equal(markerFor(row,state),a);
 for(const change of [{version:'other'},{annotations:[mark,a]},{annotations:[{...a,page:3}]},{annotations:[]},{pageCount:1}])assert.throws(()=>markerFor(row,{...state,...change}));
});
test('an unnamed replacement cannot reuse a PDF object number',()=>{
 const mark={id:'1R',page:1,snapshot:{prior:true}};
 assert.throws(()=>markerFor({mark,version:'v',page:1},{annotations:[{...mark,snapshot:{prior:false}}],version:'v',pageCount:3}));
});
test('page filters honor bounds and math aliases',()=>{
 const paper={file:{path:'book.md'},heading:'group',search:'group example',pdf:{},paper:true,pageCount:10};
 const note={...paper,paper:false,page:9,mark:{id:'1R'},file:{path:'n.md'},search:'example ci'};
 assert.equal(matches([paper],'Example p10','x')[0].page,10);assert.equal(matches([paper],'p11','x').length,0);
 assert.equal(matches([note],'C_i p9','n.md')[0].kind,'PDF passage');
 assert.equal(matches([note],'Cᵢ','x')[0],note);
});
test('selection including brackets stays a valid link',()=>{
 const link=linkText({},'a.md',{path:'Papers/X (Y).pdf'},'#page=2','x','G[A]');
 assert.equal(link,'[G\\[A\\]](Papers/X%20%28Y%29.pdf#page=2)');
});
test('a library link opens beside the author, reuses a peer and uninstalls cleanly',async t=>{
 const original=global.document;t.after(()=>{global.document=original});global.document={};
 const events={},dispose=[],calls=[],siblings=[],root={};
 const origin={view:{file:{path:'writing.md'},containerEl:{contains:()=>true},getViewType:()=> 'markdown'},parent:{},getRoot:()=>root};
 const native=async function(link,source,mode){calls.push([this.activeLeaf,mode])};
 const w={activeLeaf:origin,openLinkText:native,on:(k,f)=>events[k]=f,onLayoutReady(){},
  iterateAllLeaves:f=>siblings.forEach(f),setActiveLeaf(l){this.activeLeaf=l}};
 const plugin={app:{workspace:w,metadataCache:{getFirstLinkpathDest:path=>({path,extension:path.split('.').pop()})}},
  searchReview:{records:new Map([['proof.md',{type:'result'}]])},
  registerEvent(){},register(f){dispose.push(f)},registerDomEvent(el,k,f){events[k]=f},addCommand(){}};
 require('../src/research-links').register(plugin);
 const follow=async link=>{w.activeLeaf=origin;events.click({button:0,target:{closest:()=>true}});await w.openLinkText(link,'writing.md','tab');return calls.pop()};
 assert.deepEqual(await follow('paper.pdf#page=4'),[origin,'split']);
 const peer={view:{file:{path:'paper.pdf'},containerEl:{getBoundingClientRect:()=>({width:300})},getViewType:()=> 'pdf'},parent:{},getRoot:()=>root,getViewState:()=>({})};
 siblings.push(peer);
 assert.deepEqual(await follow('paper.pdf#page=9'),[peer,false]);
 assert.deepEqual(await follow('proof.md'),[peer,'tab']);
 assert.deepEqual(await follow('ordinary.md'),[origin,'tab']);
 plugin.libraryScope=require('../src/library-scope').inFolder('Library');
 origin.view.file.path='Library/Notes/Orbit.md';
 w.activeLeaf=origin;events.click({button:0,target:{closest:()=>true}});
 await w.openLinkText('Library/Papers/Orbit.PDF',origin.view.file.path,'tab');
 assert.deepEqual(calls.pop(),[peer,'tab']);
 dispose.forEach(f=>f());assert.equal(w.openLinkText,native);
});
test('editor menu inserts on a blank line without consuming the newline',()=>{
 const {editor,view,from,to}=fixture();editor.text='Above\n\nBelow';
 Object.assign(from,{line:1,ch:0});Object.assign(to,{line:2,ch:0});
 editor.getSelection=()=>'\n';
 editor.replaceRange=(link,a,b)=>{assert.deepEqual(a,from);assert.deepEqual(b,from);editor.text='Above\n'+link+'\nBelow'};
 const dest=capture(editor,view,true);assert.equal(dest.selected,'');assert.equal(editor.text,'Above\n\nBelow');
 dest.insert('[[paper]]');assert.equal(editor.text,'Above\n[[paper]]\nBelow');
 assert.throws(()=>capture(editor,view),/single line/);
 editor.getSelection=()=>'text\n';assert.throws(()=>capture(editor,view,true),/single line/);
 editor.getSelection=()=>'\n';editor.listSelections=()=>[{},{}];assert.throws(()=>capture(editor,view,true),/single line/);
});
test('right-click preserves custom wording and never registers an extra header control',()=>{
 const {editor,view}=fixture();assert.equal(capture(editor,view,true).selected,'ell');
 const events={};const w={on:(k,fn)=>events[k]=fn};
 const plug={app:{workspace:w},register(){},registerDomEvent(){},registerEvent(){},addCommand(){}};
 require('../src/research-links').register(plug);
 assert.deepEqual(Object.keys(events),['editor-menu']);
});
test('native menu closing onto next line keeps the original blank insertion point',()=>{
 const {editor,view,from,to}=fixture();editor.text='A\n\nB';editor.getSelection=()=>'';
 Object.assign(from,{line:2,ch:0});Object.assign(to,from);
 const blank={file:view.file,text:editor.text,pos:{line:1,ch:0}};
 editor.replaceRange=(link,a,b)=>{assert.deepEqual(a,blank.pos);assert.deepEqual(b,blank.pos)};
 capture(editor,view,true,blank).insert('[[paper]]');
});
