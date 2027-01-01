// Preserve populated research sections; start new result notes with only the essentials.
const optional=new Set(['Assumptions and conventions','My understanding','Modified statement and assumptions','My proof or argument','Open questions']);
const frontPattern=require('./front-matter');
function preserveEol(raw,text){return raw.includes('\r\n')?text.replace(/\r?\n/g,'\r\n'):text;}
function compact(raw){
 const front=raw.match(frontPattern)?.[0]||'',body=raw.slice(front.length);
 const lines=body.split(/\r?\n/),heads=sections(body).filter(h=>h.level===2);
 const kept=[lines.slice(0,heads[0]?.start).join('\n').trimEnd()];
 for(const [i,h] of heads.entries()){
  const text=lines.slice(h.start+1,heads[i+1]?.start).join('\n').replace(/^\n+|\n+$/g,'');
  if(text.trim()||!optional.has(h.title))kept.push('## '+h.title+(text?'\n\n'+text:''));
 }
 if(!heads.some(h=>h.title==='Notes'))kept.push('## Notes');
 return front+preserveEol(raw,kept.filter(Boolean).join('\n\n')+'\n');
}
// A fenced example can contain shorter fences or opening markers with info strings.
function sections(raw){
 const lines=raw.split(/\r?\n/),out=[];
 let fence=null,current=null;
 const front=raw.match(frontPattern)?.[0]||'';
 for(let i=front.split('\n').length-1;i<lines.length;i++){
  const mark=lines[i].match(/^ {0,3}(\x60{3,}|~{3,})(.*)$/);
  if(fence){
   if(mark&&mark[1][0]===fence[0]&&mark[1].length>=fence.length&&!mark[2].trim())fence=null;
   continue;
  }
  if(mark){fence=mark[1];continue;}
  const h=lines[i].match(/^(#{2,3}) (.+?)\s*$/);
  if(!h)continue;
  if(current)current.end=i;
  current={title:h[2],level:h[1].length,start:i,end:lines.length};out.push(current);
 }
 return out.map(s=>({...s,text:lines.slice(s.start+1,s.end).join('\n').trim()}));
}
function section(raw,title){
 const list=sections(raw),s=list.find(s=>s.title===title);
 if(!s)return '';
 const end=list.find(h=>h.start>s.start&&h.level<=s.level)?.start;
 return raw.split(/\r?\n/).slice(s.start+1,end).join('\n').trim();
}
function proposed(raw){return section(raw,'Proposed statement')||section(raw,'Modified statement and assumptions');}
// A heading under My work belongs to the draft even when named Proof or Statement.
// Keep each span disjoint so a statement's children are emitted only once.
const personal=/^(my work|my proof or argument|my thoughts|proof changes|changed assumptions|proposed statement|proposed conclusion|modified statement and assumptions|possible changes \/ proof ideas|notes|my understanding)$/i;
const assumptions=/^(assumptions|hypotheses|assumptions and conventions)$/i;
function researchSections(raw){
 const rows=sections(raw);
 let parent=null;
 for(const row of rows){
  if(row.level===2)parent=null;
  row.personal=!!parent?.personal||personal.test(row.title);
  row.inSource=!!parent&&/^(source|source passage)$/i.test(parent.title);
  row.assumptions=assumptions.test(row.title);
  row.parent=parent;
  if(row.level===2)parent=row;
 }
 return rows;
}
function published(raw,rows=researchSections(raw)){
 const lines=raw.split(/\r?\n/);
 for(const name of ['Published statement','Statement']){
  const head=rows.find(h=>!h.personal&&h.title===name);
  if(!head)continue;
  // Preserve internal blank lines so existing transcription hashes stay valid.
  const content=lines.slice(head.start+1,head.end);
  for(const h of rows)if(h.parent===head&&!h.personal)content.push(...lines.slice(h.start,h.end));
  const text=content.join('\n').trim();
  if(text)return text;
 }
 return '';
}
const draftHeadings=['Proposed statement','Changed assumptions','Proof changes'];
function sourceLinks({sourceLink,reference}){
 return [sourceLink&&'[['+sourceLink+'|Original passage]]',reference&&'[['+reference+'|Paper details]]'].filter(Boolean).join(' · ');
}
// A note rename changes only the saved path, never examples in the body.
function renamedAnnotation(raw,m,next){
 const header=raw.match(frontPattern)?.[0]||'',old=m.source_annotation;
 const keys=[...header.matchAll(/^(source_annotation:[ \t]*)(.*)$/gm)];
 const key=keys[0],value=key?.[2].trimEnd();
 if(keys.length!==1||![old,JSON.stringify(old),"'"+old.replaceAll("'","''")+"'"].includes(value))
  throw Error('Cannot safely update the source annotation path.');
 const start=key.index+key[1].length;
 return raw.slice(0,start)+JSON.stringify(next)+raw.slice(start+value.length);
}
// Change only the generated pair of links. Keep custom prose, fenced
// examples, the captured image, YAML spelling and every newline intact.
function restoredPassage(raw,m,next,resolves){
 const header=raw.match(frontPattern)?.[0],old=m.source_link;
 if(!header||!old||old===next)return raw;
 const rows=sections(raw).filter(h=>h.level===2&&h.title==='Source');
 if(rows.length!==1)return raw;
 const lines=raw.split('\n'),row=rows[0];
 let at=row.start+1;
 while(at<row.end&&!lines[at].trim())at++;
 if(at>=row.end||!old.startsWith(m.source_pdf+'#')||!next.startsWith(m.source_pdf+'#'))return raw;
 // Obsidian can shorten a generated wikilink when moving the paper.
 // Keep its spelling only if the vault still resolves it to the same file.
 const pair=lines[at].trimEnd().match(/^\[\[([^#|\]]+)(#[^|\]]+)\|Original passage\]\](?: · \[\[([^#|\]]+)\|Paper details\]\])?$/);
 const same=(name,path)=>name===path||!!(name&&path&&resolves?.(name,path));
 if(!pair||pair[2]!==old.slice(m.source_pdf.length)||!same(pair[1],m.source_pdf)||!same(pair[3],m.reference||undefined))return raw;
 const keys=[...header.matchAll(/^source_link:[ \t]*(.*)$/gm)];
 if(keys.length!==1)return raw;
 const key=keys[0],value=key[1].trimEnd();
 if(![old,JSON.stringify(old),"'"+old+"'"].includes(value)||!value.includes(old))return raw;
 const index=header.slice(0,key.index).split('\n').length-1;
 lines[index]=lines[index].replace(old,()=>next);
 lines[at]=lines[at].replace(pair[2],()=>next.slice(m.source_pdf.length));
 return lines.join('\n');
}
function createWorkspace({title,text='',image,sourceLink,reference,usage='direct'}){
 const body='# '+title+'\n\n```research-library\nresult\n```\n\n## Statement\n\n'+text.trim()+'\n\n## My work\n\n## Source\n\n'+sourceLinks({sourceLink,reference})+'\n'+(image?'\n![['+image+']]\n':'');
 return usage==='adaptation'?adapt(body):body;
}
function upgrade(raw,m={}){
 const headings=sections(raw).filter(h=>h.level===2);
 if(headings.some(h=>h.title==='My work'))return raw;
 const lines=raw.split('\n'),parts=new Map(),extras=[];
 if(!headings.length)throw Error('No result headings found. The note was left unchanged.');
 for(const [i,h] of headings.entries()){
  if(parts.has(h.title))throw Error('Duplicate result heading: '+h.title+'. The note was left unchanged.');
  parts.set(h.title,lines.slice(h.start+1,headings[i+1]?.start).join('\n').replace(/^\n+|\n+$/g,''));
 }
 function take(...names){
  const values=names.map(name=>{const text=parts.get(name);parts.delete(name);return text;});
  return values.filter(Boolean).join('\n\n');
 }
 const statement=take('Published statement','Statement');
 const notes=take('Notes'),assumptions=take('Assumptions and conventions');
 const proposal=take('Modified statement and assumptions'),proof=take('My proof or argument');
 const source=take('Source'),capture=take('Source passage');
 for(const [name,text] of parts)extras.push('## '+name+'\n\n'+text);
 const out=[lines.slice(0,headings[0].start).join('\n').trimEnd(),'## Statement',statement,'## My work',notes];
 if(m.result_usage==='adaptation'||proposal||proof){
  out.push('### Proposed statement',proposal,'### Changed assumptions','### Proof changes',proof);
 }
 out.push(...extras,'## Source',source||sourceLinks({sourceLink:m.source_link,reference:m.reference}),capture||(m.excerpt_image?'![['+m.excerpt_image+']]':''));
 if(assumptions)out.push('### Assumptions and conventions',assumptions);
 const next=out.filter(Boolean).join('\n\n')+'\n';
 if(published(raw)!==published(next))throw Error('Cannot safely convert this statement. The note was left unchanged.');
 return next;
}
function adapt(raw,m={}){
 if(raw.includes('\r\n'))return preserveEol(raw,adapt(raw.replace(/\r\n/g,'\n'),m));
 raw=upgrade(raw,m);
 const lines=raw.split('\n'),headings=sections(raw),work=headings.find(s=>s.level===2&&s.title==='My work'),end=headings.find(s=>s.start>work.start&&s.level===2)?.start??lines.length;
 const existing=new Set(headings.filter(s=>s.start>work.start&&s.start<end).map(s=>s.title)),missing=draftHeadings.filter(t=>!existing.has(t));
 if(!missing.length)return raw;
 lines.splice(end,0,...missing.flatMap(t=>['### '+t,'']));
 return lines.join('\n');
}
function normalizeResult(raw,m,usage=m.result_usage||'direct'){
 if(m.type!=='research-result'||!['direct','adaptation'].includes(usage))throw Error('Open a saved result first.');
 if(raw.includes('\r\n'))return preserveEol(raw,normalizeResult(raw.replace(/\r\n/g,'\n'),m,usage));
 const front=raw.match(frontPattern);
 if(!front)throw Error('Missing result metadata.');
 const body=raw.slice(front[0].length),next=usage==='adaptation'?adapt(body,m):upgrade(body,m);
 const header=front[0].replace(/^(?:result_usage|result_layout):.*(?:\r?\n|$)/gm,'');
 return header.replace(/\r?\n---[ \t]*(?:\r?\n|$)$/,'\nresult_layout: 2\nresult_usage: "'+usage+'"\n---\n')+next;
}
function usageSummary(m){return m.result_usage==='adaptation'?'Your adaptation · Draft':m.result_usage==='direct'?'Use directly':'';}
module.exports={researchSections,compact,create:createWorkspace,normalizeResult,sections,section,published,proposed,createWorkspace,adapt,usageSummary,renamedAnnotation,restoredPassage};
