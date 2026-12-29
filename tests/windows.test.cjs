const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
const {createRequire}=require('node:module');
function win(name,mocks={},suffix=''){
 const file=require.resolve('../src/'+name),native=createRequire(file),module={exports:{}};
 vm.runInNewContext(fs.readFileSync(file,'utf8')+suffix,{
  module,Buffer,AbortController,require:id=>mocks[id]||native(id),
  process:{platform:'win32',env:{SystemRoot:'C:\\Windows'}}
 });
 return module.exports;
}
const D=win('desktop',{path:path.win32});
const obsidian={Modal:class{},Notice:class{},FileView:class{}};
test('Windows setup preserves the empty-vault and PDF++ checks',()=>{
 const {availability}=require('../src/setup-policy');
 const opts={platform:'win32',files:[],pdfAvailable:true,pdfCompatible:true};
 assert(availability(opts).ok);
 assert.match(availability({...opts,files:['Welcome.md']}).reason,/File Explorer/);
 assert(!availability({...opts,pdfCompatible:false}).ok);
 assert(!availability({...opts,pdfAvailable:false}).ok);
 assert(availability({...opts,files:['Home.md'],ready:true}).ok);
});
test('Native directories, hidden workspace state and explorer paths',()=>{
 assert.equal(D.relative('.obsidian\\workspace.json'),'.obsidian/workspace.json');
 assert.equal(D.backupFolder('C:\\Work','D:\\Local',false),'D:\\Local\\Research Library Workflow\\Backups');
 assert.equal(D.backupFolder('C:\\Work',null,true),'C:\\Work\\AppData\\Local\\Research Library Workflow\\Upgrade Backups');
 assert.throws(()=>D.archiveTool('relative'));
 assert.equal(D.fileManager,'File Explorer');
 const file={path:'Exports/Proof/main.tex'},vault={adapter:{getBasePath:()=>'C:\\Work'},getAbstractFileByPath:()=>file};
 let target;
 const explorer=win('desktop',{path:path.win32,electron:{shell:{showItemInFolder:p=>target=p}}});
 explorer.reveal(vault,file);
 assert.equal(target,'C:\\Work\\Exports\\Proof\\main.tex');
 assert.throws(()=>explorer.reveal(vault,{...file}),/moved/);
});
test('New notebook, export, project and paper names respect Windows devices',async()=>{
 const rules=win('naming-rules',{'./desktop':D});
 const {draft}=win('notebook',{obsidian,'./desktop':D}).helpers;
 const {clean}=require('../src/tex-names');
 for(const name of ['CON','nul.txt','PRN','aux.tex','COM1','Lpt9','com²','CONOUT$']){
  assert(!D.reserved(clean(name)));
  assert(!D.reserved(rules.safe(name)));
  const note=draft(name,'idea');
  assert(!D.reserved(note.path.slice(6)));
  assert(note.text.includes('# '+name+'\n'));
 }
 const Projects=win('projects',{obsidian,'./desktop':D});
 await assert.rejects(Projects.prototype.createPaperFolder.call({},'project','AUX.data'),/folder name/);
 assert.equal(D.portable('Compute COM10... '),'Compute COM10');
});
test('Long Unicode stems leave space for comments, edition and collision suffix',()=>{
 const rules=win('naming-rules',{'./desktop':D});
 const root='C:\\Work\\'+'x'.repeat(57);
 const vault={adapter:{getBasePath:()=>root}};
 const name='Example - 2026 - '+'𝕏'.repeat(120)+' - v2';
 const stem=rules.paperStem(vault,'Papers','References',name,2);
 assert(stem.endsWith(' - v2 (2)'));
 assert(!stem.includes('\uFFFD')&&Buffer.from(stem).toString()===stem);
 assert((root+'/Annotations/'+stem+'/'+'A'.repeat(45)+'.md').length<=240);
 assert.throws(()=>D.room(vault,'p'.repeat(200),'.pdf'),/shorter/);
 const found={path:'ABC.md'};
 assert.equal(D.lookup({getAbstractFileByPath:()=>null,getAbstractFileByPathInsensitive:()=>found},'abc.md'),found);
});
test('backup labels include the platform path budget and never split a surrogate pair',()=>{
 const destination='C:\\'+'a'.repeat(110);
 const suffix=' - before 0.5.1 - 2026-01-02T03-04-05-000Z-02da5aae.zip.'+'1'.repeat(27)+'.partial.json';
 const label=D.backupLabel('🪐'.repeat(120),destination,suffix);
 assert(label.length>0&&destination.length+1+label.length+suffix.length<=240);
 assert.equal(Buffer.from(label).toString(),label);
 assert.throws(()=>D.backupLabel('Orbit',destination.repeat(2),suffix),/shorter/);
 const mac=D.backupLabel('春'.repeat(180),'/tmp/orbit',suffix,'darwin');
 assert(mac.length>0&&Buffer.byteLength(mac+suffix)<=255);
});
test('Use the system archive tool with literal arguments and stop on failure',async()=>{
 const calls=[];
 const archive=win('backup-archive',{path:path.win32,child_process:{execFile:(...a)=>{calls.push(a);a[3]();}}});
 const snapshot='D:\\Temp\\-A & B',zip='D:\\Output\\vault.partial';
 const restore=await archive.create(snapshot,zip);
 await restore();
 assert.deepEqual([...calls[0][1]],['--format=zip','-c','-f',zip,'--','-A & B']);
 assert.deepEqual([...calls[1][1]],['-x','-f',zip]);
 for(const [exe,,opts] of calls){
  assert.equal(exe,'C:\\Windows\\System32\\tar.exe');
  assert(!opts.shell&&opts.windowsHide);
  assert.equal(opts.cwd,'D:\\Temp');
 }
 const missing=win('backup-archive',{child_process:{execFile:(_a,_b,_c,cb)=>cb({code:'ENOENT'})}});
 await assert.rejects(missing.create(snapshot,zip),/missing/);
});
test('Windows uses fixed .NET calls and literal paths for Unicode snapshots, files and destinations',async()=>{
 const calls=[];
 const archive=win('backup-archive',{path:path.win32,child_process:{execFile:(...a)=>{
  calls.push(a);
  return {stdin:{end:()=>a[3]()}};
 }}},'\nObject.assign(process.env,{LOCALAPPDATA:"D:/Orbit/Local",Path:"D:/Orbit/bin",PSModulePath:"D:/Orbit/modules",EXTRA:"unused"});');
 for(const [snapshot,zip,files] of [
  ["D:\\Temp\\-A & B's [日月] $(test)",'D:\\Output\\vault.partial',{}],
  ['D:\\Temp\\Orbit','D:\\备份\\vault.partial',{}],
  ['D:\\Temp\\Orbit','D:\\Output\\vault.partial',{'Notes/Café 日月.MD':'hash'}]
 ]){
  const restore=await archive.create(snapshot,zip,files);
  await restore();
  const [create,verify]=calls.splice(0);
  assert.match(create[1].at(-1),/::CreateFromDirectory\(\$env:RLW_SNAPSHOT,\$env:RLW_ARCHIVE,/);
  assert.match(verify[1].at(-1),/::ExtractToDirectory\(\$env:RLW_ARCHIVE,\$env:RLW_DESTINATION\)/);
  assert.doesNotMatch(verify[1].at(-1),/SetSwitch|CreateFromDirectory/);
  for(const [exe,args,opts] of [create,verify]){
   assert.equal(exe,'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
   assert.equal(opts.cwd,path.win32.dirname(exe));
   assert.deepEqual([...args.slice(0,-1)],['-NoLogo','-NoProfile','-NonInteractive','-Command']);
   assert(!opts.shell&&opts.windowsHide);
   assert.equal(opts.env.RLW_SNAPSHOT,snapshot);
   assert.equal(opts.env.RLW_ARCHIVE,zip);
   assert.equal(opts.env.RLW_DESTINATION,path.win32.dirname(snapshot));
   assert.equal(opts.env.LOCALAPPDATA,'D:/Orbit/Local');
   assert(!Object.hasOwn(opts.env,'EXTRA'));
   assert.equal(opts.env.PSModulePath,path.win32.join(opts.cwd,'Modules'));
   assert.equal(opts.env.Path,'C:\\Windows\\System32;'+opts.cwd);
   assert.equal(args.at(-1).match(/Add-Type/g).length,1);
   assert(!args.join(' ').includes(snapshot)&&!args.join(' ').includes(zip));
   assert.doesNotMatch(args.join(' '),/日月|Café|ExecutionPolicy|Expand-Archive/i);
  }
 }
 const blocked=win('backup-archive',{path:path.win32,child_process:{execFile:(_a,_b,_c,cb)=>cb({code:'EACCES'})}});
 await assert.rejects(blocked.create('D:\\Temp\\日月','D:\\vault.partial'),/Windows PowerShell/);
});
test('ZIP restore preserves hidden settings and Unicode in an isolated workspace',{skip:!['win32','darwin'].includes(process.platform)},async t=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'rl-archive-'));
 t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
 const folder=path.join(tmp,'-A & B'),zip=path.join(tmp,'verify.partial');
 const input=path.join(folder,'.obsidian','notes δ.md');
 const mixed=path.join(folder,'Café 日月.MD');
 fs.mkdirSync(path.dirname(input),{recursive:true});
 fs.writeFileSync(input,'∆\r\n');
 fs.writeFileSync(mixed,'Orbit\r\n日月\r\n');
 const archive=require('../src/backup-archive');
 const restore=process.platform==='darwin'?await archive.roundTrip(folder,zip,'/usr/bin/tar'):
  await archive.create(folder,zip,{'.obsidian/notes δ.md':'hash','Café 日月.MD':'hash'});
 assert.equal(fs.readFileSync(zip).subarray(0,2).toString(),'PK');
 fs.rmSync(folder,{recursive:true});
 await restore();
 assert.equal(fs.readFileSync(input,'utf8'),'∆\r\n');
 assert.equal(fs.readFileSync(mixed,'utf8'),'Orbit\r\n日月\r\n');
});
test('macOS backups mark UTF-8 names in both ZIP headers and restore with an independent reader',
 {skip:process.platform!=='darwin'},async t=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'rl-utf8-'));
 t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
 const {execFileSync}=require('node:child_process');
 for(const shared of [false,true]){
  const root='-Orbit & '+(shared?'Shared':'Dedicated'),folder=path.join(tmp,root);
  const zip=folder+'.partial';
  const names=['p0003 - Highlight — 日月山川.md','Cafe\u0301/byline δ.md','Café.pdf','.obsidian/local.json'];
  for(const name of names){
   const file=path.join(folder,name);
   fs.mkdirSync(path.dirname(file),{recursive:true});
   fs.writeFileSync(file,'Orbit '+name+'\r\n');
  }
  const restore=await require('../src/backup-archive').create(folder,zip,shared);
  execFileSync('python3',['-B','-c',String.raw`
import sys, zipfile
with open(sys.argv[1], 'rb') as stream, zipfile.ZipFile(sys.argv[1]) as archive:
 files = {entry.filename: entry for entry in archive.infolist() if not entry.is_dir()}
 assert set(files) == {sys.argv[2]+'/'+name for name in sys.argv[3:]}, list(files)
 for name in sys.argv[3:]:
  entry = files[sys.argv[2]+'/'+name]
  assert archive.read(entry) == ('Orbit '+name+'\r\n').encode()
  if name.isascii(): continue
  stream.seek(entry.header_offset + 6)
  assert entry.flag_bits & 0x800 and int.from_bytes(stream.read(2), 'little') & 0x800
`,zip,root,...names]);
  fs.rmSync(folder,{recursive:true});
  await restore();
  for(const name of names)assert.equal(fs.readFileSync(path.join(folder,name),'utf8'),'Orbit '+name+'\r\n');
 }
});
test('the documented recovery method preserves external ZIP64 entries with Unicode and CRLF',
 {skip:!['win32','darwin'].includes(process.platform)},t=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'rl-orbit-zip64-'));
 t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
 const zip=path.join(tmp,'Library.zip'),name='Orbit/Café 日月.MD',control='Orbit/.obsidian/app.json';
 const {execFileSync,spawnSync}=require('node:child_process');
 execFileSync(process.platform==='win32'?'python':'python3',['-B','-c',String.raw`
import sys, zipfile
with zipfile.ZipFile(sys.argv[1],'w') as archive:
 with archive.open(sys.argv[3],'w',force_zip64=True) as stream:
  stream.write(b'{}\r\n')
 with archive.open(sys.argv[2],'w',force_zip64=True) as stream:
  stream.write('Orbit\r\n日月\r\n'.encode('utf-8'))
`,zip,name,control]);
 const restored=path.join(tmp,'Restored');
 const bytes=Buffer.from('Orbit\r\n日月\r\n');
 const command=String.raw`Add-Type -AssemblyName System.IO.Compression.FileSystem -ErrorAction Stop
if (Test-Path -LiteralPath '.\Restored') { throw 'Use a new empty folder.' }
[IO.Compression.ZipFile]::ExtractToDirectory((Join-Path $PWD 'Library.zip'), (Join-Path $PWD 'Restored'))`;
 const guide=fs.readFileSync(path.join(__dirname,'../docs/Backups and synchronization.md'),'utf8');
 assert(guide.replace(/\r\n/g,'\n').includes(command));
 if(process.platform==='darwin')execFileSync('/usr/bin/ditto',['-x','-k',zip,restored]);
 else{
  // Always verify the documented Windows reader independently of tar.exe.
  const ps=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
  execFileSync(ps,['-NoLogo','-NoProfile','-NonInteractive','-Command',command],{cwd:tmp,timeout:60000});
  assert.deepEqual(fs.readdirSync(path.join(restored,'Orbit')).sort(),['.obsidian','Café 日月.MD']);
  // Keep the system tar probe separate. Some Windows builds reject UTF-8
  // names in external ZIPs (libarchive #3063). Own backups must always pass.
  const probe=path.join(tmp,'tar');
  fs.mkdirSync(probe);
  const tar=spawnSync(D.archiveTool(process.env.SystemRoot),['-xf',zip],{cwd:probe,encoding:'utf8',timeout:30000});
  if(tar.error)throw tar.error;
  assert.equal(fs.readFileSync(path.join(probe,control),'utf8'),'{}\r\n');
  if(tar.status===0)assert.deepEqual(fs.readFileSync(path.join(probe,name)),bytes);
  else{
   assert.equal(tar.status,1,tar.stderr);
   assert.deepEqual(tar.stderr.trim().split(/\r?\n/),[
    'tar.exe: Archive entry has empty or unreadable filename ... skipping',
    'tar.exe: Error exit delayed from previous errors'
   ]);
   t.diagnostic('Windows tar.exe rejected the UTF-8 filename in an external ZIP. Use the documented PowerShell extraction method.');
  }
 }
 assert.equal(fs.readFileSync(path.join(restored,control),'utf8'),'{}\r\n');
 assert.deepEqual(fs.readFileSync(path.join(restored,name)),bytes);
});
test('Windows exports and edits LaTeX without exposing or running a compiler',async()=>{
 const buttons={},saved=new Map(),source={path:'Exports/Example/main.tex',name:'main.tex'};
 const vault={adapter:{list:()=>({folders:[],files:[]})},createFolder(){},create:(f,s)=>saved.set(f,s),
  getAbstractFileByPath:f=>f===source.path?source:null,read:f=>saved.get(f.path),process:(f,fn)=>saved.set(f.path,fn(saved.get(f.path)))};
 const el={isConnected:true,addClass(){},setText(){},createEl:()=>({...el}),createDiv:()=>el,createSpan(){}};
 class Modal{constructor(app){Object.assign(this,{app,contentEl:el,modalEl:el,titleEl:el});}close(){}}
 const p={app:{vault},button:(_,label,click)=>buttons[label]={click}};
 const {Preview,SourceEditor}=win('tex-export',{obsidian:{...obsidian,Modal},'./desktop':D},'\nmodule.exports={Preview,SourceEditor};');
 new Preview({app:p.app,p,close(){}},{name:'Example',count:1,text:'abc',bib:'citation',warnings:[],images:[]}).onOpen();
 await buttons['Save export'].click();
 assert.deepEqual([...saved.values()],['citation','abc']);
 saved.set(source.path,'old');
 const editor=new SourceEditor(p,{title:'Example'},source,'old',null);
 editor.onOpen();
 assert(buttons['Show in File Explorer']&&!buttons['PDF options']);
 assert(!buttons['Preview PDF']&&!buttons['Compile PDF']);
 editor.area.value='new';editor.area.oninput();
 await buttons['Save changes'].click();
 assert.equal(saved.get(source.path),'new');
});
test('drive-relative LOCALAPPDATA cannot redirect backups or PDF recovery',async()=>{
 const home='C:\\Work';
 assert.equal(D.backupFolder(home,'D:relative',false),D.backupFolder(home,null,false));
 const checkpoint=win('pdf-checkpoint',{path:path.win32},'\nprocess.env.LOCALAPPDATA="D:relative";');
 await assert.rejects(checkpoint.directory('C:\\Vault','',true),/Cannot verify/);
});
test('Windows recovery paths cannot depend on the current drive',async()=>{
 const home='C:\\Orbit';
 for(const local of ['\\Storage','/Storage','\\\\Orbit-host']){
  for(const upgrade of [false,true]){
   const dest=D.backupFolder(home,local,upgrade);
   assert.equal(dest,D.backupFolder(home,null,upgrade));
   assert.equal(path.win32.resolve('C:\\App',dest),path.win32.resolve('D:\\App',dest));
  }
  const fs={promises:{realpath:async()=>assert.fail('ambiguous path reached disk')}};
  const checkpoint=win('pdf-checkpoint',{path:path.win32,fs},'\nprocess.env.LOCALAPPDATA='+JSON.stringify(local)+';');
  await assert.rejects(checkpoint.directory('C:\\Vault','',true),/Cannot verify/);
 }
 for(const local of ['D:\\Storage','\\\\Orbit-host\\Users\\Local']){
  assert.equal(D.backupFolder(home,local,false),path.win32.join(local,'Research Library Workflow','Backups'));
 }
});
test('Windows paper and note paths leave room for a temporary rename stem',()=>{
 const vault={adapter:{getBasePath:()=> 'C:\\Vault'}};
 for(const ext of ['.pdf','.MD']){
  const dir='p'.repeat(240-8-2-ext.length-24);
  assert.equal(D.room(vault,dir,ext),24);
  assert.throws(()=>D.room(vault,dir+'p',ext),/shorter/);
 }
});
