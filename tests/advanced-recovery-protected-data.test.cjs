const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const Store=require('../src/protected-data');
async function setup(t){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'library-state-'));
 t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const notices=[],open=()=>new Store(dir,msg=>notices.push(msg));
 const store=open(),data={annotationLinks:{alpha:'δ'},annotationDeletionHistory:[{id:1}]};
 await fs.writeFile(store.file,JSON.stringify(data));
 assert.deepEqual(await store.load(),data);
 return {store,open,notices,data};
}
test('recovers a truncated save including a split UTF-8 character',async t=>{
 const {store,open,notices,data}=await setup(t);
 data.annotationLinks.beta='λ';await store.save(data);
 const bytes=await fs.readFile(store.file);
 await fs.truncate(store.file,bytes.indexOf('λ')+1);
 assert.deepEqual(await open().load(),data);
 assert.deepEqual(await fs.readFile(store.file),bytes);
 assert.equal(notices.length,1);
});
test('rejects diverging or missing state, unreadable recovery and empty objects',async t=>{
 const {store,open}=await setup(t);
 for(const text of ['{"unexpected":','{}']){
   await fs.writeFile(store.file,text);
   await assert.rejects(open().load());assert.equal(await fs.readFile(store.file,'utf8'),text);
 }
 await fs.unlink(store.file);await assert.rejects(open().load());
 await fs.writeFile(store.file,'{');await fs.truncate(store.copy,8);
 await assert.rejects(open().load());assert.equal(await fs.readFile(store.file,'utf8'),'{');
});
test('external edits survive stale sessions and refresh the mirror on restart',async t=>{
 const {store,open,data}=await setup(t);
 const other=open();await other.load();await other.save({...data,revision:2});
 await assert.rejects(store.save(data),/changed/);
 assert.equal((await open().load()).revision,2);
});
test('first use, rejected empty save, and intact data with a damaged mirror',async t=>{
 const {store,open,data}=await setup(t);
 await fs.unlink(store.file);await fs.unlink(store.copy);
 const fresh=open();assert.equal(await fresh.load(),null);
 await fresh.save(data);await assert.rejects(fresh.save({}));
 await fs.truncate(store.copy,3);assert.deepEqual(await open().load(),data);
 await fs.truncate(store.file,0);assert.deepEqual(await open().load(),data);
});
test('overlapping saves serialize distinct snapshots without losing the recovery mirror',async t=>{
 const {store,open,data}=await setup(t);
 const first=store.save({...data,revision:1}),second=store.save({...data,revision:2});
 await Promise.all([first,second]);
 assert.equal((await open().load()).revision,2);
 await fs.truncate(store.file,0);
 assert.equal((await open().load()).revision,2);
});
