// Immutable per-change files allow two machines to add events independently.
// Never import a pending delete, a write queue or an instruction to restore.
const hash=text=>require('crypto').createHash('sha256').update(text).digest('hex');
const {checkJournalPath,readJournal,writeJournal}=require('./protected-data');
const digest=/^[a-f0-9]{64}$/;
// A null baseline means the retained highlight had an independent popup.
const validBaseline=value=>value===null||typeof value==='string'&&digest.test(value);
const rank={prepared:0,'missing-note':1,'missing-highlight':1,deleted:2,restoring:3,restored:4};
function identity(link){
  return JSON.stringify([link.pdf,link.version,link.page,link.nm||[link.id,link.rect]]);
}
function merge(history,records){
  const byKey=new Map(history.map(r=>[r.key,r]));
  for(const r of records){
    if(!r?.key||!r.link?.note||!r.link.pdf||typeof r.at!=='string'||!Object.hasOwn(rank,r.status))continue;
    const prior=byKey.get(r.key);
    if(!prior){history.push(r);byKey.set(r.key,r);continue;}
    if(r.at===prior.at&&(r.pathRevision||0)>(prior.pathRevision||0)){
      prior.link=r.link;prior.body=r.body;prior.pathRevision=r.pathRevision;
    }
    if(rank[r.status]>rank[prior.status]){
      prior.status=r.status;
      if(r.restoredAt)prior.restoredAt=r.restoredAt;
    }
    if(r.keptDeletedAt&&r.at===prior.at&&(identity(r.link)===identity(prior.link)||r.link.version===prior.link.version&&r.link.nm&&r.link.nm===prior.link.nm)
      &&(!prior.keptDeletedAt||r.keptDeletedAt>prior.keptDeletedAt))prior.keptDeletedAt=r.keptDeletedAt;
    if(prior.commentBaseline===undefined&&validBaseline(r.commentBaseline)&&
       prior.at===r.at&&prior.reason===r.reason&&identity(prior.link)===identity(r.link))
      prior.commentBaseline=r.commentBaseline;
    prior.body??=r.body;prior.snapshot??=r.snapshot;
  }
  history.sort((a,b)=>a.at.localeCompare(b.at)||a.key.localeCompare(b.key));
}
function rectangles(snapshot){
  const get=v=>v?.kind==='ref'?snapshot.objects?.[v.id]:v;
  const q=get(get(snapshot?.root)?.entries?.find(([key])=>key==='QuadPoints')?.[1])?.values;
  if(!q?.length||q.length%8||!q.every(v=>Number.isFinite(get(v)?.value)))return [];
  const boxes=[];
  for(let i=0;i<q.length;i+=8){
    const a=q.slice(i,i+8).map(x=>get(x).value),xs=a.filter((_,i)=>!(i%2)),ys=a.filter((_,i)=>i%2);
    const box=[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)];
    if(box[2]<=box[0]||box[3]<=box[1])return [];
    boxes.push(box);
  }
  return boxes;
}
function replacement(record,state){
  const link=record.link;
  if(!state||state.version!==link.version||!record.reason?.startsWith('missing-'))return null;
  const original=rectangles(record.snapshot);
  if(!original.length)return null;
  const matches=state.annotations.filter(a=>{
    if(a.subtype!=='/Highlight'||a.page!==link.page||(link.nm?a.nm===link.nm:a.id===link.id))return false;
    const boxes=rectangles(a.snapshot);
    // Every line must be covered by one mark. Never infer equivalence from
    // a bounding box spanning unselected text between two lines.
    return original.every(([l,b,r,t])=>boxes.some(([L,B,R,T])=>
      Math.max(0,Math.min(r,R)-Math.max(l,L))*Math.max(0,Math.min(t,T)-Math.max(b,B))>=.95*(r-l)*(t-b)));
  });
  return matches.length===1?matches[0]:null;
}
// A scoped archive carries recovery evidence, never the live plugin settings.
const namespace=scope=>scope.root?'recovery-v1-'+hash(scope.root):'recovery-v1';
function select(obj,keys){
 return Object.fromEntries(keys.filter(k=>Object.hasOwn(obj,k)).map(k=>[k,obj[k]]));
}
function scopedRecord(scope,r){
 if(!scope.root)return r;
 const l=r?.link;
 if(!scope.under(l?.note,'annotations')||!/[.]md$/i.test(l.note)||!scope.paperPDF(l.pdf))return null;
 if(typeof r.key!=='string'||typeof r.at!=='string'||!Object.hasOwn(rank,r.status))return null;
 const record=select(r,['key','at','status','reason','body','snapshot','pathRevision','restoredAt','keptDeletedAt']);
 if(validBaseline(r.commentBaseline))record.commentBaseline=r.commentBaseline;
 record.link=select(l,['note','pdf','version','page','id','nm','rect','status']);
 return record;
}
function batchFor(scope,data,...journals){
 const records=(data.annotationDeletionHistory||[]).map(r=>scopedRecord(scope,r)).filter(Boolean);
 const editions=[];
 for(const [pdf,s] of Object.entries(data.pdfStates||{})){
  if(scope.paperPDF(pdf)&&digest.test(s?.contentHash)&&digest.test(s?.version))editions.push([pdf,s.contentHash,s.version]);
 }
 // A previous edition may be known only to the journal after a cache rebuild.
 const seen=new Set(editions.map(row=>JSON.stringify(row)));
 for(const journal of journals){
  if(!journal)continue;
  if(journal.scope.root!==scope.root)throw Error('Recovery history belongs to another library.');
  for(const [key,versions] of journal.editions){
   const [pdf,content]=JSON.parse(key);
   if(!scope.paperPDF(pdf))continue;
   for(const version of versions){
    const row=[pdf,content,version],id=JSON.stringify(row);
    if(!seen.has(id)){editions.push(row);seen.add(id);}
   }
  }
 }
 return {schema:1,libraryRoot:scope.root,records,editions};
}
function decode(raw,id){
 if(hash(raw)!==id)throw Error('Incomplete recovery file. Wait for sync to finish and reload.');
 const batch=JSON.parse(raw);
 if(batch.schema!==1||!Array.isArray(batch.records)||!Array.isArray(batch.editions)||
    batch.editions.some(e=>!Array.isArray(e))||batch.records.some(r=>!r?.link||typeof r.key!=='string'||!r.key||
      typeof r.at!=='string'||!Object.hasOwn(rank,r.status)||typeof r.link.note!=='string'||typeof r.link.pdf!=='string'))throw Error('Unknown recovery format.');
 return batch;
}
function verifyBackup(scope,raw,id){
 const batch=decode(raw,id);
 if(batch.libraryRoot!==scope.root||batch.records.some(r=>!scopedRecord(scope,r))||
    batch.editions.some(([pdf,content,version])=>!scope.paperPDF(pdf)||!digest.test(content)||!digest.test(version)))
  throw Error('The recovery history does not match this library folder.');
 return batch.records.length;
}
class Journal {
  constructor(plugin){
    this.adapter=plugin.app.vault.adapter;
    this.plugin=plugin;
    this.scope=require('./library-discovery')(plugin).scope;
    const dir=plugin.manifest.dir?.replace(/\/+$/,'')||require('./desktop').pluginDir(plugin);
    this.dir=dir+'/'+namespace(this.scope);
    this.seen=new Set();this.known=new Map();this.editions=new Map();this.papers=new Set();this.damaged=new Set();
  }
  check(data){
    const setup=data.distributionSetup;
    if(setup&&((setup.libraryRoot??'')!==this.scope.root||setup.mode&&setup.mode!==(this.scope.root?'folder':'dedicated')))
      throw Error('Saved recovery settings belong to another library.');
    if(require('./library-discovery')(this.plugin).scope!==this.scope)throw Error('Library folder changed. Reopen the vault.');
  }
  index(rows){
    for(const [path,content,version] of rows){
      if(typeof path!=='string'||this.scope.root&&!this.scope.paperPDF(path)||!digest.test(content)||!digest.test(version))continue;
      this.papers.add(path);
      const k=JSON.stringify([path,content]);
      if(!this.editions.has(k))this.editions.set(k,new Set());
      this.editions.get(k).add(version);
    }
  }
  hasPaper(path){return this.papers.has(path);}
  version(path,content){
    const ids=this.editions.get(JSON.stringify([path,content]));
    return ids?.size===1?[...ids][0]:null;
  }
  async read(data,{skipDamaged=false}={}){
    const pending=[],a=this.adapter;
    this.check(data);
    await checkJournalPath(a,this.dir,true);
    if(!await a.exists(this.dir)){this.damaged.clear();return [];}
    const damaged=[];
    const history=data.annotationDeletionHistory;
    const keys=new Map(history.map(r=>[r.key,r]));
    for(const p of (await a.list(this.dir)).files.sort()){
      const id=p.split('/').pop().match(/^([a-f0-9]{64})\.json$/)?.[1];
      if(!id||p!==this.dir+'/'+id+'.json'||this.seen.has(p))continue;
      const raw=await readJournal(a,p);
      let batch;
      try{
       batch=decode(raw,id);
      }catch(error){if(!skipDamaged)throw error;damaged.push(p);continue;}
      this.check(data);
      if((batch.libraryRoot??'')!==this.scope.root)throw Error('Recovery file belongs to another library.');
      const records=batch.records.map(r=>scopedRecord(this.scope,r)).filter(Boolean);
      if(this.scope.root){

        for(const r of records){
          const prior=keys.get(r.key);
          if(prior&&!scopedRecord(this.scope,prior))throw Error('Recovery identity belongs to another library.');
        }
      }
      pending.push({batch,records,p});
    }
    this.check(data);
    const imported=new Map();
    for(const {batch,records,p} of pending){
      this.index(batch.editions);
      for(const r of records){
        if(!imported.has(r.key))imported.set(r.key,new Set());
        imported.get(r.key).add(hash(JSON.stringify(r)));
      }
      merge(history,records);this.seen.add(p);
    }
    // A merge can combine a rename and a later status. Only skip writing
    // the result if that exact record already exists on disk.
    if(imported.size)for(const item of history){
      const versions=imported.get(item.key);
      if(!versions)continue;
      const id=hash(JSON.stringify(scopedRecord(this.scope,item)));
      if(versions.has(id))this.known.set(item.key,id);
    }
    this.damaged=new Set(damaged);
    return damaged;
  }
  async persist(data){
    this.check(data);
    const editions=[],records=[],known=[];
    for(const [pdf,s] of Object.entries(data.pdfStates)){
      if(this.scope.root&&!this.scope.paperPDF(pdf)||!digest.test(s.contentHash)||!digest.test(s.version)||this.editions.get(JSON.stringify([pdf,s.contentHash]))?.has(s.version))continue;
      editions.push([pdf,s.contentHash,s.version]);
    }
    for(const item of data.annotationDeletionHistory){
      const r=scopedRecord(this.scope,item);if(!r)continue;
      const raw=JSON.stringify(r),id=hash(raw);
      if(this.known.get(r.key)===id)continue;
      records.push(JSON.parse(raw));known.push([r.key,id]);
    }
    if(!records.length&&!editions.length)return;
    const batch={schema:1,...(this.scope.root?{libraryRoot:this.scope.root}:{}),records,editions},a=this.adapter;
    let raw=JSON.stringify(batch),p=this.dir+'/'+hash(raw)+'.json';
    // A truncated copy may occupy the intended hash path. Keep it intact
    // and save independently verified local evidence as a separate event.
    if(this.damaged.has(p)){
      raw=JSON.stringify({...batch,replacesDigest:hash(raw)});
      p=this.dir+'/'+hash(raw)+'.json';
    }
    await checkJournalPath(a,this.dir,true);
    if(!await a.exists(this.dir))await a.mkdir(this.dir);
    if(!await a.exists(p))await writeJournal(a,p,raw,null);
    if(await readJournal(a,p)!==raw)throw Error('Recovery copy could not be verified. Try again after sync finishes.');
    this.seen.add(p);this.index(editions);
    for(const [key,id] of known)this.known.set(key,id);
  }
}
module.exports={namespace,batchFor,verifyBackup,Journal,merge,replacement,identity,rectangles};
