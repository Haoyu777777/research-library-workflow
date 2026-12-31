// Bibliographic data remains separate from reading state, IDs and PDF identity.
const clean = v => String(v || '').replace(/\s+/g, ' ').trim();
const norm = v => clean(v).replace(/<[^>]+>/g,' ').replace(/\\(?:mathbb|mathrm|mathcal|mathsf|mathbf|operatorname|text)\s*/g,'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const names = list => (list || []).map(a => typeof a==='string'?a:a.literal || [a.given,a.family].filter(Boolean).join(' '));
function sameWork(local, candidate) {
 if (norm(local.title).length<16 || norm(local.title)!==norm(candidate.title)) return false;
 const a=names(local.author), b=names(candidate.author);
 if(!a.length||a.length!==b.length)return false;
 return a.every(name=>{
  const match=b.findIndex(other=>{
  if(norm(name)===norm(other))return true;
  const tokens=s=>clean(s).toLowerCase().normalize('NFKD').replace(/\p{M}/gu,'').match(/[\p{L}]{2,}/gu)||[];
  const x=tokens(name),y=tokens(other);
  return x.length>1&&x.length===y.length&&x.sort().join(' ')===y.sort().join(' ');
  });
  if(match<0)return false;
  b.splice(match,1);
  return true;
 });
}
function fromCSL(c, source) {
 const first=v=>Array.isArray(v)?v[0]:v;
 const valid=v=>{const d=v?.['date-parts']?.[0];return Array.isArray(d)&&/^\d{4}$/.test(String(d[0]||''))?d:undefined;};
 const print=valid(c['published-print']),online=valid(c['published-online']),issued=valid(c.issued)||valid(c.published),date=print||issued||online||[];
 const bibliographyDates={...(print?{print}:{}),...(online?{online}:{}),...(issued?{issued}:{}),selected:print?'journal-print':issued?'issued':online?'online':'unknown'};
 const rawTitle=clean(first(c.title)),title=/<\/?[a-z][^>]*>|&(?:amp|lt|gt|quot|apos|#\d+);/i.test(rawTitle)?clean(new DOMParser().parseFromString(rawTitle,'text/html').body.textContent):rawTitle;
 return {title,author:c.author||[],year:String(date[0]||''),journal:first(c['container-title']),volume:c.volume,issue:c.issue,pages:c.page,publisher:c.publisher,isbn:first(c.ISBN),issn:first(c.ISSN),doi:c.DOI,url:c.URL||(c.DOI?'https://doi.org/'+c.DOI:undefined),metadataSource:source,yearKind:'publication',bibliographyDates};
}
function fromRecord(m) {
 const extraPrimaryClass=Object.entries(m.bibtex_extras||{}).find(([key])=>key.toLowerCase()==='primaryclass')?.[1];
 const recordPrimaryClass=Object.hasOwn(m,'primary_class')?primaryClass(m.primary_class):primaryClass(extraPrimaryClass);
 return {title:m.title,author:m.author||[],year:String(m.issued?.['date-parts']?.[0]?.[0]||m.year||''),edition:m.pdf_version,yearKind:m.year_kind||'unknown',recordKind:m.record_kind||'reading',journal:m['container-title'],volume:m.volume,issue:m.issue,pages:m.page,publisher:m.publisher,isbn:m.ISBN,issn:m.ISSN,doi:m.DOI,url:m.URL,arxivId:m.arxiv_id,primaryClass:recordPrimaryClass,metadataSource:m.metadata_source,bibliographyEvidence:m.bibliography_evidence,bibtexType:m.bibtex_type,bibtexExtras:m.bibtex_extras,bibliographyDates:m.bibliography_dates};
}
function fields(meta) {
 const m={bibliography_version:1,bibliography_coverage:meta.title&&meta.author?.length&&meta.year&&(meta.doi||meta.arxivId||meta.url)?'source-linked':'partial'};
 for(const [a,b]of [['journal','container-title'],['volume','volume'],['issue','issue'],['pages','page'],['publisher','publisher'],['isbn','ISBN'],['issn','ISSN'],['doi','DOI'],['url','URL'],['arxivId','arxiv_id']])if(meta[a])m[b]=meta[a];
 if(meta.primaryClass)m.primary_class=meta.primaryClass;
 if(meta.bibliographyEvidence)m.bibliography_evidence=meta.bibliographyEvidence;if(meta.bibliographyDates)m.bibliography_dates=meta.bibliographyDates;if(meta.bibtexType)m.bibtex_type=meta.bibtexType;if(meta.bibtexExtras)m.bibtex_extras=meta.bibtexExtras;
 return m;
}
function httpsLink(value,base){
 if(typeof value!=='string'||!value.trim())return '';
 try{
  const link=new URL(value,base);
  return link.protocol==='https:'&&!link.username&&!link.password?link.href:'';
 }catch{return '';}
}
function pageInfo(html,url) {
 const doc=new DOMParser().parseFromString(html,'text/html'),meta=n=>clean(doc.querySelector('meta[name="'+n+'"],meta[property="'+n+'"]')?.getAttribute('content'));
 const objects=[];const visit=o=>{if(!o||typeof o!=='object')return;if(Array.isArray(o)){o.forEach(visit);return;}objects.push(o);if(o['@graph'])visit(o['@graph']);};
 for(const s of doc.querySelectorAll('script[type="application/ld+json"]'))try{visit(JSON.parse(s.textContent));}catch{}
 const heading=doc.querySelector('h1')?.textContent||meta('og:title'),sameURL=v=>{try{return new URL(typeof v==='object'?v?.['@id']:v,url).pathname===new URL(url).pathname;}catch{return false;}};
 const article=objects.find(o=>o.datePublished&&(sameURL(o.url)||sameURL(o.mainEntityOfPage)||norm(heading)&&norm(o.headline)===norm(heading)))||{};
 let date=meta('citation_publication_date')||meta('citation_date')||meta('article:published_time')||article.datePublished||'';
 if(!date){const main=doc.querySelector('main,article'),text=main?.textContent?.slice(0,1200)||'';date=text.match(/(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},?\s+(?:19|20)\d{2}/)?.[0]||'';if(!date&&main?.querySelectorAll('time[datetime]').length===1)date=main.querySelector('time[datetime]').getAttribute('datetime');}
 const year=String(date).match(/\b(?:19|20)\d{2}\b/)?.[0]||'';
 const links=[...doc.querySelectorAll('a[href]')].map(a=>httpsLink(a.getAttribute('href'),url)).filter(u=>/\.pdf(?:[?#]|$)/i.test(u));
 const pdf=httpsLink(meta('citation_pdf_url'),url);if(pdf)links.unshift(pdf);
 return {title:meta('citation_title')||article.headline||meta('og:title'),year,date:String(date),pdfLinks:[...new Set(links)]};
}
const owned=new Set(['title','author','year','journal','volume','number','pages','publisher','isbn','issn','doi','url','eprint','archiveprefix','primaryclass']);
function primaryClass(value){
 let text=clean(value);
 if(text[0]==='{'&&text.at(-1)==='}'||text[0]==='"'&&text.at(-1)==='"')text=text.slice(1,-1).trim();
 return /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)?$/i.test(text)?text:undefined;
}
function resolvePrimaryClass(values,...extras){
 const raw=values.concat(extras.flatMap(fields=>Object.entries(fields||{})
  .filter(([key])=>key.toLowerCase()==='primaryclass').map(([,value])=>value)));
 const classes=raw.filter(value=>value!=null&&value!=='').map(primaryClass);
 if(classes.some(value=>!value))throw Error('Check the existing arXiv primary class before continuing.');
 if(new Set(classes.map(value=>value.toLowerCase())).size>1)
  throw Error('Conflicting arXiv primary class values need review before continuing.');
 return classes[0];
}
function cached(bib) {
 const header=String(bib).match(/^\s*@(\w+)\s*\{[^,]+,/);if(!header)return {extras:{}};
 let i=header[0].length;const extras={},primaryClasses=[];
 while(i<bib.length){while(/[\s,]/.test(bib[i]||'')&&i<bib.length)i++;const field=bib.slice(i).match(/^([A-Za-z][A-Za-z0-9_-]*)\s*=\s*/);if(!field)break;i+=field[0].length;const start=i;let depth=0,quoted=false,escaped=false;
  while(i<bib.length){const c=bib[i];if(escaped){escaped=false;i++;continue;}if(c==='\\'){escaped=true;i++;continue;}if(c==='"'&&depth===0)quoted=!quoted;if(!quoted){if(c==='{')depth++;if(c==='}'){if(depth===0)break;depth--;}if(c===','&&depth===0)break;}i++;}
  const value=bib.slice(start,i).trim(),key=field[1].toLowerCase();
  if(key==='primaryclass'&&value)primaryClasses.push({raw:value,value:primaryClass(value)});
  else if(!owned.has(key)&&value)extras[field[1]]=value;
  if(bib[i]==='}')break;
 }
 const unique=[...new Set(primaryClasses.filter(item=>item.value).map(item=>item.value.toLowerCase()))];
 return {type:header[1].toLowerCase(),extras,primaryClass:primaryClasses.find(item=>item.value)?.value,
  primaryClassValues:primaryClasses,primaryClassConflict:unique.length>1,
  invalidPrimaryClass:primaryClasses.some(item=>!item.value)};
}
module.exports={owned,cached,clean,norm,names,sameWork,fromCSL,fromRecord,fields,pageInfo,httpsLink,primaryClass,resolvePrimaryClass};
