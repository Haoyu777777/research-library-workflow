const yamlHeader=require('./front-matter');
// Plain Markdown layout shared by existing paper notes and future imports.
const cleanName=s=>String(s||'').trim().toLowerCase();
// Imported metadata is prose, except for a restricted subset of inline TeX.
// Do not pass arbitrary MathJax commands, HTML or link syntax through this path.
const mathCommands=new Set(`
 alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa lambda mu nu xi pi varpi rho varrho sigma varsigma tau upsilon phi varphi chi psi omega
 Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega
 mathbb mathcal mathfrak mathbf mathrm mathsf mathit boldsymbol operatorname text
 left right langle rangle lvert rvert vert lVert rVert Vert lceil rceil lfloor rfloor mid
 in notin subset subseteq supset supseteq cup cap setminus emptyset varnothing
 times cdot pm mp div circ otimes oplus le leq ge geq neq ne approx sim simeq equiv cong
 to mapsto rightarrow leftarrow Rightarrow Leftrightarrow iff forall exists
 infty partial nabla sum prod int lim log exp sin cos tan det dim ker hom ell min max
 sqrt frac dfrac tfrac binom overline underline bar vec hat widehat tilde widetilde
 dots ldots cdots quad qquad
`.trim().split(/\s+/));
function safeMath(value){
 if(!value||value.trim()!==value)return false;
 if(/<[^<>]*>|:\/\/|www\.|!\[|\[\[|\]\]|\]\s*[(\[]|==|%%/iu.test(value))return false;
 let depth=0;
 for(const [token] of value.matchAll(/\\(?:[A-Za-z]+|.)|./gu)){
  if(token.startsWith('\\')){
   const command=token.slice(1);
   if(!mathCommands.has(command)&&!(command.length===1&&'{}_,;:!| %#$&'.includes(command)))return false;
  }else if(token==='{')depth++;
  else if(token==='}'){if(--depth<0)return false;}
  else if(!/^[\p{L}\p{M}\p{N}\p{Sm} .,:;()[\]_^'’!*\/-]$/u.test(token))return false;
 }
 return depth===0;
}
function literalText(value){
 return value.replace(/&/gu,'&amp;').replace(/</gu,'&lt;').replace(/>/gu,'&gt;')
  .replace(/[\\`*_{}\[\]()#.!|~+\-?:$^]/gu,char=>'\\'+char)
  // Obsidian interprets paired equals and percent signs before rendering prose.
  .replace(/={2,}|%{2,}/gu,run=>(run[0]==='='?'&#61;':'&#37;').repeat(run.length));
}
function metadataText(value){
 const source=String(value??'').replace(/[\r\n\u000B\f\u0085\u2028\u2029]+/gu,' ');
 const segments=[];
 let offset=0,open=-1;
 // Skip escaped dollars. A display delimiter or an unmatched currency sign
 // should not prevent a later, independent inline formula from being read.
 for(const {0:token,index} of source.matchAll(/\\.|\$+/gu)){
  if(token.startsWith('\\'))continue;
  if(token!=='$'){open=-1;continue;}
  if(open!==-1&&safeMath(source.slice(open+1,index))){
   segments.push(literalText(source.slice(offset,open)),source.slice(open,index+1));
   offset=index+1;open=-1;
  }else open=index;
 }
 segments.push(literalText(source.slice(offset)));
 return segments.join('');
}
function bibtexBlocks(text){
 const lines=String(text).split('\n'),blocks=[];let offset=0;
 for(let i=0;i<lines.length;i++){
  const start=lines[i].match(/^(\s*>\s*)?(`{3,})bibtex\b[^\n]*$/i);
  if(!start){offset+=lines[i].length+1;continue;}
  const quote=start[1]||'',ticks=start[2],begin=offset,values=[];let end=offset+lines[i].length+1,closed=false,j=i+1;
  for(;j<lines.length;j++){let value=lines[j];if(quote){if(!/^\s*>/.test(value))break;value=value.replace(/^\s*> ?/,'');}if(new RegExp('^'+ticks+'`*\\s*$').test(value)){end+=lines[j].length;closed=true;break;}values.push(value);end+=lines[j].length+1;}
  if(!closed)throw Error('An unfinished BibTeX block needs review before changing the paper layout.');
  blocks.push({start:begin,end,bib:values.join('\n').trim(),quote,ticks});
  for(;i<=j;i++)offset+=lines[i].length+1;i--;
 }
 return blocks;
}
const bibtex=text=>bibtexBlocks(text)[0]?.bib;
function replaceBibtex(text,bib,eol=text.includes('\r\n')?'\r\n':'\n'){
 const block=bibtexBlocks(text)[0];if(!block)return null;
 const replacement=[block.ticks+'bibtex',...String(bib).split('\n'),block.ticks].map(l=>block.quote+l).join(eol)+(text[block.end-1]==='\r'?'\r':'');
 return text.slice(0,block.start)+replacement+text.slice(block.end);
}
function upsertBibtex(text,bib,eol=text.includes('\r\n')?'\r\n':'\n'){
 const updated=replaceBibtex(text,bib,eol);if(updated!==null)return updated;
 const blocks=referenceBlocks(text);
 if(blocks.length>1)throw Error('Multiple reference sections need review.');
 const block='```bibtex\n'+bib+'\n```';
 if(blocks.length){
  const r=blocks[0],content=reference(r.content+'\n\n'+block).replace(/\r?\n/g,eol);
  return text.slice(0,r.start)+content+eol+text.slice(r.end);
 }
 const last=sections(text).at(-1);
 const gap=text.endsWith(eol+eol)?'':text.endsWith(eol)?eol:eol+eol;
 const heading=cleanName(last?.name)==='reference details'?'':'## Reference details'+eol+eol;
 return text+gap+heading+reference(block).replace(/\r?\n/g,eol)+eol;
}
function referenceBlocks(text){
 const lines=String(text).split('\n'),out=[];let offset=0,heading='',fence=null;
 for(let i=0;i<lines.length;i++){
  const mark=lines[i].match(/^\s*(`{3,}|~{3,})/);if(mark){if(!fence)fence=mark[1];else if(mark[1][0]===fence[0]&&mark[1].length>=fence.length)fence=null;offset+=lines[i].length+1;continue;}if(fence){offset+=lines[i].length+1;continue;}const h=lines[i].match(/^##\s+(.+?)\s*$/);if(h)heading=cleanName(h[1]);
  const title=lines[i].match(/^>\s*\[!info\][+-]?\s+(Reference details|Citation)\s*$/i)?.[1];if(!title||cleanName(title)==='citation'&&heading!=='reference details'){offset+=lines[i].length+1;continue;}
  const start=offset,values=[];offset+=lines[i].length+1;let j=i+1;
  for(;j<lines.length&&/^>/.test(lines[j]);j++){values.push(lines[j].replace(/^> ?/,''));offset+=lines[j].length+1;}
  out.push({start,end:Math.min(text.length,offset),content:values.join('\n').trim()});i=j-1;
 }
 return out;
}
function withoutReference(text){for(const block of referenceBlocks(text).reverse())text=text.slice(0,block.start)+text.slice(block.end);return text;}
function sections(body){
 const result=[];let current={name:'',text:[]},fence=null;
 for(const line of body.split('\n')){
  const mark=line.match(/^\s*(`{3,}|~{3,})/);if(mark){if(!fence)fence=mark[1];else if(mark[1][0]===fence[0]&&mark[1].length>=fence.length)fence=null;}
  const h=!fence&&line.match(/^##\s+(.+?)\s*$/);
  if(h){result.push({...current,body:current.text.join('\n').trim()});current={name:h[1],text:[]};}else current.text.push(line);
 }
 result.push({...current,body:current.text.join('\n').trim()});return result;
}
const managed='```research-library\npaper-annotations\n```';
const reference=content=>'> [!info]- Citation\n'+String(content).trim().split('\n').map(line=>'> '+line).join('\n');
function compact(raw){
 const match=raw.match(yamlHeader),front=match?.[0]||'',body=raw.slice(front.length).replace(/\r\n/g,'\n'),refs=referenceBlocks(body);
 if(refs.length>1)throw Error('Multiple reference sections need review before changing this note.');
 const blocks=bibtexBlocks(body);if(blocks.length!==1)throw Error('A reading-paper note must have exactly one BibTeX entry block before migration.');
 const chunks=sections(withoutReference(body)),prefix=chunks.shift().body,notes=[],extra=[],annotations=[],citations=refs.map(r=>r.content);
 const normal=new Set(['why i saved this paper','my paper notes','your paper notes','notes']);
 const optional=new Set(['key definitions and results','assumptions to revisit','proof ideas and possible adaptations','open questions']);
 for(const part of chunks){const name=cleanName(part.name);if(normal.has(name)){if(part.body)notes.push(part.body);}else if(['your annotations','annotations'].includes(name)){if(part.body)annotations.push(part.body);}else if(['bibliography','citation','reference details'].includes(name)){if(part.body)citations.push(part.body);}else if(part.body||!optional.has(name))extra.push('## '+part.name+(part.body?'\n\n'+part.body:''));}
 const annotation=annotations.join('\n\n')||managed;
 if(!annotation.includes(managed))throw Error('The PDF annotation display block is missing; review this note first.');
 const citation=citations.join('\n\n');if(!bibtex(citation))throw Error('The BibTeX block is outside a recognized citation section.');
 const next=front+(front.endsWith('\n')?'\n':'')+[prefix,'## Notes'+(notes.length?'\n\n'+notes.join('\n\n'):''),...extra,'## Annotations\n\n'+annotation,'## Reference details\n\n'+reference(citation)].filter(Boolean).join('\n\n')+'\n';
 const retained=withoutReference(next)+'\n'+referenceBlocks(next).map(r=>r.content).join('\n');for(const part of chunks)if(part.body&&!retained.includes(part.body))throw Error('Existing section content was not preserved: '+part.name);for(const r of refs)if(r.content&&!retained.includes(r.content))throw Error('Existing reference text was not preserved.');
 if(bibtex(next)!==blocks[0].bib)throw Error('The citation entry changed during layout migration.');
 return next;
}
function renderTemplate(template,values){
 return template.replace(/\{\{(\w+)\}\}/g,(match,key,offset)=>{
  if(!Object.hasOwn(values,key))throw Error('Unknown paper-template field: '+key);
  if(key==='title'||key==='authors'||key==='edition')return metadataText(values[key]);
  const prefix=template.slice(template.lastIndexOf('\n',offset)+1,offset).match(/^\s*> ?/)?.[0]||'';
  return prefix?String(values[key]).replace(/\n/g,'\n'+prefix):values[key];
 });
}
function lineBreakLength(text,index){return text.startsWith('\r\n',index)?2:/[\r\n\u000B\f\u0085\u2028\u2029]/u.test(text[index]||'')?1:0;}
function legacyTitleLength(body,start,title){
 const old=String(title??'').trim();let i=start,j=0;
 while(j<old.length){
  const oldBreak=lineBreakLength(old,j),bodyBreak=lineBreakLength(body,i);
  if(oldBreak||bodyBreak){if(!oldBreak||!bodyBreak)return;i+=bodyBreak;j+=oldBreak;continue;}
  if(body[i]!==old[j])return;
  i++;j++;
 }
 if(i<body.length&&!lineBreakLength(body,i))return;
 return i-start;
}
function updateGeneratedTitle(body,oldTitle,newTitle){
 body=String(body);
 const match=body.match(/^((?:\r?\n)*)# /);
 if(!match||typeof oldTitle!=='string'||!oldTitle.trim())return body;
 const start=match[0].length,line=body.slice(start).match(/^[^\r\n]+/)?.[0]||'';
 // Match the single-line heading used now or an exact legacy title. Never
 // replace a partial heading, and preserve spacing on an unchanged safe heading.
 const rendered=line.trim()===metadataText(oldTitle).trim();
 if(rendered&&oldTitle===newTitle)return body;
 const titleLength=rendered||line.trim()===oldTitle?line.length:legacyTitleLength(body,start,oldTitle);
 if(titleLength===undefined)return body;
 return body.slice(0,start)+metadataText(newTitle)+body.slice(start+titleLength);
}
const template='# {{title}}\n\n```research-library\npaper\n```\n\n## Notes\n\n## Annotations\n\n'+managed+'\n\n## Reference details\n\n'+reference('```bibtex\n{{bibtex}}\n```')+'\n';
module.exports={upsertBibtex,bibtexBlocks,bibtex,replaceBibtex,referenceBlocks,withoutReference,sections,compact,renderTemplate,updateGeneratedTitle,template};
