const {createHash}=require('crypto');
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const kinds=new Set(['definition','theorem','proposition','lemma','proof','corollary']);
const identity=m=>typeof m.id==='string'?m.id.trim()||null:null;
function key(m){
  const id=identity(m);
  if(m.type==='research-result')return id?'r:'+id:null;
  if(['research-annotation','imported-annotation'].includes(m.type)){
    const mark=m.annotation_external_id||m.pdf_annotation_nm||m.excerpt_image;
    if(mark&&m.source_sha256)return 'a:'+hash([m.source_sha256,mark]);
  }
  return id?'n:'+id:null;
}
function stamp(e){
  const m=e.m,{links,problem}=inspect(m);
  if(problem)return null;
  return hash([m.source_sha256,m.source_page,e.statement,e.proposedStatement,e.passage,e.originalComment,e.ownText,
    links.map(d=>[d.target,d.status,d.assumptions])]);
}
function baseline(m){return hash([key(m),m.type,m.selection,m.uses_results,m.proof_dependencies]);}
const invalid='Unrecognized proof links. Check note properties before editing.';
// Keep traversable links visible in a damaged branch, but never write a partial parse.
function inspect(m){
  const result=m.type==='research-result',raw=m.proof_dependencies??[],uses=result?m.uses_results??[]:[];
  let problem=null;
  const ids=new Set(),targets=new Set(),links=[];
  if(!Array.isArray(uses)||!Array.isArray(raw))problem=invalid;
  if(Array.isArray(uses))for(const value of uses){
    if(typeof value!=='string'||!value.trim()){problem=invalid;continue;}
    ids.add(value.trim());
  }
  if(Array.isArray(raw))for(const item of raw){
    const match=typeof item?.target==='string'&&item.target.trim().match(/^([ran]):(.+)$/);
    if(!match||!match[2].trim()){problem=invalid;continue;}
    const id=match[2].trim(),target=match[1]+':'+id;
    if(result&&match[1]==='r'&&!ids.has(id)){
      problem='A proof memo has no matching result link. Check uses_results and proof_dependencies before editing.';
      continue;
    }
    if(targets.has(target)){problem=invalid;continue;}
    targets.add(target);
    if(!['check','direct','adapt'].includes(item.status)||typeof item.assumptions!=='string'){
      problem=invalid;
      links.push({target,status:'check',assumptions:typeof item.assumptions==='string'?item.assumptions:''});
    }else links.push({...item,target});
  }
  for(const id of ids)if(!targets.has('r:'+id))links.push({target:'r:'+id,status:'check',assumptions:''});
  return {links,problem};
}
function edges(m){
  const {links,problem}=inspect(m);
  if(problem)throw Error(problem);
  return links;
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
  function trace(id,seen=new Set()){
    const stack=[id];
    let problem=null;
    while(stack.length){
      const next=stack.pop();
      if(seen.has(next))continue;
      seen.add(next);
      const e=get(next);
      if(!e){
        if(groups.has(next))problem='A dependency has a duplicate identity. Check its proof links first.';
        continue;
      }
      const branch=inspect(e.m);
      if(branch.problem)problem='Cannot verify dependencies of '+(e.title||next)+'. Check its proof links first.';
      for(let i=branch.links.length-1;i>=0;i--)stack.push(branch.links[i].target);
    }
    return {seen,problem};
  }
  const walk=(id,seen)=>trace(id,seen).seen;
  function incoming(id){return id?entries.filter(e=>inspect(e.m).links.some(d=>d.target===id)):[];}
  function validate(owner,list){
    const from=key(owner.m);
    if(from&&get(from)!==owner)throw Error('This note has a duplicate identity.');
    const old=new Map(edges(owner.m).map(d=>[d.target,d]));
    const checked=edges({proof_dependencies:list});
    if(checked.some((d,i)=>d.target!==list[i].target))throw Error(invalid);
    for(const d of list){
      const e=get(d.target),unchanged=old.has(d.target)&&hash(old.get(d.target))===hash(d);
      if(!eligible(e)){
        if(unchanged)continue;
        throw Error('A dependency is unavailable or ambiguous. Reopen the tracker.');
      }
      const branch=trace(d.target);
      if(from&&branch.seen.has(from))throw Error('Circular dependency. Remove the link that leads back to this proof.');
      if(branch.problem){
        if(unchanged)continue;
        throw Error(branch.problem);
      }
      if(d.status!=='check'&&d.stamp!==stamp(e))throw Error('A source changed. Recheck its assumptions before saving.');
    }
  }
  return {get,eligible,walk,trace,incoming,validate,groups};
}
function apply(m,list){
  if(list.length)m.proof_dependencies=list;else delete m.proof_dependencies;
  if(m.type==='research-result'){
    const ids=list.filter(d=>d.target.startsWith('r:')).map(d=>d.target.slice(2));
    if(ids.length)m.uses_results=ids;else delete m.uses_results;
  }
}
module.exports={identity,key,stamp,baseline,inspect,edges,graph,apply};
