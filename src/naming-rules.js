const Desktop=require('./desktop');
// One human-readable naming policy; IDs and citation keys belong in metadata.
const bytes=value=>Buffer.byteLength(value,'utf8');
function normalCase(value,kind='title'){
 const text=String(value||''), math=[];
 if(/Ⓜ\d+Ⓜ/.test(text))return text;
 const bare=text.replace(/\$[^$]*\$|\\[A-Za-z]+(?:\{[^}]*\})?|\b(?:PSL|PGL|SL|GL|SU|SO|SP|Sp|EL)(?:\s*_\s*\{?\d+\}?|\d+)?\s*\([^()]*\)/g,notation=>{
  math.push(notation.replace(/(\w)\s+\(\s*([^()]*?)\s*\)$/, '$1($2)'));
  return 'Ⓜ'+(math.length-1)+'Ⓜ';
 });
 const wordPattern=/\p{L}[\p{L}\p{M}'’-]*/gu;
 const uppercase=word=>word!==word.toLowerCase()&&word===word.toUpperCase();
 const words=(bare.replace(/Ⓜ\d+Ⓜ/g,'').match(wordPattern)||[]).filter(word=>word.length>1&&word.toLowerCase()!==word.toUpperCase());
 // Extracted math can include a lowercase variable or a mixed-case proper name.
 const capitals=words.filter(uppercase).length;
 if(!capitals||(kind==='author'?capitals!==words.length:capitals/words.length<0.8))return text;
 const small=new Set(['a','an','and','as','at','by','for','from','in','of','on','or','the','to','with','de','del','der','van','von','la']);
 const acronyms=new Set(['SL','PSL','PGL','GL','SU','SO','SP','EL','CSP','DNA','RNA','PDF','AI','IEEE','ACM','SIAM','AMS','DOI','ISBN','ISSN','NP','BPP']);
 let index=0;
 const out=bare.replace(wordPattern,word=>{
  if(word==='Ⓜ')return word;
  const first=index++===0,lower=word.toLowerCase();
  if(!uppercase(word))return word;
  if(kind==='title'&&(acronyms.has(word)||word.length===1))return word;
  if(kind==='author'&&/^[A-Z]{1,5}$/.test(word)&&bare.trim()===word)return word;
  if(small.has(lower)&&!first)return lower;
  return lower.replace(/(^|[-’'])(\p{L})/gu,(_,sep,c)=>sep+c.toUpperCase());
 });
 const restored=out.replace(/Ⓜ(\d+)Ⓜ/g,(_,n)=>math[Number(n)]);
 return kind==='title'?restored.replace(/\(\s*([A-Z])\s*\)/g,'($1)'):restored;
}
function safe(value,limit=220){
 if(!Number.isSafeInteger(limit)||limit<1)throw Error('Invalid filename budget.');
 let text=String(value || '').normalize('NFKC').replace(/[\x7f\u200b\u202a-\u202e\u2066-\u2069]/g,'').replace(/\\(?:mathbb|mathrm|mathsf|mathcal|mathbf|operatorname|text)\s*/g,'').replace(/[$_{}]/g,'').replace(/\s*[:：]\s*/g,' - ').replace(/[\\/*?"<>|#\[\]]/g,' ').replace(/\s+/g,' ').replace(/^[. ]+|[. ]+$/g,'');
 text=Desktop.portable(text.trim());
 const chars=[];let size=0;
 for(const c of text){size+=bytes(c);if(size>limit)break;chars.push(c);}
 text=Desktop.portable(chars.join(''));
 // Truncation can create a reserved Windows stem. Allow for its added underscore.
 while(bytes(text)>limit)text=Array.from(text).slice(0,-1).join('');
 return text||'Untitled'.slice(0,limit);
}
function authors(value){const list=Array.isArray(value)?value:value?[value]:[];const names=list.map(a=>{if(typeof a==='string')return a.includes(',')?a.split(',').slice(1).join(',').trim()+' '+a.split(',')[0].trim():a;return a?.literal || [a?.given,a?.family].filter(Boolean).join(' ');}).map(n=>String(n).replace(/\s+/g,' ').trim()).filter(Boolean).map(n=>normalCase(n,'author'));if(!names.length)return 'Unattributed';let label=names.length<=3?names.join(' and '):names.slice(0,2).join(' and ')+' et al';if(bytes(label)>90&&names.length>1)label=names[0]+' et al';return safe(normalCase(label,'author'),90);}
function year(m){const y=m.year || m.issued?.['date-parts']?.[0]?.[0];return /^\d{4}$/.test(String(y || ''))?String(y):'Undated';}
function edition(m){let value=String(m.edition || m.pdf_version || 'Local copy').trim();const arxiv=value.match(/^arxiv(?:\s*:|\s|\/).*?v(\d+)$/i);if(arxiv)return 'arXiv v'+arxiv[1];if((m.recordKind || m.record_kind)==='draft'&&/^Draft snapshot\s*[—-]/i.test(value)){const tail=value.replace(/^Draft snapshot\s*[—-]\s*/i,''),key=s=>safe(s).toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');if(key(tail)===key(m.title)||key(tail)===key(String(m.originalRelativePath || m.original_relative_path || '').split('/').at(-1).replace(/\.pdf$/i,'')))value='Draft snapshot';}return safe(value,64);}
function paper(m){const prefix=authors(m.author)+' - '+year(m)+' - ',suffix=' - '+edition(m),budget=Math.max(30,220-bytes(prefix)-bytes(suffix));return prefix+safe(normalCase(m.title || 'Untitled paper','title'),budget)+suffix;}
const page=value=>Number.isInteger(Number(value))&&Number(value)>0?'p'+String(Number(value)).padStart(4,'0')+' - ':'';
function annotationTitle(m){let title=String(m.annotation_title || '').replace(/\s+/g,' ').trim();if(!title)return 'Highlighted passage';if(m.annotation_title_source==='user')return title;if(/^(Definition|Lemma|Theorem|Corollary|Proposition|Remark)\s+[\d.A-Za-z′'’-]+\.$/i.test(title))title=title.replace(/\.+$/,'');if(!m.annotation_comment&&(/^[\p{L}\p{N}_+-]{1,5}$/u.test(title)||title.length<24&&!/[\p{L}]{3}/u.test(title)))return 'Highlight — '+title;return title;}
function annotation(m){return page(m.source_page)+safe(annotationTitle(m),160);}
function result(m){let title=String(m.title || 'Untitled result').replace(/\s+/g,' ').trim(),kind=({definition:'Definition',lemma:'Lemma',theorem:'Theorem',corollary:'Corollary',proposition:'Proposition',proof:'Proof idea'})[m.kind];if(kind&&!new RegExp('^'+kind+'\\b','i').test(title))title=kind+' - '+title;return page(m.source_page)+safe(title,170);}
function withNumber(base,n,limit=220){const suffix=n>1?' ('+n+')':'',budget=Math.min(220,limit)-bytes(suffix),split=base.lastIndexOf(' - ');if(bytes(base)>budget&&/ - (?:\d{4}|Undated) - /.test(base)&&split>0){const edition=base.slice(split);if(budget-bytes(edition)>=8)return safe(base.slice(0,split),budget-bytes(edition))+edition+suffix;}return safe(base,budget)+suffix;}
function paperStem(vault,papers,references,base,n,annotations='Annotations'){
 // Leave room for a nested comment, including its disambiguating number.
 const limit=Math.min(Desktop.room(vault,papers,'.pdf'),Desktop.room(vault,references,'.md'),Desktop.room(vault,annotations,52));
 return withNumber(base,n,limit);
}
module.exports={paperStem,normalCase,safe,authors,year,edition,paper,page,annotationTitle,annotation,result,withNumber};
