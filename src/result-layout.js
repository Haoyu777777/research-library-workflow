// Preserve populated research sections; start new result notes with only the essentials.
const optional=new Set(['Assumptions and conventions','My understanding','Modified statement and assumptions','My proof or argument','Open questions']);
const frontPattern=/^\uFEFF?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/;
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
function published(raw){return section(raw,'Published statement')||section(raw,'Statement');}
const draftHeadings=['Proposed statement','Changed assumptions','Proof changes'];
function sourceLinks({sourceLink,reference}){
 return [sourceLink&&'[['+sourceLink+'|Original passage]]',reference&&'[['+reference+'|Paper details]]'].filter(Boolean).join(' · ');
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
 return header.replace(/\r?\n---(?:\r?\n|$)$/,'\nresult_layout: 2\nresult_usage: "'+usage+'"\n---\n')+next;
}
function usageSummary(m){return m.result_usage==='adaptation'?'Your adaptation · Draft':m.result_usage==='direct'?'Use directly':'';}
module.exports={compact,create:createWorkspace,normalizeResult,sections,section,published,proposed,createWorkspace,adapt,usageSummary};
