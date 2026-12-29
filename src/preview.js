const {Notice,loadPdfJs}=require('obsidian');
const discover=require('./library-discovery');
const typeset=require('./proof-math').typeset;
const ResultLayout=require('./result-layout');
function previewBlocks(e,{omitQuestion=false}={}){
 const blocks=[],seen=new Set(),parts=e.parts||{};
 function add(label,value){
  if(typeof value!=='string')return;
  const text=value.replace(/^```(?:research-library|bibtex)[^\n]*\n[\s\S]*?^```\s*$/gm,'')
   .replace(/^# .+$/gm,'').replace(/^.*(?:No typed comment was attached|Add your own project-specific reason|Write freely here|Comments are listed in PDF page order).*$/gmi,'')
   .replace(/!\[\[[^\]]+\]\]/g,'').replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g,(_,dest,alias)=>alias||dest.split('/').pop())
   .replace(/^>\s?/gm,'').replace(/\n{3,}/g,'\n\n').trim();
  if(!text||seen.has(text))return;
  seen.add(text);blocks.push({label,text});
 }
 if(e.type==='paper'||e.type==='draft'){
  add('Abstract',e.m.abstract||parts.abstract);
  add('Notes',parts.notes);add('Notes',parts['my paper notes']);add('Why I saved it',parts['why i saved this paper']);
 }else if(e.type==='result'){
  const work=parts['my work']||'';
  const sections=ResultLayout.sections('## Notes\n'+work);
  const proposal=e.proposedStatement||sections.find(s=>s.title==='Proposed statement')?.text;
  add('Proposed statement · draft',proposal);
  const adapted=blocks.length>0;
  if(!adapted)add('Statement',e.statement);
  for(const s of sections)if(s.title!=='Proposed statement')add(s.title,s.text);
  for(const key of ['notes','changed assumptions','assumptions and conventions','my proof or argument','my understanding']){
   add(key[0].toUpperCase()+key.slice(1),parts[key]);
  }
  if(adapted)add('Show original',e.statement);
 }else if(e.type==='annotation'){
  add('Source passage',e.passage||parts['source passage']);
  add('My thoughts',parts['my thoughts']||parts['your continuing notes']);
  add('Comment',e.originalComment||parts['your original comment']?.replace(/^`{3,}text\n|\n`{3,}$/g,''));
  add('Notes',parts.notes);
  if(!blocks.length&&!e.questionSection)add('Notes',e.ownText);
 }else add('Note',omitQuestion?Object.entries(parts).filter(([k])=>!['questions to check','open questions','source','source passage','reference details','bibliography'].includes(k)).map(([,v])=>v).join('\n\n'):e.ownText);
 if(!omitQuestion&&['result','annotation'].includes(e.type))add(e.resolved?'Resolved question':'Question',e.questionSection);
 if(e.type==='result'&&!blocks.some(b=>['Statement','Proposed statement · draft'].includes(b.label))&&e.passage){
  add('Source passage',e.passage);
  if(blocks.at(-1)?.label==='Source passage')blocks.unshift(blocks.pop());
 }
 return blocks;
}
async function firstPage(p,host,path){
 const file=discover(p).annotationPDF(path)&&p.app.vault.getAbstractFileByPath(path);
 if(file?.extension?.toLowerCase()!=='pdf'||file.stat.size>64*1024*1024){host.setText('First page unavailable. Open the paper to read it.');return;}
 host.setText('Loading first page…');
 let task;
 try{
  await loadPdfJs();
  discover(p).requirePDF(file,path);
  const data=new Uint8Array(await p.app.vault.readBinary(file));
  if(!host.isConnected)return;
  task=window.pdfjsLib.getDocument({data,cMapPacked:true,cMapUrl:'/lib/pdfjs/cmaps/',standardFontDataUrl:'/lib/pdfjs/standard_fonts/',isEvalSupported:false});
  const pdf=await task.promise,page=await pdf.getPage(1);
  if(!host.isConnected)return;
  const size=page.getViewport({scale:1}),viewport=page.getViewport({scale:Math.min(1350/size.width,2000/size.height)});
  const canvas=host.ownerDocument.createElement('canvas');
  canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
  canvas.setAttribute('aria-label','First page of the paper');
  await page.render({canvasContext:canvas.getContext('2d'),viewport,background:'#fff'}).promise;
  if(host.isConnected)host.replaceChildren(canvas);
 }catch{host.setText('First page unavailable. Open the paper to read it.');}
 finally{if(task)await task.destroy();}
}
function renderPreview(p,panel,e,options){
 const blocks=previewBlocks(e,options),paper=['paper','draft'].includes(e.type);
 function textBlock(host,block){
  if(block.label==='Show original'){
   const fold=host.createEl('details');
   fold.createEl('summary',{text:block.label});
   typeset(fold.createDiv(),block.text);
  }else{
   if(block.label!=='Note')host.createEl('small',{text:block.label});
   typeset(host.createDiv(),block.text);
  }
 }
 if(paper&&e.m.source_pdf&&!blocks.some(b=>b.label==='Abstract')){
  const page=panel.createDiv();
  p.run(()=>firstPage(p,page,e.m.source_pdf));
 }
 const annotation=e.type==='annotation';
 if(annotation||e.type==='result'&&!blocks.some(b=>b.label==='Statement'||b.label==='Proposed statement · draft')){
  const source=blocks[0]?.label==='Source passage'?blocks.shift():null;
  if(e.m.excerpt_image){
   const host=panel.createDiv();
   snapshot(p,host,e.m.excerpt_image,()=>{
    if(source)textBlock(host,source);
    else host.createEl('small',{text:'Snapshot unavailable.'});
   });
  }else if(source)textBlock(panel,source);
 }
 for(const block of blocks)textBlock(panel,block);
 if(!panel.childElementCount&&!options?.omitQuestion)panel.setText('No saved preview. Open in a new tab to inspect the note.');
}
function snapshot(p,host,path,fallback){
 const scope=discover(p).scope;
 if(!scope.under(path,'assets')||!/^Assets\/Excerpts\/[^/]+\.(png|jpe?g|webp)$/i.test(scope.relative(path)))return fallback();
 const image=path&&p.app.vault.getAbstractFileByPath(path);
 if(!image||!/^(png|jpe?g|webp)$/i.test(image.extension))return fallback();
 const img=host.createEl('img',{attr:{alt:'Saved PDF passage'}});
 const failed=()=>{if(img.parentNode){img.remove();fallback();}};
 img.onerror=failed;
 try{img.src=p.app.vault.adapter.getResourcePath(image.path);}catch{failed();}
}
module.exports=class Previews {
 constructor(p){this.p=p;}
 render(host,e,options){
  const panel=host.createDiv({cls:'rl-source-preview'});
  renderPreview(this.p,panel,e,options);
  return panel;
 }
 snapshot(host,path,fallback){snapshot(this.p,host,path,fallback);}
 bind(host,link,e,{close,actions=true,expanded=false,options,guard,sourcePath,extra}={}){
  const p=this.p;
  const panel=host.createDiv({cls:'rl-related-preview rl-source-preview'});
  const nav=host.createDiv({cls:'rl-math-actions rl-preview-actions'});
  link.addClass('rl-preview-title');
  function check(){
   if(guard)guard();
   if(e.file&&!discover(p).scope.contains(e.file.path))throw Error('Choose a library note.');
   if(e.file&&p.app.vault.getAbstractFileByPath(e.path)!==e.file)throw Error('This item moved. Reopen the list.');
  }
  function show(expand){
   link.setAttribute('aria-expanded',String(expand));panel.hidden=!expand;nav.hidden=!expand||!nav.childElementCount;
   panel.empty();
   if(expand){
    panel.scrollTop=0;
    if(e.mark)p.run(()=>p.annotationWorkflow.previewHighlight(panel,e.mark));
    else renderPreview(p,panel,e,options);
   }
  }
  if(actions){
   if(e.file)p.button(nav,'Open in new tab',async()=>{
    check();const leaf=await p.openReadingTab(e.file);close?.(leaf);
   });
   if(e.file&&e.type==='result'&&e.m?.selection==='accepted'&&p.notebook)
    p.button(nav,'Linked note',()=>{check();p.notebook.quick({file:e.file});});
   const pdf=e.mark?.sourceLink||e.m?.source_link||(['paper','draft'].includes(e.type)&&e.m.source_pdf);
   if(pdf&&discover(p).annotationPDF(String(pdf).split('#')[0])&&!options?.unavailable)p.button(nav,'View PDF',async()=>{check();const leaf=await p.openPdf(pdf,e.path);close?.(leaf);});
   if(e.file)p.button(nav,'Copy link',async()=>{
    check();
    const alias=e.title.replace(/[\[\]|]/g,' ');
    const from=sourcePath||p.app.workspace.getActiveFile()?.path||'';
    await navigator.clipboard.writeText(p.app.fileManager.generateMarkdownLink(e.file,from,'',alias));
    new Notice('Link copied. Paste it where you want the connection.');
   });
  }
  extra?.(nav);
  show(expanded);
  return ()=>{check();show(panel.hidden);};
 }
};
module.exports.previewBlocks=previewBlocks;
