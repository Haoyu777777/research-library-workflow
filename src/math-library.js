// Work with the existing Search and review index. No vault writes while browsing.
const labels={definition:'Definition',lemma:'Lemma',theorem:'Theorem',proposition:'Proposition',corollary:'Corollary',proof:'Proof idea',passage:'Passage'};
const normalize=s=>String(s??'').normalize('NFKD').toLowerCase().replace(/\p{M}/gu,'').replace(/[{}_]/g,'').replace(/\s+/g,' ').trim();
function topics(m){
  const names=[m?.math_topics,m?.tags].flatMap(v=>Array.isArray(v)?v:typeof v==='string'?v.split(','):[]);
  const distinct=new Map();
  for(const name of names){
    if(typeof name!=='string')continue;
    const title=name.trim().replace(/^#/,'').replace(/\s+/g,' ');
    if(title)distinct.set(title.toLowerCase(),title);
  }
  return [...distinct.values()];
}
function heading(title,passage,kind){
  // Recover only an explicit parenthetical attribution following the same
  // numbered title. Never guess a theorem name from the body of a proof.
  const name=String(title).trim();
  const bare=name.match(/^(definition|lemma|theorem|proposition|corollary)\s+([A-Z]|\d+(?:\.\d+)*)\.?$/i);
  if(!bare||bare[1].toLowerCase()!==kind)return name;
  const text=String(passage||'').replace(/\s+/g,' ').trim();
  const match=text.match(/^(definition|lemma|theorem|proposition|corollary)\s+([A-Z]|\d+(?:\.\d+)*)\.?\s*\(([^()]{3,60})\)/i);
  const prefix=labels[kind]+' '+bare[2];
  return match&&match[1].toLowerCase()===kind&&match[2]===bare[2]&&/^[\p{L}]/u.test(match[3])&&!/[\x00-\x1f´]|-\s/.test(match[3])
    ?prefix+' · '+match[3]:prefix;
}
function index(entries){
  const rows=[];
  for(const entry of entries){
    if(!['annotation','result','note'].includes(entry.type)||entry.dismissed||entry.m.selection==='dismissed')continue;
    const saved=entry.type!=='result'||entry.m.selection==='accepted';
    let kind=entry.kind,review=saved?'':'Suggested result';
    if(entry.type==='result'&&!Object.hasOwn(labels,kind))kind='passage';
    if(!Object.hasOwn(labels,kind)){
      if(entry.type!=='annotation'||entry.m.math_title_ignored===entry.title||(kind&&kind!=='comment'))continue;
      const prefix=entry.title.match(/^\s*(definition|lemma|theorem|proposition|corollary|proof)\b(.*)$/i);
      if(prefix&&!/^(?:$|[:.—–-]|\d|[A-Z](?:\b|\d)|of\s+\S)/.test(prefix[2].trim()))continue;
      if(!prefix)continue;
      kind=prefix[1].toLowerCase();
      review='Title match';
    }
    const names=topics(entry.m);
    const text=normalize([entry.title,entry.parent?.title,entry.authors,entry.m.source_pdf,labels[kind],
      ...names,entry.statement,entry.proposedStatement,entry.ownText,entry.originalComment,entry.passage,
      'p'+(entry.m.source_page||''),...Object.values(entry.fields||{})].filter(Boolean).join(' '));
    rows.push({entry,kind,review,topics:names,text,heading:heading(entry.title,entry.passage,kind)});
  }
  return rows.sort((a,b)=>String(a.entry.parent?.title||a.entry.m.source_pdf||'').localeCompare(String(b.entry.parent?.title||b.entry.m.source_pdf||''))||
    String(a.entry.m.source_pdf||'').localeCompare(String(b.entry.m.source_pdf||''))||
    String(a.entry.m.source_sha256||'').localeCompare(String(b.entry.m.source_sha256||''))||
    (Number(a.entry.m.source_page)||0)-(Number(b.entry.m.source_page)||0)||a.entry.title.localeCompare(b.entry.title));
}
function filter(rows,{query='',kind='*',topic='*',project='*',view='saved',work='*'}={}){
  const terms=normalize(query).split(' ').filter(Boolean);
  return rows.filter(r=>(project==='*'||r.entry.projectIDs?.includes(project))&&
    (view==='review'?!!r.review:!r.review)&&
    (view!=='pinned'||r.entry.pinned)&&(kind==='*'||kind===r.kind)&&
    (topic==='*'||(topic===':none'?!r.topics.length:r.topics.some(s=>s.toLowerCase()===topic.toLowerCase())))&&
    (work==='*'||(work==='any'?r.work?.tags.size:r.work?.tags.has(work)))&&
    terms.every(t=>r.text.includes(t)));
}
function counts(entries){
  const rows=index(entries);
  return {saved:filter(rows).length,review:filter(rows,{view:'review'}).length};
}
function forSource(rows,m){
 if(!m.source_pdf)return [];
 return rows.filter(({entry:e})=>e.m.source_pdf===m.source_pdf&&
   (!m.source_sha256||e.m.source_sha256===m.source_sha256));
}
module.exports={labels,topics,index,filter,heading,counts,forSource};
