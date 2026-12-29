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
test('adapter journal writes protect another writer even without native rename',async()=>{
 const files=new Map([['event.json','newer']]);
 const adapter={exists:name=>files.has(name),read:name=>files.get(name),write:(name,text)=>files.set(name,text)};
 for(const prior of [null,'old']){
  await assert.rejects(Store.writeJournal(adapter,'event.json','stale',prior),/changed/);
  assert.equal(files.get('event.json'),'newer');
 }
 await Store.writeJournal(adapter,'event.json','next','newer');
 await Store.writeJournal(adapter,'other.json','first',null);
 assert.deepEqual([...files.values()],['next','first']);
});
test('a locked settings destination preserves both originals and allows a later retry',async t=>{
 const {store,data,open}=await setup(t);
 const original=await fs.readFile(store.file),mirror=await fs.readFile(store.copy);
 const rename=fs.rename;
 const locked=t.mock.method(fs,'rename',async(from,to)=>{
  if(to===store.file)throw Object.assign(Error('Fictional Windows lock'),{code:'EPERM'});
  return rename(from,to);
 });
 const revised={...data,caption:'日月 and Café\r\n'};
 await assert.rejects(store.save(revised),{code:'EPERM'});
 assert.deepEqual(await fs.readFile(store.file),original);
 assert.deepEqual(await fs.readFile(store.copy),mirror);
 assert.deepEqual((await fs.readdir(path.dirname(store.file))).sort(),['data-recovery.gz','data.json']);
 locked.mock.restore();
 await store.save(revised);
 assert.deepEqual(await open().load(),revised);
});
test('overlapping saves serialize distinct snapshots without losing the recovery mirror',async t=>{
 const {store,open,data}=await setup(t);
 const first=store.save({...data,revision:1}),second=store.save({...data,revision:2});
 await Promise.all([first,second]);
 assert.equal((await open().load()).revision,2);
 await fs.truncate(store.file,0);
 assert.equal((await open().load()).revision,2);
});
