const {test}=require('node:test'),assert=require('node:assert/strict'),S=require('../src/housekeeping-scan');
function sample(){
 const notes=new Map([['blank.md','  '],['linked.md',''],['Annotations/managed.md',''],['one.md','sample'],['two.md','sample'],['three.md','sample.'],['Help/a.md','sample']]);
 const files=[...notes.keys(),'Assets/Excerpts/one.png','Assets/Excerpts/two.png','Assets/Excerpts/three.png','Drafts/draft.pdf','Papers/missing.pdf','Papers/known.pdf','Sources/test.pdf'];
 return {notes,files,links:new Set(['linked.md','Assets/Excerpts/one.png']),registered:new Set(['Papers/known.pdf']),protectedNames:new Set(['two.png']),protectedNotes:new Set(),hashes:new Map(files.map(f=>[f,S.digest(notes.get(f)??f)]))};
}
test('Exact duplicates only, with managed, linked, private and archived files excluded',()=>{
 const t=sample(),out=S.inspect(t);
 assert.deepEqual(out.items.map(r=>r.paths),[['one.md','two.md'],['blank.md'],['Papers/missing.pdf'],['Assets/Excerpts/three.png']]);assert.equal(out.protectedCount,1);
});
test('Partial scans suppress absence claims',()=>assert.deepEqual(S.inspect({...sample(),incomplete:true}).items.map(r=>r.kind),['duplicates']));
test('Recovery references include embedded images, escaped links and saved metadata',()=>{
 const images=new Set();S.references(JSON.stringify({data:'![[Assets/Excerpts/first.png]]',excerpt_image:'Assets/Excerpts/space label.png'}),images);
 assert(images.has('first.png'));assert(images.has('space label.png'));
});
test('Keep does not apply to a changed file at the same location',()=>{
 const t=sample(),prev=S.inspect(t).items.at(-1);t.hashes.set(prev.paths[0],S.digest('new'));assert.notEqual(S.inspect(t).items.at(-1).key,prev.key);
});
test('An unlinked copy names the active file without flagging the active file itself',()=>{
 const t=sample(),p='Assets/Excerpts/';t.hashes.set(p+'three.png',t.hashes.get(p+'one.png'));
 const entries=S.inspect(t).items.filter(r=>r.kind==='excerpt');assert.equal(entries.length,1);assert.deepEqual(entries[0].used,[p+'one.png']);
});
test('nested housekeeping uses library-relative rules and full paths for findings',()=>{
 const scope=require('../src/library-scope').inFolder('Work/Study');
 const t=sample(),prefix=p=>scope.path(p);
 const files=t.files.map(prefix).concat('Papers/Outside.pdf','Work/Study Two/blank.md');
 const scoped=m=>new Map([...m].map(([p,x])=>[prefix(p),x]));
 const out=S.inspect({...t,scope,files,notes:scoped(t.notes),hashes:scoped(t.hashes),
  links:new Set([...t.links].map(prefix)),registered:new Set([...t.registered].map(prefix))});
 assert.deepEqual(out.items.map(r=>r.paths),S.inspect(t).items.map(r=>r.paths.map(prefix)));
 assert.equal(out.protectedCount,1);
});
test('housekeeping protects angle-bracket, encoded and nested parenthesized excerpts',()=>{
 const raw='![plot](<Assets/Graph (1).png>) ![b](a(b(c)).png) ![c](test%20(2).png#page=3)';
 const names=new Set();S.references(raw,names);
 for(const name of ['graph (1).png','a(b(c)).png','test (2).png'])assert(names.has(name));
});
