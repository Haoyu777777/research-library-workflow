const {caption}=require('./math-search');
const discover=require('./library-discovery');
const Start=require('./onboarding');
const {plainKey,tabNavigation}=require('./accessibility');
// One project scope, shared by each Home section and the inline search.
const tabs=['Papers','Comments','Results','Notebook','Review'];
const paper=e=>e.type==='paper'||e.type==='draft';
function scoped(entries,project){
 return entries.filter(e=>!e.dismissed&&e.m.selection!=='dismissed'&&(project==='*'||e.projectIDs?.includes(project)));
}
function reviewItems(entries){
 const questions=entries.filter(e=>e.hasQuestions&&!e.resolved),pinned=entries.filter(e=>e.pinned);
 const recent=entries.filter(e=>e.pinned||e.hasQuestions&&!e.resolved).sort((a,b)=>b.modified-a.modified).slice(0,5);
 return {questions,pinned,recent};
}
function questionQueue(questions){
 return questions.filter(e=>!e.m.notebook_archived).sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned)||b.modified-a.modified);
}
function questionSummary(e){
 const line=String(e.questionText||'').trim().split(/\r?\n/,1)[0].replace(/^\s*[-*+]\s+(?:\[[ xX]\]\s+)?/,'').trim();
 const title=line&&!line.startsWith('```')?line:e.title;
 const chars=Array.from(title);
 return chars.length>132?chars.slice(0,131).join('')+'…':title;
}
function droppedPdf(transfer){
 if(transfer.files?.length!==1||transfer.items?.[0]?.webkitGetAsEntry?.()?.isDirectory)return null;
 const file=transfer.files[0];
 return file?.size&&/\.pdf$/i.test(file.name)?file:null;
}
function recent(entries){
 return entries.filter(e=>!e.m.notebook_archived&&(
   e.type==='annotation'&&(e.originalComment?.trim()||e.parts?.['my thoughts']?.trim()||e.hasQuestions)||
   e.type==='result'&&e.m.selection==='accepted'||e.m.type==='research-note'
 )).sort((a,b)=>b.modified-a.modified).slice(0,3);
}
function unified(entries,math,query,Search){
 const hits=Search.math.find(math,query),seen=new Set(hits.map(hit=>hit.entry?.path));
 for(const e of Search.queryEntries(entries,{q:query,target:'papers'})){
  if(!seen.has(e.path))hits.push({entry:e,group:'Papers',title:e.title,source:e.authors});
 }
 return hits;
}
function dropdown(parent,label,items,current){
 const el=parent.createEl('select',{cls:'dropdown',attr:{'aria-label':label,title:label}});
 for(const [value,text] of items)el.createEl('option',{value,text});
 el.value=current||'*';if(el.selectedIndex<0)el.value='*';return el;
}
function render(p,el,bar,refs,{Search,Reading,menu,isViewDisposed}){
 const project=p.projects.active(),projects=p.projects.all(),selected=projects.find(t=>t.id===project);
 const sources=refs.filter(f=>p.projects.contains(f,project)),s=p.searchReview,aw=p.annotationWorkflow;
 const state=p.homeState||={tab:'Papers',q:''};
 el.addClass('research-dashboard','rl-home','rl-unified');
 bar.addClass('rl-home-bar');
 const scope=dropdown(bar,'Library project',[['*','All projects'],...projects.map(t=>[t.id,t.title])],project);
 const button=(host,title,action,primary)=>p.button(host,title,action,primary);
 const selectProject=id=>p.run(async()=>{
  await p.projects.select(id);p.libraryFolder='*';p.libraryKind='*';
  p.app.workspace.trigger('research-home-filter');
 });
 scope.onchange=()=>selectProject(scope.value);
 if(selected)button(bar,'Open project',()=>p.open(selected.path));
 button(bar,'Quick note',()=>p.notebook.quick(null));
 button(bar,'Folders',p.openFolders);
 button(bar,'Help',()=>p.openHelp());
 p.actionMenu(bar,[
  {title:'Getting started',icon:'list-checks',action:()=>{
   Start.setVisible(p,true);state.tab='Papers';state.q='';
   p.app.workspace.trigger('research-home-filter');
  }},
  {separator:true},...menu
 ],'More library actions');
 p.maintenance.healthButton(el);
 const search=el.createDiv({cls:'rl-h-search'});
 const input=search.createEl('input',{attr:{type:'search','aria-label':'Search library',placeholder:'Search papers, authors, math and notes…'}});
 input.value=state.q;
 const advanced=options=>s.open({view:'all',project,...options});
 button(search,'Filters',()=>advanced({q:input.value}));
 const nav=el.createDiv({cls:'rl-h-tabs',attr:{role:'group','aria-label':'Library sections'}});
 const body=el.createDiv({cls:'rl-h-body'});
 let entries=[],index,highlights=[],busy=false,missing=0,pass=null,timer,ready=false,failed=false;
 const active=()=>!p.disposed&&!isViewDisposed?.()&&body.parentElement===el;
 const importOptions=()=>({project,folder:p.libraryFolder==='*'?undefined:p.libraryFolder});
 const dropping=event=>{
  if(!active()||!event.dataTransfer?.types?.includes('Files'))return false;
  event.preventDefault();event.stopPropagation();
  return true;
 };
 el.ondragover=event=>{
  if(!dropping(event))return;
  event.dataTransfer.dropEffect='copy';
  el.addClass('rl-h-drop');
 };
 el.ondragleave=event=>{if(!el.contains(event.relatedTarget))el.removeClass('rl-h-drop');};
 el.ondrop=event=>{
  el.removeClass('rl-h-drop');
  if(!dropping(event))return;
  const file=droppedPdf(event.dataTransfer);
  if(!file){new (require('obsidian').Notice)('Drop one nonempty PDF at a time.');return;}
  p.run(()=>p.paperImport.open(undefined,{...importOptions(),droppedFile:file}));
 };
 const label=(host,text)=>host.createDiv({cls:'rl-home-label',text});
 const info=(host,text)=>host.createDiv({cls:'research-meta',text});
 function row(host,title,caption,action,badge='›',pinned=false){
  const b=button(host,'',action);b.addClass('rl-h-row');
  const left=b.createSpan();if(pinned)p.pinIndicator(left);left.createSpan({text:title});if(caption)left.createEl('small',{text:caption});
  b.createSpan({cls:'rl-h-end',text:badge});return b;
 }
 const open=e=>e.type==='annotation'?aw.openForWriting(e.file):p.open(e.path);
 const privateFile=file=>file&&discover(p).scope.isPrivate({file,m:p.fields(file)});
 const subtitle=e=>caption(e.localOnly,e.parent?.title,e.m.source_page?'p. '+e.m.source_page:'');
 function rows(host,items,draw,limit=8){
  let i=0;
  const next=()=>{
   const end=Math.min(i+limit,items.length);
   while(i<end)draw(items[i++]);
   if(i<items.length){const more=button(host,'Show more ('+(items.length-i)+')',()=>{more.remove();next();});more.addClass('rl-home-all');}
  };next();
 }
 function paperPanel(restoreFocus){
  const addPaper=()=>p.paperImport.open(undefined,importOptions());
  const hasAdd=Start.visible(p)&&Start.render(p,body,addPaper);
  const newFolder=()=>p.projects.newPaperFolderModal(project,async folder=>{
   p.libraryFolder=folder;p.libraryKind='*';p.app.workspace.trigger('research-home-filter');
  });
  if(!sources.length&&!refs.length){
   if(!hasAdd)info(body,'Choose a PDF to start reading. Confirm its title and authors before saving.');
   const tools=body.createDiv({cls:'research-actions rl-home-paperbar'});
   if(!hasAdd)button(tools,'Add paper',addPaper,true);
   button(tools,'New folder',newFolder);
   if(p.libraryFolder&&p.libraryFolder!=='*')info(body,'Import folder · '+p.libraryFolder);
   return;
  }
  const tools=body.createDiv({cls:'research-actions rl-home-paperbar'});
  const drafts=sources.filter(privateFile).length;
  tools.createSpan({cls:'rl-home-summary',text:[['paper',sources.length-drafts],['draft',drafts]].filter(([,n],i)=>n||!i&&!sources.length).map(([word,n])=>n+' '+word+(n===1?'':'s')).join(' · ')});
  if(!hasAdd)button(tools,'Add paper',addPaper,true).title='Choose a file or drop one PDF onto Home';
  button(tools,'New folder',newFolder);
  if((!p.libraryKind||p.libraryKind==='*')&&(!p.libraryFolder||p.libraryFolder==='*')){
   const last=sources.map(file=>{const m=p.fields(file);return {file,m,pos:p.reading.get(m)};})
    .filter(x=>x.pos&&Reading.helpers.state(x.m,x.pos)==='progress'&&p.paperInfo(x.file).path)
    .sort((a,b)=>b.pos.time-a.pos.time)[0];
   if(last){
    const {file,m,pos}=last;
    const strip=body.createDiv({cls:'rl-h-resume'});
    label(strip,'Continue reading');
    row(strip,m.title||file.basename,caption(privateFile(file),'Page '+pos.page+' of '+pos.total),()=>p.reading.read(file,p.paperInfo(file).path),'Resume →',m.review_pinned===true);
   }
   const work=recent(entries);
   if(work.length){
    label(body,'Recent work');
    for(const e of work)row(body,e.title,subtitle(e),()=>open(e),e.type==='annotation'?'Comment':e.type==='result'?'Result':'Notebook',e.pinned);
   }
  }
  const filters=body.createDiv({cls:'rl-h-filters'});
  const kind=dropdown(filters,'Show papers',[['*','All items'],['reading','Reading sources'],['progress','In progress'],['unread','Unread papers'],['read','Read papers'],['draft','Your drafts']],p.libraryKind);
  const folder=dropdown(filters,'Library folder',[['*','All folders'],...p.projects.paperFolders(project,sources).map(f=>[f,f])],p.libraryFolder);
  p.libraryFolder=folder.value;
  kind.onchange=()=>{p.libraryKind=kind.value;draw('kind');};
  folder.onchange=()=>{p.libraryFolder=folder.value;draw('folder');};
  if(!sources.length&&project!=='*'){
   info(body,'No papers in this project yet. Your library has papers outside this project.');
   button(body,'Show all projects',()=>selectProject('*'));
  }else p.renderPaperCards(body.createDiv({cls:'research-paper-list'}),sources,{query:''});
  if(restoreFocus)(restoreFocus==='kind'?kind:folder).focus({preventScroll:true});
 }
 function comments(){
  const files=entries.filter(e=>e.type==='annotation').map(e=>e.file);
  const groups=aw.groups(files),known=new Set(groups.map(g=>JSON.stringify([g.pdf,g.version])));
  const highlightsOnly=sources.filter(f=>{
   const {path}=p.paperInfo(f),version=p.fields(f).source_sha256,cache=p.pdfAnnotations.data.pdfStates[path];
   return path&&version&&cache?.version===version&&!known.has(JSON.stringify([path,version]))&&cache.annotations?.some(a=>a.subtype==='/Highlight');
  });
  label(body,'Comments and highlights by paper');
  if(!groups.length&&!highlightsOnly.length)info(body,'Open a PDF and select text. Right-click → Highlight or Add comment to collect passages here.');
  rows(body,groups,group=>row(body,group.title,caption(privateFile(group.reference)||group.notes.some(privateFile),group.edition),()=>{
   if(group.file)return aw.openPaperIndex(group.file,group.version);
   return aw.openForWriting(group.notes[0]);
  },aw.counts(group.pdf,group.version,group.notes)),40);
  rows(body,highlightsOnly,f=>{
   const m=p.fields(f);
   const {file,path}=p.paperInfo(f);
   if(file)row(body,m.title||f.basename,caption(privateFile(f),m.pdf_version),()=>aw.openPaperIndex(file,m.source_sha256),aw.counts(path,m.source_sha256,[])||'Highlights');
  },40);
 }
 function results(){
  const items=p.resultsLibrary.saved(project);
  const tools=body.createDiv({cls:'research-actions rl-home-paperbar'});
  button(tools,'Results library',()=>p.resultsLibrary.open(project),true);
  button(tools,'Save a result',()=>p.resultWorkflow.open(project==='*'?undefined:{project_id:project}));
  label(body,'Mathematical results · '+items.length);
  if(!items.length)info(body,'Keep a definition, lemma or theorem here. Choose Save a result or classify a comment in Review settings.');
  rows(body,items,r=>row(body,r.heading,[subtitle(r.entry),...r.work.labels].filter(Boolean).join(' · '),()=>open(r.entry),undefined,r.entry.pinned));
 }
 function notebook(){
  const tools=body.createDiv({cls:'research-actions rl-home-paperbar'});
  button(tools,'New note',()=>p.notebook.create(project),true);
  button(tools,'Research notebook',()=>p.notebook.open(project));
  const items=entries.filter(e=>e.m.type==='research-note'&&!e.m.notebook_archived).sort(p.notebook.order);
  if(!items.length)info(body,'Use New note for an idea, conjecture, proof attempt, counterexample or open problem.');
  rows(body,items,e=>row(body,e.title,caption(e.localOnly,p.notebook.categoryLabel(e)),()=>p.notebook.write(e.file,false),undefined,e.pinned));
 }
 function review(){
  const {questions,pinned,recent}=reviewItems(entries);
  const queue=questionQueue(questions);
  if(queue.length){
   const list=body.createDiv({cls:'rl-home-questions'});
   label(list,'Open questions · '+questions.length);
   for(const e of queue.slice(0,4)){
    const title=questionSummary(e);
    const context=caption(e.localOnly,e.title!==title?e.title:'',e.parent?.title,e.m.source_page?'p. '+e.m.source_page:'');
    row(list,title,context,()=>p.open(e.path),'›',e.pinned);
   }
   button(list,'All questions',()=>advanced({view:'questions'})).addClass('rl-home-all');
  }else row(body,'Open questions','Notes with unresolved questions',()=>advanced({view:'questions'}),String(questions.length));
  row(body,'Pinned','Items you marked to revisit',()=>advanced({view:'pinned'}),String(pinned.length));
  row(body,'Suggestions','Result drafts and possible title matches',()=>p.resultsLibrary.open(project,'review'),String(p.resultsLibrary.counts(entries).review));
  if(projects.length)row(body,'Review sheet','Essentials you selected for a project',()=>p.projectReview.open(project));
  if(!recent.length)info(body,'Pin an item for review or add a question to a note to revisit it here.');
  const picks=recent.filter(e=>!questions.includes(e)&&!e.m.notebook_archived);
  if(picks.length){
   label(body,'Pinned notes');
   for(const e of picks)row(body,e.title,subtitle(e),()=>open(e),'›',e.pinned);
  }
 }
 let showHighlights;
 async function loadHighlights(){
  // Reuse one pass while typing. Clearing the query cancels it, including
  // any pending PDF reads, and the next search starts with a fresh index.
  if(pass)return;
  const token=pass={},current=()=>pass===token&&active()&&input.value.trim();
  busy=true;
  const seen=new Set();let notesFor;
  try{
   for(const f of sources){
    if(!current())return;
    const {file,path}=p.paperInfo(f),version=p.fields(f).source_sha256;
    if(!path||!file){missing++;continue;}
    const key=JSON.stringify([path,version]);
    if(seen.has(key))continue;seen.add(key);
    const cache=p.pdfAnnotations.data.pdfStates[path];
    if(cache?.version===version&&cache?.annotations&&!cache.annotations.some(a=>a.subtype==='/Highlight'))continue;
    try{
     notesFor??=aw.paperNoteLookup();
     const marks=await aw.highlightRows(file,version,notesFor(path,version),true,current);
     if(!current())return;
     if(!marks||file.path!==path||p.paperInfo(f).file!==file||p.fields(f).source_sha256!==version){missing++;continue;}
     for(const mark of marks)if(mark.text)highlights.push(Search.math.highlight(mark,p.fields(f).title||f.basename,privateFile(f)));
    }catch{if(current())missing++;}
   }
  }finally{
   if(pass===token){
    busy=false;
    if(current())showHighlights?.();
    else{pass=null;highlights=[];missing=0;}
   }
  }
 }
 function matches(q){
  index??=entries.map(Search.math.record).filter(Boolean);
  const hits=unified(entries,index,q,Search);
  const status=info(body,'');
  status.setAttribute('role','status');
  function groupRows(host,group,list){
   if(!list.length)return;
   label(host,group+' · '+list.length);
   if(group==='Papers'){
    p.renderPaperCards(host.createDiv({cls:'research-paper-list'}),list.map(h=>h.entry.file),{query:'',kind:'*',folder:'*',preview:true,ranked:true});
   }else rows(host,list,h=>{
    const slot=host.createDiv();
    const title=row(slot,h.title,h.source,()=>toggle(),'',h.entry?.pinned);
    const toggle=p.previews.bind(slot,title,h.entry||{mark:h.mark});
   },4);
  }
  for(const group of ['Papers','Results','Definitions','Comments','Notes']){
   groupRows(body,group,hits.filter(h=>h.group===group));
  }
  // Late PDF text should not replace a preview, focus, or expanded list.
  const extra=body.createDiv();
  showHighlights=()=>{
   if(!active()||extra.parentElement!==body||q!==input.value.trim())return;
   const found=Search.math.find(highlights,q);
   const n=hits.length+found.length;
   const count=n===1?'1 match':n?n+' matches':busy?'Searching…':'No matches. Try fewer words or another project.';
   status.setText([count,busy&&n?'Searching highlights…':'',missing?missing+(missing===1?' source':' sources')+' unavailable for highlight search':''].filter(Boolean).join(' · '));
   extra.empty();groupRows(extra,'Highlights',found);
  };
  showHighlights();
 }
 const controls=tabs.map(t=>button(nav,t,()=>{state.tab=t;input.value=state.q='';draw();}));
 tabNavigation(controls);
 function draw(restoreFocus){
  clearTimeout(timer);showHighlights=null;body.empty();
  for(const [i,b] of controls.entries())b.setAttribute('aria-pressed',String(!input.value.trim()&&tabs[i]===state.tab));
  if(failed){
   info(body,'Could not load the library index.').setAttribute('role','alert');
   button(body,'Retry indexing',()=>load(true));
   return;
  }
  if(!ready){info(body,'Loading library…');return;}
  if(s.failures.size)info(body,s.failures.size+(s.failures.size===1?' note':' notes')+' could not be indexed.');
  if(input.value.trim()){p.run(loadHighlights);matches(input.value.trim());return;}
  pass=null;highlights=[];missing=0;busy=false;
  ({Papers:paperPanel,Comments:comments,Results:results,Notebook:notebook,Review:review})[state.tab](restoreFocus);
 }
 input.oninput=()=>{state.q=input.value;clearTimeout(timer);timer=setTimeout(()=>{if(active())p.run(draw);},160);};
 input.onkeydown=e=>{if(e.key==='Escape'&&plainKey(e)&&input.value){e.stopPropagation();e.preventDefault();state.q=input.value='';draw();}};
 async function load(retry=false){
  if(!active())return;
  failed=false;draw();
  try{await (retry?s.startIndex():s.ready);}
  catch{
   // SearchReview reports the error once, even when several panes are open.
   if(active()){failed=true;draw();}
   return;
  }
  // A retained background tab can be detached while its index is loading.
  if(!active())return;
  entries=scoped(s.search({q:'',project}),project);ready=true;draw();
 }
 p.run(()=>load());
}
module.exports={render,reviewItems,questionQueue,questionSummary,scoped,recent,droppedPdf,unified,tabs};
