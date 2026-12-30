const path=require('path');
const History=require('./backup-history');
const day=86400000;
function mode(setup){
 if(setup?.backupsEnabled!==true)return 'off';
 return setup.backupRetention==='automatic'?'automatic':'all';
}
// Use local calendar dates, including across daylight saving changes. Choose
// the newest remaining representative in each progressively wider bucket.
function keep(records){
 let pending=[...records].sort((a,b)=>b.created-a.created);
 const selected=new Set();
 for(const [period,limit] of [['day',7],['week',4],['month',3]]){
  const seen=new Set();
  for(const r of pending){
   const d=new Date(r.created);
   const n=Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())/day;
   const key=period==='day'?n:period==='week'?n-(d.getDay()+6)%7:d.getFullYear()*12+d.getMonth();
   if(seen.has(key))continue;
   seen.add(key);selected.add(r.file);
   if(seen.size===limit)break;
  }
  pending=pending.filter(r=>!selected.has(r.file));
 }
 return selected;
}
function validate(row,current){
 if(!row||row.owner!==current.owner||row.vault!==current.vault||!Number.isSafeInteger(row.created)||
    row.created<0||row.created>current.created||
    ![row.zipHash,row.manifestHash].every(x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x))||
    typeof row.file!=='string'||path.basename(row.file)!==row.file||/[\/\\\0]/.test(row.file))return false;
 const suffix=/ - (\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z)-[a-f0-9]{8}\.zip$/;
 const m=suffix.exec(row.file),c=suffix.exec(current.file);
 return !!m&&!!c&&row.file.slice(0,m.index)===current.file.slice(0,c.index)&&
  new Date(row.created).toISOString().replace(/[:.]/g,'-')===m[1];
}
// Only exact receipts from verified automatic saves on this device qualify.
// Never discover candidates by enumerating the shared backup directory.
async function rotate({storage,owner,base,current,guard,enabled}){
 const key='research-library-retention:'+History.hash(owner);
 const initial=storage.getItem(key);
 const rows=initial?JSON.parse(initial):[];
 if(owner!==current.owner||!Array.isArray(rows)||!validate(current,current))throw Error('Invalid retention state.');
 const byFile=new Map();
 for(const r of rows)if(validate(r,current))byFile.set(r.file,r);
 byFile.set(current.file,current);
 const all=[...byFile.values()],kept=keep(all);
 let last=initial;
 function check(){
  if(!enabled()||storage.getItem(key)!==last)throw Error('Backup settings changed.');
 }
 function save(){
  check();
  last=JSON.stringify([...byFile.values()]);
  storage.setItem(key,last);
  check();
 }
 save();
 let failed=false;
 for(const row of all){
  if(row===current||kept.has(row.file))continue;
  check();
  try{await History.archivePair(base,guard,row,check);}
  catch(e){
   // A changed pair must be kept, but should not block independent dates.
   if(e.code!=='ENOENT'){failed=true;continue;}
   // A missing history object is a failure. A manually moved original is
   // no longer managed. Never delete its remaining companion.
   const fs=require('fs').promises;
   await guard();
   const source=path.join(base,row.file);
   const present=async p=>{try{await fs.lstat(p);return true;}catch(e){if(e.code==='ENOENT')return false;throw e;}};
   if(await present(source)&&await present(source+'.manifest.json')){failed=true;continue;}
  }
  byFile.delete(row.file);
  save();
 }
 if(failed)throw Error('Some original backups could not be archived.');
}
module.exports={keep,mode,rotate};
