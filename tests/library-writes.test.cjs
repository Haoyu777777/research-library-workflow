const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const filename=require.resolve('../src/library-writes'),local=require('module').createRequire(filename);
const mod={};
require('vm').runInNewContext(fs.readFileSync(filename,'utf8'),{module:mod,require:id=>id==='obsidian'?{parseYaml:JSON.parse}:local(id)});
const {inFolder}=require('../src/library-scope');
const root='Work/Library',name=root+'/Notes/Orbits.md';
const note=(m={type:'research-note'})=>'---\n'+JSON.stringify(m)+'\n---\nIdea';
function fixture(nested=true){
 const files=new Map();
 const vault={
  getAbstractFileByPath:key=>files.get(key),
  getAbstractFileByPathInsensitive:key=>[...files.values()].find(f=>f.path.toLowerCase()===key.toLowerCase()),
  create(path,text){const f={path,text};files.set(path,f);return f;},
  createFolder(path){const f=this.create(path);f.children=[];return f;},
  read:f=>f.text,
  process(f,fn){f.text=fn(f.text);},
  rename(f,to){files.delete(f.path);files.set(to,f);f.path=to;},
  delete:f=>files.delete(f.path),
  trash(f,system){assert.equal(system,false);return files.delete(f.path);}
 };
 const fileManager={processFrontMatter:(file,fn)=>fn(file.m)};
 const w=mod.exports({app:{vault,fileManager},libraryScope:nested?inFolder(root):undefined});
 return {w,vault,files};
}
test('creation rejects escapes, unrelated notes, foreign sources, binaries and case collisions',async()=>{
 const {w,files}=fixture();
 for(const bad of ['Notes/Other.md',root+'2/Notes/A.md',root+'/Notes/../Private.md',root+'/.obsidian/data.md',root+'/Other/A.md'])
  await assert.rejects(w.create(bad,note()));
 await assert.rejects(w.create(name,note({type:'research-result'})),/belong/);
 await assert.rejects(w.create(name,note({type:'research-note',reference:'Outside.md'})),/belong/);
 await assert.rejects(w.createBinary(root+'/Papers/A.pdf',[]),/dedicated/);
 await w.create(name,note());
 await assert.rejects(w.create(name.replace('Orbits','orbits'),note()),/already/);
 assert.equal(files.size,1);
});
test('scoped edits recheck location and ownership inside callbacks',async()=>{
 const {w,vault}=fixture(),f=await w.create(name,note());
 w.editorTarget(f,f.text);
 assert.throws(()=>w.editorTarget(f,f.text,'Old.md'),/moved/);
 assert.throws(()=>w.editorTarget(f,note({type:'other'})),/belong/);
 w.process(f,s=>s+'!');
 assert.throws(()=>w.process(f,()=>note({type:'other'})),/belong/);
 assert.equal(f.text,note()+'!');
 f.m={type:'other'};
 assert.throws(()=>w.processFrontMatter(f,()=>assert.fail()),/belong/);
 vault.process=(file,fn)=>{vault.rename(file,'Elsewhere.md');fn(file.text);};
 assert.throws(()=>w.process(f,()=>assert.fail()),/moved/);
 assert.throws(()=>w.modifyBinary(f,[]),/outside/);
});
function windowsProperties(nested,prefix,ending){
 const module={};
 const yaml={parseYaml:JSON.parse,stringifyYaml:value=>JSON.stringify(value,null,2)};
 require('vm').runInNewContext(fs.readFileSync(filename,'utf8'),{module,Buffer,require:id=>id==='obsidian'?yaml:local(id)});
 const {vault,files}=fixture(nested),path=nested?name:'Notes/Orbits.md';
 const properties={type:'research-note',title:'軌道',tags:['red','blue']};
 const body=ending+'Ω'+ending+'---'+ending+'Keep this passage.'+ending;
 const text=prefix+['---',JSON.stringify(properties),'---',body].join(ending);
 const f={path,text,stat:{size:Buffer.byteLength(text)}};files.set(path,f);
 // The host reader drops a UTF-8 BOM. Vault.process receives the original.
 vault.cachedRead=async f=>f.text.replace(/^\uFEFF/,'');
 const fileManager={processFrontMatter:()=>assert.fail('native rewrite duplicates the BOM header or mixes line endings')};
 const w=module.exports({app:{vault,fileManager},libraryScope:nested?inFolder(root):undefined});
 return {f,w,vault,body,properties};
}
test('property edits keep one YAML header, the BOM, original body and line endings in both layouts',async()=>{
 for(const nested of [true,false])for(const [prefix,ending] of [['\uFEFF','\r\n'],['','\r\n'],['\uFEFF','\n']]){
  const {w,f,body,properties}=windowsProperties(nested,prefix,ending);
  await w.processFrontMatter(f,m=>{m.review_pinned=true;});
  assert.equal(f.text,prefix+'---'+ending+JSON.stringify({...properties,review_pinned:true},null,2).replaceAll('\n',ending)+ending+'---'+ending+body);
 }
});
test('an empty properties block cannot turn body text before a divider into library properties',async()=>{
 const {rewriteHeader}=require('../src/library-writes');
 for(const eol of ['\n','\r\n'])for(const closing of ['---','---  ','---\t']){
  const body=['type: research-note','title: Visible paragraph','---','Keep 研究.',''].join(eol);
  const raw='\uFEFF---'+eol+closing+eol+body;
  const changed=rewriteHeader(raw,'---\ntitle: New\n---');
  assert.equal(changed,'\uFEFF'+['---','title: New','---',body].join(eol));
  const {f,w}=windowsProperties(true,'\uFEFF',eol);
  f.text=raw;
  let called=false;
  await assert.rejects(w.processFrontMatter(f,()=>{called=true;}));
  assert.equal(called,false);
  assert.equal(f.text,raw);
 }
});
test('a closing line stops parsing before any later divider, even when its suffix is unsupported',()=>{
 const header=require('../src/front-matter'),{rewriteHeader}=require('../src/library-writes');
 const body='title: Visible paragraph\n---\nKeep\n',yaml='type: research-note\nexcerpt: |\n  ---\n  Example\n';
 for(const suffix of ['','  ','\t']){
  const raw='---\n'+yaml+'---'+suffix+'\n'+body;
  assert.equal(raw.match(header)[1],yaml);
  assert.equal(raw.replace(header,''),body);
  assert.equal(rewriteHeader(raw,'---\ntitle: New\n---'),'---\ntitle: New\n---\n'+body);
 }
 for(const suffix of ['-',' # end','alt']){
  const raw='---\n'+yaml+'---'+suffix+'\n'+body;
  assert.equal(raw.match(header),null);
  assert.throws(()=>rewriteHeader(raw,'---\ntitle: New\n---'),/safely/);
 }
});
test('malformed or non-mapping properties remain untouched and cannot claim a shared note',async()=>{
 for(const nested of [true,false])for(const value of ['[broken','["a"]','null','42','"test"']){
  const {f,w}=windowsProperties(nested,'','\r\n');
  const raw=f.text='---\r\n'+value+'\r\n---\r\nKeep\r\n';
  let called=false;
  await assert.rejects(w.processFrontMatter(f,()=>{called=true;}));
  assert.equal(called,false);
  assert.equal(f.text,raw);
 }
});
test('simultaneous changes read the latest properties inside each write',async()=>{
 const {f,w,body}=windowsProperties(true,'\uFEFF','\r\n');
 await Promise.all([w.processFrontMatter(f,m=>{m.review_pinned=true;}),w.processFrontMatter(f,m=>{m.title='研究';})]);
 assert.match(f.text,/"review_pinned": true/);
 assert.match(f.text,/"title": "研究"/);
 assert(f.text.endsWith(body));
});
test('a delayed property edit uses the latest body and rejects a replacement note or a foreign source',async()=>{
 const {w,f,vault}=windowsProperties(true,'','\r\n');
 const edit=()=>w.processFrontMatter(f,m=>{m.review_pinned=true;});
 const task=edit();f.text+='Last edit.\r\n';await task;assert(f.text.endsWith('Last edit.\r\n'));
 const before=f.text;
 await assert.rejects(w.processFrontMatter(f,m=>{m.source_pdf='Outside/Orbit.pdf';}),/belong/);
 assert.equal(f.text,before);
 const pending=edit();vault.getAbstractFileByPath=()=>({...f});await assert.rejects(pending,/moved|replaced/);
});
test('moves avoid global backlink rewrites, folders, collisions and replaced files',async()=>{
 const {w,vault}=fixture(),f=await w.create(name,note()),to=root+'/Notes/B.md';
 await assert.rejects(w.renameFile(f,root+'/Projects/B.md'),/belong/);
 await assert.rejects(w.renameFile(await w.createFolder(root+'/Notes'),to),/moved/);
 await w.renameFile(f,to);
 assert.equal(f.path,to);
 vault.create(name,'other');
 await assert.rejects(w.renameFile(f,name),/already/);
 vault.create(to,'replacement');
 await assert.rejects(w.renameFile(f,name),/replaced/);
});
test('rollback only removes unchanged new files and never overwrites synced edits',async()=>{
 const {w,vault,files}=fixture(false);
 const file=await w.create('Exports/List.bib','one');
 w.replace(file,'one','two');
 file.text='synced';
 assert.throws(()=>w.replace(file,'two','one'),/changed/);
 await assert.rejects(w.rollback(file,'two'),/changed/);
 assert.equal(file.text,'synced');
 const replacement=vault.create(file.path,'two');
 await assert.rejects(w.rollback(file,'two'),/replaced/);
 await assert.rejects(w.rollback(replacement,'two'),/verify/);
 const other=await w.create('Home.md','new');
 await w.rollback(other,'new');
 assert.deepEqual([...files.values()],[replacement]);
});
test('trash requires matching snapshot and highlight, with safe restoration',async()=>{
 const {w}=fixture(),key=root+'/Annotations/A.md';
 const m={type:'research-annotation',source_pdf:root+'/Papers/A.pdf',source_sha256:'version',pdf_annotation_nm:'mark'};
 const link={note:key,pdf:m.source_pdf,version:'version',nm:'mark'};
 const f=await w.create(key,note(m));
 await assert.rejects(w.trash(f,'old',link),/changed/);
 await assert.rejects(w.trash(f,f.text,{...link,nm:'other'}),/highlight/);
 await assert.rejects(w.trash(await w.create(name,note()),note()),/annotation/);
 await w.trash(f,f.text,link);
 await w.create(key,note(m));
 await assert.rejects(w.create(key,note(m)),/already/);
});
test('native paths reject junctions, hard links and unindexed destinations',async t=>{
 const base=fs.mkdtempSync(path.join(os.tmpdir(),'rl-writes-'));
 t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
 const {w,vault}=fixture(false);
 vault.adapter={getBasePath:()=>base};
 fs.mkdirSync(path.join(base,'Other'));
 fs.symlinkSync(path.join(base,'Other'),path.join(base,'Notes'),'junction');
 await assert.rejects(w.create('Notes/A.md','text'),/Linked/);
 fs.writeFileSync(path.join(base,'A.md'),'original');
 await assert.rejects(w.create('A.md','text'),/already/);
 fs.linkSync(path.join(base,'A.md'),path.join(base,'B.md'));
 assert.throws(()=>w.process(vault.create('B.md',''),()=>''),/Linked/);
});
test('plugin vault mutations use the guarded API',()=>{
 const dir=path.dirname(filename);
 for(const n of fs.readdirSync(dir).filter(n=>n.endsWith('.js')&&n!=='library-writes.js'))
  assert.doesNotMatch(fs.readFileSync(path.join(dir,n),'utf8'),/\b(?:vault|v|fileManager)\.(?:modify|create|delete|trash|process|rename|createFolder|createBinary|modifyBinary|processFrontMatter|renameFile)\s*\(/,n);
});
