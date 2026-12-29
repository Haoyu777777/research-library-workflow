const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process');
const {stage}=require('../src/pdf-checkpoint');
async function fixture(t){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'fictional-pdf-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 return root;
}
const bytes=Buffer.from('%PDF-1.4\n% Fictional graph study\n%%EOF\n');
test('verified copies are unique and cleanup removes only its own unchanged copy',async t=>{
 const dir=await fixture(t);
 const done=await stage(dir,'Papers/Example.pdf',bytes);
 const keep=await stage(dir,'Papers/Example.pdf',bytes);
 assert.equal((await fs.readdir(dir)).length,2);
 await done();
 const [file]=await fs.readdir(dir);
 assert.deepEqual(await fs.readFile(path.join(dir,file)),bytes);
 await fs.writeFile(path.join(dir,file),'different');
 await assert.rejects(keep(),/changed/);
 assert.equal(await fs.readFile(path.join(dir,file),'utf8'),'different');
});
test('checkpoint cleanup leaves a different file with identical contents untouched',async t=>{
 const dir=await fixture(t),discard=await stage(dir,'Orbit.pdf',bytes);
 const [entry]=await fs.readdir(dir),target=path.join(dir,entry);
 await fs.rename(target,path.join(dir,'Kept.pdf'));
 await fs.writeFile(target,bytes);
 await assert.rejects(discard(),/changed/);
 assert.deepEqual(await fs.readFile(target),bytes);
 assert.deepEqual(await fs.readFile(path.join(dir,'Kept.pdf')),bytes);
});
test('an occupied final recovery name is never overwritten or removed',async t=>{
 const dir=await fixture(t),id='a3f26f6f-4042-483a-90d3-15aad1ea50be';
 t.mock.method(require('node:crypto'),'randomUUID',()=>id);
 const target=path.join(dir,'Orbit - '+id+'.pdf');
 await fs.writeFile(target,'earlier recovery');
 await assert.rejects(stage(dir,'Orbit.pdf',bytes),/exists|EEXIST/);
 assert.equal(await fs.readFile(target,'utf8'),'earlier recovery');
 assert.deepEqual(await fs.readdir(dir),[path.basename(target)]);
});
test('recovery on a filesystem without hard links still uses exclusive creation',async t=>{
 const dir=await fixture(t);
 let occupied=false;
 t.mock.method(fs,'link',async(from,to)=>{
  if(occupied)await fs.writeFile(to,'other copy');
  throw Object.assign(Error('No hard links'),{code:'ENOTSUP'});
 });
 const discard=await stage(dir,'Orbit.pdf',bytes);
 const [name]=await fs.readdir(dir);
 assert.deepEqual(await fs.readFile(path.join(dir,name)),bytes);
 await discard();occupied=true;
 await assert.rejects(stage(dir,'Orbit.pdf',bytes),{code:'EEXIST'});
 const remaining=await fs.readdir(dir);
 assert.equal(remaining.length,1);
 assert.equal(await fs.readFile(path.join(dir,remaining[0]),'utf8'),'other copy');
});
test('failed recovery writes remove only the incomplete file created by the writer',async t=>{
 const dir=await fixture(t),open=fs.open;
 let failAt;
 t.mock.method(fs,'link',async()=>{throw Object.assign(Error('No hard links'),{code:'ENOTSUP'});});
 t.mock.method(fs,'open',async(name,...args)=>{
  const handle=await open(name,...args);
  if(name.endsWith(failAt))handle.writeFile=async()=>{throw Error('disk full');};
  return handle;
 });
 for(failAt of ['.partial','.pdf']){
  await assert.rejects(stage(dir,'Orbit.pdf',bytes),/disk full/);
  assert.deepEqual(await fs.readdir(dir),[]);
 }
});
test('the final checkpoint must still match the original after publication',async t=>{
 const dir=await fixture(t),link=fs.link;
 t.mock.method(fs,'link',async(from,to)=>{
  await link(from,to);
  await fs.writeFile(to,'newer file');
 });
 await assert.rejects(stage(dir,'Orbit.pdf',bytes),/verification|changed/);
 const [name]=await fs.readdir(dir);
 assert.equal(await fs.readFile(path.join(dir,name),'utf8'),'newer file');
});
test('a checkpoint replaced while cleanup reads it is preserved even with identical bytes',async t=>{
 const dir=await fixture(t),discard=await stage(dir,'Orbit.pdf',bytes);
 const [name]=await fs.readdir(dir),target=path.join(dir,name),read=fs.readFile;
 let swapped=false;
 t.mock.method(fs,'readFile',async(file,...args)=>{
  const data=await read(file,...args);
  if(file===target&&!swapped){
   swapped=true;
   await fs.rename(target,path.join(dir,'Earlier.pdf'));
   await fs.writeFile(target,data);
  }
  return data;
 });
 await assert.rejects(discard(),/changed/);
 assert(swapped);assert.deepEqual(await read(target),bytes);
});
test('abrupt exit after truncation leaves verified original outside the fictional vault',async t=>{
 const home=await fixture(t),vault=path.join(home,'Vault');
 await fs.mkdir(vault);
 const pdf=path.join(vault,'Example.pdf');
 await fs.writeFile(pdf,bytes);
 const child=spawnSync(process.execPath,['-e',String.raw`
  const fs=require('fs'),cp=require('./src/pdf-checkpoint');
  (async()=>{
   const [vault,file]=process.argv.slice(1);
   const dir=await cp.directory(vault,'Science',true);
   if(dir===await cp.directory(vault,'Other',true))throw Error('bad scope');
   await cp.stage(dir,'Example.pdf',fs.readFileSync(file));
   fs.writeFileSync(file,'%PDF');
   fs.writeSync(1,dir);
   process.exit(37);
  })();
 `,vault,pdf],{encoding:'utf8',env:{...process.env,HOME:home,USERPROFILE:home,LOCALAPPDATA:home}});
 assert.equal(child.status,37,child.stderr);
 const dir=child.stdout;
 assert(path.relative(home,dir).startsWith('..')===false);
 assert(path.relative(vault,dir).startsWith('..'));
 const files=await fs.readdir(dir);
 assert.equal(files.length,1);
 assert.deepEqual(await fs.readFile(path.join(dir,files[0])),bytes);
 assert.equal(await fs.readFile(pdf,'utf8'),'%PDF');
});
test('checkpoint names preserve astral characters and partial files remain discoverable',async t=>{
 const dir=await fixture(t),{hasCopies}=require('../src/pdf-checkpoint');
 await stage(dir,'Papers/'+ 'a'.repeat(33)+'𝔊.PDF',bytes);
 await stage(dir,'Papers/Graph.PDF',bytes);
 const files=await fs.readdir(dir);
 assert(files.some(f=>f.startsWith('Graph - ')));
 assert(files.some(f=>f.startsWith('a'.repeat(33)+' - ')));
 assert(hasCopies(['unfinished.partial']));
 assert(!hasCopies(['unrelated.txt']));
});
test('directory sync failure after publication cleans up only the new checkpoint',{skip:process.platform==='win32'},async t=>{
 const dir=await fixture(t),open=fs.open;
 await stage(dir,'Old.pdf',bytes);
 const prior=await fs.readdir(dir);
 t.mock.method(fs,'open',async(file,...args)=>file===dir?{sync:async()=>{throw Error('sync failed');},close:async()=>{}}:open(file,...args));
 await assert.rejects(stage(dir,'Graph.pdf',bytes),/sync failed/);
 assert.deepEqual(await fs.readdir(dir),prior);
});
