const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const vm=require('node:vm'),{createRequire}=require('node:module');
const History=require('../src/backup-history'),Retention=require('../src/backup-retention');
const day=86400000,baseTime=Date.UTC(2025,0,1,12);
function folder(t){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'orbit-history-'));
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
 return home;
}
function memory(){
 const data=new Map();
 return {getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
}
const guard=async()=>{};
function add(base,created,content,owner=History.hash('Orbit')){
 const file='Orbit - '+new Date(created).toISOString().replace(/[:.]/g,'-')+'-0123abcd.zip';
 const zip=path.join(base,file),zipHash=History.hash(content);
 const text=JSON.stringify({automaticFor:owner,automaticFile:file,archiveSha256:zipHash,vault:'Orbit',files:{}});
 fs.writeFileSync(zip,content);fs.writeFileSync(zip+'.manifest.json',text);
 return {created,file,vault:'Orbit',owner,zipHash,manifestHash:History.hash(text)};
}
test('the schedule keeps 7 days, four more weekly copies and three more monthly copies across years',()=>{
 const dates=Array.from({length:421},(_,i)=>({file:String(i),created:baseTime-i*day}));
 const kept=Retention.keep(dates.slice().reverse());
 assert.equal(kept.size,14);
 for(let i=0;i<7;i++)assert(kept.has(String(i)));
 const weeks=[...kept].slice(7,11).map(i=>{
  const d=new Date(dates[i].created);d.setDate(d.getDate()-(d.getDay()+6)%7);return d.toDateString();
 });
 assert.equal(new Set(weeks).size,4);
 assert.equal(new Set([...kept].slice(11).map(i=>new Date(dates[i].created).getMonth())).size,3);
 assert.equal(Retention.keep(dates.slice(0,3)).size,3);
});
test('compact history reuses matching blocks and recreates the exact original ZIP bytes and sidecar',async t=>{
 const base=folder(t),body=Buffer.alloc(2400000);
 // Deterministic, irregular bytes keep the boundary and space checks reproducible.
 let seed=123;
 for(let n=0;n<body.length;n++){
  seed=(Math.imul(seed,1664525)+1013904223)>>>0;
  body[n]=seed>>>24;
 }
 for(let i=0;i<2;i++){
  const content=i?Buffer.concat([Buffer.from('Changed prefatory note'),body]):body;
  const row=add(base,baseTime+i*day,content),zip=path.join(base,row.file);
  const meta=fs.readFileSync(zip+'.manifest.json');
  await History.archivePair(base,guard,row,()=>{});
  assert(!fs.existsSync(zip)&&!fs.existsSync(zip+'.manifest.json'));
  const records=await History.list(base,guard);
  assert.equal(records.length,i+1);
  const recovered=await History.recover(base,guard,records[0].name);
  assert.deepEqual(fs.readFileSync(recovered),content);
  assert.deepEqual(fs.readFileSync(recovered+'.manifest.json'),meta);
 }
 const blocks=path.join(base,'History','Blocks');
 assert(fs.readdirSync(blocks).reduce((n,f)=>n+fs.statSync(path.join(blocks,f)).size,0)<body.length+1024*1024+4096);
 await assert.rejects(History.recover(base,guard,'../other.json'));
});
test('a damaged shared block or changed retention choice preserves both source files',async t=>{
 const base=folder(t),first=add(base,baseTime,'Orbit'),next=add(base,baseTime+day,'Orbit');
 await History.archivePair(base,guard,first,()=>{});
 const record=(await History.list(base,guard))[0];
 const block=path.join(base,'History','Blocks',first.zipHash);
 fs.writeFileSync(block,'Other');
 await assert.rejects(History.archivePair(base,guard,next,()=>{}));
 await assert.rejects(History.recover(base,guard,record.name));
 fs.writeFileSync(block,'Orbit');
 await assert.rejects(History.archivePair(base,guard,next,()=>{throw Error('stopped');}),/stopped/);
 assert.equal(fs.readFileSync(path.join(base,next.file),'utf8'),'Orbit');
 assert(fs.existsSync(path.join(base,next.file+'.manifest.json')));
});
test('a short write leaves both originals in place and a second attempt can finish',async t=>{
 const base=folder(t),row=add(base,baseTime,'Fictional paper');
 const file=require.resolve('../src/backup-history'),native=createRequire(file),mod={};
 const io=Object.create(fs.promises);
 io.open=async(...args)=>{
  const h=await fs.promises.open(...args);
  return {stat:o=>h.stat(o),close:()=>h.close(),writeFile:async bytes=>{
   await h.writeFile(bytes.subarray(0,2));throw Error('Disk full');
  }};
 };
 vm.runInNewContext(fs.readFileSync(file,'utf8'),{Buffer,module:mod,require:k=>k==='fs'?{promises:io,createReadStream:fs.createReadStream}:native(k)});
 await assert.rejects(mod.exports.archivePair(base,guard,row,()=>{}),/Disk full/);
 assert(fs.existsSync(path.join(base,row.file)));
 assert(fs.existsSync(path.join(base,row.file+'.manifest.json')));
 assert.deepEqual(fs.readdirSync(path.join(base,'History','Blocks')),[]);
 await History.archivePair(base,guard,row,()=>{});
 const saved=await History.list(base,guard);
 assert.equal(saved.length,1);
 const recovered=await History.recover(base,guard,saved[0].name);
 assert.equal(fs.readFileSync(recovered,'utf8'),'Fictional paper');
});
test('unexpected links, manual backups and changed archives cannot be retired',async t=>{
 const base=folder(t),row=add(base,baseTime,'Orbit'),zip=path.join(base,row.file),side=zip+'.manifest.json';
 const run=()=>History.archivePair(base,guard,row,()=>{});
 fs.linkSync(zip,path.join(base,'copy'));await assert.rejects(run);fs.unlinkSync(path.join(base,'copy'));
 fs.writeFileSync(zip,'Changed');await assert.rejects(run);fs.writeFileSync(zip,'Orbit');
 const prior=fs.readFileSync(side);
 fs.writeFileSync(side,JSON.stringify({archiveSha256:row.zipHash,vault:row.vault}));
 await assert.rejects(History.archivePair(base,guard,{...row,manifestHash:History.hash(fs.readFileSync(side))},()=>{}));
 fs.writeFileSync(side,prior);
 const elsewhere=folder(t);
 fs.renameSync(path.join(base,'History'),path.join(base,'kept'));
 fs.symlinkSync(elsewhere,path.join(base,'History'),process.platform==='win32'?'junction':'dir');
 await assert.rejects(run);
 assert.deepEqual(fs.readdirSync(elsewhere),[]);
 assert(fs.existsSync(zip)&&fs.existsSync(side));
});
test('rotation touches only verified enrolled automatic pairs, independent of display name',async t=>{
 const base=folder(t),storage=memory(),owner=History.hash('Orbit');
 const other=add(base,baseTime-day,'Other',History.hash('Other'));
 const loose=add(base,baseTime-2*day,'Do not register');
 const rows=[];
 for(let i=0;i<35;i++){
  const current=add(base,baseTime+day*i,'Fictional note '+i);
  await Retention.rotate({storage,owner,current,base,guard,enabled:()=>true});
  rows.push(current);
 }
 const kept=Retention.keep(rows);
 for(const row of rows)assert.equal(fs.existsSync(path.join(base,row.file)),kept.has(row.file));
 assert.equal((await History.list(base,guard)).length,rows.length-kept.size);
 for(const row of [loose,other])assert(fs.existsSync(path.join(base,row.file)));
 const outside=path.join(base,'Other.md');
 fs.writeFileSync(outside,'Safe');
 await assert.rejects(Retention.rotate({storage,owner,current:{...rows[0],file:'../Other.md'},base,guard,enabled:()=>true}));
 assert.equal(fs.readFileSync(outside,'utf8'),'Safe');
});
function serviceFixture(t){
 const home=folder(t),root=path.join(home,'Orbit'),base=path.join(home,'Backups'),storage=memory(),notices=[];
 fs.mkdirSync(root);
 const put=(p,text)=>fs.writeFileSync(path.join(root,p),text);
 put('Note.md','Orbit');
 let now=baseTime;
 class Clock extends Date{
  constructor(...args){super(...(args.length?args:[now]));}
  static now(){return now;}
 }
 const name=require.resolve('../src/library-maintenance'),native=createRequire(name),mod={};
 const mocks={obsidian:{Notice:class{constructor(m){notices.push(m);}}},
  os:{homedir:()=>home,tmpdir:()=>home},'./desktop':{...native('./desktop'),backupFolder:()=>base}};
 vm.runInNewContext(fs.readFileSync(name,'utf8'),{module:mod,process,Date:Clock,localStorage:storage,setInterval(){},
  require:k=>mocks[k]||native(k)});
 const handlers={},setup={backupsEnabled:true};
 const plugin={register(){},registerEvent(){},registerInterval(){},annotationWorkflow:{},
  app:{vault:{adapter:{getBasePath:()=>root},on(event,fn){(handlers[event]??=[]).push(fn);}},
   workspace:{getLeavesOfType:()=>[],onLayoutReady:fn=>fn(),on(){}},metadataCache:{on(){}}},
  pdfAnnotations:{data:{distributionSetup:setup},deletions:{idle:async()=>{}}}};
 const restart=()=>{const s=new mod.exports(plugin);s.scheduleHealth=()=>{};return s;};
 return {base,put,setup,handlers,storage,notices,restart,advance:n=>{now+=n;},zips:()=>fs.existsSync(base)?fs.readdirSync(base).filter(x=>x.endsWith('.zip')):[]};
}
const desktop={skip:!['darwin','win32'].includes(process.platform)};
test('an idle or closed library produces no extra daily ZIP, a real change does, and manual backups still work',desktop,async t=>{
 const {base,put,setup,restart,advance,zips}=serviceFixture(t);
 const s=restart();
 setup.backupsEnabled=false;await s.dailyBackup();assert.equal(zips().length,0);
 setup.backupsEnabled=true;await s.dailyBackup();assert.equal(zips().length,1);
 const at=s.lastBackup.at;
 advance(3*day);
 await s.dailyBackup();await restart().dailyBackup();
 assert.equal(zips().length,1);assert.equal(s.lastBackup.at,at);
 put('Note.md','Other');
 const active=restart();await active.dailyBackup();assert.equal(zips().length,2);
 put('Note.md','Third');
 advance(day-1);await active.dailyBackup();assert.equal(zips().length,2);
 advance(1);await active.dailyBackup();assert.equal(zips().length,3);
 await active.backup();assert.equal(zips().length,4);
 fs.writeFileSync(active.lastBackup.zip,'Damaged');
 advance(day);await active.dailyBackup();assert.equal(zips().length,5);
 assert(!fs.existsSync(path.join(base,'History')));
});
test('an edit after an idle day wakes the scheduler and a simultaneous manual request always creates its own backup',desktop,async t=>{
 const {put,handlers,restart,advance,zips,storage}=serviceFixture(t);
 const s=restart();s.startHealth();
 await s.dailyBackup();
 const entry={at:s.lastBackup.at,zip:s.lastBackup.zip};
 storage.setItem(s.backupKey(false),JSON.stringify(entry)); // Pre-retention installations.
 advance(2*day);
 await s.dailyBackup();assert.equal(zips().length,1);
 put('Note.md','Moon!');
 for(const fn of handlers.modify)fn({path:'Note.md',extension:'md'});
 await s.dailyBackup();assert.equal(zips().length,2);
 advance(2*day);
 const scheduled=s.dailyBackup(),manual=s.backup();
 await scheduled;const result=await manual;
 assert(fs.existsSync(result.zip));assert.equal(zips().length,3);
});
test('managed daily backups from the real writer round-trip and never enroll manual saves',desktop,async t=>{
 const {base,put,setup,restart,advance,zips,notices}=serviceFixture(t);
 setup.backupRetention='automatic';
 const s=restart();
 const manual=await s.backup();
 const originals=new Map();
 for(let i=0;i<12;i++){
  put('Note.md','Fictional result '+i);advance(day);
  await s.dailyBackup();
  originals.set(History.hash(fs.readFileSync(s.lastBackup.zip)),true);
 }
 const records=await History.list(base,guard);
 assert(records.length>0);
 assert.equal(zips().length+records.length,13);
 assert(fs.existsSync(manual.zip)&&fs.existsSync(manual.manifest));
 const recovered=await History.recover(base,guard,records[0].name);
 assert(originals.has(History.hash(fs.readFileSync(recovered))));
 assert.equal(JSON.parse(fs.readFileSync(recovered+'.manifest.json')).archiveSha256,History.hash(fs.readFileSync(recovered)));
 assert(!notices.some(s=>s.includes('Could not finish')));
});
