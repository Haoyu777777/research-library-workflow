const {execFile}=require('child_process');
const path=require('path');
const {archiveTool}=require('./desktop');
function command(file,args,cwd){
 return new Promise((resolve,reject)=>{
  const env=process.platform==='darwin'?{...process.env,LC_ALL:'en_US.UTF-8'}:process.env;
  execFile(file,args,{cwd,env,windowsHide:true,timeout:300000,maxBuffer:1024*1024},error=>{
   if(!error)return resolve();
   const reason=error.code==='ENOENT'?'The system archive tool is missing.':
    error.killed?'The backup took too long.':'Check available space, file access and the vault path length.';
   reject(Error('Could not finish the ZIP backup. '+reason,{cause:error}));
  });
 });
}
// Use the same partial ZIP for the restore check. A vault
// name is always a literal argument, including names beginning with a dash.
async function roundTrip(snapshot,partial,windowsTar){
 const temp=path.dirname(snapshot);
 if(!windowsTar){
  // ditto writes UTF-8 names without consistently setting the ZIP language
  // flag. Use bsdtar for portable names and keep ditto as a separate reader.
  await command('/usr/bin/tar',['--format=zip','-c','-f',partial,'--no-mac-metadata',
   '--options','zip:hdrcharset=UTF-8','--',path.basename(snapshot)],temp);
  return async()=>command('/usr/bin/ditto',['-x','-k',partial,temp],temp);
 }
 await command(windowsTar,['--format=zip','-c','-f',partial,'--',path.basename(snapshot)],temp);
 return async()=>command(windowsTar,['-x','-f',partial],temp);
}
function create(snapshot,partial){
 if(process.platform==='win32')return roundTrip(snapshot,partial,archiveTool(process.env.SystemRoot));
 if(process.platform==='darwin')return roundTrip(snapshot,partial,null);
 throw Error('Backups are available on Windows and macOS.');
}
module.exports={create,roundTrip};
