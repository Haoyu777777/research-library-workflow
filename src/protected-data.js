const fs=require('fs').promises,path=require('path'),crypto=require('crypto');
const {promisify}=require('util'),zlib=require('zlib');
const pack=promisify(zlib.gzip),unpack=promisify(zlib.gunzip);
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const changed='Research Library data changed outside this session. Wait for sync and reopen before saving.';
async function read(file){
  try{
    const stat=await fs.lstat(file);
    if(!stat.isFile()||stat.nlink!==1)throw Error('Linked settings files are protected.');
    return await fs.readFile(file);
  }catch(e){if(e.code==='ENOENT')return null;throw e;}
}
function parse(bytes){
  const value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  if(!value||Array.isArray(value)||typeof value!=='object'||!Object.keys(value).length)throw Error('Invalid library data');
  return value;
}
async function replace(file,bytes,prior){
  const tmp=file+'.'+crypto.randomUUID()+'.tmp';
  const handle=await fs.open(tmp,'wx',0o600);
  try{
    try{await handle.writeFile(bytes);await handle.sync();}finally{await handle.close();}
    if(!(await fs.readFile(tmp)).equals(bytes))throw Error('Incomplete library write');
    const now=await read(file);
    if(prior===null?now!==null:!now?.equals(prior))throw Error(changed);
    await fs.rename(tmp,file);
    if(process.platform!=='win32'){
      const dir=await fs.open(path.dirname(file),'r');
      try{await dir.sync();}finally{await dir.close();}
    }
    if(!(await fs.readFile(file)).equals(bytes))throw Error(changed);
  }finally{await fs.unlink(tmp).catch(()=>{});}
}
module.exports=class ProtectedData{
  constructor(dir,notify){
    this.file=path.join(dir,'data.json');
    this.copy=path.join(dir,'data-recovery.gz');
    this.notify=notify;
  }
  async mirror(bytes){
    const previous=await read(this.copy);
    if(previous){
      try{if((await unpack(previous)).equals(bytes))return;}catch{}
    }
    const encoded=await pack(bytes,{level:1});
    if(!(await unpack(encoded)).equals(bytes))throw Error('Recovery verification failed');
    if(!(await read(this.file))?.equals(bytes))throw Error(changed);
    await replace(this.copy,encoded,previous);
  }
  async inspect(){
    let bytes=await read(this.file);
    if(!bytes&&!(await read(this.copy)))return {value:null,revision:null};
    let value;
    try{value=parse(bytes);}catch{
      await new Promise(resolve=>setTimeout(resolve,500));
      const retry=await read(this.file);
      if(!bytes&&!retry)throw Error('Library settings are missing. Wait for sync or restore data.json from a verified backup before reopening.');
      if(!bytes||!retry?.equals(bytes))throw Error(changed);
      const backup=await read(this.copy);
      if(!backup)throw Error('Library data damaged. No verified recovery copy available.');
      const full=await unpack(backup);
      value=parse(full);
      // Only finish a truncated write. Never replace diverging research state.
      if(bytes.length>=full.length||!full.subarray(0,bytes.length).equals(bytes))throw Error(changed);
      return {value,bytes:full,revision:hash(bytes),recovering:true,prior:bytes,backup};
    }
    return {value,bytes,revision:hash(bytes)};
  }
  async load(validate){
    const {value,bytes,recovering,prior,backup}=await this.inspect();
    validate?.(value);
    if(!bytes){this.expected=null;return null;}
    if(recovering){
      if(!(await read(this.copy))?.equals(backup))throw Error(changed);
      await replace(this.file,bytes,prior);
      this.notify('Research Library recovered an interrupted save.');
    }
    this.expected=hash(bytes);
    await this.mirror(bytes);
    return value;
  }
  async save(value,expected){
    const bytes=Buffer.from(JSON.stringify(value,null,2));
    const job=(this.writes||Promise.resolve()).then(()=>this.writeBytes(bytes,expected));
    this.writes=job.catch(()=>{});
    return job;
  }
  async writeBytes(bytes,expected=this.expected){
    parse(bytes);
    const before=await read(this.file);
    if((before?hash(before):null)!==expected)throw Error(changed);
    if(!before?.equals(bytes)){
      await replace(this.file,bytes,before);
      this.expected=hash(bytes);
    }
    await this.mirror(bytes);
  }
};

// Keep journals on the same filesystem as their destination. Test adapters
// without a filesystem use their own write/readback implementation.
module.exports.writeJournal=async function(adapter,name,text,expected){
 const base=adapter.getBasePath?.();
 if(base&&typeof adapter.rename==='function'){
  const parts=name.split('/');
  if(parts.some(n=>!n||n==='.'||n==='..'||/[\\:]/.test(n)))throw Error('Invalid journal path.');
  let dir=base;
  for(const part of parts.slice(0,-1)){
   dir=path.join(dir,part);
   if(!(await fs.lstat(dir)).isDirectory())throw Error('Linked journal folder.');
  }
  const file=path.join(base,...parts),prior=await read(file);
  if(expected!==undefined&&(prior?.toString()??null)!==expected)throw Error(changed);
  await replace(file,Buffer.from(text),prior);
 }else await adapter.write(name,text);
 if(await adapter.read(name)!==text)throw Error('Could not verify the journal. Check sync.');
};
