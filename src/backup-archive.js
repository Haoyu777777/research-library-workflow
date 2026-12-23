const {execFile}=require('child_process');
const path=require('path');
const {archiveTool}=require('./desktop');
function command(file,args,cwd){
 return new Promise((resolve,reject)=>{
  execFile(file,args,{cwd,windowsHide:true,timeout:300000,maxBuffer:1024*1024},error=>{
   if(!error)return resolve();
   const reason=error.code==='ENOENT'?'The system archive tool is missing.':
    error.killed?'The backup took too long.':'Check available space, file access and the vault path length.';
   reject(Error('Could not finish the ZIP backup. '+reason,{cause:error}));
  });
 });
}
// Use the same partial ZIP for the restore check. A vault
// name is always a literal argument, including names beginning with a dash.
async function roundTrip(snapshot,partial,windowsTar,folder=false){
 const temp=path.dirname(snapshot);
 if(!windowsTar){
  // Shared snapshots contain only the verified file bytes. Extra AppleDouble
  // entries otherwise appear as stray files when unzipped on Windows.
  const options=folder?['--norsrc','--noextattr']:[];
  await command('/usr/bin/ditto',['-c','-k','--keepParent',...options,snapshot,partial],temp);
  return async()=>command('/usr/bin/ditto',['-x','-k',partial,temp],temp);
 }
 await command(windowsTar,['--format=zip','-c','-f',partial,'--',path.basename(snapshot)],temp);
 return async()=>command(windowsTar,['-x','-f',partial],temp);
}
function create(snapshot,partial,folder=false){
 if(process.platform==='win32')return roundTrip(snapshot,partial,archiveTool(process.env.SystemRoot));
 if(process.platform==='darwin')return roundTrip(snapshot,partial,null,folder);
 throw Error('Backups are available on Windows and macOS.');
}
module.exports={create,roundTrip};
