// Immutable per-change files allow two machines to add events independently.
// Never import a pending delete, a write queue or an instruction to restore.
const hash=text=>require('crypto').createHash('sha256').update(text).digest('hex');
const digest=/^[a-f0-9]{64}$/;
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
    if(rank[r.status]>rank[prior.status]){
      prior.status=r.status;
      if(r.restoredAt)prior.restoredAt=r.restoredAt;
    }
    if(r.keptDeletedAt&&r.at===prior.at&&identity(r.link)===identity(prior.link)
      &&(!prior.keptDeletedAt||r.keptDeletedAt>prior.keptDeletedAt))prior.keptDeletedAt=r.keptDeletedAt;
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
class Journal {
  constructor(plugin){
    this.adapter=plugin.app.vault.adapter;
    this.dir=plugin.manifest.dir+'/recovery-v1';
    this.seen=new Set();this.known=new Map();this.editions=new Map();
  }
  index(rows){
    for(const [path,content,version] of rows){
      if(typeof path!=='string'||!digest.test(content)||!digest.test(version))continue;
      const k=JSON.stringify([path,content]);
      if(!this.editions.has(k))this.editions.set(k,new Set());
      this.editions.get(k).add(version);
    }
  }
  version(path,content){
    const ids=this.editions.get(JSON.stringify([path,content]));
    return ids?.size===1?[...ids][0]:null;
  }
  async read(data){
    const a=this.adapter;
    if(!await a.exists(this.dir))return;
    const history=data.annotationDeletionHistory;
    for(const p of (await a.list(this.dir)).files.sort()){
      const id=p.split('/').pop().match(/^([a-f0-9]{64})\.json$/)?.[1];
      if(!id||this.seen.has(p))continue;
      const raw=await a.read(p);
      if(hash(raw)!==id)throw Error('Incomplete recovery file. Wait for sync to finish and reload.');
      const batch=JSON.parse(raw);
      if(batch.schema!==1||!Array.isArray(batch.records)||!Array.isArray(batch.editions))throw Error('Unknown recovery format.');
      this.index(batch.editions);
      for(const r of batch.records)this.known.set(r.key,hash(JSON.stringify(r)));
      merge(history,batch.records);this.seen.add(p);
    }
  }
  async persist(data){
    const editions=[],records=[],known=[];
    for(const [pdf,s] of Object.entries(data.pdfStates)){
      if(!digest.test(s.contentHash)||!digest.test(s.version)||this.editions.has(JSON.stringify([pdf,s.contentHash])))continue;
      editions.push([pdf,s.contentHash,s.version]);
    }
    for(const r of data.annotationDeletionHistory){
      const raw=JSON.stringify(r),id=hash(raw);
      if(this.known.get(r.key)===id)continue;
      records.push(JSON.parse(raw));known.push([r.key,id]);
    }
    if(!records.length&&!editions.length)return;
    const raw=JSON.stringify({schema:1,records,editions}),p=this.dir+'/'+hash(raw)+'.json',a=this.adapter;
    if(!await a.exists(this.dir))await a.mkdir(this.dir);
    if(!await a.exists(p))await a.write(p,raw);
    if(await a.read(p)!==raw)throw Error('Recovery copy could not be verified. Try again after sync finishes.');
    this.seen.add(p);this.index(editions);
    for(const [key,id] of known)this.known.set(key,id);
  }
}
module.exports={Journal,merge,replacement,identity,rectangles};
