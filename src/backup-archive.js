const {execFile}=require('child_process');
const path=require('path');
const {archiveTool}=require('./desktop');
function command(file,args,cwd,windowsZipEnv){
 return new Promise((resolve,reject)=>{
  const env=windowsZipEnv||(process.platform==='darwin'?{...process.env,LC_ALL:'en_US.UTF-8'}:process.env);
  const child=execFile(file,args,{cwd,env,windowsHide:true,timeout:300000,maxBuffer:1024*1024},error=>{
   if(!error)return resolve();
   if(windowsZipEnv&&!error.killed){
    reject(Error('Could not finish the Unicode ZIP backup. Check Windows PowerShell and .NET availability, file access, free space and path lengths.',{cause:error}));
    return;
   }
   const reason=error.code==='ENOENT'?'The system archive tool is missing.':
    error.killed?'The backup took too long.':'Check available space, file access and the vault path length.';
   reject(Error('Could not finish the ZIP backup. '+reason,{cause:error}));
  });
  // The fixed PowerShell commands never consume a pipeline or prompt.
  if(windowsZipEnv)child?.stdin?.end();
 });
}
// Some Windows tar builds skip UTF-8 names. Use only the system .NET ZIP
// methods on our temporary snapshot. Never put a filename in command text.
async function windowsUnicode(snapshot,partial,system){
 const home=path.join(system,'WindowsPowerShell','v1.0');
 const exe=path.join(home,'powershell.exe');
 const env={
  SystemRoot:process.env.SystemRoot,windir:process.env.SystemRoot,
  TEMP:process.env.TEMP,TMP:process.env.TMP,Path:system+';'+home,
  PSModulePath:path.join(home,'Modules'),
  RLW_SNAPSHOT:snapshot,RLW_ARCHIVE:partial,RLW_DESTINATION:path.dirname(snapshot)
 };
 // Keep Windows' normal directory and cache locations without inheriting
 // arbitrary application variables, module paths or a user-controlled PATH.
 for(const key of ['USERPROFILE','APPDATA','LOCALAPPDATA','ProgramData','ProgramFiles','ProgramFiles(x86)','SystemDrive',
  'ALLUSERSPROFILE','PUBLIC','CommonProgramFiles','CommonProgramFiles(x86)','ProgramW6432','HOMEDRIVE','HOMEPATH',
  'OS','PROCESSOR_ARCHITECTURE','NUMBER_OF_PROCESSORS','COMPUTERNAME','USERDOMAIN','USERNAME'])
  if(process.env[key])env[key]=process.env[key];
 const run=code=>command(exe,['-NoLogo','-NoProfile','-NonInteractive','-Command',code],home,env);
 const load='Add-Type -AssemblyName System.IO.Compression.FileSystem -ErrorAction Stop; ';
 // The path separator setting is only needed when writing. Let PowerShell
 // bind the compression level from the method's parameter type.
 await run("$ErrorActionPreference='Stop'; [AppContext]::SetSwitch('Switch.System.IO.Compression.ZipFile.UseBackslash',$false); "+
  load+"[IO.Compression.ZipFile]::CreateFromDirectory($env:RLW_SNAPSHOT,$env:RLW_ARCHIVE,'Fastest',$true,[Text.Encoding]::UTF8)");
 return ()=>run(load+'[IO.Compression.ZipFile]::ExtractToDirectory($env:RLW_ARCHIVE,$env:RLW_DESTINATION)');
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
function create(snapshot,partial,inventory={}){
 if(process.platform==='win32'){
  const tar=archiveTool(process.env.SystemRoot);
  const unicode=name=>/[^\x00-\x7f]/.test(name);
  if(unicode(snapshot)||unicode(partial)||Object.keys(inventory).some(unicode))
   return windowsUnicode(snapshot,partial,path.dirname(tar));
  return roundTrip(snapshot,partial,tar);
 }
 if(process.platform==='darwin')return roundTrip(snapshot,partial,null);
 throw Error('Backups are available on Windows and macOS.');
}
module.exports={create,roundTrip};
