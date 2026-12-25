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
