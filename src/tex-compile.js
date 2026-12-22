const fs=require('fs/promises'),path=require('path'),os=require('os');
const {execFile}=require('child_process');
const missing='LaTeX packages are not cached on this Mac. Open PDF setup to prepare them, or use Save export.';
const unavailable='The Tectonic compiler is missing on this Mac. Open PDF setup for installation or use Save export.';
const profile=`(version 1)
(deny default)
(allow process-exec (literal (param "COMPILER")))
(allow sysctl-read mach-lookup)
(allow file-read-metadata)
(allow file-read-data (literal "/"))
(allow file-read* (subpath "/System/Library") (subpath "/System/Volumes/Preboot/Cryptexes/OS") (subpath "/usr/lib") (subpath "/usr/share")
 (subpath "/opt/homebrew/Cellar") (subpath "/usr/local/Cellar")
 (subpath "/Library/Fonts") (literal "/dev/null") (literal "/dev/urandom")
 (literal (param "COMPILER")) (subpath (param "CACHE")))
(allow file-read* file-write* (subpath (param "WORK")))
`;
function candidates(home){
 return [path.join(home,'.local/bin/tectonic'),
 '/opt/homebrew/bin/tectonic','/usr/local/bin/tectonic',path.join(home,'.cargo/bin/tectonic')];
}
async function findCompiler(home,paths=candidates(home)){
 if(process.platform!=='darwin')throw Error('PDF compilation is available on macOS. Use Save export for the LaTeX files.');
 for(const name of paths){
  try{
   const file=await fs.realpath(name);
   if((await fs.stat(file)).isFile()){await fs.access(file,fs.constants.X_OK);return file;}
  }catch{}
 }
 throw Error(unavailable);
}
function problem(log,failed){
 if(/not cached|failed to create directory.*TectonicProject|only-cached|cache.*empty|bundle.*not available|not available.*cache|failed to open.*bundle|not found in cache|format file.*not found|metric \(TFM\) file|file .+\.sty. not found/i.test(log))return missing;
 const glyph=log.match(/Missing character:.*?(U\+[0-9A-F]{4,6})/i);
 if(glyph||/missing character:|could not represent character/i.test(log))return 'A symbol'+(glyph?' ('+glyph[1]+')':'')+' cannot be printed. Replace it with LaTeX and preview again.';
 if(!failed&&/undefined references|citation .+ undefined/i.test(log))return 'A citation or reference is missing. Check the source and preview again.';
 if(failed){
  const line=log.match(/error: main\.tex:(\d+):/i)?.[1]||log.match(/main\.tex:(\d+):/)?.[1];
  return 'Could not compile'+(line?' main.tex at line '+line:'')+'. Check your formulas and custom commands. Save export keeps the source.';
 }
 return '';
}
// Only this fixed, vault-independent document can enable package downloads.
const sample=()=>({text:require('./tex-format').document(String.raw`\RLheading{PDF check}
A sample formula $\sum_{n=1}^k n$ in $\mathbb{Z}$.
\textit{Italic} \textbf{Bold} \texttt{Type} \cite{check}
\begin{itemize}\item $\alpha \leq \beta + \sqrt{2}$\end{itemize}`,'',String.raw`\bibitem{check} Example.`),images:[]});
async function prepare(signal){
 await run(sample(),signal,true);
 return check(signal);
}
async function check(signal){await compile(sample(),signal);return true;}
function compile(data,signal){return run(data,signal,false);}
async function run({text,images},signal,setup){
 const home=os.homedir(),compiler=await findCompiler(home);
 const dir=await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()),'research-tex-'));
 try{
  await fs.writeFile(path.join(dir,'main.tex'),text,{flag:'wx'});
  for(const image of images){
   if(!/^excerpt-\d+\.(png|jpg|jpeg)$/.test(image.name))throw Error('Invalid excerpt filename.');
   await fs.writeFile(path.join(dir,image.name),Buffer.from(image.bytes),{flag:'wx'});
  }
  const cache=path.join(home,'Library/Caches/TectonicProject.Tectonic');
  const args=setup?['--untrusted','main.tex']:['-D','COMPILER='+compiler,'-D','WORK='+dir,'-D','CACHE='+cache,'-p',profile,compiler,'--only-cached','--untrusted','main.tex'];
  const opts={cwd:dir,timeout:setup?300000:45000,killSignal:'SIGKILL',maxBuffer:512*1024,signal,env:{HOME:home,TMPDIR:dir,PATH:'/usr/bin:/bin',LANG:'en_US.UTF-8'}};
  await new Promise((ok,fail)=>{
   execFile(setup?compiler:'/usr/bin/sandbox-exec',args,opts,(err,out,stderr)=>{
    const log=out+'\n'+stderr;
    const issue=signal?.aborted?'Compilation cancelled.':setup&&err?'Package setup failed. Check your internet connection and Tectonic installation, then try again.':err?.killed?'Compilation timed out. Try fewer items.':
     err?.code==='ENOENT'||/sandbox-exec:/.test(log)?'The isolated compiler is unavailable. Use Save export instead.':problem(log,!!err);
    issue?fail(Error(issue)):ok();
   });
  });
  const bytes=await fs.readFile(path.join(dir,'main.pdf'));
  if(bytes.toString('ascii',0,5)!=='%PDF-'||!bytes.subarray(-1024).includes('%%EOF'))throw Error('No complete PDF was produced. Use Save export.');
  return bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);
 }finally{await fs.rm(dir,{recursive:true,force:true});}
}
module.exports={compile,problem,findCompiler,prepare,check,missing,unavailable};
