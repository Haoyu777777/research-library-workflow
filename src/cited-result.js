const {Modal,Notice,parseYaml}=require('obsidian');
const discover=require('./library-discovery');
const header=require('./front-matter');
const Layout=require('./result-layout');
const Status=require('./result-status');
const Locator=require('./citation-locator');
const Format=require('./tex-format');
const {submitOnEnter}=require('./accessibility');

const changed='The statement or source changed. Reopen the saved result before copying.';
function snippet(statement,key,locator){
 if(!/^[\w.:+/-]+$/.test(key))throw Error('Review this paper’s citation key first.');
 const tex=Format.latex(statement).trim();
 if(!tex)throw Error('Write a source statement before copying it.');
 const end=/(\$\$|\\\]|\\end\{[^}]+\})$/.test(tex)?'\n\n':'~';
 return tex+end+Locator.format(key,locator);
}
async function read(p,file){
 const lib=discover(p),path=file.path;
 if(!lib.scope.under(path,'results')||!lib.current(file,path))throw Error(changed);
 const ref=p.referenceFor(path);
 if(!ref||!lib.scope.isReference(ref.path))throw Error('Reconnect this result to a unique source paper first.');
 const refPath=ref.path;
 const revisions=[file,ref].map(f=>[f.stat.mtime,f.stat.size]);
 const check=()=>{
  if(p.disposed||discover(p)!==lib||!lib.current(file,path)||!lib.current(ref,refPath)||p.referenceFor(path)!==ref||
     [file,ref].some((f,i)=>f.stat.mtime!==revisions[i][0]||f.stat.size!==revisions[i][1]))throw Error(changed);
 };
 check();
 const [raw,paper]=await Promise.all([file,ref].map(f=>p.app.vault.read(f)));
 check();
 const m=parseYaml(raw.match(header)?.[1]||''),r=parseYaml(paper.match(header)?.[1]||'');
 if(m?.type!=='research-result'||m.selection!=='accepted'||!r||!lib.validSources(m)||!lib.validSources(r)||
   lib.scope.isPrivate({file,m})||lib.scope.isPrivate({file:ref,m:r}))
  throw Error('Use a saved result from a reading source. Private drafts stay out of this export.');
 if(!m.source_sha256||m.source_sha256!==r.source_sha256||!m.source_pdf||m.source_pdf!==r.source_pdf)
  throw Error('The paper edition does not match this statement. Review the original passage first.');
 const statement=Layout.published(raw);
 if(!statement||Status.transcriptionState(m,statement)!=='checked')
  throw Error('Compare the published statement with the original passage, then choose “I checked the transcription” on the result.');
 const key=r.citekey||r.id,bib=await p.bibtexFor(ref,{forExport:true});
 check();
 if(!key||bib.match(/^\s*@[\w-]+\s*[{(]\s*([^,\s]+)\s*,/)?.[1]!==key)
  throw Error('The BibTeX key differs from the paper. Review its citation details.');
 // Editor changes can precede the file event, including a local-only flag.
 for(const leaf of p.app.workspace.getLeavesOfType('markdown')){
  const view=leaf.view;
  if(view.file!==file&&view.file!==ref||view.getMode?.()!=='source'||!view.editor)continue;
  const saved=view.file===file?raw:paper;
  if(view.editor.getValue().replace(/\r\n/g,'\n')!==saved.replace(/^\uFEFF/,'').replace(/\r\n/g,'\n'))throw Error(changed);
 }
 return {statement,key,bib,refPath,title:r.title||ref.basename,page:m.source_page||'',adapted:m.result_usage==='adaptation'};
}
class CitedResult extends Modal{
 constructor(p,file,initial){super(p.app);this.p=p;this.file=file;this.initial=initial;}
 onOpen(){
  const el=this.contentEl,{p,initial}=this;
  this.titleEl.setText('Copy statement with citation');
  this.modalEl.addClass('rl-cited');
  el.createEl('strong',{text:initial.title});
  el.createDiv({cls:'research-meta',text:[initial.page?'PDF p. '+initial.page:'',initial.adapted?'Published statement only. Your proposed version stays in the result.':'Checked transcription of the source statement.'].filter(Boolean).join(' · ')});
  const field=el.createEl('label');
  field.createSpan({text:'Theorem or printed page (optional)'});
  const locator=field.createEl('input',{attr:{type:'text',placeholder:'Theorem 2.3 or p. 17'}});
  const preview=el.createEl('textarea',{attr:{rows:'6',readonly:'','aria-label':'LaTeX with citation'}});
  const msg=el.createDiv({cls:'rl-quick-error',attr:{role:'alert'}});
  const actions=el.createDiv({cls:'research-actions'});
  let busy=false;
  const copy=async bib=>{
   if(busy)return;
   busy=true;
   locator.disabled=latex.disabled=entry.disabled=true;
   try{
    const next=await read(p,this.file);
    if(this.closed||p.disposed)return;
    if(JSON.stringify(next)!==JSON.stringify(initial))throw Error(changed);
    await navigator.clipboard.writeText(bib?next.bib:snippet(next.statement,next.key,locator.value));
    if(!this.closed)new Notice(bib?'BibTeX copied.':'Statement and citation copied.');
   }catch(error){if(!this.closed)msg.setText(error.message);}
   finally{busy=false;locator.disabled=entry.disabled=latex.disabled=false;}
  };
  const latex=p.button(actions,'Copy LaTeX',()=>copy(false),true);
  const entry=p.button(actions,'Copy BibTeX',()=>copy(true));
  p.button(actions,'Done',()=>this.close());
  locator.oninput=()=>{
   try{preview.value=snippet(initial.statement,initial.key,locator.value);msg.empty();latex.disabled=false;}
   catch(e){preview.value='';msg.setText(e.message);latex.disabled=true;}
  };
  locator.oninput();submitOnEnter(locator,latex);
 }
 onClose(){this.closed=true;this.contentEl.empty();}
}
async function open(p,file){
 const initial=await read(p,file);
 if(!p.disposed)new CitedResult(p,file,initial).open();
}
module.exports={open,read,snippet};
