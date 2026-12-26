const discover=require('./library-discovery');
const {dedicated:Scope}=require('./library-scope');
// Presentation only. Never rewrite existing Markdown to remove empty prompts.
const proofTitle='Possible changes / proof ideas';
const emptyOriginal=new Set(['*No typed comment was attached.*','*No typed comment was attached to this highlight.*']);
const paperPrompts=new Set(['Add your own project-specific reason here.','Write freely here. Citation export does not regenerate this note body.']);
function sections(text){
 const lines=text.split(/\r?\n/),heads=[];
 let fence='',math=false;
 for(let i=/^\uFEFF?---$/.test(lines[0])?lines.indexOf('---',1)+1:0;i<lines.length;i++){
  const line=lines[i],mark=line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
  if(fence){if(mark&&mark[1][0]===fence[0]&&mark[1].length>=fence.length&&!mark[2].trim())fence='';continue;}
  if(mark&&!math){fence=mark[1];continue;}
  if(line.trim()==='$$'){math=!math;continue;}
  const h=!math&&line.match(/^(#{1,2})\s+(.+?)\s*$/);
  if(h)heads.push({line:i,title:h[2],level:h[1].length});
 }
 return {lines,unclosed:!!fence||math,heads:heads.map((h,i)=>({...h,end:heads[i+1]?.line??lines.length}))};
}
function blankRanges(path,raw){
 const annotation=path.startsWith('Annotations/'),paper=Scope.isReference(path);
 if(!annotation&&!paper)return [];
 const {lines,heads}=sections(raw),ranges=[];
 if(!raw.replace(/\r\n/g,'\n').includes('```research-library\n'+(annotation?'annotation':'paper')+'\n```'))return [];
 for(const {line,title,end,level} of heads){
  if(level!==2)continue;
  const content=lines.slice(line+1,end).join('\n').trim();
  if(paper&&title==='Notes'){
   for(let i=line+1;i<end;i++)if(paperPrompts.has(lines[i])&&
      !lines[i-1]?.trim()&&!lines[i+1]?.trim()&&content.split('\n').every(v=>!v.trim()||paperPrompts.has(v)))ranges.push([i,i+1]);
  }
  if(annotation&&(
    title==='Your original comment'&&emptyOriginal.has(content)||
    title===proofTitle&&!content||
    (title==='Questions to check'||title==='Open questions')&&(!content||content==='```research-library\nquestion-status\n```')
  ))ranges.push([line,end]);
 }
 return ranges;
}
function install(plugin){
 const {editorInfoField,editorLivePreviewField}=require('obsidian');
 const {EditorView,Decoration}=require('@codemirror/view');
 const hidden=Decoration.line({class:'rl-optional-empty'});
 const documents=new WeakMap();
 plugin.registerEditorExtension(EditorView.decorations.compute(['doc','selection',editorLivePreviewField,editorInfoField],state=>{
  const path=discover(plugin).scope.relative(state.field(editorInfoField,false)?.file?.path);
  if(!path||!state.field(editorLivePreviewField,false)||!(/^(Annotations|References)\//.test(path)))return Decoration.none;
  const doc=state.doc;
  let cached=documents.get(doc);
  if(cached?.path!==path){
   cached={path,ranges:blankRanges(path,doc.toString())};
   documents.set(doc,cached);
  }
  const out=[];
  for(const [a,b] of cached.ranges){
   const from=doc.line(a+1).from,to=doc.line(b).to;
   if(state.selection.ranges.some(r=>r.to>=from&&r.from<=to))continue;
   for(let i=a;i<b;i++)out.push(hidden.range(doc.line(i+1).from));
  }
  return Decoration.set(out);
 }));
 plugin.registerMarkdownPostProcessor((el,ctx)=>{
  const path=discover(plugin).scope.relative(ctx.sourcePath);if(!path||!/^(Annotations|References)\//.test(path))return;
  const section=ctx.getSectionInfo(el);if(!section)return;
  const ranges=blankRanges(path,section.text.replace(/\r\n/g,'\n'));
  el.classList.toggle('rl-optional-empty',ranges.some(([a,b])=>section.lineStart>=a&&section.lineEnd<b));
 });
}
function annotationBody(title,asset,comment){
 const fence='`'.repeat(Math.max(3,...[...String(comment||'').matchAll(/`+/g)].map(m=>m[0].length+1)));
 const original=comment?.trim()?'## Your original comment\n\n'+fence+'text\n'+comment+'\n'+fence+'\n\n':'';
 return '# '+title+'\n\n```research-library\nannotation\n```\n\n## Source passage\n\n![['+asset+']]\n\n'+original+'## My thoughts\n\n';
}
function proofPosition(text){
 const eol=text.includes('\r\n')?'\r\n':'\n';
 const {lines,heads,unclosed}=sections(text);
 const existing=heads.find(h=>h.level===2&&h.title===proofTitle);
 if(existing){
  const line=existing.line+1;
  if(line<existing.end)return {line,ch:0};
  return {line,ch:0,insertAt:{line:existing.line,ch:lines[existing.line].length},add:eol+eol};
 }
 if(unclosed)throw Error('Close the unfinished code or math block before adding a proof idea.');
 const add=(text.endsWith(eol+eol)?'':text.endsWith(eol)?eol:eol+eol)+'## '+proofTitle+eol+eol;
 return {line:(text+add).split('\n').length-1,ch:0,insertAt:{line:lines.length-1,ch:lines.at(-1).length},add};
}
module.exports={install,blankRanges,annotationBody,proofPosition};
