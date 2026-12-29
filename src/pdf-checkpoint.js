// Keep the pre-edit PDF outside the vault until the saved file has been re-opened.
// A surviving copy is evidence for the user, never permission to overwrite a PDF.
const fs=require('fs').promises,path=require('path'),os=require('os'),crypto=require('crypto');
const Desktop=require('./desktop');
const digest=data=>crypto.createHash('sha256').update(data).digest('hex');
const unsafe='Cannot verify the local PDF recovery folder. The PDF was not edited.';
const hasCopies=files=>files.some(name=>/\.(pdf|partial)$/i.test(name));
async function directory(base,root,create){
 const local=process.platform==='win32'?(process.env.LOCALAPPDATA||path.join(os.homedir(),'AppData','Local')):
  process.platform==='darwin'?path.join(os.homedir(),'Library','Application Support'):path.join(os.homedir(),'.local','share');
 const absolute=process.platform==='win32'?Desktop.windowsAbsolute:path.isAbsolute;
 if(!base||!absolute(base)||!absolute(local))throw Error(unsafe);
 const vault=await fs.realpath(base);
 const key=digest(JSON.stringify([vault,root])).slice(0,24);
 let dir=local;
 if(create)await fs.mkdir(dir,{recursive:true,mode:0o700});
 for(const name of ['Research Library Workflow','PDF recovery',key]){
  dir=path.join(dir,name);
  const parent=await fs.realpath(path.dirname(dir));
  const rel=path.relative(vault,path.join(parent,name));
  if(!rel||!(rel==='..'||rel.startsWith('..'+path.sep)||path.isAbsolute(rel)))throw Error(unsafe);
  if(create)try{await fs.mkdir(dir,{mode:0o700});}catch(e){if(e.code!=='EEXIST')throw e;}
  const stat=await fs.lstat(dir);
  if(!stat.isDirectory()||stat.isSymbolicLink()||process.platform!=='win32'&&(stat.uid!==process.getuid()||(stat.mode&0o077)))throw Error(unsafe);
 }
 return dir;
}
async function stage(dir,file,bytes){
 const stem=Desktop.portable(Desktop.fit(path.basename(file).replace(/\.pdf$/i,''),34))||'Paper';
 const id=crypto.randomUUID();
 const tmp=path.join(dir,id+'.partial'),target=path.join(dir,stem+' - '+id+'.pdf');
 const original=Buffer.from(ArrayBuffer.isView(bytes)?bytes:new Uint8Array(bytes));
 let staged,published;
 const ours=(entry,expected=published,links=1n)=>entry.isFile()&&entry.nlink===links&&entry.dev===expected.dev&&entry.ino===expected.ino;
 const verify=async()=>{
  const entry=await fs.lstat(target,{bigint:true});
  if(!ours(entry)||!(await fs.readFile(target)).equals(original))
   throw Error('The PDF recovery copy changed and was kept.');
  // A file can be replaced during a long read, including by an identical copy.
  const after=await fs.lstat(target,{bigint:true});
  if(!ours(after)||after.ctimeNs!==entry.ctimeNs||after.mtimeNs!==entry.mtimeNs)
   throw Error('The PDF recovery copy changed and was kept.');
 };
 const discard=async()=>{
  await verify();
  await fs.unlink(target);
 };
 const removeOwned=async(name,identity)=>{
  const entry=await fs.lstat(name,{bigint:true}).catch(()=>null);
  if(identity&&entry&&ours(entry,identity))await fs.unlink(name).catch(()=>{});
 };
 const write=async name=>{
  const handle=await fs.open(name,'wx',0o600);
  let identity;
  try{
   try{
    identity=await handle.stat({bigint:true});
    await handle.writeFile(original);await handle.sync();
   }finally{await handle.close();}
   return identity;
  }catch(error){await removeOwned(name,identity);throw error;}
 };
 const staging=()=>fs.lstat(tmp,{bigint:true});
 try{
  staged=await write(tmp);
  if(!ours(await staging(),staged))throw Error('PDF recovery staging file changed.');
  // Never let a late collision replace a prior recovery copy. Hard links
  // publish the fully synced file in one operation on APFS and NTFS.
  try{await fs.link(tmp,target);published=staged;}
  catch(error){
   if(!['ENOSYS','ENOTSUP','EOPNOTSUPP'].includes(error.code))throw error;
   published=await write(target);
  }
  const links=published===staged?2n:1n;
  if(!ours(await staging(),staged,links)||!ours(await fs.lstat(target,{bigint:true}),published,links))
   throw Error('The PDF recovery copy changed and was kept.');
  await fs.unlink(tmp);
 }catch(error){
  if(staged)await removeOwned(tmp,staged);
  throw error;
 }
 // Verify the file at its final recovery location before allowing any PDF edit.
 await verify();
 if(process.platform!=='win32'){
  try{
   const folder=await fs.open(dir,'r');
   try{await folder.sync();}finally{await folder.close();}
  }catch(error){
   try{await discard();}catch{throw Error('Checkpoint failed. Run “Show PDF recovery copies” to check the retained file.',{cause:error});}
   throw error;
  }
 }
 return discard;
}
function install(owner,root,Notice){
 const base=owner.app.vault.adapter.getBasePath();
 const folder=create=>directory(base,root,create);
 const warn=()=>new Notice('A PDF recovery copy was kept on this computer. Run “Show PDF recovery copies” to check it.',12000);
 owner.checkpoint=async(file,bytes)=>stage(await folder(true),file,bytes);
 owner.warnCheckpoint=warn;
 owner.plugin.addCommand({id:'show-pdf-recovery',name:'Show PDF recovery copies',callback:()=>owner.plugin.run(async()=>{
  let dir,files;
  try{dir=await folder(false);files=await fs.readdir(dir);}catch(error){
   if(error.code!=='ENOENT')throw error;
  }
  if(!files||!hasCopies(files))return new Notice('No interrupted PDF saves for this library.');
  if(await require('electron').shell.openPath(dir))throw Error('Could not open the recovery folder.');
 })});
 folder(false).then(dir=>fs.readdir(dir)).then(files=>{
  if(!owner.stopped&&hasCopies(files))warn();
 }).catch(e=>{if(e.code!=='ENOENT'&&!owner.stopped)new Notice(unsafe);});
}
module.exports={stage,install,directory,hasCopies};
