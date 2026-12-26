const ResultLayout=require('./result-layout');
const {caption}=require('./math-search');
const G=require('./proof-graph');
function linkDetails(entry,graph){
 try{
  return G.edges(entry.m).map(d=>{
   const target=graph.get(d.target);
   const available=graph.eligible(target);
   const current=available?G.stamp(target):null;
   const status=!available?'Check dependency':!current?'Check source links':
    d.status==='check'||d.stamp!==current?(d.status==='adapt'?'Check assumptions · Needs adaptation':'Check assumptions'):
    d.status==='adapt'?'Needs adaptation':'Use directly';
   return {text:[available?caption(target.localOnly,target.title):'Source unavailable',status,d.assumptions].filter(Boolean).join(' · '),review:status!=='Use directly'};
  });
 }catch{return [{text:'Check links in Proof dependencies.',review:true}];}
}
function dependencies(entry,graph){
 return linkDetails(entry,graph).map(d=>d.text).join('\n\n');
}
function workIndex(rows,entries){
 const graph=G.graph(entries),incoming=new Map();
 for(const e of entries){
  let links;
  try{links=G.edges(e.m);}catch{continue;}
  for(const d of links){
   const target=graph.get(d.target);
   if(!target)continue;
   if(!incoming.has(target))incoming.set(target,[]);
   incoming.get(target).push(caption(e.localOnly,e.title));
  }
 }
 for(const row of rows){
  const e=row.entry,p=e.parts||{},labels=[],tags=new Set(),links=linkDetails(e,graph),used=incoming.get(e)||[];
  const add=(tag,text)=>{tags.add(tag);labels.push(text);};
  const notes=[p['my thoughts'],p.notes,p['my understanding'],p['my work'],p['my proof or argument']].filter(Boolean).join('\n\n');
  const written=notes.replace(/^#{2,6}\s+.*$/gm,'').trim();
  const draft=e.proposedStatement||e.m.result_usage==='adaptation';
  if(draft)add('draft','Adaptation draft');
  if(e.originalComment?.trim()||(!draft&&written))add('notes','Notes');
  if(e.hasQuestions)add(e.resolved?'resolved':'open',e.resolved?'Question resolved':'Open question');
  if(links.length){
   add('proof',links.length===1?'1 dependency':links.length+' dependencies');
   const count=links.filter(d=>d.review).length;
   if(count)add('check',count+' to check');
  }
  if(used.length)add('proof','Used by '+used.length);
  row.work={labels,tags,notes,links,used};
 }
 return rows;
}
function column(entry,raw,graph,draft=false,paired=false){
 const all=ResultLayout.sections(raw);
 // Switching back to direct use retains the adaptation headings in the note.
 const adaptation=paired||entry.m.result_usage==='adaptation'||entry.proposedStatement||
  all.some(h=>/^(proposed statement|modified statement and assumptions|changed assumptions|proposed conclusion|proof changes|my proof or argument)$/i.test(h.title));
 const shared=draft||!adaptation;
 let inWork=false;
 const sections=shared?all:all.filter(h=>{
  if(h.level===2)inWork=/^(my work|my thoughts|my understanding|notes|proposed statement|changed assumptions|proposed conclusion|proof changes|modified statement and assumptions|my proof or argument)$/i.test(h.title);
  return !inWork;
 });
 const take=(...names)=>sections.filter(h=>names.includes(h.title.toLowerCase())).map(h=>h.text).filter(Boolean).join('\n\n');
 const text=take('statement','published statement')||(shared?entry.statement:'');
 const notes=take('my thoughts','notes','my understanding','my work');
 return {
  'Statement':draft?take('proposed statement','modified statement and assumptions'):text,
  'Assumptions':draft?take('changed assumptions'):take('assumptions','hypotheses','assumptions and conventions'),
  'Conclusion':draft?take('proposed conclusion'):take('conclusion','conclusions'),
  'Proof':draft?take('proof changes','my proof or argument'):take('proof','proof ingredients','proof idea','proof ideas'),
  'Dependencies':shared?dependencies(entry,graph):'',
  'Questions':shared?[take('open questions','questions to check','remaining gaps'),entry.hasQuestions?(entry.resolved?'Resolved':'Open'):''].filter(Boolean).join('\n\n'):'',
  'Notes':shared?[entry.originalComment,notes||(!entry.statement&&entry.type==='note'?entry.ownText:'')].filter(Boolean).join('\n\n'):''
 };
}
module.exports={column,graph:G.graph,workIndex};
