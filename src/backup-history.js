// Immutable local history for regular automatic backups. The bytes of each
// ZIP and its sidecar are preserved, including files that no longer exist.
const native=require('fs'),fs=native.promises,path=require('path'),crypto=require('crypto');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const sha=/^[0-9a-f]{64}$/;
const record=/^(\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z)-([a-f0-9]{64})\.json$/;
const stamp=date=>new Date(date).toISOString().replace(/[:.]/g,'-');
function check(ok){if(!ok)throw Error('Backup history could not be verified. Keep the original files.');}
function same(a,b){
 return a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.ctimeNs===b.ctimeNs&&a.mtimeNs===b.mtimeNs;
}
async function regular(file,prior){
 const s=await fs.lstat(file,{bigint:true});
 check(s.isFile()&&s.nlink===1n&&(!prior||same(s,prior)));
 return s;
}
async function read(file,limit,digest,identities){
 const s=await regular(file);
 check(s.size<=BigInt(limit));
 const b=await fs.readFile(file);
 await regular(file,s);
 check(!digest||hash(b)===digest);
 identities?.set(file,s);
 return b;
}
async function directory(base,name,create){
 const dir=path.join(base,name);
 if(create)try{await fs.mkdir(dir,{mode:0o700});}catch(e){if(e.code!=='EEXIST')throw e;}
 const s=await fs.lstat(dir,{bigint:true});
 check(s.isDirectory()&&!s.isSymbolicLink());
 return {dir,verify:async()=>{
  const now=await fs.lstat(dir,{bigint:true});
  check(now.isDirectory()&&now.dev===s.dev&&now.ino===s.ino);
 }};
}
async function folders(base,checkBase,create){
 await checkBase();
 const dir=await directory(base,'History',create);
 await checkBase();await dir.verify();
 const blocks=await directory(dir.dir,'Blocks',create);
 const verify=async()=>{await checkBase();await dir.verify();await blocks.verify();};
 await verify();
 return {dir:dir.dir,blocks:blocks.dir,verify};
}
async function immutable(file,bytes){
 let handle;
 try{handle=await fs.open(file,'wx',0o600);}
 catch(e){if(e.code!=='EEXIST')throw e;}
 if(handle){
  let failed,created;
  try{created=await handle.stat({bigint:true});await handle.writeFile(bytes);await handle.sync();}
  catch(error){failed=error;}
  finally{await handle.close();}
  if(failed){
   // Only clean up an unfinished object we exclusively created. Never replace
   // or repair an existing block that another date might already reference.
   try{
    const now=await regular(file);
    if(created&&now.dev===created.dev&&now.ino===created.ino&&now.size<BigInt(bytes.length))await fs.unlink(file);
   }catch{/* Leave an unidentifiable file alone. */}
   throw failed;
  }
 }
 // A partial or substituted object must never cause a source ZIP to be removed.
 check((await read(file,bytes.length)).equals(bytes));
}
// Content-defined boundaries resynchronize after an insertion. The rolling
// value only chooses a boundary. SHA-256 verifies every object and whole file.
const gear=Uint32Array.from({length:256},(_,i)=>crypto.createHash('sha256').update(String(i)).digest().readUInt32LE());
const maxBlock=1024*1024;
async function* chunks(file){
 let buffer=Buffer.allocUnsafe(maxBlock),size=0,rolling=0;
 for await(const part of native.createReadStream(file)){
  let start=0;
  for(let i=0;i<part.length;i++){
   rolling=((rolling<<1)+gear[part[i]])>>>0;
   if(++size===maxBlock||(size>=32768&&(rolling&0x1ffff)===0)){
    part.copy(buffer,size-(i+1-start),start,i+1);
    yield buffer.subarray(0,size);
    start=i+1;size=rolling=0;
   }
  }
  part.copy(buffer,size-(part.length-start),start);
 }
 if(size)yield buffer.subarray(0,size);
}
async function storeFile(store,file,digest){
 const sums=[],total=crypto.createHash('sha256');
 for await(const bytes of chunks(file)){
  const id=hash(bytes);
  await store.verify();
  await immutable(path.join(store.blocks,id),bytes);
  sums.push(id);total.update(bytes);
 }
 check(sums.length&&total.digest('hex')===digest);
 return {sha256:digest,blocks:sums};
}
async function decode(store,name){
 const match=record.exec(name);
 check(match);
 await store.verify();
 const item=JSON.parse(await read(path.join(store.dir,name),16*1024*1024,match[2]));
 check(item.version===1&&typeof item.vault==='string'&&stamp(item.created)===match[1]);
 for(const f of [item.zip,item.manifest]){
  check(sha.test(f.sha256)&&Array.isArray(f.blocks)&&f.blocks.length&&
   f.blocks.every(k=>typeof k==='string'&&sha.test(k)));
 }
 return item;
}
async function replay(store,part,handle,identities){
 const sum=crypto.createHash('sha256');
 for(const id of part.blocks){
  await store.verify();
  const bytes=await read(path.join(store.blocks,id),maxBlock,id,identities);
  sum.update(bytes);
  if(handle)await handle.writeFile(bytes);
 }
 check(sum.digest('hex')===part.sha256);
}
async function archivePair(base,guard,receipt,checkPolicy){
 check(path.basename(receipt.file)===receipt.file&&!/[\\/]/.test(receipt.file)&&receipt.file.endsWith('.zip'));
 const zip=path.join(base,receipt.file),manifest=zip+'.manifest.json';
 await guard();
 const z=await regular(zip),m=await regular(manifest);
 const meta=JSON.parse(await read(manifest,64*1024*1024,receipt.manifestHash));
 check(sha.test(receipt.owner)&&meta.automaticFor===receipt.owner&&meta.automaticFile===receipt.file&&
  meta.archiveSha256===receipt.zipHash&&meta.vault===receipt.vault);
 const store=await folders(base,guard,true);
 const item={version:1,created:receipt.created,vault:receipt.vault,
  zip:await storeFile(store,zip,receipt.zipHash),
  manifest:await storeFile(store,manifest,receipt.manifestHash)};
 const bytes=Buffer.from(JSON.stringify(item));
 const name=stamp(item.created)+'-'+hash(bytes)+'.json';
 await store.verify();await immutable(path.join(store.dir,name),bytes);
 const saved=await decode(store,name),verified=new Map();
 await replay(store,saved.zip,null,verified);await replay(store,saved.manifest,null,verified);
 for(const [file,stat] of verified)await regular(file,stat);
 // Check the source identities again after the full round trip. Only the
 // enrolled pair may be unlinked, never any other contents of the directory.
 await store.verify();await regular(zip,z);await regular(manifest,m);
 await read(path.join(store.dir,name),bytes.length,hash(bytes));
 await store.verify();await regular(zip,z);checkPolicy();
 await fs.unlink(zip);
 await store.verify();await regular(manifest,m);
 await fs.unlink(manifest);
}
async function list(base,guard){
 let store;
 try{store=await folders(base,guard,false);}catch(e){if(e.code==='ENOENT')return [];throw e;}
 const found=[];
 for(const name of (await fs.readdir(store.dir)).filter(k=>record.test(k)).sort().reverse()){
  try{
   const item=await decode(store,name);
   found.push({name,vault:item.vault,created:item.created});
  }catch{found.push({name,damaged:true});}
 }
 return found;
}
async function recover(base,guard,name){
 check(record.test(name));
 const store=await folders(base,guard,false),item=await decode(store,name);
 await store.verify();
 const folder=await fs.mkdtemp(path.join(base,'Recovered-'));
 const out=await directory(base,path.basename(folder),false);
 const zip=path.join(folder,'Library.zip');
 for(const [file,part] of [[zip+'.manifest.json',item.manifest],[zip,item.zip]]){
  await store.verify();await out.verify();
  const handle=await fs.open(file+'.partial','wx',0o600);
  try{await replay(store,part,handle);await handle.sync();}finally{await handle.close();}
  await store.verify();await out.verify();
  const before=await regular(file+'.partial');
  const h=crypto.createHash('sha256');
  for await(const b of native.createReadStream(file+'.partial'))h.update(b);
  check(h.digest('hex')===part.sha256);
  await store.verify();await out.verify();await regular(file+'.partial',before);
  try{await fs.link(file+'.partial',file);}
  catch(error){
   if(!['ENOSYS','ENOTSUP','EOPNOTSUPP'].includes(error.code))throw error;
   await fs.copyFile(file+'.partial',file,native.constants.COPYFILE_EXCL);
   await store.verify();await out.verify();await regular(file);
   const copy=crypto.createHash('sha256');
   for await(const b of native.createReadStream(file))copy.update(b);
   check(copy.digest('hex')===part.sha256);
  }
  await store.verify();await out.verify();
  const staged=await fs.lstat(file+'.partial',{bigint:true});
  check(staged.isFile()&&staged.ino===before.ino&&staged.dev===before.dev&&staged.mtimeNs===before.mtimeNs);
  await fs.unlink(file+'.partial');
 }
 return zip;
}
module.exports={archivePair,list,recover,hash};
