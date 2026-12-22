const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {supportPaths}=require('../src/library-folders');
const read=name=>fs.readFileSync(__dirname+'/../docs/'+name+'.md','utf8');
const start=read('Start here'),reference=read('Search and review');
test('The Help index covers eight tasks and every shortcut to the quick reference resolves',()=>{
 const tasks=start.split(/^> \[!info\]- /m).slice(1);
 assert.equal(tasks.length,8);
 for(const task of tasks)assert.match(task,/\[\[Help\//);
 const headings=new Set([...reference.matchAll(/^## (.+)$/gm)].map(m=>m[1]));
 for(const m of start.matchAll(/\[\[Help\/Search and review#([^|\]]+)/g))assert(headings.has(m[1]),m[1]);
 assert(reference.includes('[[Help/Start here|Help]]'));
});
test('A missing Help index exposes guides. Personal notes, commands and similarly named folders stay visible',()=>{
 const files=['Help/Questions.md','Help/Math commands.md','Help/My notes.md','Help/Search and review.md','Notes/Questions.md'].map(path=>({path}));
 assert.deepEqual(supportPaths(files,()=>null).indexes,[]);
 files.push({path:'Help/Start here.md'});
 assert.deepEqual(supportPaths(files,()=>null).indexes,['Help/Questions.md','Help/Search and review.md']);
});
