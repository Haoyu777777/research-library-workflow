const test=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module');
const load=Module._load;
Module._load=function(id,...args){return id==='obsidian'?{Modal:class {}}:load.call(this,id,...args)};
const {previewBlocks}=require('../src/preview');
Module._load=load;
test('preview retains formulae and readable link labels without repeating controls or title',()=>{
 const blocks=previewBlocks({type:'note',m:{},title:'My note',ownText:'# My note\n```research-library\nnotebook\n```\nSee [[Results/Name|the bound]] $x^2$.\n![[file.png]]'});
 assert.deepEqual(blocks,[{label:'Note',text:'See the bound $x^2$.'}]);
});
test('proposed statement stays distinct from the source and original comment stays distinct from passage',()=>{
 assert.deepEqual(previewBlocks({type:'result',m:{},proposedStatement:'Draft',statement:'Original'}),[{label:'Proposed statement · draft',text:'Draft'},{label:'Show original',text:'Original'}]);
 const blocks=previewBlocks({type:'annotation',m:{},parts:{'my thoughts':'Thoughts'},originalComment:'Thoughts',passage:'Passage'});
 assert.deepEqual(blocks.map(b=>b.text),['Passage','Thoughts']);
});
test('paper preview skips templates and technical details, including when notes are empty',()=>{
 const e={type:'paper',m:{},parts:{'my paper notes':'Write freely here.',bibliography:'bibtex'}};
 assert.deepEqual(previewBlocks(e),[]);
 assert.deepEqual(previewBlocks({...e,m:{abstract:'Summary'}}),[{label:'Abstract',text:'Summary'}]);
});
test('adaptation separates working notes and changed assumptions without repeating the proposal',()=>{
 const e={type:'result',m:{result_usage:'adaptation'},statement:'Original',proposedStatement:'Draft',parts:{'my work':'My notes\n### Proposed statement\nDraft\n### Changed assumptions\nFinite\n### Proof changes\n'}};
 assert.deepEqual(previewBlocks(e),[{label:'Proposed statement · draft',text:'Draft'},{label:'Notes',text:'My notes'},{label:'Changed assumptions',text:'Finite'},{label:'Show original',text:'Original'}]);
 e.parts['my work']='### Proposed statement\n\n### Changed assumptions\nFinite';
 e.proposedStatement='';
 assert.deepEqual(previewBlocks(e),[{label:'Statement',text:'Original'},{label:'Changed assumptions',text:'Finite'}]);
});
test('legacy comment text, thoughts and questions remain separate from fallback passage',()=>{
 const e={type:'annotation',m:{},parts:{'source passage':'Original','your original comment':'```text\nMy comment\n```','my thoughts':'My thoughts'},questionSection:'Why?'};
 assert.deepEqual(previewBlocks(e).map(b=>b.text),['Original','My thoughts','My comment','Why?']);
});
test('abstract precedes paper notes with no extra placeholder or duplicated abstract',()=>{
 const e={type:'paper',m:{abstract:'Summary'},parts:{notes:'Useful note',abstract:'Summary'}};
 assert.deepEqual(previewBlocks(e),[{label:'Abstract',text:'Summary'},{label:'Notes',text:'Useful note'}]);
});
test('review sheets handle questions separately and omit duplicate extracted text',()=>{
 const e={type:'annotation',m:{},parts:{'my thoughts':'A note'},passage:'Original',questionSection:'Why?'};
 assert.deepEqual(previewBlocks(e,{omitQuestion:true}).map(b=>b.text),['Original','A note']);
 assert.deepEqual(previewBlocks(e).map(b=>b.text),['Original','A note','Why?']);
});
test('snapshot load failure replaces only the image, keeping other content intact',()=>{
 const Preview=require('../src/preview'),plugin={app:{vault:{getAbstractFileByPath:path=>({extension:'png',path}),adapter:{getResourcePath:p=>p}}}};
 const host={createEl(){return this.image={parentNode:this,remove(){this.parentNode=null;}}}};
 const p=new Preview(plugin);let count=0;
 p.snapshot(host,'Assets/Excerpts/image.png',()=>count++);
 assert.equal(count,0);host.image.onerror();host.image.onerror();assert.equal(count,1);
 p.snapshot(host,'',()=>count++);assert.equal(count,2);
});
