const test=require('node:test'),assert=require('node:assert/strict');
const {groups}=require('../src/library-folders');
const {scoped,reviewItems}=require('../src/home');
const {index,filter,counts}=require('../src/math-library');
const paper=(title,path,folder,ids=['A'])=>({title,path,folder,type:'paper',projectIDs:ids,m:{title}});
const papers=[paper('Duplicate','2','Papers/Sub'),paper('Duplicate','1','Papers/Sub'),paper('Root','3','Papers'),paper('Other','4','Papers/Else',['B']),{...paper('Draft','5','Drafts/PDFs'),type:'draft'}];
test('Folders preserve versions, separate private drafts and apply scope before filtering',()=>{
 const before=structuredClone(papers);
 assert.deepEqual(groups(papers,'A','').map(({folder,items})=>[folder,items.map(v=>v.path)]),[['Drafts',['5']],['Papers',['3']],['Papers/Sub',['1','2']]]);
 assert.deepEqual(groups(papers,'A','Other',()=>true).flatMap(g=>g.items).map(v=>v.path),['5','3','1','2']);
 assert.equal(groups(papers,'*','sub',()=>false)[0].items.length,2);
 assert.deepEqual(papers,before);
});
test('Review shows each recently edited note once and preserves independent memberships',()=>{
 const item={projectIDs:['A'],m:{},pinned:true,hasQuestions:true,modified:5};
 const resolved={...item,modified:2,resolved:true};
 const list=[item,resolved,{...item,m:{selection:'dismissed'}},{...item,projectIDs:['B']}];
 assert.deepEqual(reviewItems(scoped(list,'A')),{questions:[item],pinned:[item,resolved],recent:[item,resolved]});
});
test('Transcribed passages are reachable in Suggestions then Library without promoting ordinary comments',()=>{
 const result=selection=>({title:'Passage',kind:'comment',m:{selection},type:'result'});
 const entries=[result('accepted'),result('suggested'),result('dismissed'),{...result(),type:'annotation'}];
 assert.deepEqual(counts(entries),{saved:1,review:1});
 assert.equal(filter(index(entries),{view:'review'})[0].entry,entries[1]);
 assert.equal(filter(index(entries),{kind:'passage'})[0].entry,entries[0]);
});
const {supportPaths}=require('../src/library-folders');
const files=paths=>paths.map(path=>({path}));
test('Only known support trees disappear, extra personal files restore their folder',()=>{
 const roots=['Assets','Templates','Inbox','Sources'];
 const contents=files([...roots,'Assets/Excerpts','Assets/Excerpts/0123456789abcdef0123.png','Assets/Excerpts/0123456789abcdef0123456789abcdef.png','Templates/Paper note.md','Inbox/Review inbox.md','Sources/Original files','Sources/Original files/Book - protected original.pdf.zip','Projects','Notes','References','Papers','Drafts','Results']);
 assert.deepEqual(supportPaths(contents,()=>null).folders.sort(),roots.sort());
 assert.deepEqual(supportPaths([...contents,...files(roots.map(f=>f+'/Private.md'))],()=>null).folders,[]);
});
test('Only generated indexes can hide and folders with real comments stay visible',()=>{
 const parent='Annotations/Test (2)',index=parent+'/_Comments.md',paths=files(['Annotations',parent,index]);
 assert.deepEqual(supportPaths(paths,()=>null),{folders:[],indexes:[]});
 const check=()=> 'paper-annotation-index';
 assert.deepEqual(supportPaths(paths,check),{folders:[parent],indexes:[index]});
 assert.deepEqual(supportPaths([...paths,{path:parent+'/p0001 - Proof.md'}],check),{folders:[],indexes:[index]});
});
test('Staging is visible while a move has outstanding data',()=>{
 const path='_Naming staging',dir={path:path+'/'+'1'.repeat(36),children:[]};
 assert.deepEqual(supportPaths([{path},dir],()=>null).folders,[path]);
 assert.deepEqual(supportPaths([{path},dir,{path:dir.path+'/work.pdf'}],()=>null).folders,[]);
});
