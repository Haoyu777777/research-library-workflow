// Pure inspection of a single local snapshot. No writes or recovery calls.
const Recovery=require('./recovery-journal');
const Proof=require('./proof-graph');
function inspect({files,records,states={},data={},blocked=[],damagedRecovery,journal,backupFailed,unavailable=[]}){
  const paths=new Set(files), unknown=new Set(unavailable), groups=new Map(), issues=[], seen=new Set();
  function add(code,title,detail,targets=[],recovery=false){
    targets=[...new Set(targets.filter(Boolean))];
    const key=JSON.stringify([code,detail,targets]);
    if(!seen.has(key)){seen.add(key);issues.push({code,title,detail,targets,recovery});}
  }
  function group(type,key,value){
    if(!key)return;
    const id=JSON.stringify([type,key]);
    if(!groups.has(id))groups.set(id,{type,values:new Set()});
    groups.get(id).values.add(value);
  }
  const refs=records.filter(r=>r.kind==='paper'), notes=records.filter(r=>r.kind==='annotation');
  const results=records.filter(r=>r.kind==='result');
  const indexes=records.filter(r=>r.kind==='index');
  const validPdf=p=>typeof p==='string'&&/\.pdf$/i.test(p)&&paths.has(p);
  const pdfs=[...new Set(records.map(r=>r.pdf).filter(validPdf))];
  // Keep every match: duplicate identities and ambiguous editions are findings.
  function bucket(items,key){
    const map=new Map();
    for(const item of items){
      const id=key(item);
      if(!map.has(id))map.set(id,[]);
      map.get(id).push(item);
    }
    return map;
  }
  const byPdf=row=>row.pdf,byId=row=>Proof.identity(row.m);
  const papersByPdf=bucket(refs,byPdf),notesByPdf=bucket(notes,byPdf);
  const resultsById=bucket(results,byId),notesById=bucket(notes,byId);
  function bySource(index,{pdf,m}){
    const candidates=index.get(pdf)||[];
    return m.source_sha256?candidates.filter(row=>row.m.source_sha256===m.source_sha256):candidates;
  }
  const marker=m=>m.pdf_annotation_nm||m.annotation_external_id;
  const stateFor=r=>{
    if(!validPdf(r.pdf)||unknown.has(r.pdf))return;
    const state=states[r.pdf];
    if(!state?.version||!Array.isArray(state.annotations))return;
    if(r.m.source_sha256&&state.version!==r.m.source_sha256){
      add('version','PDF version changed','Check the original edition before syncing comments.',[r.pdf]);
      return;
    }
    return state;
  };
  for(const path of files){
    if(/conflicted copy|sync conflict|conflict(ed)? \d{4}[-/]/i.test(path.split('/').pop()))
      add('conflict','Possible sync conflict','Compare both copies before making changes.',[path]);
  }
  if(damagedRecovery)add('damaged-recovery','Incomplete annotation recovery files',
    'Some recovery files could not be verified. The originals were kept. Check sync and reopen the vault before relying on Undo.');
  if((journal&&!['complete','rolled back'].includes(journal.phase))||files.some(p=>p.startsWith('_Naming staging/')||/(?:^|\/)rl-move-[a-f0-9]{16}\.(pdf|md)$/i.test(p)))
    add('rename','Unfinished file move','Keep the naming journal and staging folder. Review the interrupted move before renaming papers.');
  if(backupFailed)add('backup','Last backup failed','Check free space and try again after saving changes.');
  for(const path of unknown)add('unavailable','PDF check incomplete','Make the file available offline, then check again.',[path]);
  for(const pdf of pdfs)if(!unknown.has(pdf))group('copies',states[pdf]?.currentHash,pdf);
  for(const r of refs){
    group('reference',r.pdf||r.m.source_sha256,r.path);
    group('edition',r.m.source_sha256,r.path);
  }
  const folders=new Map();
  for(const item of [...indexes,...notes]){
    const folder=item.path.slice(0,item.path.lastIndexOf('/'));
    if(!folders.has(folder))folders.set(folder,item.path);
    if(item.pdf&&item.m.source_sha256)group('folders',[item.pdf,item.m.source_sha256],folder);
  }
  for(const r of records){
    const {path,m,pdf,kind}=r;
    if(kind==='index')continue;
    if(m.proof_dependencies!=null){
      const {problem}=Proof.inspect(m);
      if(problem)add('proof-links','Proof links need review',problem,[path]);
    }
    if(kind==='result')group('result-id',Proof.identity(m),path);
    if(!validPdf(pdf)){
      add('pdf','Source PDF not found',pdf||'The note has no saved PDF path.',[path]);
    }else if(kind!=='paper'){
      const matches=bySource(papersByPdf,r);
      if(!matches.length)add('paper','Paper note not found','Check the paper and edition for this note.',[path,pdf]);
      else if(m.reference&&!matches.some(x=>x.path===m.reference)&&matches.length!==1)
        add('reference-link','Unclear paper link','Several paper notes match the saved source.',[path]);
    }
    if(m.excerpt_image&&!paths.has(m.excerpt_image))add('image','Source image not found',String(m.excerpt_image),[path]);
    const state=stateFor(r);
    if(kind!=='paper'&&state&&Number.isInteger(state.pageCount)&&
      (!Number.isInteger(Number(m.source_page))||Number(m.source_page)<1||Number(m.source_page)>state.pageCount))
      add('page','Page outside the PDF','Check the page number and source version.',[path,pdf]);
    if(kind==='annotation'){
      if(pdf&&m.source_sha256){
        if(marker(m)||m.annotation_id)group('note',[pdf,m.source_sha256,marker(m)||[m.source_page,m.annotation_id]],path);
      }
      if(!state)continue;
      const name=marker(m),matches=state.annotations.filter(a=>name?a.nm===name:a.id===String(m.annotation_id));
      const live=matches[0],rect=m.annotation_rect;
      if(!matches.length)add('mark','Linked PDF mark missing','Check the original passage or review recovery options.',[path,pdf],true);
      else if(matches.length!==1||live.page!==Number(m.source_page)||(!name&&(live.nm||
        !Array.isArray(rect)||rect.length!==4||!Array.isArray(live.rect)||live.rect.length!==4||
        !rect.every((n,i)=>Number.isFinite(n)&&Number.isFinite(live.rect[i])&&Math.abs(live.rect[i]-n)<.1))))
        add('identity','PDF mark needs review','The saved identity or position is ambiguous. Compare the note with its PDF.',[path,pdf]);
    }
    if(kind==='result'){
      if(m.source_annotation||m.source_annotation_marker){
        const candidates=bySource(notesByPdf,r).filter(n=>Number(n.m.source_page)===Number(m.source_page)&&
          (m.source_annotation_marker?marker(n.m)===m.source_annotation_marker:
            m.excerpt_image?n.m.excerpt_image===m.excerpt_image:n.path===m.source_annotation));
        if(candidates.length!==1)add('source','Result source needs review','Check the original annotation and PDF page.',[path,pdf]);
      }
      for(const [key,pool,label] of [['uses_results',resultsById,'result'],['related_questions',notesById,'question']]){
        const links=m[key];if(links==null)continue;
        if(!Array.isArray(links)||links.some(id=>typeof id!=='string'||!id.trim()||(pool.get(id.trim())||[]).filter(other=>other!==r).length!==1))
          add(key,'Broken '+label+' connection','Review connections on this result.',[path]);
      }
    }
  }
  for(const {type,values} of groups.values()){
    if(values.size<2)continue;
    const list=[...values].sort();
    if(type==='result-id')add('result-id','Duplicate result identity','Check the identifiers before editing proof links.',list);
    else if(type==='folders'){
      const targets=list.map(f=>folders.get(f));
      add('folders','Comments split across folders','Check these folders for the same paper version.',targets);
    }else if(type==='copies')add('copies','Identical PDFs','Compare copies and their linked notes before moving files.',list);
    else if(type==='note')add('note','Several notes for one mark','Compare the comments before editing the PDF.',list);
    else add('duplicate','Possible duplicate paper','These records share a PDF path or saved version identifier.',list);
  }
  // Unlinked highlights are normal. Require a prior note record for a missing comment.
  const missing=new Map(), absentPairs=new Map();
  for(const [path,link] of Object.entries(data.annotationLinks||{}))if(link)missing.set(path,link);
  const history=bucket(data.annotationDeletionHistory||[],item=>item.link?.note);
  for(const item of data.annotationDeletionHistory||[])if(item.status==='missing-note'&&item.link?.note)missing.set(item.link.note,item.link);
  for(const [path,link] of missing){
    if(paths.has(path)||data.pendingAnnotationDeletes?.[path])continue;
    const events=(history.get(path)||[]).filter(r=>Recovery.identity(r.link)===Recovery.identity(link));
    const latest=events.at(-1);
    if(latest?.status==='deleted'||latest?.status==='restored'||latest?.keptDeletedAt)continue;
    if(events.some(r=>r.status==='deleted'&&r.reason?.startsWith('confirmed-')&&r.at<=latest?.at)
      &&!events.some(r=>r.status==='restored'))continue;
    if(notesByPdf.get(link.pdf)?.some(r=>r.m.source_sha256===link.version&&
      (link.nm?marker(r.m)===link.nm:r.m.annotation_id===link.id&&Number(r.m.source_page)===link.page)))continue;
    const state=states[link.pdf];
    if(validPdf(link.pdf)&&!unknown.has(link.pdf)&&state?.version===link.version&&
        Array.isArray(state.annotations)&&!state.annotations.some(a=>link.nm?a.nm===link.nm:a.id===link.id)){
      if(events.some(r=>Recovery.replacement(r,state)))continue;
      if(!absentPairs.has(link.pdf))absentPairs.set(link.pdf,[]);
      absentPairs.get(link.pdf).push(path);
    }else add('missing-note','Linked comment not found',path,[link.pdf],true);
  }
  for(const [pdf,notes] of absentPairs){
    const n=notes.length;
    issues.push({code:'absent-pair',title:n===1?'Comment and PDF mark missing':n+' comments and PDF marks missing',
      detail:'Both are absent from this edition. Review saved copies before deciding whether to restore them.',
      targets:[pdf],notes,recovery:true});
  }
  for(const path of blocked)if(paths.has(path))add('sync','Comment sync paused','Open the note to review the pending PDF update.',[path]);
  for(const op of Object.values(data.highlightUpdateOperations||{}))if(op)
    add('highlight','Unfinished highlight update','Review the source before using Finish pending highlight updates.',[op.note,op.pdf]);
  for(const link of Object.values(data.pendingAnnotationDeletes||{}))if(link)
    add('delete','Pending annotation deletion','Check the original file and review recovery before retrying.',[link.note,link.pdf],true);
  return {issues,pdfs,papers:refs.length,comments:notes.length,results:results.length,
    unchecked:pdfs.filter(p=>unknown.has(p)||!states[p]?.version||!Array.isArray(states[p]?.annotations)).length};
}
module.exports={inspect};
