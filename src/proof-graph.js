const {createHash}=require('crypto');
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const kinds=new Set(['definition','theorem','proposition','lemma','proof','corollary']);
function key(m){
  if(m.type==='research-result')return m.id?'r:'+m.id:null;
  if(['research-annotation','imported-annotation'].includes(m.type)){
    const mark=m.annotation_external_id||m.pdf_annotation_nm||m.excerpt_image;
    if(mark&&m.source_sha256)return 'a:'+hash([m.source_sha256,mark]);
  }
  return m.id?'n:'+m.id:null;
}
function stamp(e){
  const m=e.m;
  return hash([m.source_sha256,m.source_page,e.statement,e.proposedStatement,e.passage,e.originalComment,e.ownText,
    edges(m).map(d=>[d.target,d.status,d.assumptions])]);
}
function baseline(m){return hash([key(m),m.type,m.selection,m.uses_results,m.proof_dependencies]);}
function edges(m){
  const raw=m.proof_dependencies??[],uses=m.type==='research-result'?m.uses_results??[]:[];
  if(!Array.isArray(uses)||uses.some(x=>typeof x!=='string'||!x.trim())||!Array.isArray(raw)||
    raw.some(x=>!x||typeof x.target!=='string'||!/^([ran]):.+/.test(x.target)||
      !['check','direct','adapt'].includes(x.status)||typeof x.assumptions!=='string')||
    new Set(raw.map(x=>x.target)).size!==raw.length)throw Error('Unrecognized proof links. Check note properties before editing.');
  const out=raw.filter(x=>m.type!=='research-result'||!x.target.startsWith('r:')||uses.includes(x.target.slice(2))).map(x=>({...x}));
  for(const id of new Set(uses))if(!out.some(x=>x.target==='r:'+id))out.push({target:'r:'+id,status:'check',assumptions:''});
  return out;
}
function graph(entries){
  const groups=new Map();
  for(const e of entries){
    const id=key(e.m);if(!id)continue;
    if(!groups.has(id))groups.set(id,[]);
    groups.get(id).push(e);
  }
  const get=id=>groups.get(id)?.length===1?groups.get(id)[0]:null;
  const eligible=e=>e&&(e.type==='result'?e.m.selection==='accepted':kinds.has(e.kind));
  function walk(id,seen=new Set()){
    if(seen.has(id))return seen;
    seen.add(id);
    const e=get(id);
    if(e)for(const d of edges(e.m))walk(d.target,seen);
    return seen;
  }
  function incoming(id){return id?entries.filter(e=>{
    try{return edges(e.m).some(d=>d.target===id);}catch{return false;}
  }):[];}
  function validate(owner,list){
    const from=key(owner.m);
    if(from&&get(from)!==owner)throw Error('This note has a duplicate identity.');
    const old=edges(owner.m);
    for(const d of list){
      const e=get(d.target);
      if(!eligible(e)){
        if(old.some(x=>x.target===d.target&&hash(x)===hash(d)))continue;
        throw Error('A dependency is unavailable or ambiguous. Reopen the tracker.');
      }
      if(from&&walk(d.target).has(from))throw Error('Circular dependency. Remove the link that leads back to this proof.');
      if(d.status!=='check'&&d.stamp!==stamp(e))throw Error('A source changed. Recheck its assumptions before saving.');
    }
  }
  return {get,eligible,walk,incoming,validate,groups};
}
function apply(m,list){
  if(list.length)m.proof_dependencies=list;else delete m.proof_dependencies;
  if(m.type==='research-result'){
    const ids=list.filter(d=>d.target.startsWith('r:')).map(d=>d.target.slice(2));
    if(ids.length)m.uses_results=ids;else delete m.uses_results;
  }
}
module.exports={key,stamp,baseline,edges,graph,apply};
