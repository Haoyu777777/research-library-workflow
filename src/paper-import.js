const yamlHeader=require('./front-matter');
const {nameToggle}=require('./accessibility');
const libraryWrites=require('./library-writes');
const discover=require('./library-discovery');
const Desktop=require('./desktop');
const {Modal,Setting,ButtonComponent,Notice,loadPdfJs,parseYaml}=require('obsidian');
const NamingRules=require('./naming-rules');
const {titlePage}=require('./pdf-metadata');
// A PDF Author field may describe one organization. Only suggest separate
// names when a second local source agrees with the proposed boundaries.
function bylineSuggestion(value,visible,creators){
 const parts=clean(value).split(/\s+(?:and|&)\s+/i);
 if(parts.length<2||parts.some(name=>!/^\p{Lu}[\p{L}\p{M}.'’-]*(?: \p{Lu}[\p{L}\p{M}.'’-]*)+$/u.test(name)))return;
 if(/\b(?:center|centre|college|company|consortium|department|development|foundation|group|institute|institut|lab|laboratory|office|press|project|research|society|team|university|association|committee|council|inc|ltd|llc)\b/i.test(value))return;
 const agrees=list=>Array.isArray(list)&&list.length===parts.length&&parts.every((name,i)=>name.normalize()===clean(list[i]).normalize());
 if(agrees(creators))return {names:parts,source:'XMP creator list'};
 if(agrees(visible?.map(a=>a.literal)))return {names:parts,source:'PDF title page'};
}
const Review=require('./import-review');
const Bibliography=require('./bibliography');
const PaperLayout=require('./paper-layout');
const sha=async bytes=>Buffer.from(await crypto.subtle.digest('SHA-256',bytes)).toString('hex');
const clean=value=>String(value || '').replace(/\s+/g,' ').trim();
const safe=(value,limit=170)=>{let s=clean(value).replace(/[\\/:*?"<>|#\[\]]/g,' ').replace(/\s+/g,' ').trim();while(Buffer.byteLength(s,'utf8')>limit)s=Array.from(s).slice(0,-1).join('');return s || 'Paper';};
const fm=fields=>'---\n'+Object.entries(fields).filter(([,v])=>v!==undefined).map(([k,v])=>k+': '+JSON.stringify(v)).join('\n')+'\n---\n\n';
const defaultTemplate=PaperLayout.template;
function storageName(meta){return NamingRules.paper(meta);}
function identifier(value){
 const text=clean(value).replace(/^arxiv:\s*/i,'');
 const arxiv=text.match(/^(?:https?:\/\/(?:export\.)?arxiv\.org\/(?:abs|pdf)\/)?((?:\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Z]{2})?\/\d{7})(?:v\d+)?)(?:\.pdf)?(?:[?#].*)?$/i);
 if(arxiv)return {type:'arxiv',id:arxiv[1].replace(/V(?=\d+$)/,'v')};
 const doi=text.replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i,'');
 if(/^10\.\d{4,9}\/\S+$/i.test(doi))return {type:'doi',id:doi};
 throw new Error('Enter an arXiv identifier/link or a DOI.');
}
// The feed, fallback page and PDF link must all describe the same paper.
// A bare ID can gain a version, but an explicit version cannot change.
function matchArxiv(requested,value){
 let record;
 try{record=identifier(value);}catch{/* Report a registry error below. */}
 if(record?.type!=='arxiv')throw Error('Could not verify the arXiv identifier. Check the paper before importing.');
 const base=id=>id.replace(/v\d+$/,'').toLowerCase();
 const version=id=>id.match(/v(\d+)$/)?.[1];
 const id=record.id,actual=version(id),expected=version(requested);
 if(base(requested)!==base(id))throw Error('arXiv returned a different paper. Check the identifier before importing.');
 if(actual&&(!/^[1-9]\d*$/.test(actual)||!Number.isSafeInteger(Number(actual))))throw Error('Invalid arXiv version.');
 if(expected&&actual&&expected!==actual)throw Error('arXiv returned a different version. Check the identifier before importing.');
 return actual?id:requested;
}
function authors(text){return String(text).split('\n').map(clean).filter(Boolean).map(name=>{if(name.includes(',')){const [family,...given]=name.split(',');return {family:clean(family),given:clean(given.join(','))};}return {literal:name};});}
const familyParticles=new Set(['al','bin','da','dal','de','del','della','den','der','di','du','ibn','la','le','st','ter','van','von']);
function metadataAuthor(value){
 const name=clean(value);
 if(/\b(?:university|institute|organization|organisation|collaboration|consortium|society|labs?|laborator(?:y|ies)|academy|association|department|cent(?:er|re)|foundation|agency|committee|observatory|group|team)\b/i.test(name))
  return {author:{literal:name}};
 if(name.includes(',')){
  const [family,...given]=name.split(',');
  if(clean(family)&&clean(given.join(' ')))return {author:{family:clean(family),given:clean(given.join(' '))}};
 }
 const parts=name.split(/\s+/);
 if(parts.length===1)return {author:{literal:name}};
 const particle=parts.findIndex((part,index)=>index>0&&familyParticles.has(part.replace(/\.$/,'').toLowerCase()));
 if(particle>0&&particle<parts.length-1)
  return {author:{given:parts.slice(0,particle).join(' '),family:parts.slice(particle).join(' ')}};
 if(parts.length===2&&/^[\p{L}\p{M}][\p{L}\p{M}.'’\-]*$/u.test(parts[0])&&/^[\p{L}\p{M}][\p{L}\p{M}.'’\-]*$/u.test(parts[1]))
  return {author:{given:parts[0],family:parts[1]}};
 return {author:{literal:name},ambiguity:name};
}
function metadataAuthors(values){
 const authorAmbiguities=[],author=(values||[]).map(value=>{
  const parsed=metadataAuthor(value);
  if(parsed.ambiguity)authorAmbiguities.push(parsed.ambiguity);
  return parsed.author;
 });
 return {author,authorAmbiguities};
}
const authorText=Review.displayAuthors;
function reviewedAuthors(text,original){
 if(!original)return authors(text);
 const originalText=authorText(original);
 if(text===originalText)return original;
 const labels=originalText.split('\n');
 if(text!==labels.map(line=>NamingRules.normalCase(line,'author')).join('\n')){
  // Only parse edited lines. A comma in a literal institution is not a name separator.
  const remaining=new Map();
  labels.forEach((label,index)=>{
   if(!remaining.has(label))remaining.set(label,[]);
   remaining.get(label).push(original[index]);
  });
  return text.split('\n').map(clean).filter(Boolean).map(label=>remaining.get(label)?.shift()??authors(label)[0]);
 }
 return original.map((author,index)=>{
  const label=text.split('\n')[index];
  if(typeof author==='string')return label;
  return author.literal?{...author,literal:label}:{...author,...authors(label)[0]};
 });
}
const parentFolder=path=>path.slice(0,Math.max(0,path.lastIndexOf('/')));
function filenameEvidence(name){
 const stem=clean(String(name||'').split(/[\\/]/).at(-1)?.replace(/\.pdf$/i,''));
 const structured=stem.match(/^(.+?) - (\d{4}|Undated) - (.+) - (arXiv v\d+|Local copy|Imported PDF|Draft snapshot|Journal version|Publisher PDF)(?: \(\d+\))?$/i);
 if(structured){
  const [,by,year,title,edition]=structured;
  return {title,author:/^Unattributed$/i.test(by)?[]:authors(by.split(/\s+and\s+/i).join('\n')),year:/^\d{4}$/.test(year)?year:'',edition};
 }
 const title=stem.replace(/_/g,' ').replace(/\s+/g,' ').trim();
 if(/^(?:untitled|download(?:ed paper)?|paper|document|scan|fulltext|main)(?:[ -]?\d+)?$/i.test(title)
    ||/^(?:arxiv[: -]?)?(?:\d{4}\.\d{4,5}|\d+)(?:v\d+)?$/i.test(title))return {title:''};
 return {title};
}
function preferredTitle(pdfTitle,fileTitle){
 if(!pdfTitle)return fileTitle;
 if(fileTitle&&Review.matchingTitle(pdfTitle,fileTitle)==='agree'
    &&NamingRules.normalCase(pdfTitle)!==pdfTitle
    &&NamingRules.normalCase(fileTitle)===fileTitle
    &&/\p{Lu}/u.test(fileTitle)&&/\p{Ll}/u.test(fileTitle))return fileTitle;
 return pdfTitle;
}
// Pin the checked address to the connection, including on each redirect.
// Only IPv4 DNS answers are used. No vault cookies or proxy credentials.
function publicAddress(address){
 const [a,b,c]=address.split('.').map(Number);
 return require('net').isIPv4(address)&&a>0&&a<224&&a!==10&&a!==127&&
  !(a===100&&b>=64&&b<=127)&&!(a===169&&b===254)&&!(a===172&&b>=16&&b<=31)&&
  !(a===192&&(b===168||b===0||b===88&&c===99))&&
  !(a===198&&(b===18||b===19||b===51&&c===100))&&!(a===203&&b===0&&c===113);
}
async function publicDownload(url,headers,timeout){
 const controller=new AbortController(),limit=30*1024*1024;
 const timer=setTimeout(()=>controller.abort(),timeout);
 try{
  let target;
  try{target=new URL(url);}catch{throw Error('Use a valid public HTTPS address or attach the file locally.');}
  for(let hop=0;hop<=5;hop++){
   const host=target.hostname;
   if(target.protocol!=='https:'||target.username||target.password||target.port||
      !host.includes('.')||require('net').isIP(host)||/^\[|\.(local|localhost|internal|home|lan|localdomain)\.?$/i.test(host))
    throw Error('Use a public HTTPS address or attach the file locally.');
   const response=await new Promise((resolve,reject)=>{
    const request=require('https').get(target,{agent:false,family:4,headers:{...headers,'Accept-Encoding':'identity'},signal:controller.signal,
     lookup:(name,options,done)=>require('dns').lookup(name,{family:4},(err,ip)=>{
      if(err||!publicAddress(ip))return done(Error('No public IPv4 address found. Attach the paper locally.'));
      if(options?.all)done(null,[{address:ip,family:4}]);else done(null,ip,4);
     })},resolve);
    request.on('error',reject);
   });
   const status=response.statusCode;
   if([301,302,303,307,308].includes(status)&&response.headers.location){
    response.destroy();
    try{target=new URL(response.headers.location,target);}catch{throw Error('Invalid download redirect. Attach the paper locally.');}
    continue;
   }
   if(status<200||status>=300){response.destroy();return {status};}
   const encoding=response.headers['content-encoding'];
   if(encoding&&encoding.trim().toLowerCase()!=='identity'){
    response.destroy();throw Error('The source returned compressed data. Attach a local PDF.');
   }
   const chunks=[];let size=0;
   for await(const chunk of response){
    size+=chunk.length;
    if(size>limit)throw Error('Download exceeds 30 MB. Attach a local PDF.');
    chunks.push(chunk);
   }
   const data=Buffer.concat(chunks);
   return {status,url:target.href,get text(){return data.toString('utf8');},get json(){return JSON.parse(this.text);},
    get arrayBuffer(){return data.buffer.slice(data.byteOffset,data.byteOffset+data.length);}};
  }
  throw Error('Too many redirects. Attach a local PDF.');
 }catch(error){
  if(controller.signal.aborted)throw Error('Download timed out. Retry or attach a local PDF.',{cause:error});
  throw error;
 }finally{clearTimeout(timer);}
}
function pairedMath(text){
 const pairs=new Map(),unmatched=new Set();
 let open;
 for(const {0:delimiter,index} of text.matchAll(/\\.|[$]{1,2}/gu)){
  if(delimiter[0]!=='$')continue;
  if(open){
   // A price followed by a new opener ("$5 and $x$") is not a math span.
   // Inspect the boundary, not the formula grammar, so $2^{n+1}$ stays intact.
   const range=/\d/.test(text[index+1]||'')&&/^\d+(?:[.,]\d+)*\s*[-–—]$/u.test(text.slice(open.index+1,index));
   const price=open.delimiter==='$'&&/\d/.test(text[open.index+1])&&
    (range||/\s/.test(text[index-1])&&/\S/.test(text[index+1]||''));
   if(delimiter===open.delimiter&&!price){
    pairs.set(open.index,index+delimiter.length);open=null;continue;
   }
   unmatched.add(open.index);
  }
  open={delimiter,index};
 }
 if(open)unmatched.add(open.index);
 return {pairs,unmatched};
}
function mathArgument(value,level=0){
 if(level>8)return false;
 const text=value.trim();
 if(/^(?:[A-Z]|\\mathbb\s*\{[A-Z]\})$/.test(text)||/^[A-Z]_(?:[A-Za-z0-9]+|\{[A-Za-z0-9]+\})$/.test(text)||/^√\d+$/u.test(text))return true;
 const nested=text.match(/^([A-Z])\((.*)\)$/u);
 return !!nested&&mathArgument(nested[2],level+1);
}
function mathGroup(text,start){
 if(start>0&&/[\p{L}\p{M}\d]/u.test(text[start-1]))return;
 const match=/^(SL|GL)_(?:([0-9]+)|\{([0-9]+)\})\(/u.exec(text.slice(start));if(!match)return;
 let depth=1,end=start+match[0].length;
 for(;end<text.length&&depth;end++){if(text[end]==='(')depth++;else if(text[end]===')')depth--;}
 if(depth)return;
 const argument=text.slice(start+match[0].length,end-1).trim();
 const explicit=argument.match(/^\$([^$]+)\$$/u);
 if(!mathArgument(explicit?explicit[1]:argument))return;
 const subscript=match[2]||match[3],inside=explicit?explicit[1]:
  argument.replace(/\b([A-Z])_([A-Za-z0-9]{2,})\b/gu,'$1_{$2}');
 return {end,value:'$'+match[1]+'_'+(subscript.length>1?'{'+subscript+'}':subscript)+'('+inside+')$'};
}
function protectTitle(value){
 const source=clean(value),{pairs,unmatched}=pairedMath(source);let transformed='',depth=0;
 for(let i=0;i<source.length;){
  if(source[i]==='\\'){transformed+=source.slice(i,i+2);i+=2;continue;}
  if(pairs.has(i)){const end=pairs.get(i);transformed+=source.slice(i,end);i=end;continue;}
  if(unmatched.has(i)){const count=source.startsWith('$$',i)?2:1;transformed+='\\$'.repeat(count);i+=count;continue;}
  const expression=depth===0?mathGroup(source,i):undefined;
  if(expression){transformed+=expression.value;i=expression.end;continue;}
  const c=source[i++];transformed+=c;if(c==='{')depth++;else if(c==='}')depth=Math.max(0,depth-1);
 }
 const protectedMath=pairedMath(transformed).pairs;let result='',braceDepth=0;
 for(let i=0;i<transformed.length;){
  if(protectedMath.has(i)){
   // BibTeX styles may lowercase letters even between dollar signs.
   let end=protectedMath.get(i);
   while(transformed[end]===' '&&protectedMath.has(end+1))end=protectedMath.get(end+1);
   const math=transformed.slice(i,end);
   result+=braceDepth===0&&/\p{Lu}/u.test(math)?'{'+math+'}':math;
   i=end;continue;
  }
  const c=transformed[i];
  if(c==='\\'){
   const control=transformed.slice(i).match(/^\\(?:[A-Za-z]+|.)/u)?.[0]||c;result+=control;i+=control.length;continue;
  }
  const hyphenated=transformed.slice(i).match(/^[A-Z]-[\p{L}\p{M}]+/u)?.[0];
  if(hyphenated&&braceDepth===0){result+='{'+hyphenated+'}';i+=hyphenated.length;continue;}
  if(/\p{L}/u.test(c)){
   const word=transformed.slice(i).match(/^[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)?/u)[0];
   const propertyT=word==='Property'&&transformed.slice(i+word.length).match(/^\s+\(T\)/u)?.[0];
   if(propertyT&&braceDepth===0){
    result+='{'+word+propertyT+'}';i+=word.length+propertyT.length;continue;
   }
   if(braceDepth===0&&/^[A-Z]{2,}$/.test(word)&&transformed[i+word.length]!=='_'&&transformed[i+word.length]!=='-')result+='{'+word+'}';
   else result+=word;
   i+=word.length;continue;
  }
  result+=c;if(c==='{')braceDepth++;else if(c==='}')braceDepth=Math.max(0,braceDepth-1);i++;
 }
 return result;
}
function bibValue(value){
 let result='',math=false;const stack=[];
 const tokens=clean(value).match(/\\(?:H(?![A-Za-z])|["'])(?:\s*(?:\{\p{L}\}|\p{L}))|\\[A-Za-z]+|\\.|[$][$]|./gu)||[];
 const remaining={'$':0,'$$':0};
 for(const token of tokens)if(token==='$'||token==='$$')remaining[token]++;
 for(const character of tokens){
  if(character==='\\'){result+='\\textbackslash{}';continue;}
  if(!math&&character.startsWith('\\')){
   const tail=character.slice(1);
  if(/^\\(?:H(?![A-Za-z])|["'])\s*(?:\{\p{L}\}|\p{L})$/u.test(character))result+=character;
  else if('${}%#&_'.includes(tail))result+=character;
  else result+='\\textbackslash{}'+(tail==='\\'?'\\textbackslash{}':tail==='^'?'\\textasciicircum{}':tail==='~'?'\\textasciitilde{}':tail);
   continue;
  }
  if(character==='$'||character==='$$'){
   remaining[character]--;
   if(math===character)math=false;
   else if(!math&&remaining[character])math=character;
   else{result+='\\$'.repeat(character.length);continue;}
   result+=character;continue;
  }
  if(character==='{'){stack.push(result.length);result+=character;continue;}
  if(character==='}'){if(stack.length){stack.pop();result+=character;}else result+='\\}';continue;}
  if(!math&&(character==='^'||character==='~'))result+=character==='^'?'\\textasciicircum{}':'\\textasciitilde{}';
  else if('%#&'.includes(character)||character==='_'&&!math)result+='\\'+character;else result+=character;
 }
 for(const i of stack.reverse())result=result.slice(0,i)+'\\'+result.slice(i);
 return result;
}
function bibField(name,value){
 if(name!=='doi'&&name!=='url')return bibValue(value);
 const text=clean(value);
 if(/[{}\\]/.test(text))throw Error('Check the DOI or URL for unescaped delimiters.');
 return text;
}
function extraField(value){
 const raw=String(value),text=raw.trim();
 if(/[\r\n]/.test(raw)||/\x60{3}/.test(text))throw Error('Check the additional BibTeX fields.');
 if(/^[\w.-]+$/.test(text))return text;
 if(!/^[{"]/.test(text))throw Error('Check the additional BibTeX fields.');
 let level=0,quote=false,escaped=false,index=0;
 for(const c of text){
  index+=c.length;
  if(escaped){escaped=false;continue;}
  // At brace depth zero a quote terminates the BibTeX value even after a backslash.
  if(c==='\\'&&level){escaped=true;continue;}
  if(c==='"'&&!level)quote=!quote;
  if(c==='{')level++;
  if(c==='}')level--;
  if(level<0||!level&&!quote&&index<text.length)throw Error('Check the additional BibTeX fields.');
 }
 if(level||quote||escaped||!text)throw Error('Incomplete BibTeX field.');
 return text;
}
function bibtex(meta,key){
 if(typeof key!=='string'||!/^[A-Za-z0-9.:+_/-]+$/.test(key))throw Error('Check the citation key.');
 if(meta.bibtexType&&(!/^[a-z][a-z0-9_-]*$/i.test(meta.bibtexType)||/^(comment|string|preamble)$/i.test(meta.bibtexType)))throw Error('Check the BibTeX entry type.');
 if(meta.author!=null&&(!Array.isArray(meta.author)||meta.author.some(a=>!a||typeof a!=='string'&&!a.literal&&!a.family&&!a.given)))
  throw Error('Check the author list.');
 const fields={title:meta.title,author:(meta.author || []).map(a=>(typeof a==='string'?bibValue(a):a.literal?'{'+bibValue(a.literal)+'}':bibValue([a.family,a.given].filter(Boolean).join(', ')))).join(' and '),year:meta.year,journal:meta.journal,volume:meta.volume,number:meta.issue,pages:meta.pages,publisher:meta.publisher,isbn:meta.isbn,issn:meta.issn,doi:meta.doi,url:meta.url};
 if(meta.arxivId){fields.eprint=meta.arxivId;fields.archivePrefix='arXiv';}
 if(meta.primaryClass)fields.primaryClass=meta.primaryClass;
 return '@'+(meta.recordKind==='draft'?'unpublished':meta.bibtexType||(meta.journal?'article':'misc'))+'{'+key+',\n'+Object.entries(fields).filter(([,v])=>v).map(([k,v])=>'  '+k+' = {'+(k==='author'?v:bibField(k,k==='title'?protectTitle(v):v))+'}').concat(Object.entries(meta.bibtexExtras||{}).filter(([k])=>!Bibliography.owned.has(k.toLowerCase())&&/^[A-Za-z][A-Za-z0-9_-]*$/.test(k)).map(([k,v])=>'  '+k+' = '+extraField(v))).join(',\n')+'\n}';
}

// First-page identifiers can belong to cited works. Keep balanced DOI suffixes.
function pageIdentifier(text){
 const arxiv=text.match(/arXiv\s*:\s*((?:\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Z]{2})?\/\d{7})(?:v\d+)?)/i);
 if(arxiv)return arxiv[1];
 let doi=text.match(/\b10\.\d{4,9}\/[^\s<>]+/)?.[0];
 if(!doi)return;
 let round=0,square=0;
 for(const c of doi){
  if(c==='(')round++;if(c===')')round--;
  if(c==='[')square++;if(c===']')square--;
 }
 while(doi){
  const c=doi.at(-1);
  if(c===')'&&round<0)round++;
  else if(c===']'&&square<0)square++;
  else if(!/[.,;:]/.test(c))break;
  doi=doi.slice(0,-1);
 }
 return doi.endsWith('/')?undefined:doi;
}
function changedArxivId(previous,current){
 return !!current&&String(previous||'').toLowerCase()!==String(current).toLowerCase();
}
function registryFields(previous,incoming){
 const fields=Object.fromEntries(Object.entries(incoming).filter(([,v])=>v!=null&&v!==''));
 // Keep the empty key so undoing a lookup can also restore the prior category.
 if(changedArxivId(previous.arxivId,fields.arxivId)&&!fields.primaryClass)fields.primaryClass=undefined;
 return fields;
}
function authorWarning(meta){
 return meta?.authorAmbiguities?.length?' Author boundaries are ambiguous. These names were kept literal for review.':'';
}
function registryMessage(meta){
 return 'Record found. Confirm that it belongs to this PDF/version. Review any conflicting fields.'+authorWarning(meta);
}
function arxivConflict(selected,found){
 if(typeof selected!=='string'||!selected||!found)return '';
 let detected;
 try{detected=identifier(found);}catch{return '';}
 if(detected.type!=='arxiv'||!/v\d+$/.test(detected.id))return '';
 const actual=detected.id.toLowerCase(),expected=selected.toLowerCase();
 return actual===expected||actual.replace(/v\d+$/,'')===expected?'':detected.id;
}
class ImportModal extends Modal {
 constructor(service,existingFile,reference,{project,folder,droppedFile}={}){
  super(service.app);
  this.droppedFile=droppedFile;
  this.service=service;
  this.existingFile=existingFile;
  this.reference=reference;
  this.privateSource=discover(service.plugin).scope.isPrivate({file:existingFile,parent:reference?{file:reference,m:service.plugin.fields(reference)}:null});
  this.recordKind=this.privateSource?'draft':reference?'reading':'unclassified';
  const active=project||service.plugin.projects.active();
  this.selected=new Set(reference?service.plugin.projects.ids(service.plugin.fields(reference)):active==='*'?[]:[active]);
  this.fields=Review.evidence({},'Not loaded');
  this.metadata={};
  this.generation=0;
  this.revision=0;
  this.controls={};
  this.destinations={};
  if(folder){
   const {scope}=discover(service.plugin);
   const kind=folder===scope.paths.drafts||scope.under(folder,'drafts')?'draft':'reading';
   this.destinations[kind]=folder;
  }
  this.separate=false;
 }
 async onOpen(){
  this.modalEl.addClass('research-dialog','research-import-dialog');this.titleEl.setText(this.reference?'Update bibliography':'Add a paper');const el=this.contentEl.createDiv({cls:'research-import-body'});el.createEl('p',{text:this.reference?'Review citation details and proposed names. Your writing and citation key are preserved.':'Choose a paper, review its details and filename, then save.'});
  const file=new Setting(el).setName('Local PDF').setDesc('PDF inspection stays on this computer. Reading-source lookups send title/author or an identifier; drafts stay local.');this.fileInput=file.controlEl.createEl('input',{type:'file',attr:{accept:'.pdf,application/pdf','aria-label':'Local PDF'}});if(this.reference){file.setName('Saved PDF').setDesc(this.existingFile.name);this.fileInput.disabled=true;this.fileInput.style.display='none';}this.fileInput.addEventListener('change',()=>{const f=this.fileInput.files?.[0];if(f)this.service.plugin.run(()=>this.loadFile(f));});
  new Setting(el).setName('Document type').addDropdown(c=>{this.typeControl=c;c.selectEl.setAttribute('aria-label','Document type');c.setDisabled(!!this.reference||this.privateSource);c.addOptions({unclassified:'Choose document type…',reading:'Reading source',draft:'My own draft — local processing only'}).setValue(this.recordKind).onChange(v=>this.changeRecordKind(v));});
  if(!this.reference){
   this.destinationRow=new Setting(el).setName('Save PDF in').addDropdown(control=>{
    this.destinationControl=control;
    control.selectEl.setAttribute('aria-label','Save PDF in');
    control.onChange(folder=>{this.destinations[this.recordKind]=folder;this.touch();});
   });
  }
  const links=el.createEl('details',{cls:'research-import-links'});links.createEl('summary',{text:'Find citation details'});
  new Setting(links).setName('arXiv link or DOI').setDesc('Choose Reading source to enable online actions. Check the identifier belongs to this paper. Find missing details can send the title and authors to citation services.').addText(c=>{this.identifierControl=c;c.inputEl.setAttribute('aria-label','arXiv link or DOI');c.onChange(v=>this.changeIdentifier(v));});
  new Setting(links).addButton(c=>{this.lookupButton=c;c.setButtonText('Look up metadata').onClick(()=>this.service.plugin.run(()=>this.lookup()));});
  new Setting(links).setName('Official source page').setDesc('For reports outside DOI/arXiv indexes. The page must link to this exact PDF.').addText(c=>{this.sourcePageControl=c;c.inputEl.setAttribute('aria-label','Official source page');c.onChange(v=>{this.sourcePage=v;});}).addButton(c=>{this.sourcePageButton=c;c.setButtonText('Read source page').onClick(()=>this.service.plugin.run(()=>this.readSourcePage()));});
  new Setting(links).addButton(c=>{
   this.enrichButton=c;
   c.setButtonText('Find missing details').onClick(()=>this.service.plugin.run(()=>this.enrich(this.generation)));
  });
  this.status=el.createEl('p',{cls:'research-meta',attr:{role:'status','aria-live':'polite'}});this.matchEl=el.createDiv();this.summaryEl=el.createDiv({cls:'research-import-summary'});const edits=el.createEl('details',{cls:'research-import-edits'});edits.createEl('summary',{text:'Edit details and sources'});const more=el.createEl('details',{cls:'research-import-more'});more.createEl('summary',{text:'More options'});
  for(const [key,label]of [['title','Title'],['authors','Authors'],['year','Year'],['edition','Version / edition']]){const box=edits.createDiv({cls:'research-import-field'});box.createEl('label',{text:label,attr:{for:'research-import-'+key}});const input=box.createEl(key==='authors'?'textarea':'input',{attr:{id:'research-import-'+key,'aria-label':label}});if(key==='authors'){input.rows=3;box.createEl('p',{text:'One author per line. Use “Surname, Given names” for personal-name parsing. Other names are kept as written, including organizations.',cls:'research-meta'});}if(key==='year')box.createEl('p',{text:'Check the year basis below. PDF creation dates are never substituted.',cls:'research-meta'});const source=box.createEl('p',{cls:'research-meta'}),alternatives=box.createEl('details');alternatives.createEl('summary',{text:'Other source values'});const list=alternatives.createDiv();input.addEventListener('input',()=>{Object.assign(this.fields[key],{value:input.value,edited:true,confirmed:false,status:input.value?'suggested':'missing'});if(key==='year'&&input.value&&(!this.yearKind||this.yearKind==='unknown')){this.yearKind='publication';this.yearKindControl?.setValue('publication');}this.touch();this.draw();});this.controls[key]={input,source,alternatives,list};}
  const citation=edits.createEl('details',{cls:'research-import-citation'});citation.createEl('summary',{text:'Additional citation fields'});this.citationControls={};for(const [key,label]of [['journal','Journal / venue'],['volume','Volume'],['issue','Issue'],['pages','Pages'],['publisher','Publisher'],['doi','DOI'],['url','Source URL']])new Setting(citation).setName(label).addText(c=>{this.citationControls[key]=c;c.inputEl.setAttribute('aria-label',label);c.onChange(v=>{this.metadata[key]=v;(this.extraEdited ||= new Set()).add(key);this.touch();this.drawSummary();});});
  new Setting(edits).setName('Year basis').addDropdown(c=>{this.yearKindControl=c;c.selectEl.setAttribute('aria-label','Year basis');c.addOptions({unknown:'Unknown',publication:'Publication year',preprint:'Preprint version year',document:'Document date (explicit)','document-date':'Document date','talk-date':'Talk date','document-version':'Document version date','lecture-date':'Lecture date', 'draft-snapshot':'Draft snapshot (explicit)'}).setValue('unknown').onChange(v=>{this.yearKind=v;this.yearKindEdited=true;this.fields.year.confirmed=false;this.touch();this.draw();});});
  new Setting(more).setName('Public PDF link').setDesc('Optional for public identifier imports. Draft downloads are disabled.').addText(c=>{this.pdfControl=c;c.inputEl.setAttribute('aria-label','Public PDF link');c.onChange(v=>{this.pdfUrl=v;this.touch();this.draw();});});
  new Setting(more).addButton(c=>{this.downloadButton=c;c.setButtonText('Load PDF link').onClick(()=>this.service.plugin.run(()=>this.download()));});
  more.createEl('h3',{text:'Projects'});for(const project of this.service.plugin.projects.all())new Setting(more).setName(project.title).addToggle(c=>nameToggle(c,project.title).setValue(this.selected.has(project.id)).onChange(v=>v?this.selected.add(project.id):this.selected.delete(project.id)));
  if(this.reference)more.style.display='none';new Setting(more).setName('Keep a separate annotated copy').setDesc('Different bytes for an existing version require this choice. An exact duplicate reuses the saved record.').addToggle(c=>nameToggle(c,'Keep a separate annotated copy').onChange(v=>{this.separate=v;this.touch();this.draw();}));
  this.previewEl=el.createDiv({cls:'research-import-preview'});this.previewEl.createEl('h3',{text:'Proposed filenames'});this.previewText=this.previewEl.createEl('p',{attr:{role:'status','aria-live':'polite'}});this.pathDetails=this.previewEl.createEl('details');this.pathDetails.createEl('summary',{text:'File paths'});this.pathText=this.pathDetails.createEl('p');
  this.saveFeedback=el.createEl('p',{cls:'research-meta',attr:{role:'status','aria-live':'polite'}});
  this.saveFeedback.hidden=true;
  const footer=this.contentEl.createDiv({cls:'research-import-footer'});
  this.saveButton=new ButtonComponent(footer).setButtonText(this.reference?'Confirm update':'Confirm and save').setCta().onClick(()=>this.service.plugin.run(()=>this.save()));
  if(!this.reference)this.readButton=new ButtonComponent(footer).setButtonText('Save and read').onClick(()=>this.service.plugin.run(()=>this.save(true)));
  new ButtonComponent(footer).setButtonText('Cancel').onClick(()=>this.close());
  this.draw();
  if(this.reference){this.expectedRaw=await this.app.vault.read(this.reference);const source=this.service.plugin.fields(this.reference).bibliography_evidence?.source;if(/^https:\/\//.test(source||'')){this.sourcePage=source;this.sourcePageControl.setValue(source);}}if(this.existingFile){
   const f=this.existingFile;this.busy=true;this.drawButtons();
   try{const bytes=await this.app.vault.readBinary(f);if(!this.closed)await this.loadBytes(bytes,f.name,f);}
   catch(e){this.status.setText('Could not inspect PDF: '+e.message+'. No paper note was created.');}
   finally{this.busy=false;this.drawButtons();}
  }else if(!this.reference&&this.droppedFile&&!this.closed){
   // Use the same file input and privacy decision as a manually chosen PDF.
   const file=this.droppedFile;
   this.droppedFile=null;
   try{
    const transfer=new this.fileInput.ownerDocument.defaultView.DataTransfer();
    transfer.items.add(file);this.fileInput.files=transfer.files;
   }catch{this.fileInput.title=file.name;}
   await this.loadFile(file);
  }
 }
 changeRecordKind(kind){
  if(this.busy)return;
  this.recordKind=kind;
  this.enrichmentMessage='';
  this.sourceMatched=false;
  if(this.bytes)this.showInspectionStatus();
  this.touch();this.draw();
 }
 showInspectionStatus(){
  this.status.setText(this.recordKind==='unclassified'
   ?'PDF inspected locally. Choose a document type before saving or looking up citation details.'
   :this.registry?registryMessage(this.registry)
   :'PDF loaded. Review the summary below.');
 }
 touch(){this.revision++;this.namesConfirmed=false;this.plan=null;this.previewText?.setText('Updating filename preview…');this.drawButtons();clearTimeout(this.previewTimer);const revision=this.revision;this.previewTimer=setTimeout(()=>this.service.plugin.run(async()=>{try{const meta=this.meta();const plan=await this.service.preview(meta,{bytes:this.bytes,existingPath:this.reference?null:this.existingFile?.path,separate:this.separate,reference:this.reference});if(this.closed||revision!==this.revision)return;this.plan=plan;this.previewEl.dataset.pdf=plan.pdf;this.previewEl.dataset.reference=plan.reference;this.previewText.setText((plan.message?plan.message+'\n':'')+(plan.update?'Updated PDF in '+parentFolder(plan.pdf):plan.duplicate?'Exact duplicate · already in '+parentFolder(plan.pdf):'PDF in '+parentFolder(plan.pdf))+'\n'+plan.pdf.split('/').pop());this.pathText.setText(plan.pdf+'\n'+plan.reference);this.drawButtons();}catch(e){if(revision===this.revision){this.previewText.setText(e.message);this.pathText.setText('');delete this.previewEl.dataset.pdf;delete this.previewEl.dataset.reference;this.drawButtons();}}}),120);}
 destination(){
  if(this.reference||this.recordKind==='unclassified')return undefined;
  const root=this.service.paperRoot(this.recordKind),incoming=this.existingFile&&parentFolder(this.existingFile.path);
  return this.destinations[this.recordKind]||(incoming&&this.service.isPaperFolder(incoming,this.recordKind)?incoming:root);
 }
 drawDestination(){
  const control=this.destinationControl;
  if(!control)return;
  const hidden=this.recordKind==='unclassified';
  this.destinationRow.settingEl.style.display=hidden?'none':'';
  if(hidden)return;
  const folders=this.service.paperFolders(this.recordKind),key=JSON.stringify(folders);
  if(control.folderKey!==key){
   control.selectEl.replaceChildren();
   for(const folder of folders)control.addOption(folder,folder);
   control.folderKey=key;
  }
  control.setValue(this.destination());
 }
 reset(){
  clearTimeout(this.previewTimer);this.revision++;this.plan=null;
  this.previewText?.setText('');this.pathText?.setText('');
  if(this.previewEl){delete this.previewEl.dataset.pdf;delete this.previewEl.dataset.reference;}
  this.localEvidence=null;this.localName='';this.namesConfirmed=false;this.enrichedClass=null;
  this.fields=Review.evidence({},'Not found');this.metadata={};this.extraEdited=new Set();this.enrichmentMessage='';this.sourcePage='';this.sourcePageControl?.setValue('');this.registry=null;this.beforeLookup=null;this.lookupStale=false;this.sourceMatched=false;this.pdfUrl='';this.pdfControl?.setValue('');this.identifier='';this.identifierControl?.setValue('');this.yearKind='unknown';this.yearKindEdited=false;this.yearKindControl?.setValue('unknown');this.bytes=null;this.expectedHash=null;}
 async loadFile(file){
  if(this.busy||this.closed||this.reference)return;
  const replacing=this.localFileChosen||!!this.bytes||!!this.existingFile;
  this.localFileChosen=true;
  if(replacing){
   this.privateSource=false;this.typeControl?.setDisabled(!!this.reference);
   this.recordKind='unclassified';
   this.typeControl?.setValue(this.recordKind);
  }
  const generation=++this.generation,pending=this.registry&&!this.bytes?{registry:this.registry,fields:this.fields,identifier:this.identifier,yearKind:this.yearKind,yearKindEdited:this.yearKindEdited}:null;this.reset();if(pending){this.registry=pending.registry;this.fields=pending.fields;for(const f of Object.values(this.fields))f.confirmed=false;this.identifier=pending.identifier;this.identifierControl.setValue(this.identifier);this.yearKind=pending.yearKind;this.yearKindEdited=pending.yearKindEdited;this.yearKindControl.setValue(this.yearKind);}this.existingFile=null;this.busy=true;this.draw();try{const bytes=await file.arrayBuffer();if(generation!==this.generation||this.closed)return;await this.loadBytes(bytes,file.name,null,generation);}catch(e){if(generation===this.generation)this.status.setText(e.message);}finally{if(generation===this.generation){this.busy=false;this.draw();}}}
 async loadBytes(bytes,name,existingFile,generation=++this.generation){this.busy=true;this.status.setText('Inspecting PDF locally…');this.drawButtons();try{const inspected=await this.service.inspect(bytes,name);if(generation!==this.generation||this.closed)return;this.bytes=bytes;this.sourceMatched=false;this.localName=name;this.existingFile=existingFile;this.expectedHash=existingFile?inspected.fileHash:null;this.localEvidence=inspected;if(inspected.existingReference||inspected.localOnly){
   const ref=inspected.existingReference&&this.app.vault.getAbstractFileByPath(inspected.existingReference);
   this.privateSource ||= !!inspected.localOnly||!ref||discover(this.service.plugin).scope.isPrivate({file:ref,m:this.service.plugin.fields(ref)});
   if(this.privateSource)this.recordKind='draft';
   else if(this.recordKind==='unclassified')this.recordKind='reading';
   this.typeControl?.setDisabled?.(!!this.reference||this.privateSource);
   this.typeControl?.setValue(this.recordKind);
  }
  if(this.registry)this.beforeLookup={metadata:inspected,fields:JSON.parse(JSON.stringify(inspected.reviewFields||Review.evidence(inspected,'Local PDF'))),yearKind:inspected.yearKind||'unknown',pdfUrl:''};
  const extraBefore=this.metadata;this.metadata={...inspected,...registryFields(inspected,this.registry||{})};for(const key of this.extraEdited||[])this.metadata[key]=extraBefore[key];if(inspected.yearKind&&!this.yearKindEdited){this.yearKind=inspected.yearKind;this.yearKindControl.setValue(this.yearKind);}const incoming=inspected.reviewFields||Review.evidence(inspected,'Local PDF');for(const key of Review.keys){if(this.fields[key].edited||this.fields[key].confirmed){Review.merge(this.fields,inspected,'Local PDF',{overwrite:false});break;}}for(const key of Review.keys)if(!this.fields[key].edited&&!this.fields[key].confirmed)this.fields[key]=incoming[key];if(this.reference&&this.fields.title.status==='verified'){
    const saved=this.fields.title,formatted=NamingRules.normalCase(saved.value);
    if(formatted!==saved.value&&!saved.alternatives.some(option=>option.value===formatted)){
     saved.alternatives.unshift({value:formatted,source:'Suggested capitalization'});
    }
   }if(inspected.yearChoiceConfirmed&&!this.fields.year.value)this.fields.year.confirmed=true;if(!this.registry&&inspected.identifier){this.identifier=inspected.identifier;this.identifierControl.setValue(inspected.identifier);}this.showInspectionStatus();if(this.registry)Review.merge(this.fields,this.registry,this.registry.metadataSource||'Identifier record');this.touch();this.draw();}finally{if(generation===this.generation){this.busy=false;this.draw();}}}
 applyBibliography(meta){
  if(meta.arxivId&&meta.arxivId!==this.metadata.arxivId)this.sourceMatched=false;
  const previousYear=this.fields.year.value,extra={...this.metadata};
  for(const [key,value]of Object.entries(registryFields(this.metadata,meta))){
   if(!this.extraEdited?.has(key))extra[key]=value;
  }
  this.metadata=extra;
  if(meta.arxivId)this.enrichedClass={arxivId:meta.arxivId,primaryClass:meta.primaryClass};
  Review.merge(this.fields,meta,meta.metadataSource||'Bibliographic source',{overwrite:false});
  if(!previousYear&&!this.fields.year.edited&&!this.yearKindEdited&&this.fields.year.value){this.yearKind=meta.yearKind||this.yearKind||'publication';this.yearKindControl.setValue(this.yearKind);}
  if(meta.edition&&/^arXiv v/.test(meta.edition)&&!this.fields.edition.edited&&this.fields.edition.value==='Local copy')this.fields.edition.value=meta.edition;
  this.enrichmentMessage='Citation details found — review before confirming.';this.touch();this.draw();
 }
 async enrich(generation=this.generation){
  if(this.busy)return;
  if(this.recordKind!=='reading'||!this.bytes){if(this.recordKind==='unclassified')this.status.setText('Choose Reading source to look up public citation details, or My own draft to keep processing local.');return;}const ownBusy=!this.busy;if(ownBusy)this.busy=true;this.status.setText('Finding citation details…');this.drawButtons();
  const revision=this.identifierRevision;
  const current=()=>!this.closed&&generation===this.generation&&this.recordKind==='reading'&&revision===this.identifierRevision;
  try{
   // Keep the detected identifier for version checks, but only send the current input.
   const local={...this.localEvidence,identifier:(this.identifier||'').trim(),
    title:this.fields.title.value,author:authors(this.fields.authors.value),recordKind:this.recordKind};
   const result=await this.service.enrich(local);
   if(!current())return;
   if(result.meta&&!Bibliography.sameWork({title:this.fields.title.value,author:authors(this.fields.authors.value)},result.meta)){
    this.status.setText('Your edits differ from the discovered record. Local details are preserved; use an exact source to review it.');
    return;
   }
   if(result.meta)this.applyBibliography(result.meta);
   else this.enrichmentMessage=result.message;
   this.status.setText(result.meta?'PDF loaded. Citation details found. Review before confirming.'+authorWarning(result.meta):result.message);
  }catch(e){if(current())this.status.setText('Lookup unavailable. Your local details are preserved. '+e.message);}
  finally{if(!this.closed&&generation===this.generation){if(ownBusy)this.busy=false;this.draw();}}
 }
 async readSourcePage(){
  if(this.busy||this.recordKind!=='reading'||!this.bytes)return;const generation=this.generation,url=this.sourcePage;this.busy=true;this.drawButtons();this.status.setText('Checking the source page and linked PDF…');
  try{const meta=await this.service.sourcePage(url,{...this.localEvidence,title:this.fields.title.value,author:authors(this.fields.authors.value),recordKind:this.recordKind});if(this.closed||generation!==this.generation||this.recordKind!=='reading'||this.sourcePage!==url)return;this.applyBibliography(meta);const warning=authorWarning(meta);this.status.setText('Source page links to this PDF. Review the posting date and citation details.'+warning);}catch(e){if(!this.closed&&generation===this.generation)this.status.setText(e.message);}finally{if(!this.closed&&generation===this.generation){this.busy=false;this.draw();}}
 }
 changeIdentifier(value){
  this.identifier=value;this.identifierRevision=(this.identifierRevision||0)+1;
  this.sourceMatched=false;this.lookupStale=!!value.trim();
  // Discard only the previous lookup's suggestions. Keep saved and hand-edited fields.
  if(this.registry&&this.beforeLookup){
   const prior=this.beforeLookup;
   for(const key of Object.keys(this.registry)){
    if(this.extraEdited?.has(key)||this.metadata[key]!==this.registry[key])continue;
    if(Object.hasOwn(prior.metadata,key))this.metadata[key]=prior.metadata[key];
    else delete this.metadata[key];
   }
   for(const key of Review.keys)if(!this.fields[key].edited)this.fields[key]=prior.fields[key];
   if(!this.yearKindEdited){this.yearKind=prior.yearKind;this.yearKindControl.setValue(this.yearKind);}
   if(this.registry.pdfUrl&&this.pdfUrl===this.registry.pdfUrl){
    this.pdfUrl=prior.pdfUrl||'';this.pdfControl.setValue(this.pdfUrl);
   }
  }
  this.registry=null;this.beforeLookup=null;this.enrichmentMessage='';
  if(this.bytes)this.showInspectionStatus();
  else this.status.setText('');
  this.touch();this.draw();
 }
 async lookup(){
  if(this.busy||this.recordKind!=='reading')return;
  const generation=++this.generation,id=this.identifier,revision=this.identifierRevision;
  const current=()=>generation===this.generation&&!this.closed&&this.recordKind==='reading'&&
   id===this.identifier&&revision===this.identifierRevision;
  this.busy=true;this.draw();this.status.setText('Looking up the identifier…');
  try{
   const meta=await this.service.lookup(id);
   if(!current())return;
   this.beforeLookup??={metadata:{...this.metadata},fields:JSON.parse(JSON.stringify(this.fields)),yearKind:this.yearKind,pdfUrl:this.pdfUrl};
   this.registry=registryFields(this.metadata,meta);
   this.lookupStale=false;this.sourceMatched=false;
   const previousExtras=this.metadata;
   this.metadata={...this.metadata,...this.registry};
   for(const key of this.extraEdited||[])this.metadata[key]=previousExtras[key];
   Review.merge(this.fields,meta,meta.metadataSource||'Identifier record');
   this.pdfUrl=meta.pdfUrl||this.pdfUrl||'';this.pdfControl.setValue(this.pdfUrl);
   if(!this.yearKindEdited){
    this.yearKind=meta.arxivId?'preprint':meta.year?'publication':'unknown';
    this.yearKindControl.setValue(this.yearKind);
   }
   this.status.setText(registryMessage(meta));
   this.touch();this.draw();
   if(!this.bytes&&this.pdfUrl){
    const response=await this.service.get(this.pdfUrl);
    if(current())await this.loadBytes(response.arrayBuffer,(meta.title||'Public paper')+'.pdf',null,generation);
   }
  }catch(e){if(current())this.status.setText(e.message+' Your existing fields are preserved.');}
  finally{if(generation===this.generation&&!this.closed){this.busy=false;this.draw();}}
 }
 async download(){if(this.busy||this.recordKind!=='reading')return;const url=this.pdfUrl,generation=++this.generation;this.busy=true;this.draw();try{const r=await this.service.get(url);if(generation!==this.generation||this.closed||this.recordKind!=='reading'||url!==this.pdfUrl)return;await this.loadBytes(r.arrayBuffer,'Downloaded paper.pdf',null,generation);}catch(e){if(generation===this.generation)this.status.setText(e.message);}finally{if(generation===this.generation){this.busy=false;this.draw();}}}
 conflict(){return arxivConflict(this.metadata.arxivId,this.localEvidence?.identifier);}
 meta({confirm=false}={}){const author=reviewedAuthors(this.fields.authors.value,this.metadata.author);const conflict=this.conflict();
  // Confirm only the submitted snapshot. Failed writes must leave the live review editable.
  const fields=confirm?Object.fromEntries(Review.keys.map(key=>[key,{...this.fields[key],confirmed:true}])):this.fields;
  const review=Review.receipt(fields,{fileHash:this.localEvidence?.fileHash,
   identifier:conflict?this.metadata.arxivId:this.registry?.identifier||null,
   sourceMatchConfirmed:!!this.sourceMatched,...(conflict?{pageArxivId:conflict}:{})});
  review.fields.authors.value=Review.displayAuthors(author);
  const primaryClassFromCurrentLookup=[this.registry,this.enrichedClass].some(source=>
   !!source?.primaryClass&&source.primaryClass===this.metadata.primaryClass&&
   !!this.metadata.arxivId&&!changedArxivId(source.arxivId,this.metadata.arxivId));
  return {...this.metadata,title:this.fields.title.value,author,year:this.fields.year.value,edition:this.fields.edition.value,pdfUrl:this.pdfUrl,recordKind:this.recordKind,paperFolder:this.destination(),yearKind:this.yearKind||'unknown',primaryClassFromCurrentLookup,importReview:review};}
 drawButtons(){
  if(this.fileInput)this.fileInput.disabled=!!this.reference||!!this.busy;
  this.typeControl?.setDisabled?.(!!this.reference||this.privateSource||!!this.busy);
  if(!this.saveButton)return;
  const year=this.fields.year.value;
  let missing='';
  if(!this.bytes)missing='Choose a PDF to inspect.';
  else if(!['reading','draft'].includes(this.recordKind))missing='Choose a document type.';
  else if(this.lookupStale&&this.recordKind!=='draft')missing='Look up the changed identifier or clear it.';
  else if((this.registry||this.conflict())&&!this.sourceMatched)missing='Confirm that the identifier matches the PDF and version.';
  else if(!this.fields.title.value.trim())missing='Enter a title in Edit details and sources.';
  else if(!this.fields.edition.value.trim())missing='Enter a version or edition in Edit details and sources.';
  else if(year&&!/^\d{4}$/.test(year))missing='Enter a four-digit year or leave it blank.';
  else if(year&&(!this.yearKind||this.yearKind==='unknown'))missing='Choose a year basis in Edit details and sources.';
  this.ready=!this.busy&&!missing&&!!this.plan;
  this.saveButton.setDisabled(!this.ready);
  this.readButton?.setDisabled(!this.ready||!this.plan?.pdf);
  if(this.saveFeedback){
   this.saveFeedback.hidden=this.busy||!missing;
   this.saveFeedback.setText(this.busy?'':missing);
  }
  this.destinationControl?.setDisabled(!!this.busy);
  this.lookupButton?.setDisabled(!!this.busy||this.recordKind!=='reading');
  this.enrichButton?.setDisabled(!!this.busy||this.recordKind!=='reading'||!this.bytes);
  this.sourcePageButton?.setDisabled(!!this.busy||this.recordKind!=='reading'||!this.bytes);
  this.downloadButton?.setDisabled(!!this.busy||this.recordKind!=='reading'||!this.pdfUrl);
 }
 drawSummary(){if(!this.summaryEl)return;this.summaryEl.empty();if(!this.bytes)return;this.summaryEl.createEl('h3',{text:this.fields.title.value||'Title unknown'});this.summaryEl.createEl('p',{text:this.fields.authors.value.split('\n').join(' · ')||'Authors unknown',cls:'research-import-authors'});this.summaryEl.createEl('p',{text:[(this.fields.year.value||'Year unknown')+(this.metadata.bibliographyEvidence?.matchedBy==='exact-pdf-sha256'?' (source page date)':''),this.fields.edition.value||'Version unknown'].join(' · '),cls:'research-meta'});const conflicts=Review.keys.filter(k=>this.fields[k].conflict||this.fields[k].status==='conflicting');if(this.metadata.journal||this.metadata.url){const p=this.summaryEl.createEl('p',{cls:'research-meta'});p.setText([this.metadata.journal,this.metadata.volume,this.metadata.issue?'issue '+this.metadata.issue:'',this.metadata.pages?'pp. '+this.metadata.pages:''].filter(Boolean).join(' · '));const href=Bibliography.httpsLink(this.metadata.url);if(href){const a=p.createEl('a',{text:'Citation source',attr:{href}});a.style.marginLeft='6px';}}this.summaryEl.createEl('p',{text:(this.enrichmentMessage?this.enrichmentMessage+' ':'')+(conflicts.length?'Sources differ — review '+conflicts.join(', ')+' in Details.':Review.keys.every(k=>this.fields[k].status==='verified')?'Matches your saved paper.':'Suggested details — check before saving.'),cls:'research-meta'});}

 draw(){this.drawDestination();for(const [key,c]of Object.entries(this.citationControls||{}))if(c.getValue()!==String(this.metadata[key]||''))c.setValue(String(this.metadata[key]||''));Review.formatSuggestions(this.fields);this.drawSummary();for(const key of Review.keys){const f=this.fields[key],c=this.controls[key];if(!c)continue;if(c.input.value!==f.value)c.input.value=f.value;c.source.setText((f.confirmed?'Confirmed by you':f.conflict||f.status==='conflicting'?'Conflicting sources':f.status==='verified'?'Verified saved file':f.value?'Suggested':'Missing')+' · '+(f.edited?'Your edit':f.source));c.list.empty();for(const a of f.alternatives){const row=c.list.createEl('p');row.createSpan({text:a.source+': '+a.value+' '});this.service.plugin.button(row,'Use this value',()=>{Object.assign(f,{value:a.value,source:a.source,edited:false,confirmed:false,caseChosen:true,conflict:false,status:'suggested'});this.touch();this.draw();});}c.alternatives.style.display=f.alternatives.length?'':'none';}
  this.matchEl.empty();
  const conflict=this.conflict();
  if(this.registry){const agreement=Review.matchingTitle(this.localEvidence?.title,this.registry.title);this.matchEl.createEl('p',{text:'Attached PDF title: '+(this.localEvidence?.title||'Unknown')+'. Identifier record: '+this.registry.title+' · '+(this.registry.edition||'Unspecified edition')+'. PDF title comparison: '+agreement+'.'});}
  if(conflict)this.matchEl.createEl('p',{text:'Page 1 mentions arXiv:'+conflict+', which may be a citation. Check that this PDF is arXiv:'+this.metadata.arxivId+' before confirming.'});
  if(this.registry||conflict){
   new Setting(this.matchEl).setName('This record matches the PDF and version I read')
    .addToggle(c=>nameToggle(c,'This record matches the PDF and version I read').setValue(!!this.sourceMatched).onChange(v=>{this.sourceMatched=v;this.namesConfirmed=false;this.drawButtons();}));
  }
  this.drawButtons();
 }
 async save(read=false){
  if(this.busy)return;
  this.drawButtons();
  if(!this.ready)throw Error('Review the paper details and filename before saving.');
  const reviewed=this.plan,revision=this.revision,meta=this.meta({confirm:true}),bytes=this.bytes;
  const existingPath=this.existingFile?.path,expectedHash=this.expectedHash,projects=[...this.selected],separate=this.separate;
  this.busy=true;
  this.drawButtons();
  try{
   const plan=await this.service.preview(meta,{bytes,existingPath:this.reference?null:existingPath,separate,reference:this.reference});
   if(this.closed)return;
   if(revision!==this.revision||plan.pdf!==reviewed.pdf||plan.reference!==reviewed.reference)throw Error('The import details changed. Check the filename preview again.');
   meta.expectedPreview=plan;
   const result=this.reference
    ?await this.service.updateBibliography({reference:this.reference,expectedRaw:this.expectedRaw,meta,expectedHash:this.localEvidence.fileHash})
    :await this.service.save({meta,bytes,projects,separate,existingPath,expectedHash,allowIncompleteMetadata:!meta.author.length});
   if(this.closed||this.service.closed)return;
   this.close();
   const p=this.service.plugin;
   try{
    const leaf=await p.open(result.reference.path);
    if(read&&!this.reference&&leaf)
     await startReading(p,result,leaf,reviewed.pdf);
   }catch(error){
    if(!p.disposed)new Notice('The paper is in your library. '+error.message+' Use Read PDF from Home to continue.',8000);
    return;
   }
   new Notice(this.reference?'Paper details saved. Your citation key and writing were preserved.':result.duplicate?'Opened the existing paper. Its metadata and filenames were preserved.':'Paper saved with the confirmed metadata and filenames.');
  }catch(error){
   this.status.setText(error.message);
   this.touch();
  }finally{
   this.busy=false;
   this.drawButtons();
  }
 }
 onClose(){this.closed=true;this.generation++;clearTimeout(this.previewTimer);this.service.dialogs.delete(this);}
}

class MovePaperFolderModal extends Modal {
 constructor(service,file){
  super(service.app);
  this.service=service;
  this.file=file;
 }
 onOpen(){
  this.modalEl.addClass('research-dialog');
  this.titleEl.setText('Move paper to folder');
  const meta=this.service.plugin.fields(this.file);
  this.contentEl.createEl('p',{text:meta.title||this.file.basename});
  const kind=this.service.folderKind(meta,this.file.path);
  let destination='',moving=false,confirm;
  const feedback=this.contentEl.createEl('p',{cls:'research-meta',attr:{role:'status'}});
  const setting=new Setting(this.contentEl).setName('Destination folder');
  setting.addDropdown(control=>{
   control.selectEl.setAttribute('aria-label','Destination folder');
   control.addOption('','Choose a folder…');
   for(const path of this.service.paperFolders(kind))control.addOption(path,path);
   control.onChange(path=>{destination=path;confirm.setDisabled(moving||!path);feedback.setText('');});
  });
  new Setting(this.contentEl).addButton(button=>{
   confirm=button.setButtonText('Move PDF and paper note').setCta().setDisabled(true).onClick(async()=>{
    if(!destination||moving)return;
    moving=true;
    confirm.setDisabled(true);
    try{
     const moved=await this.service.moveToFolder(this.file,destination);
     this.close();
     new Notice(moved?'Paper moved to '+destination+'.':'This paper is already in that folder.');
    }catch(error){
     feedback.setText(error.message);
    }finally{
     moving=false;
     confirm.setDisabled(!destination);
    }
   });
  }).addButton(button=>button.setButtonText('Cancel').onClick(()=>this.close()));
 }
}

// The new note may already be open while Obsidian is still indexing its
// properties. Keep both file identities and yield to later user navigation.
async function startReading(p,result,leaf,path){
 const lib=discover(p),ref=result.reference,reference=ref.path;
 const pdf=result.pdf||lib.vault.getAbstractFileByPath(path);
 for(const delay of [0,40,80,160,320,640,900]){
  if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
  if(p.disposed||p.app.workspace.activeLeaf!==leaf||leaf.view.file!==ref)return;
  if(!pdf||discover(p)!==lib||!lib.current(ref,reference)||!lib.current(pdf,path)||!lib.pdf(pdf))
   throw Error('The saved paper moved.');
  const m=p.fields(ref);
  if(!m.source_pdf||!m.source_sha256)continue;
  if(m.source_pdf!==path||!lib.validSources(m)||p.paperInfo(ref,m).file!==pdf)
   throw Error('The saved paper changed.');
  return p.reading.read(ref,path);
 }
 throw Error('Obsidian is still indexing this paper.');
}
module.exports=class PaperImport {
 constructor(plugin){this.plugin=plugin;this.app=plugin.app;this.notified=new Set();this.timers=new Map();this.dialogs=new Set();}
 showImport(file,reference,options){
  if(this.closed)return;
  const dialog=new ImportModal(this,file,reference,options);
  this.dialogs.add(dialog);dialog.open();
 }
 open(file,options){if(file&&!this.eligible(file))throw Error('Choose a PDF inside this library.');this.showImport(file,undefined,options);}
 edit(reference){if(!discover(this.plugin).scope.isReference(reference?.path))throw Error('Choose a library reference.');const m=this.plugin.fields(reference),pdf=discover(this.plugin).scope.paperPDF(m.source_pdf)&&this.app.vault.getAbstractFileByPath(m.source_pdf);if(!pdf)throw Error('The saved PDF is missing.');this.showImport(pdf,reference);}
 moveModal(reference){new MovePaperFolderModal(this,reference).open();}
 folderKind(meta,path){return discover(this.plugin).scope.isPrivate({m:meta,path})?'draft':'reading';}
 async moveToFolder(reference,folder){
  if(this.saving)throw Error('Another paper is being saved.');
  this.saving=true;
  try{
   const plan=await this.plugin.naming.planPaperMove(reference,folder);
   if(!plan.moves.length)return false;
   await this.plugin.naming.apply(plan);
   return true;
  }finally{
   this.saving=false;
  }
 }
 bibtexForRecord(m){
  const meta=Bibliography.fromRecord(m);
  meta.primaryClass=Bibliography.resolvePrimaryClass([m.primary_class],m.bibtex_extras);
  return bibtex(meta,m.citekey||m.id);
 }
 paperRoot(kind){return discover(this.plugin).scope.paperRoot(kind);}
 isPaperFolder(folder,kind){
  const root=this.paperRoot(kind);
  return discover(this.plugin).scope.contains(folder)&&folder.startsWith(root+'/')
   &&(kind==='draft'||!discover(this.plugin).scope.isPrivatePath(folder+'/paper.pdf'))
   &&Array.isArray(this.app.vault.getAbstractFileByPath(folder)?.children);
 }
 paperFolders(kind){
  const root=this.paperRoot(kind);
  return [root,...discover(this.plugin).loaded().map(file=>file.path)
   .filter(folder=>this.isPaperFolder(folder,kind)).sort((a,b)=>a.localeCompare(b))];
 }
 importFolders(meta){
  const draft=meta.recordKind==='draft',root=this.paperRoot(meta.recordKind),referenceRoot=discover(this.plugin).scope.referenceRoot(meta.recordKind);
  const legacy=meta.collection?String(meta.collection):'';
  if(meta.paperFolder!==undefined){
   const folder=meta.paperFolder;
   if(folder!==root&&!this.isPaperFolder(folder,meta.recordKind))throw Error('The selected PDF folder is unavailable. Choose a folder again.');
   const subfolder=folder===root?'':folder.slice(root.length+1);
   return {paperFolder:folder,referenceFolder:subfolder?referenceRoot+'/'+subfolder:referenceRoot,collection:draft?'':subfolder};
  }
  // Inventory imports already supply a collection and may create its folder.
  const subfolder=!draft&&legacy&&legacy!=='Main papers'?safe(legacy,100):'';
  if(subfolder&&(!discover(this.plugin).scope.contains(root+'/'+subfolder)||discover(this.plugin).scope.isPrivatePath(root+'/'+subfolder+'/paper.pdf')))throw Error('Choose a valid reading folder outside Drafts.');
  return {paperFolder:subfolder?root+'/'+subfolder:root,referenceFolder:subfolder?referenceRoot+'/'+subfolder:referenceRoot,collection:legacy};
 }
 importPaths(meta,existingPath){
  const folders=this.importFolders(meta),{paperFolder,referenceFolder}=folders,base=storageName(meta);
  let n=1,pdf,reference;
  do{
   const stem=NamingRules.paperStem(this.app.vault,paperFolder,referenceFolder,base,n++,discover(this.plugin).scope.paths.annotations);
   pdf=paperFolder+'/'+stem+'.pdf';
   reference=referenceFolder+'/'+stem+'.md';
  }while((pdf!==existingPath&&Desktop.lookup(this.app.vault,pdf))||Desktop.lookup(this.app.vault,reference));
  return {...folders,pdf,reference};
 }
 onload(){
  this.plugin.addCommand({id:'review-new-pdfs',name:'Review PDFs added to the vault',callback:()=>this.plugin.run(()=>this.openInbox())});
  const lib=discover(this.plugin),vault=this.app.vault;
  for(const event of ['create','modify'])this.plugin.registerEvent(vault.on(event,file=>this.queuePDF(file)));
  this.plugin.registerEvent(vault.on('delete',lib.watch(file=>this.forgetPDF(file.path))));
  this.plugin.registerEvent(vault.on('rename',lib.watch((file,old)=>{
   this.forgetPDF(old);
   if(file.extension)this.queuePDF(file);
   else if(lib.touches(file.path))for(const child of lib.files())if(child.path.startsWith(file.path+'/'))this.queuePDF(child);
  })));
  this.plugin.register(()=>{this.closed=true;for(const dialog of this.dialogs)dialog.close();for(const timer of this.timers.values())clearTimeout(timer);this.timers.clear();});
  this.app.workspace.onLayoutReady(()=>{
   if(this.closed)return;
   this.ready=(async()=>{
    await this.plugin.projectReady;
    if(this.closed)return;
    await this.ensureTemplate();
    if(this.closed)return;
    const pending=await this.pending();
    if(!this.closed&&pending.length)this.notice(pending.length+' PDFs need metadata confirmation.');
   })();
   this.ready.catch(error=>{if(!this.closed)this.plugin.run(()=>{throw error;});});
  });
 }
 eligible(file){return discover(this.plugin).pdf(file)&&!/(?:^|\/)rl-move-[\da-f]{16}\.pdf$/i.test(file.path);}
 forgetPDF(path){
  for(const items of [this.timers,this.notified])for(const key of items.keys()){
   if(key===path||key.startsWith(path+'/')){
    if(items===this.timers)clearTimeout(items.get(key));
    items.delete(key);
   }
  }
 }
 queuePDF(file,delay=1200){
  if(this.closed||!this.eligible(file))return;
  const path=file.path;
  clearTimeout(this.timers.get(path));
  this.timers.set(path,setTimeout(()=>{
   this.timers.delete(path);
   if(!this.closed&&discover(this.plugin).current(file,path))this.plugin.run(()=>this.notify(file,path));
  },delay));
 }
 async pending(){
  const lib=discover(this.plugin);
  const records=await this.referenceFields(this.plugin.references().filter(f=>lib.scope.contains(f.path)));
  const registered=new Set(Array.from(records.values(),m=>m.source_pdf));
  const files=lib.files().filter(f=>this.eligible(f)&&!registered.has(f.path))
   .sort((a,b)=>a.path.localeCompare(b.path));
  const ignored=this.plugin.pdfAnnotations.data.paperInboxIgnored||{},pending=[];
  const candidates=files.map(f=>[f,f.path]);
  for(const [f,path] of candidates){
   if(this.closed||!lib.current(f,path))continue;
   try{if(!ignored[path]||ignored[path]!==await sha(await this.app.vault.readBinary(f)))pending.push([f,path]);}
   catch{this.notice('Skipped an unreadable PDF. Check '+path+' before importing it.');}
  }
  return pending.filter(([f,path])=>lib.current(f,path)).map(([f])=>f);
 }
 async ignoreDuplicate(file,hash){if(!file)return;(this.plugin.pdfAnnotations.data.paperInboxIgnored ||= {})[file.path]=hash;await this.plugin.pdfAnnotations.deletions.save();}
 notice(text){const content=document.createDocumentFragment();content.append(text+' ');const button=document.createElement('button');button.textContent='Review metadata';button.addEventListener('click',()=>this.plugin.run(()=>this.openInbox()));content.append(button);new Notice(content,9000);}
 async notify(file,path=file.path){
  await this.ready;
  const live=()=>!this.closed&&!this.notified.has(path)&&discover(this.plugin).current(file,path)&&this.eligible(file);
  if(!live())return;
  if(this.saving||this.plugin.naming?.applying){this.queuePDF(file,1500);return;}
  if(!(await this.pending()).includes(file)||!live())return;
  this.notified.add(path);this.notice('New PDF: '+file.name+'.');
 }
 async openInbox(){const files=await this.pending(),modal=new Modal(this.app);modal.onOpen=()=>{modal.modalEl.addClass('research-dialog');modal.titleEl.setText('New PDFs — confirm metadata');modal.contentEl.createEl('p',{text:'Paper notes are created only after Confirm and save. Existing PDFs are registered in place, then given the standard name; they are not copied a second time.'});if(!files.length)modal.contentEl.createEl('p',{text:'Every PDF has a paper record.'});for(const file of files)new Setting(modal.contentEl).setName(file.name).setDesc(file.path).addButton(c=>c.setButtonText('Review metadata').onClick(()=>{modal.close();this.open(file);}));new Setting(modal.contentEl).addButton(c=>c.setButtonText('Close').onClick(()=>modal.close()));};modal.open();}
 async ensureTemplate(){
  const folder=discover(this.plugin).scope.paths.templates,path=folder+'/Paper note.md';
  const writes=libraryWrites(this.plugin);
  await writes.ensureFolder(folder);
  if(!this.app.vault.getAbstractFileByPath(path))await writes.create(path,defaultTemplate);
  const file=this.app.vault.getAbstractFileByPath(path);
  writes.checkFile(file,path);
  return file;
 }
 async paperBody(meta,key){const file=await this.ensureTemplate(),template=(await this.app.vault.read(file)).replace(/\r\n/g,'\n');for(const required of ['{{title}}','{{bibtex}}','```research-library\npaper\n```','```research-library\npaper-annotations\n```'])if(!template.includes(required))throw new Error('Paper note template is missing '+required+'. Restore Templates/Paper note.md before importing.');const values={title:meta.title,authors:authorText(meta.author).replace(/\n/g,'; '),edition:meta.edition,bibtex:bibtex(meta,key)};return PaperLayout.renderTemplate(template,values);}
 async inspect(bytes,name){
  const view=ArrayBuffer.isView(bytes)?new Uint8Array(bytes.buffer,bytes.byteOffset,bytes.byteLength):new Uint8Array(bytes);
  if(Buffer.from(view.subarray(0,1024)).indexOf('%PDF-')<0)throw new Error('The selected file is not a PDF.');
  await loadPdfJs();
  // PDF.js can transfer its buffer. Keep the original import bytes available.
  const doc=await require('./pdf-document')(window.pdfjsLib,view.slice());
  try{
   if(!doc.numPages)throw new Error('The PDF has no pages.');const metadata=await doc.getMetadata(),page=await doc.getPage(1),content=await page.getTextContent(),text=content.items.map(i=>i.str).join(' '),info=metadata.info || {},visible=titlePage(content.items),xmp=metadata.metadata;
   const embedded=clean(info.Title||xmp?.get('dc:title')),xmpAuthors=xmp?.get('dc:creator');
   const embeddedTitle=/^(?:untitled|microsoft word|\S+\.tex$)/i.test(embedded)?'':embedded;
   const fromFile=filenameEvidence(name),pdfTitle=embeddedTitle||visible.title||'';
   const title=preferredTitle(pdfTitle,fromFile.title)||String(name).replace(/\.pdf$/i,'');
   const useFilenameDetails=!pdfTitle||Review.matchingTitle(pdfTitle,fromFile.title)==='agree';
   const byline=bylineSuggestion(info.Author,visible.author,xmpAuthors);
   const pdfAuthors=byline?authors(byline.names.join('\n')):
    info.Author?authors(String(info.Author).replace(/\s*;\s*/g,'\n')):Array.isArray(xmpAuthors)&&xmpAuthors.length?authors(xmpAuthors.join('\n')):visible.author||[];
   const result={title,author:pdfAuthors.length?pdfAuthors:useFilenameDetails?fromFile.author||[]:[],
    year:useFilenameDetails?fromFile.year||'':'',documentYear:visible.year||'',
    metadataSource:'local-pdf',identifier:pageIdentifier(text),
    edition:useFilenameDetails&&fromFile.edition||'Local copy',pageCount:doc.numPages};
   if(!result.year&&visible.year){
    result.year=visible.year;
    result.yearKind='document-date';
   }
   result.reviewFields=Review.evidence(result,'PDF title-page suggestion');
   const fields=result.reviewFields;
   fields.title.source=title===fromFile.title||!pdfTitle?'Local filename':embeddedTitle?'Embedded PDF/XMP':'PDF title page';
   if(byline){
    fields.authors.source=byline.source+' · check separate author names';
    fields.authors.alternatives.push({value:clean(info.Author),source:'Embedded PDF/XMP'});
   }else if(info.Author||xmpAuthors?.length)fields.authors.source='Embedded PDF/XMP';
   else if(!pdfAuthors.length&&result.author.length)fields.authors.source='Local filename';
   if(result.yearKind==='document-date')fields.year.source='Printed document date · confirm the year basis';
   else if(result.year)fields.year.source='Local filename · confirm what this year refers to';
   fields.edition.source=useFilenameDetails&&fromFile.edition?'Local filename':'Default label — choose the edition you read';
   Review.merge(fields,{title:visible.title,author:visible.author},'PDF title page',{overwrite:false});
   for(const [value,source] of [[fromFile.title,'Local filename'],[embeddedTitle,'Embedded PDF/XMP']]){
    if(value&&value!==fields.title.value&&!fields.title.alternatives.some(a=>a.value===value))fields.title.alternatives.push({value,source});
   }
   result.fileHash=await sha(bytes);const exact=this.plugin.references().filter(f=>{const m=this.plugin.fields(f),d=this.plugin.pdfAnnotations.data;return m.source_sha256===result.fileHash||d.pdfStates?.[m.source_pdf]?.currentHash===result.fileHash||d.pdfRevisions?.[m.source_pdf]?.currentHash===result.fileHash;});if(exact.some(file=>discover(this.plugin).scope.isPrivate({file,m:this.plugin.fields(file)})))result.localOnly=true;
   if(exact.length===1){const f=exact[0],m=this.plugin.fields(f);result.existingReference=f.path;Object.assign(result,Bibliography.fromRecord(m));result.yearChoiceConfirmed=!!m.year_choice_confirmed;if(!m.bibliography_version){const prior=PaperLayout.bibtex(await this.app.vault.read(f));if(prior){const savedBib=Bibliography.cached(prior);result.bibtexExtras=savedBib.extras;result.bibtexType=savedBib.type;}}const saved={title:m.title,author:m.author,year:m.issued?.['date-parts']?.[0]?.[0]||m.year||'',edition:m.pdf_version,yearKind:m.year_kind||'unknown'};if(m.metadata_status==='checked'||m.import_review?.confirmed){Object.assign(result,saved);Review.merge(result.reviewFields,saved,'Confirmed library record: '+f.path,{verified:true});for(const key of Review.keys)if(!Review.evidence(saved,'')[key].value)result.reviewFields[key]={value:'',source:'Confirmed unknown in saved record',status:'verified',alternatives:[],confirmed:false};}}
   return result;
  }finally{await doc.destroy();}
 }
 async enrich(local){
  if(local.recordKind!=='reading'||discover(this.plugin).scope.isPrivate(local))return {message:'Metadata stays local until classified as a reading source.'};
  const evidence=(meta,source)=>({...meta,bibliographyEvidence:{source,matchedBy:'title-and-authors',checkedAt:new Date().toISOString(),pdfHash:local.fileHash},edition:meta.arxivId?meta.edition:local.edition||meta.edition});
  if(local.identifier){try{const meta=await this.lookup(local.identifier);if(Bibliography.sameWork(local,meta))return {meta:evidence(meta,meta.metadataSource)};}catch{}
  }
  if(Bibliography.norm(local.title).length<16||!local.author?.length)return {message:'Basic citation only. Add an identifier or official source page to find more details.'};
  const query=local.title+' '+Bibliography.names(local.author).join(' ');
  try{const source='https://api.crossref.org/works?rows=5&query.bibliographic='+encodeURIComponent(query),r=await this.get(source,{},8000),items=r.json?.message?.items||[],matches=items.map(c=>Bibliography.fromCSL(c,source)).filter(m=>Bibliography.sameWork(local,m));
   if(matches.length===1){const meta=matches[0];return {meta:evidence(meta,source)};}
   if(matches.length>1)return {message:'Several matching bibliographic records found. Use an exact DOI or official source page.'};
  }catch{}
  // arXiv title search is used only after an identifier/Crossref search has no exact match.
  try{const delay=3000-(Date.now()-(this.lastArxiv||0));if(delay>0)await new Promise(r=>setTimeout(r,delay));this.lastArxiv=Date.now();const source='https://export.arxiv.org/api/query?search_query='+encodeURIComponent('ti:"'+local.title.replace(/["\\]/g,' ')+'"')+'&max_results=3',r=await this.get(source,{},8000),doc=new DOMParser().parseFromString(r.text,'application/xml'),matches=[];
   for(const entry of doc.getElementsByTagName('entry')){const text=k=>clean(entry.getElementsByTagName(k)[0]?.textContent),id=text('id').split('/abs/')[1],meta={title:text('title'),author:[...entry.getElementsByTagName('author')].map(a=>({literal:clean(a.getElementsByTagName('name')[0]?.textContent)})),arxivId:id,year:text('published').slice(0,4),yearKind:'preprint',url:'https://arxiv.org/abs/'+id,metadataSource:source};if(Bibliography.sameWork(local,meta)&&/v\d+$/.test(id))matches.push(meta);}
   // Title-only discovery does not establish which arXiv version a PDF contains.
   if(matches.length)return {message:'An arXiv record exists, but the PDF version is unconfirmed. Use its exact version link to load citation details.'};
  }catch{}
  return {message:'Basic citation only. No exact indexed match found; an official source page can supply report details.'};
 }
 async sourcePage(url,local){
  if(local.recordKind!=='reading'||discover(this.plugin).scope.isPrivate(local))throw Error('Source lookups require a reading-source classification.');
  const page=await this.get(url,{},15000),source=page.url||url,info=Bibliography.pageInfo(page.text,source);if(!info.pdfLinks.length)throw Error('No linked PDF was found. Use a publisher page that links directly to this paper.');
  const acceptable=new Set([local.fileHash]);if(local.existingReference){const m=this.plugin.fields(this.app.vault.getAbstractFileByPath(local.existingReference));if(m.source_sha256)acceptable.add(m.source_sha256);}
  for(const pdfUrl of info.pdfLinks.slice(0,4)){try{const r=await this.get(pdfUrl,{},15000);if(r.arrayBuffer.byteLength>30*1024*1024)continue;const hash=await sha(r.arrayBuffer);if(!acceptable.has(hash))continue;return {title:local.title,author:local.author,year:info.year,yearKind:info.year?'document-version':'unknown',url:pdfUrl,metadataSource:source,bibliographyEvidence:{source,pdfUrl,matchedBy:'exact-pdf-sha256',pdfHash:hash,date:info.date,dateKind:'online-posting',checkedAt:new Date().toISOString()}};}catch{}
  }
  throw Error('The page does not link to this exact PDF. No metadata was applied.');
 }
 async previewUpdate(reference,meta){
  const raw=await this.app.vault.read(reference),m=parseYaml(raw.match(yamlHeader)?.[1]||'')||{},pdf=this.app.vault.getAbstractFileByPath(m.source_pdf);if(!pdf)throw Error('Saved PDF is missing.');
  if(discover(this.plugin).scope.root)discover(this.plugin).requirePDF(pdf);
  return {pdf:pdf.path,reference:reference.path,update:true,message:'Use Preview naming changes on Home to update filenames.'};
 }
 async updateBibliography({reference,meta,expectedRaw,expectedHash}){
  if(this.saving)throw Error('A paper is already being saved.');this.saving=true;
  let original,written,changed=false;
  try{
   for(const leaf of discover(this.plugin).editors(this.app.workspace))await leaf.view.save?.();
   original=await this.app.vault.read(reference);if(original!==expectedRaw)throw Error('Your paper note changed. Reopen Update bibliography to preserve the latest writing.');
   const old=parseYaml(original.match(yamlHeader)?.[1]||'')||{},pdf=this.app.vault.getAbstractFileByPath(old.source_pdf);if(!pdf||!discover(this.plugin).scope.importablePDF(pdf.path)||await sha(await this.app.vault.readBinary(pdf))!==expectedHash)throw Error('The PDF changed. Reopen Update bibliography.');
   if(!meta.importReview?.confirmed||meta.importReview.fileHash!==expectedHash)throw Error('Confirm the current metadata and attached PDF.');
   if(meta.importReview.identifier&&!meta.importReview.sourceMatchConfirmed)throw Error('Confirm the identifier matches your PDF version.');
   for(const key of Review.keys)if(meta.importReview.fields[key]?.value!==Review.evidence(meta,'')[key].value)throw Error('Metadata changed after confirmation.');
   if(!meta.title?.trim()||!meta.edition?.trim()||meta.year&&!/^\d{4}$/.test(String(meta.year)))throw Error('Check the title, edition and year.');
   if(meta.year&&(!meta.yearKind||meta.yearKind==='unknown'))throw Error('Choose a year basis.');
   const expected=await this.previewUpdate(reference,meta);if(meta.expectedPreview&&(expected.pdf!==meta.expectedPreview.pdf||expected.reference!==meta.expectedPreview.reference))throw Error('The filename preview changed. Review it again.');
   const priorBib=Bibliography.cached(PaperLayout.bibtex(original)||''),allExtras={...priorBib.extras,...old.bibtex_extras,...meta.bibtexExtras};
   const extras=Object.fromEntries(Object.entries(allExtras).filter(([key])=>key.toLowerCase()!=='primaryclass'));
   const changedArxiv=!!old.arxiv_id&&changedArxivId(old.arxiv_id,meta.arxivId);
   const primaryClass=changedArxiv
    ?Bibliography.resolvePrimaryClass(meta.primaryClassFromCurrentLookup?[meta.primaryClass]:[])
    :Bibliography.resolvePrimaryClass([old.primary_class,...(priorBib.primaryClassValues||[]).map(item=>item.raw),
     meta.primaryClass],old.bibtex_extras,meta.bibtexExtras);
   meta={...meta,primaryClass,bibtexType:meta.bibtexType||old.bibtex_type||priorBib.type,bibtexExtras:extras};
   const next={...old,...Bibliography.fields(meta),...(meta.journal&&old.record_kind!=='draft'?{type:'article-journal'}:{}),title:meta.title,author:meta.author,pdf_version:meta.edition,metadata_status:'checked',metadata_source:meta.metadataSource||old.metadata_source,import_review:meta.importReview,metadata_unknown_fields:Review.keys.filter(k=>!meta.importReview.fields[k]?.value),year_kind:meta.yearKind||'unknown'};
   if(primaryClass)next.primary_class=primaryClass;else if(changedArxiv)delete next.primary_class;
   for(const [key,target]of [['journal','container-title'],['volume','volume'],['issue','issue'],['pages','page'],['publisher','publisher'],['doi','DOI'],['url','URL']])if(meta[key]==='')delete next[target];
   delete next.year;
   if(meta.year)next.issued=String(old.issued?.['date-parts']?.[0]?.[0])===String(meta.year)?old.issued:{'date-parts':[[Number(meta.year)]]};else delete next.issued;
   // Source IDs, citation aliases, memberships and personal Markdown are retained verbatim.
   const generated=this.bibtexForRecord(next);
   written=libraryWrites.rewriteHeader(original,fm(next),(body,eol)=>{
    if(old.title&&old.title!==meta.title){
     body=body.replace(/^((?:\r?\n)*)# ([^\r\n]+)/,(heading,space,title)=>title.trim()===old.title?space+'# '+meta.title:heading);
    }
    return PaperLayout.upsertBibtex(body,generated,eol);
   });
   await libraryWrites(this.plugin).replace(reference,original,written);changed=true;for(let i=0;i<80;i++){const cached=this.plugin.fields(reference);if(Object.entries(next).every(([k,v])=>JSON.stringify(cached[k])===JSON.stringify(v)))break;await new Promise(r=>setTimeout(r,50));}
   await this.plugin.searchReview.indexFile(reference);
   return {reference,pdf,updated:true};
  }catch(e){if(changed&&this.app.vault.getAbstractFileByPath(reference.path)===reference&&!/Recovery needs/.test(e.message))await libraryWrites(this.plugin).replace(reference,written,original);throw e;}
  finally{this.saving=false;}
 }
 async get(url,headers={},timeout=30000){
  const response=await publicDownload(url,headers,timeout);
  if(response.status<200||response.status>=300){const error=new Error('Could not retrieve this item (HTTP '+response.status+'). You can attach a PDF and enter its metadata manually.');error.status=response.status;throw error;}return response;
 }
 async lookup(value){
  const item=identifier(value);
  if(item.type==='doi'){
   const url='https://doi.org/'+item.id.split('/').map(encodeURIComponent).join('/'),response=await this.get(url,{Accept:'application/vnd.citationstyles.csl+json'});
   const invalid='Could not read the DOI metadata. Check the identifier or enter the details manually.';
   let c;
   try{c=response.json;}catch{throw Error(invalid);}
   const title=Array.isArray(c?.title)?c.title[0]:c?.title;
   if(typeof title!=='string'||!title.trim())throw Error(invalid);
   // A failed display after applying the registry would leave a partial edit.
   const validAuthor=author=>typeof author==='string'||(author&&typeof author==='object'&&!Array.isArray(author)&&
    ['literal','family','given'].every(key=>author[key]==null||typeof author[key]==='string'));
   if(c.author!=null&&(!Array.isArray(c.author)||!c.author.every(validAuthor)))throw Error(invalid);
   for(const value of [c.DOI,c.doi]){
    if(value==null||value==='')continue;
    let returned;
    if(typeof value!=='string')throw Error(invalid);
    try{returned=identifier(value);}catch{throw Error(invalid);}
    if(returned.type!=='doi'||returned.id.toLowerCase()!==item.id.toLowerCase())
     throw Error('The registry returned a different DOI. Check the identifier before importing.');
   }
   const meta=Bibliography.fromCSL(c,url);
   if(!meta.title)throw Error(invalid);
   return {...meta,doi:item.id,url,edition:'Journal version',identifier:item.id};
  }
  const delay=3000-(Date.now()-(this.lastArxiv || 0));if(delay>0)await new Promise(resolve=>setTimeout(resolve,delay));this.lastArxiv=Date.now();
  const source='https://export.arxiv.org/api/query?id_list='+encodeURIComponent(item.id);let response;
  try{response=await this.get(source);}catch(error){if(![429,500,502,503,504].includes(error.status))throw error;return this.lookupArxivPage(item.id);}
  const xml=new DOMParser().parseFromString(response.text,'application/xml'),entry=xml.getElementsByTagName('entry')[0],text=tag=>clean(entry?.getElementsByTagName(tag)[0]?.textContent);
  if(!entry||xml.getElementsByTagName('parsererror').length||!text('title')||text('title')==='Error')throw new Error('arXiv did not return a paper for that identifier.');
  if(!/v\d+$/i.test(text('id')))throw Error('arXiv did not identify a specific PDF version.');
  const id=matchArxiv(item.id,text('id'));
  const names=Array.from(entry.getElementsByTagName('author')).map(author=>clean(author.getElementsByTagName('name')[0]?.textContent)),date=text('published');
  const authorData=metadataAuthors(names),primary=entry.getElementsByTagNameNS?.('http://arxiv.org/schemas/atom','primary_category')[0]||entry.getElementsByTagName('arxiv:primary_category')[0],primaryClass=Bibliography.primaryClass(primary?.getAttribute('term'));
  return {title:text('title'),...authorData,year:date.slice(0,4),arxivId:id,...(primaryClass?{primaryClass}:{}),url:'https://arxiv.org/abs/'+id,pdfUrl:'https://arxiv.org/pdf/'+id,edition:'arXiv v'+id.match(/v(\d+)$/)[1],metadataSource:source,identifier:id,yearKind:'preprint'};
 }
 async lookupArxivPage(requested){
  const source='https://arxiv.org/abs/'+requested,response=await this.get(source),doc=new DOMParser().parseFromString(response.text,'text/html'),meta=name=>clean(doc.querySelector('meta[name="'+name+'"]')?.getAttribute('content'));
  const title=meta('citation_title'),names=Array.from(doc.querySelectorAll('meta[name="citation_author"]')).map(el=>el.getAttribute('content'));
  let id=requested;
  for(const claim of [response.url,meta('citation_arxiv_id'),meta('citation_pdf_url')]){
   if(claim)id=matchArxiv(id,claim);
  }
  if(!/v\d+$/.test(id)){
   const history=doc.querySelector('.submission-history')?.textContent||'';
   const versions=[...history.matchAll(/\[v(\d+)\]/g)].map(m=>Number(m[1])).filter(v=>v>0&&Number.isSafeInteger(v));
   if(!versions.length)throw Error('Could not identify the PDF version. Use an arXiv link ending in v1, v2, etc.');
   id=requested+'v'+Math.max(...versions);
  }
  if(!title||!names.length)throw new Error('Could not read this arXiv record. Attach the PDF and enter its metadata manually.');
  const authorData=metadataAuthors(names),primaryClass=Bibliography.primaryClass(meta('citation_arxiv_primary_category'));
  return {title,...authorData,year:meta('citation_date').slice(0,4),arxivId:id,...(primaryClass?{primaryClass}:{}),url:'https://arxiv.org/abs/'+id,pdfUrl:'https://arxiv.org/pdf/'+id,edition:'arXiv v'+id.match(/v(\d+)$/)[1],metadataSource:'https://arxiv.org/abs/'+id,identifier:id,yearKind:'preprint'};
 }
 async preview(meta,{bytes,existingPath,separate=false,reference}={}){
  if(reference)return this.previewUpdate(reference,meta);
  const refs=this.plugin.references(),hash=bytes?await sha(bytes):null,fields=f=>this.plugin.fields(f);const prior=hash?refs.find(f=>{const m=fields(f),d=this.plugin.pdfAnnotations.data;return m.source_sha256===hash||d.pdfStates?.[m.source_pdf]?.currentHash===hash||d.pdfRevisions?.[m.source_pdf]?.currentHash===hash;}):null;
  if(prior)return {pdf:fields(prior).source_pdf,reference:prior.path,duplicate:true,message:'Exact duplicate: reuse this saved paper and retain its metadata, citation key and filenames. Import edits do not overwrite the existing record.'};
  const {pdf,reference:note}=this.importPaths(meta,existingPath);
  return {pdf,reference:note,duplicate:false,message:'Authors - Year - Title - Version. The PDF and paper note share a name. Unknown author/year are explicitly shown as Unattributed/Undated.'};
 }
 async save(input){
  if(this.saving)throw new Error('A paper is already being saved.');this.saving=true;
  try{return await this.savePaper(input);}finally{this.saving=false;}
 }
 async saveLocalFile(filename,input){
  // Inventory paths can change between discovery and import. Bound the read
  // to the opened regular file, even if another process appends to it.
  const {promises:fs,constants}=require('fs'),limit=512*1024*1024;
  const before=await fs.lstat(filename);
  if(!before.isFile()||before.nlink!==1)throw Error('Choose a regular PDF file without symbolic or hard links.');
  if(!before.size||before.size>limit)throw Error('Inventory PDFs must be nonempty and at most 512 MiB.');
  const unchanged=stat=>stat.isFile()&&['dev','ino','nlink','size','mtimeMs','ctimeMs'].every(k=>stat[k]===before[k]);
  const changed=()=>Error('The source PDF changed during import. Refresh the inventory.');
  const handle=await fs.open(filename,constants.O_RDONLY|(constants.O_NOFOLLOW||0)|(constants.O_NONBLOCK||0));
  let buffer;
  try{
   if(!unchanged(await handle.stat()))throw changed();
   buffer=new ArrayBuffer(before.size);
   const data=new Uint8Array(buffer);
   for(let offset=0;offset<data.length;){
    const {bytesRead}=await handle.read(data,offset,data.length-offset,offset);
    if(!bytesRead)throw changed();
    offset+=bytesRead;
   }
   if(!unchanged(await handle.stat())||!unchanged(await fs.lstat(filename)))throw changed();
  }finally{await handle.close();}
  if(input.expectedSha256&&await sha(buffer)!==input.expectedSha256)throw new Error('The source PDF changed after the inventory. Refresh its metadata before importing.');
  return this.save({...input,bytes:buffer});
 }
 async referenceFields(files,{saving=false}={}){
  const problem=path=>{
   const message='Cannot check duplicates or citation keys in '+path+'. Check its file and properties.';
   if(saving)throw Error(message);
   this.notice(message);
  };
  // Bound concurrent vault reads even for a large library on a synced disk.
  const fields=new Map();
  for(let i=0;i<files.length;i+=16){
   await Promise.all(files.slice(i,i+16).map(async file=>{
    const path=file.path;
    if(!discover(this.plugin).scope.contains(path))throw Error('A paper moved outside the library. Review the import again.');
    let text;
    try{text=await this.app.vault.read(file);}catch{return problem(path);}
    if(file.path!==path)throw Error('A paper moved. Review the import again.');
    const header=text.match(yamlHeader);
    // A dedicated References folder can also contain ordinary Markdown.
    if(!header||header.index!==0){
     const cached=this.plugin.fields?.(file);
     if(/^\uFEFF?---[ \t]*(?:\r?\n|$)/.test(text)||cached?.source_pdf||cached?.citekey||cached?.id)return problem(path);
     fields.set(path,{});return;
    }
    let record;
    try{record=parseYaml(header[1]);}catch{return problem(path);}
    if(!record||typeof record!=='object'||Array.isArray(record))return problem(path);
    fields.set(path,record);
   }));
  }
  return fields;
 }
 async samePdf(file,path,hash){
  const vault=this.app.vault;
  const current=()=>file.path===path&&vault.getAbstractFileByPath(path)===file;
  return current()&&await sha(await vault.readBinary(file))===hash&&current();
 }
 async rollbackPdf(file,path,hash,referencePath,original){
  const vault=this.app.vault;
  if(!await this.samePdf(file,path,hash)||vault.getAbstractFileByPath(referencePath))return false;
  if(original){
   if(vault.getAbstractFileByPath(original))return false;
   await libraryWrites(this.plugin).moveIncoming(file,original,true);
  }else await libraryWrites(this.plugin).rollback(file);
  return true;
 }
 async savePaper({meta,bytes,projects=[],separate=false,allowIncompleteMetadata=false,existingPath,expectedHash}){
  meta={...meta,title:clean(meta.title),edition:clean(meta.edition),year:clean(meta.year)};
  if(meta.importReview){if(!meta.importReview.confirmed)throw Error('Metadata confirmation is incomplete.');if(meta.importReview.identifier&&!meta.importReview.sourceMatchConfirmed)throw Error('Confirm that the identifier record matches the PDF/version.');if(meta.year&&(!meta.yearKind||meta.yearKind==='unknown'))throw Error('Choose the basis for the year.');for(const key of Review.keys)if(meta.importReview.fields?.[key]?.value!==Review.evidence(meta,'')[key].value)throw Error('Metadata changed after confirmation.');if(meta.importReview.fileHash&&bytes&&await sha(bytes)!==meta.importReview.fileHash)throw Error('PDF changed after confirmation.');}
  if(meta.year&&!/^\d{4}$/.test(meta.year))throw new Error('Use a four-digit publication year, or leave it blank when unknown.');
  if(projects.some(id=>!this.plugin.projects.all().some(p=>p.id===id)))throw new Error('Choose an existing project.');
  const existing=this.plugin.references(),savedFields=await this.referenceFields(existing,{saving:true});
  const fields=f=>savedFields.get(f.path)||{};
  const existingFile=existingPath?this.app.vault.getAbstractFileByPath(existingPath):null;if(existingPath&&(!this.eligible(existingFile)||await sha(await this.app.vault.readBinary(existingFile))!==expectedHash))throw new Error('The incoming PDF changed or moved. Reopen Review new PDFs to check its latest metadata.');
  if(existingPath&&discover(this.plugin).scope.isPrivatePath(existingPath)&&meta.recordKind!=='draft')throw Error('This PDF belongs to a private folder. Import it as a draft.');
  // Pinned identifier lookup can recognize an already annotated local copy
  // before downloading its original PDF again.
  if(!bytes&&meta.arxivId){const prior=existing.find(f=>fields(f).arxiv_id===meta.arxivId || fields(f).URL==='https://arxiv.org/abs/'+meta.arxivId);if(prior&&!separate){await this.plugin.projects.assign(prior,[...new Set([...this.plugin.projects.ids(fields(prior)),...projects])]);return {reference:prior,duplicate:true};}}
  if(!bytes){
   if(!meta.pdfUrl)throw new Error('Choose the downloaded PDF for this paper, or enter its public PDF link.');
   if(meta.recordKind!=='reading'||discover(this.plugin).scope.isPrivate(meta))throw Error('Choose a local PDF. Only public reading sources can be downloaded.');
   bytes=(await this.get(meta.pdfUrl)).arrayBuffer;
  }
  const preview=await this.inspect(bytes,meta.title+'.pdf');
  const hash=await sha(bytes),conflict=arxivConflict(meta.arxivId,preview.identifier),review=meta.importReview;
  if(conflict&&!(review?.sourceMatchConfirmed&&review.fileHash===hash&&review.identifier===meta.arxivId&&review.pageArxivId===conflict))
   throw Error('Page 1 mentions arXiv:'+conflict+'. Confirm the PDF matches arXiv:'+meta.arxivId+' before saving.');
  if(existingFile&&hash!==expectedHash)throw new Error('The PDF preview is out of date. Reopen Review new PDFs.');const match=existing.find(f=>{const m=fields(f),data=this.plugin.pdfAnnotations.data;return m.source_sha256===hash||data.pdfRevisions?.[m.source_pdf]?.currentHash===hash||data.pdfStates?.[m.source_pdf]?.currentHash===hash;});
  if(match){if(meta.expectedPreview&&meta.expectedPreview.reference!==match.path)throw Error('Duplicate identity changed; refresh the filename preview.');await this.plugin.projects.assign(match,[...new Set([...this.plugin.projects.ids(fields(match)),...projects])]);await this.ignoreDuplicate(existingFile,hash);return {reference:match,duplicate:true};}
  if(!meta.title||!meta.edition||!meta.author?.length&&!allowIncompleteMetadata)throw new Error('Enter a title, at least one author, and a version label.');
  const same=existing.find(f=>{const m=fields(f);return meta.arxivId&&(m.arxiv_id===meta.arxivId||m.URL==='https://arxiv.org/abs/'+meta.arxivId)||meta.doi&&String(m.DOI || '').toLowerCase()===meta.doi.toLowerCase()&&m.pdf_version===meta.edition;});
  if(same&&!separate)throw new Error('This version is already in your library, but this PDF has different bytes. Open the existing paper, or enable “Keep a separate copy” to preserve both.');
  const family=meta.author?.[0]?.family || meta.author?.[0]?.literal || 'Unattributed';
  let key=(safe(family).replace(/[^A-Za-z0-9]/g,'') || 'Paper')+(meta.year || 'Undated')+(meta.title.match(/[A-Za-z]{3,}/)?.[0] || 'Paper')+(meta.arxivId?.match(/v\d+$/)?.[0] || '');let candidate=key,n=2;while(existing.some(f=>(fields(f).citekey || fields(f).id)===candidate))candidate=key+n++;key=candidate;
  const {collection,paperFolder,referenceFolder,pdf:pdfPath,reference:referencePath}=this.importPaths(meta,existingPath);
  if(meta.expectedPreview&&(meta.expectedPreview.pdf!==pdfPath||meta.expectedPreview.reference!==referencePath))throw Error('Filename preview is stale. Review it again.');
  for(const folder of [paperFolder,referenceFolder])await libraryWrites(this.plugin).ensureFolder(folder);
  const body=await this.paperBody(meta,key);
  const current=this.importPaths(meta,existingPath);
  if(current.pdf!==pdfPath||current.reference!==referencePath)throw Error('The destination changed while saving. Review the filename preview again.');
  if(existingFile&&!await this.samePdf(existingFile,existingPath,hash))
   throw Error('The incoming PDF changed or moved. Review it again.');
  let created,moved=false,reference;
  try{
   if(existingFile){
    created=existingFile;
    if(pdfPath!==existingPath){
     await libraryWrites(this.plugin).moveIncoming(existingFile,pdfPath);
     moved=true;
    }
   }else created=await libraryWrites(this.plugin).createPaper(pdfPath,bytes);
   if((moved||!existingFile)&&!await this.samePdf(created,pdfPath,hash))
    throw Error('The saved PDF changed. Review it before linking a paper note.');
   const date=meta.year?{'date-parts':[[Number(meta.year)]]}:undefined,fields={type:meta.recordKind==='draft'?'research-draft':meta.journal?'article-journal':'article',record_kind:meta.recordKind || 'reading',id:key,citekey:key,title:meta.title,author:meta.author || [],projects,project:projects[0] || null,reading_status:'unread',source_pdf:pdfPath,source_sha256:hash,attachment:['[['+pdfPath+']]'],pdf_version:meta.edition,page_count:preview.pageCount,metadata_status:meta.importReview?.confirmed?'checked':'needs-review',...(meta.importReview?{import_review:meta.importReview,metadata_unknown_fields:Review.keys.filter(k=>!meta.importReview.fields?.[k]?.value),year_kind:meta.yearKind||'unknown'}:{}),metadata_source:meta.metadataSource || 'manual',imported_at:new Date().toISOString()};Object.assign(fields,Bibliography.fields(meta));if(collection)fields.collection=collection;if(meta.originalRelativePath)fields.original_relative_path=meta.originalRelativePath;if(meta.recordKind==='draft')fields.local_processing_only=true;if(date)fields.issued=date;if(meta.url)fields.URL=meta.url;if(meta.doi)fields.DOI=meta.doi;if(meta.arxivId)fields.arxiv_id=meta.arxivId;if(meta.journal)fields['container-title']=meta.journal;
   reference=await libraryWrites(this.plugin).create(referencePath,fm(fields)+body);return {reference,pdf:created,duplicate:false};
  }catch(error){
   if(created&&(moved||!existingFile)){
    const rolledBack=await this.rollbackPdf(created,pdfPath,hash,referencePath,existingPath).catch(()=>false);
    if(!rolledBack)throw Error(error.message+' Cleanup paused. Check the PDF and paper note before retrying.',{cause:error});
   }
   throw error;
  }
 }
};
module.exports.identifier=identifier;module.exports.authors=authors;module.exports.bibtex=bibtex;module.exports.storageName=storageName;

module.exports.publicAddress=publicAddress;
module.exports.startReading=startReading;
