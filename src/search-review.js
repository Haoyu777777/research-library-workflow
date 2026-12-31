const yamlHeader=require('./front-matter');
const {nameToggle}=require('./accessibility');
const discover=require('./library-discovery');
const {dedicated:Scope}=require('./library-scope');
const ResultLayout=require('./result-layout');
const {Modal,Setting,Notice,MarkdownRenderChild,parseYaml}=require('obsidian');
const {createHash}=require('crypto');
const PaperLayout=require('./paper-layout');
const ResultStatus=require('./result-status');
const SourceLinks=require('./source-links');
const sourceOrder=new Intl.Collator(undefined,{numeric:true});
const kinds={comment:'Comment',definition:'Definition',lemma:'Lemma',theorem:'Theorem',corollary:'Corollary',proposition:'Proposition',proof:'Proof idea',question:'Question'};
const mathematical=new Set(['definition','lemma','theorem','corollary','proposition','proof']);
const normalize=value=>String(value || '').normalize('NFKC').toLocaleLowerCase().replace(/\s+/g,' ').trim();
const bibliographic=value=>String(value || '').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/\\(?:mathbb|mathrm|mathsf|mathcal|operatorname|text)\s*/g,'').replace(/[{}]/g,'').replace(/_/g,'').replace(/['’]/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const authorNames=value=>(Array.isArray(value)?value:value?[value]:[]).map(a=>typeof a==='string'?a:a?.literal || [a?.given,a?.family].filter(Boolean).join(' '));
const authorAliases=value=>(Array.isArray(value)?value:value?[value]:[]).flatMap(a=>{if(typeof a==='string')return [a];const initials=String(a?.given||'').split(/[\s.-]+/).filter(Boolean).map(word=>Array.from(word)[0]).join(' ');return [a?.literal,[a?.given,a?.family].filter(Boolean).join(' '),[a?.family,a?.given].filter(Boolean).join(' '),[initials,a?.family].filter(Boolean).join(' '),[a?.family,initials].filter(Boolean).join(' ')];}).filter(Boolean).join(' ');
function paperMatches(meta,query,field='any'){const fields={paperTitle:meta.title || '',author:authorAliases(meta.author),filename:[meta.source_pdf,meta.original_relative_path].filter(Boolean).join(' ')};const haystacks=Object.entries(fields).filter(([k])=>field==='any'||k===(field==='title'?'paperTitle':field)).map(([,v])=>bibliographic(v));return terms(query).every(t=>haystacks.some(h=>h.includes(bibliographic(t))));}
const terms=query=>[...String(query || '').matchAll(/"([^"]+)"|(\S+)/g)].map(m=>normalize(m[1] || m[2])).filter(Boolean);
const digest=value=>createHash('sha256').update(value.trim()).digest('hex');
const fingerprint=value=>digest(value.replace(/\r\n?/g,'\n'));
function sameQuestion(saved,text){
 // Accept pre-normalization Windows hashes until the next explicit status change.
 return !saved||saved===fingerprint(text)||saved===digest(text.replace(/\r?\n/g,'\r\n'));
}
const withoutManaged=text=>String(text || '').replace(/```(?:research-library|bibtex)\s*\n[\s\S]*?```/g,'').replace(/!\[\[[^\]]+\]\]/g,'').trim();
function sections(body){
 body=PaperLayout.withoutReference(body);
 const result=Object.create(null);let heading='',fence=null;
 for(const line of body.split('\n')){
  const mark=line.match(/^ {0,3}(\x60{3,}|~{3,})(.*)$/);
  if(!fence&&mark)fence=mark[1];
  else if(fence&&mark&&mark[1][0]===fence[0]&&mark[1].length>=fence.length&&!mark[2].trim())fence=null;
  const match=!fence&&line.match(/^##\s+(.+?)\s*$/);if(match){heading=normalize(match[1]);result[heading] ||= '';continue;}result[heading]=(result[heading] || '')+line+'\n';}
 for(const key of Object.keys(result))result[key]=withoutManaged(result[key]);return result;
}
function questionSections(body){
 let fence=null,level=0,selected=[];
 const found=[];
 for(const line of PaperLayout.withoutReference(body).split('\n')){
  const text=line.replace(/\r$/,'');
  const marker=text.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
  if(fence){
   if(marker&&marker[1][0]===fence[0]&&marker[1].length>=fence.length&&!marker[2].trim())fence=null;
  }else if(marker)fence=marker[1];
  else{
   const heading=text.match(/^(#{1,6})\s+(.+?)\s*$/);
   if(heading&&level&&heading[1].length<=level){found.push(withoutManaged(selected.join('\n')));level=0;selected=[];}
   if(heading&&!level&&heading[1].length>=2&&['open questions','questions to check'].includes(normalize(heading[2]))){level=heading[1].length;continue;}
  }
  if(level)selected.push(line);
 }
 if(level)found.push(withoutManaged(selected.join('\n')));
 return found.filter(Boolean).join('\n\n');
}
function makeEntry(file,raw,m,scope=Scope){
 const relative=scope.relative(file.path);
 if(!relative)return null;
 let type;if(['research-annotation','imported-annotation'].includes(m.type))type='annotation';else if(m.type==='research-result')type='result';else if(scope.isReference(file.path))type=scope.isPrivate({file,m})?'draft':'paper';else if(m.type==='research-project'||m.type==='research-note'||/^(Notes|Proofs)\//.test(relative))type='note';else return null;
 const body=raw.replace(yamlHeader,'').replace(/\r\n/g,'\n'),parts=sections(body);
 const excluded=new Set(['source passage','your original comment','bibliography','reference details','your annotations','annotations','published statement','statement','source']);
 // Migrated results store assumptions below Source. Keep them searchable and
 // covered by the existing proof stamp without hashing generated source links.
 const rows=type==='result'?ResultLayout.researchSections(raw):[];
 const sourceAssumptions=rows.filter(h=>h.inSource&&h.assumptions&&h.text).map(h=>h.title+'\n'+h.text);
 const ownText=Object.entries(parts).filter(([name])=>!excluded.has(name)).map(([,value])=>value).concat(sourceAssumptions).join('\n').trim();
 return {file,path:file.path,type,m,title:m.annotation_title || m.title || file.basename,parts,ownText,statement:type==='result'?ResultLayout.published(raw,rows):parts['published statement'] || parts.statement || '',proposedStatement:m.result_usage==='adaptation'?ResultLayout.proposed(raw):'',originalComment:m.annotation_comment || '',passage:m.source_text || '',questionSection:questionSections(body),modified:file.stat?.mtime || 0};
}
function enrich(entry,parent,projectIDs,scope=Scope){
 const m=entry.m,kind=entry.type==='annotation'?(m.annotation_kind || 'comment'):entry.type==='result'?(m.kind || 'theorem'):(m.review_kind || ''),questionText=entry.questionSection || (kind==='question'?[entry.ownText,entry.originalComment,entry.passage].filter(Boolean).join('\n'):'');
 const hasQuestions=kind==='question'||!!entry.questionSection.trim(),resolved=hasQuestions&&m.question_status==='resolved'&&sameQuestion(m.resolved_question_hash,questionText);
 const context=parent?.m || m,authors=authorNames(context.author).join(', ');
 const metadata=[entry.title,context.title,authors,m.citekey,context.citekey,context.pdf_version,context.original_relative_path,m.collection,context.collection,...projectIDs].filter(Boolean).join(' ');
 return {...entry,parent,authors,kind,projectIDs,questionText,hasQuestions,resolved,pinned:m.review_pinned===true,dismissed:entry.type==='result'&&m.selection==='dismissed',needsReview:['paper','draft'].includes(entry.type)?m.metadata_status!=='checked':entry.type==='result'&&m.selection==='accepted'&&ResultStatus.transcriptionState(m,entry.statement)!=='checked',localOnly:scope.isPrivate({...entry,parent}),fields:{title:normalize(entry.title),noteTitle:['paper','draft'].includes(entry.type)?'':bibliographic(entry.title),writing:normalize(entry.ownText),statement:normalize(entry.statement),comment:normalize(entry.originalComment),passage:normalize(entry.passage),metadata:normalize(metadata),paperTitle:bibliographic(context.title),author:bibliographic(authorAliases(context.author)),filename:bibliographic([entry.path,context.source_pdf,context.original_relative_path].filter(Boolean).join(' '))}};
}
function queryEntries(entries,state){
 const tokens=terms(state.q).filter(t=>!/^[-–—]+$/.test(t)&&(!(state.target==='papers'||['title','author'].includes(state.match))||bibliographic(t))),weights={title:8,noteTitle:8,writing:5,statement:5,comment:4,passage:3,metadata:1,paperTitle:12,author:10,filename:2};
 const folded=new Map(tokens.map(t=>[t,bibliographic(t)]));
 return entries.flatMap(entry=>{
  if(!state.includeDismissed&&entry.dismissed)return [];
  const paper=['paper','draft'].includes(entry.type);if(state.target==='papers'&&!paper||state.target==='notes'&&paper)return [];
  if(state.project&&state.project!=='*'&&!entry.projectIDs.includes(state.project))return [];
  if(state.scope==='suggestion'){
   if(entry.type!=='result'||entry.m.selection==='accepted')return [];
  }else if(state.scope==='result'){
   if(entry.type!=='result'||entry.m.selection!=='accepted')return [];
  }else if(state.scope&&state.scope!=='*'&&entry.type!==state.scope)return [];
  if(state.kind&&state.kind!=='*'&&entry.kind!==state.kind)return [];
  if(state.view==='pinned'&&!entry.pinned)return [];
  if(state.view==='definitions'&&(!mathematical.has(entry.kind)||entry.type==='result'&&entry.m.selection!=='accepted'))return [];
  if(state.view==='questions'&&!entry.hasQuestions)return [];
  if(state.view==='needs-review'&&!entry.needsReview)return [];
  if(state.questionState==='open'&&(!entry.hasQuestions||entry.resolved))return [];
  if(state.questionState==='resolved'&&!entry.resolved)return [];
  let score=0;const matched=new Set();
  for(const token of tokens){let found=false;for(const [field,text] of Object.entries(entry.fields)){if(field==='noteTitle'&&entry.fields.title.includes(token))continue;if(state.match==='author'&&field!=='author'||state.match==='title'&&field!=='paperTitle')continue;if(state.target==='papers'&&!['paperTitle','author','filename'].includes(field))continue;const needle=['paperTitle','author','filename','noteTitle'].includes(field)?folded.get(token):token;if(needle&&text.includes(needle)){score+=weights[field];matched.add(field);found=true;}}if(!found)return [];}
  if(paper&&tokens.length)score+=20;
  return [{...entry,score,matched:[...matched]}];
 }).sort((a,b)=>{
  if(state.sort==='recent'&&a.modified!==b.modified)return (b.modified||0)-(a.modified||0);
  if(tokens.length&&state.sort!=='recent'&&state.sort!=='source')
   return b.score-a.score||a.title.localeCompare(b.title);
  return sourceOrder.compare(a.parent?.title||a.title,b.parent?.title||b.title)
   ||(a.m.source_page||0)-(b.m.source_page||0)||a.title.localeCompare(b.title);
 });
}

const MathSearch=require('./math-search');
// Modal.open does not await onOpen. Handle a rejected index in the dialog and
// share the same retry as Home, even if two dialogs are waiting for it.
function afterIndex(dialog,ready){
 const service=dialog.service,area=dialog.contentEl.createDiv();
 const closed=()=>dialog.closed||service.closed;
 const load=async retry=>{
  if(closed())return;
  if(retry){
   dialog.titleEl.tabIndex=-1;
   dialog.titleEl.focus({preventScroll:true});
  }
  area.empty();
  area.createDiv({cls:'research-meta',text:'Preparing notes…',attr:{role:'status'}});
  try{await (retry?service.startIndex():service.ready);}
  catch{
   if(closed())return;
   area.empty();
   area.createDiv({text:'Could not load the library index.',attr:{role:'alert'}});
   service.plugin.button(area,'Retry indexing',()=>load(true));
   return;
  }
  if(closed())return;
  area.empty();area.hidden=true;
  return ready(retry);
 };
 return load(false);
}
class MathSearchModal extends Modal {
 constructor(service,q='',parent=null){super(service.app);this.service=service;this.q=q;this.parentPanel=parent;}
 onClose(){this.closed=true;clearTimeout(this.timer);if(this.service.mathPanel===this)this.service.mathPanel=null;}
 onOpen(){
  const s=this.service,el=this.contentEl;
  s.mathPanel?.close();s.mathPanel=this;
  this.modalEl.addClass('rl-math-find');
  this.setTitle('Mathematical search');
  const input=el.createEl('input',{attr:{type:'search','aria-label':'Search mathematics',placeholder:'spectral gap, SLₙ(ℤ), or "product theorem"'}});
  input.value=this.q;input.focus();input.select();
  return afterIndex(this,retry=>{
   if(retry)input.focus();
   return this.showResults(input);
  });
 }
 async showResults(input){
  const s=this.service,p=s.plugin,aw=p.annotationWorkflow,el=this.contentEl;
  const status=el.createDiv({cls:'research-meta',attr:{role:'status'}}),list=el.createDiv({cls:'rl-matches'});
  const refs=s.references(),rows=[...s.records.keys()].map(path=>s.entry(path,refs)).filter(Boolean).map(MathSearch.record).filter(Boolean);
  const highlights=[];
  let pending=true,missing=0,showHighlights;
  const groupRows=(block,group,items)=>{
   if(!items.length)return;
   block.createEl('h3',{text:group+' · '+items.length});
   let count=0;
   const more=()=>{
    for(const h of items.slice(count,count+5)){
     const box=block.createDiv({cls:'rl-match'}),e=h.entry;
     const title=p.button(box,h.title,()=>toggle());title.addClass('rl-hit');
     if(h.source)box.createDiv({cls:'research-meta',text:h.source});
     const toggle=p.previews.bind(box,title,e||{mark:h.mark},{close:()=>{this.close();this.parentPanel?.close();}});
    }
    count+=5;if(items.length>count){const btn=p.button(block,'Show more',()=>{btn.remove();more();});}
   };more();
  };
  const draw=()=>{
   if(this.closed)return;
   const q=input.value,hits=MathSearch.find(rows,q);
   list.empty();
   let extra;
   for(const group of ['Results','Definitions','Comments','Highlights','Notes','Papers']){
    if(group==='Highlights'){extra=list.createEl('section');continue;}
    const items=hits.filter(h=>h.group===group);
    if(items.length)groupRows(list.createEl('section'),group,items);
   }
   // A PDF can finish after the user has focused or expanded a note.
   showHighlights=()=>{
    if(this.closed||q!==input.value)return;
    const found=MathSearch.find(highlights,q),n=hits.length+found.length;
    status.setText([q.trim()?(n===1?'1 match':n+' matches'):'Search notes, saved passages and paper details',pending?'Reading highlights…':'',missing?missing+(missing===1?' PDF':' PDFs')+' unavailable for highlight search':'',s.failures.size?s.failures.size+(s.failures.size===1?' note':' notes')+' unavailable':''].filter(Boolean).join(' · '));
    extra.empty();extra.hidden=!found.length;
    groupRows(extra,'Highlights',found);
   };
   showHighlights();
  };
  input.oninput=()=>{clearTimeout(this.timer);this.timer=setTimeout(draw,110);};draw();
  const notesFor=aw.paperNoteLookup();
  for(const ref of MathSearch.distinctEditions(refs)){
   if(this.closed)return;
   const {source_pdf:path,source_sha256:version}=ref.m;
   try{
    const file=this.app.vault.getAbstractFileByPath(path);
    const marks=await aw.highlightRows(file,version,notesFor(path,version),true,()=>!this.closed);
    if(this.closed)return;
    if(!marks){missing++;continue;}
    for(const mark of marks)if(mark.text)highlights.push(MathSearch.highlight(mark,ref.title,s.library.scope.isPrivate(ref)));
   }catch{missing++;}
  }
  pending=false;showHighlights();
 }
}

class ReviewModal extends Modal {
 constructor(service,file){super(service.app);this.service=service;this.file=file;}
 onOpen(){
  this.modalEl.addClass('research-dialog','research-review-dialog');
  this.titleEl.setText('Review settings');
  return afterIndex(this,()=>this.showSettings());
 }
 onClose(){this.closed=true;}
 async showSettings(){
  await this.service.indexFile(this.file);
  if(this.closed||this.service.closed)return;
  const e=this.service.entry(this.file.path);if(!e){this.close();return;}
  this.contentEl.createEl('p',{text:e.title});let kind=e.kind || 'comment',pinned=e.pinned,status=e.resolved?'resolved':'open';
  if(['annotation','result','note'].includes(e.type))new Setting(this.contentEl).setName('Mathematical type').addDropdown(c=>{c.selectEl.setAttribute('aria-label','Mathematical type');c.addOptions(kinds).setValue(kind).onChange(v=>kind=v);});
  if(e.type!=='result'||e.m.selection==='accepted')new Setting(this.contentEl).setName('Pin for review').setDesc('Keep this item in your Pinned view.').addToggle(c=>nameToggle(c,'Pin for review').setValue(pinned).onChange(v=>pinned=v));
  if(e.hasQuestions)new Setting(this.contentEl).setName('Question state').setDesc('Applies to a Question item or a nonempty Questions to check / Open questions section. New question text reopens a previously resolved question.').addDropdown(c=>{c.selectEl.setAttribute('aria-label','Question state');c.addOptions({open:'Open',resolved:'Resolved'}).setValue(status).onChange(v=>status=v);});
  new Setting(this.contentEl).addButton(c=>c.setButtonText('Save review settings').setCta().onClick(()=>this.service.plugin.run(async()=>{await this.service.saveSettings(this.file,{kind:kind!==(e.kind||'comment')?kind:undefined,pinned:pinned!==e.pinned?pinned:undefined,status:e.hasQuestions&&status!==(e.resolved?'resolved':'open')?status:undefined});this.close();}))).addButton(c=>c.setButtonText('Cancel').onClick(()=>this.close()));
 }
}

class SearchPanel extends Modal{
 constructor(service){super(service.app);this.service=service;}
 onOpen(){
  this.modalEl.addClass('rl-search-panel');
  this.titleEl.setText('Search and review');
  const content=this.contentEl.createDiv({cls:'research-shell'});
  this.child=new MarkdownRenderChild(content);
  this.child.load();
  this.service.plugin.run(async()=>{
   await this.service.render(content,this.child,this);
   if(this.service.panel===this)content.querySelector('input[type=search]')?.focus();
  });
 }
 onClose(){
  this.child?.unload();
  if(this.service.panel===this)this.service.panel=null;
 }
}

module.exports=class SearchReview {
 constructor(plugin){this.plugin=plugin;this.app=plugin.app;this.library=discover(plugin);this.records=new Map();this.indexedSizes=new WeakMap();this.lookups=new WeakMap();this.timers=new Map();this.reads=new Map();this.failures=new Map();this.state={q:'',target:'all',match:'any',view:'all',project:'*',scope:'*',kind:'*',questionState:'any',sort:'relevance',page:1,includeDismissed:false};}
 onload(){
  this.plugin.register(()=>{this.mathPanel?.close();this.panel?.close();});
  this.storageKey='research-library-search:'+this.app.vault.getName()+(this.library.scope.root?'::'+this.library.scope.root:'');try{Object.assign(this.state,JSON.parse(localStorage.getItem(this.storageKey) || '{}'));}catch{}
  this.plugin.addCommand({id:'mathematical-search',name:'Mathematical search',callback:()=>new MathSearchModal(this).open()});
  this.plugin.addCommand({id:'search-and-review',name:'Search and review research notes',callback:()=>this.plugin.run(()=>this.open())});
  this.plugin.addCommand({id:'review-pinned','name':'Review pinned research items',callback:()=>this.plugin.run(()=>this.open({view:'pinned',project:this.plugin.projects.active()}))});
  this.plugin.addCommand({id:'review-questions','name':'Review open research questions',callback:()=>this.plugin.run(()=>this.open({view:'questions',project:this.plugin.projects.active()}))});
  this.plugin.registerEvent(this.app.metadataCache.on('changed',file=>this.queue(file)));
  this.plugin.registerEvent(this.app.vault.on('modify',file=>{if(file.extension?.toLowerCase()==='md')this.queue(file);}));
  this.plugin.registerEvent(this.app.vault.on('create',file=>{if(file.extension?.toLowerCase()==='md')this.queue(file);}));
  this.plugin.registerEvent(this.app.vault.on('delete',this.library.watch(file=>{this.forget(file.path);this.emit();})));
  this.plugin.registerEvent(this.app.vault.on('rename',this.library.watch((file,old)=>{
   this.forget(old);
   if(file.extension?.toLowerCase()==='md')this.queue(file);
   else if(!file.extension&&this.library.touches(file.path)){
    for(const note of this.library.markdown())if(note.path.startsWith(file.path+'/'))this.queue(note);
   }
   this.emit();
  })));
  this.plugin.register(()=>{this.closed=true;clearTimeout(this.refresh);for(const timer of this.timers.values())clearTimeout(timer);this.timers.clear();this.reads.clear();});
  this.app.workspace.onLayoutReady(()=>{this.startIndex();});
 }
 startIndex(){
  // All Home panes share the same index. Retry only a failed initialization.
  if(this.closed||(this.ready&&!this.indexFailed))return this.ready;
  this.indexFailed=false;
  this.ready=(async()=>{
    await this.plugin.projectReady;
    if(this.closed)return;
    await this.plugin.annotationWorkflow.organizationReady;
    if(this.closed)return;
    for(const file of this.library.markdown()){
     if(this.closed)return;
     await this.indexFile(file);
    }
    if(!this.closed)this.emit();
  })();
  this.ready.catch(error=>{
   this.indexFailed=true;
   if(!this.closed)this.plugin.run(()=>{throw error;});
  });
  return this.ready;
 }
 forget(path){
  for(const map of [this.records,this.failures,this.timers,this.reads]){
   for(const key of map.keys())if(key===path||key.startsWith(path+'/')){
    if(map===this.timers)clearTimeout(map.get(key));
    map.delete(key);
   }
  }
 }
 queue(file){
  if(this.closed||!this.library.indexPath(file.path)||file.extension?.toLowerCase()!=='md')return;
  const path=file.path;
  clearTimeout(this.timers.get(path));
  this.timers.set(path,setTimeout(()=>{
   this.timers.delete(path);
   if(file.path!==path)return;
   this.plugin.run(async()=>{
    await this.indexFile(file);
    if(!this.closed&&!this.refresh)this.refresh=setTimeout(()=>this.emit(),60);
   });
  },160));
 }
 // Only reuse a completed read of this exact file for non-writing views.
 isIndexed(file){
  const {path,stat}=file,entry=this.records.get(path);
  return entry?.file===file&&Number.isFinite(stat?.mtime)&&Number.isFinite(stat.size)&&
   entry.modified===stat.mtime&&this.indexedSizes.get(entry)===stat.size&&
   !this.timers.has(path)&&!this.reads.has(path)&&!this.failures.has(path)&&this.library.current(file,path);
 }
 async indexFile(file){
  const path=file.path,vault=this.app.vault;
  if(this.closed||!this.library.indexPath(file.path)||file.extension?.toLowerCase()!=='md'||vault.getAbstractFileByPath(path)!==file)return;
  clearTimeout(this.timers.get(path));this.timers.delete(path);
  const token={},mtime=file.stat?.mtime,size=file.stat?.size;this.reads.set(path,token);
  const current=()=>!this.closed&&this.reads.get(path)===token&&file.path===path&&vault.getAbstractFileByPath(path)===file;
  try{
   const raw=await vault.read(file);
   if(!current())return;
   const m=parseYaml(raw.match(yamlHeader)?.[1] || '') || {},entry=this.library.validSources(m)?makeEntry(file,raw,m,this.library.scope):null;
   if(entry){
    this.records.set(path,entry);
    if(mtime===file.stat?.mtime&&size===file.stat?.size)this.indexedSizes.set(entry,size);
   }else this.records.delete(path);
   this.failures.delete(path);
  }catch(error){if(current()){this.records.delete(path);this.failures.set(path,error.message);}}
  finally{if(this.reads.get(path)===token)this.reads.delete(path);}
 }
 emit(){
  clearTimeout(this.refresh);this.refresh=null;
  if(!this.closed)this.app.workspace.trigger('research-library-search-updated');
 }
 references(){return [...this.records.values()].filter(record=>['paper','draft'].includes(record.type));}
 entry(path,references){
  const entry=this.records.get(path);if(!entry)return null;
  const m=entry.m;
  let reference=entry;
  if(entry.type!=='paper'&&entry.type!=='draft'){
   if(references){
    if(!this.lookups.has(references))this.lookups.set(references,SourceLinks.referenceLookup(references));
    reference=this.lookups.get(references)(m);
   }else reference=SourceLinks.reference(m,this.references());
  }
  const projectIDs=this.plugin.projects.ids(entry.type==='annotation'&&reference?reference.m:m);if(m.project_id)projectIDs.push(m.project_id);return enrich(entry,reference,projectIDs,this.library.scope);}
 search(state=this.state){const references=this.references();return queryEntries([...this.records.keys()].map(path=>this.entry(path,references)).filter(Boolean),state);}
 persist(){try{localStorage.setItem(this.storageKey,JSON.stringify(this.state));}catch{}}
 async open(options={}){
  await this.ready;if(options.view){Object.assign(this.state,{q:'',target:'all',match:'any',scope:'*',kind:'*',questionState:options.view==='questions'?'open':'any',page:1,includeDismissed:false});}Object.assign(this.state,options);this.persist();
  this.panel?.close();
  this.panel=new SearchPanel(this);
  this.panel.open();
  return this.panel;
 }
 async saveSettings(file,{kind,pinned,status}){
  if(kind===undefined&&pinned===undefined&&status===undefined)return;
  if(status||kind==='question')await this.plugin.annotationWorkflow?.ensureQuestionWidget?.(file);
  await this.plugin.pdfAnnotations.deletions.flushNote(file);
  await this.indexFile(file);
  const old=this.entry(file.path);
  if(!old||this.failures.has(file.path)||this.app.vault.getAbstractFileByPath(file.path)!==file)
   throw new Error('This item is unavailable. Reopen the note before making a change.');
  if(pinned&&old.type==='result'&&old.m.selection!=='accepted')throw new Error('Accept this reference draft before pinning it for review.');
  const updates={};
  if(pinned!==undefined)updates.review_pinned=!!pinned;
  if(kind&&kinds[kind]&&['annotation','result','note'].includes(old.type))updates[old.type==='annotation'?'annotation_kind':old.type==='result'?'kind':'review_kind']=kind;
  if(status){
   const changed=enrich({...old,m:{...old.m,...updates}},old.parent,old.projectIDs);
   if(!changed.hasQuestions)throw Error('No question to update.');
   updates.question_status=status;
   updates.resolved_question_hash=status==='resolved'?fingerprint(changed.questionText):null;
  }
  if(!Object.keys(updates).length)return;
  await this.plugin.update(file,updates);await this.indexFile(file);this.emit();
 }
 async togglePin(file){await this.ready;await this.indexFile(file);const entry=this.entry(file.path);if(entry)await this.saveSettings(file,{pinned:!entry.pinned});}
 async setQuestion(file,status){await this.ready;await this.saveSettings(file,{status});}
 async renderQuestionState(el,file){await this.ready;await this.indexFile(file);const row=this.entry(file.path);el.empty();el.removeClass('research-shell');el.addClass('research-question-widget');el.hidden=!row?.hasQuestions;if(!row?.hasQuestions)return;const state=el.createDiv({cls:'research-question-state'});state.createSpan({text:row.resolved?'Resolved':'Open',cls:'research-question-label',attr:{role:'status','aria-label':'Question status','aria-live':'polite'}});this.plugin.button(state,row.resolved?'Reopen question':'Resolve question',()=>this.setQuestion(file,row.resolved?'open':'resolved')).setAttribute('title','Applies to the entire Questions to check section.');}
 openSettings(file){return new ReviewModal(this,file).open();}
 async render(el,component,panel=null){
  await this.ready;
  if(panel&&this.panel!==panel)return;
  el.empty();el.addClass('research-search');
  if(!panel)el.createEl('p',{text:'Search saved notes, captured passages and paper metadata. Use the PDF reader to search other text in a paper.',cls:'research-meta'});
  const controls=el.createDiv({cls:'research-search-controls'}),advanced=el.ownerDocument.createElement('details');advanced.className='research-filter-details';const summary=advanced.createEl('summary',{text:'Filters'}),extra=advanced.createDiv({cls:'research-search-controls research-extra-controls'});
  const field=(label,tag='select',parent=controls)=>{const wrapper=parent.createDiv();wrapper.createEl('label',{text:label});return wrapper.createEl(tag,{attr:{'aria-label':label}});};
  const input=field('Search notes and sources','input');input.type='search';input.placeholder='Words, "exact phrases", author names, or LaTeX';input.value=this.state.q || '';
  const select=(label,options,key,parent=controls)=>{const element=field(label,'select',parent);element.addClass('dropdown');for(const [value,text]of Object.entries(options))element.createEl('option',{value,text});element.value=this.state[key];if(!element.value){element.value=Object.keys(options)[0];this.state[key]=element.value;}return element;};
  const target=select('Search in',{papers:'Papers and drafts',notes:'Notes and passages',all:'Everything'},'target'),match=select('Match',{any:'Any words',title:'Paper title',author:'Author'},'match'),view=select('Review view',{all:'All research',pinned:'Pinned',definitions:'Definitions and results',questions:'Questions','needs-review':'Source checks'},'view');
  const project=select('Project',{'*':'All projects',...Object.fromEntries(this.plugin.projects.all().map(p=>[p.id,p.title]))},'project',extra),scope=select('Item type',{'*':'All item types',paper:'Reading sources',draft:'My draft records',annotation:'Annotations',result:'Saved results',suggestion:'Result suggestions',note:'Project and research notes'},'scope',extra),kind=select('Mathematical type',{'*':'All types',...kinds},'kind',extra),status=select('Question state',{any:'All states',open:'Open',resolved:'Resolved'},'questionState',extra),sort=select('Sort by',{relevance:'Relevance',source:'Paper and page',recent:'Recently edited'},'sort',extra);
  const reset=el.createDiv({cls:'research-actions research-page-primary'});
  this.plugin.button(reset,'Mathematical search',()=>new MathSearchModal(this,input.value,panel).open());this.plugin.button(reset,'Clear filters',()=>{Object.assign(this.state,{target:'all',match:'any',view:'all',scope:'*',kind:'*',questionState:'any',sort:'relevance',page:1,includeDismissed:false});advanced.open=false;this.emit();});
  el.append(advanced);const include=extra.createEl('label'),checkbox=include.createEl('input',{type:'checkbox'});checkbox.checked=this.state.includeDismissed;include.createSpan({text:' Include dismissed result drafts'});
  const activeCount=()=>[this.state.scope!=='*',this.state.kind!=='*',this.state.questionState!=='any',this.state.sort!=='relevance',this.state.includeDismissed].filter(Boolean).length,updateSummary=()=>{const n=activeCount();summary.setText([project.selectedOptions[0]?.textContent||'All projects',n?'Filters · '+n+' active':'Filters'].join(' · '));};updateSummary();advanced.open=!panel&&activeCount()>0;
  if(this.failures.size)el.createEl('p',{text:this.failures.size+' files could not be indexed. Their contents were kept unchanged.',cls:'research-meta'});
  const results=el.createDiv({cls:'research-search-results'}),navigation=el.createDiv({cls:'research-actions research-page-navigation research-pagination'});let renderChild,timer,generation=0;
  const draw=async()=>{
   const request=++generation;updateSummary();this.persist();if(renderChild)component.removeChild(renderChild);results.empty();navigation.empty();renderChild=new MarkdownRenderChild(results);component.addChild(renderChild);const child=renderChild,rows=this.search(),pageSize=20,pages=Math.max(1,Math.ceil(rows.length/pageSize));this.state.page=Math.max(1,Math.min(this.state.page || 1,pages));const start=(this.state.page-1)*pageSize;
   results.createEl('p',{text:rows.length+' matching items'+(rows.length?' · '+(start+1)+'–'+Math.min(start+pageSize,rows.length):''),cls:'research-meta'});if(!rows.length)results.createEl('p',{text:this.state.view==='pinned'?'Pin an annotation or result while reading to collect it here.':'No matches. Try fewer keywords or a broader filter.'});
   for(const row of rows.slice(start,start+pageSize)){if(request!==generation)return;await this.renderCard(results,row,child,panel);}
   if(this.state.page>1)this.plugin.button(navigation,'Previous results',()=>{this.state.page--;return draw();});navigation.createSpan({text:'Page '+this.state.page+' of '+pages});if(this.state.page<pages)this.plugin.button(navigation,'Next results',()=>{this.state.page++;return draw();});
  };
  const schedule=(reset=true)=>{if(reset)this.state.page=1;clearTimeout(timer);timer=setTimeout(()=>this.plugin.run(draw),180);};
  const controlsAndKeys=[[target,'target'],[match,'match'],[view,'view'],[project,'project'],[scope,'scope'],[kind,'kind'],[status,'questionState'],[sort,'sort']];input.addEventListener('input',()=>{this.state.q=input.value;schedule();});for(const [control,key] of controlsAndKeys)control.addEventListener('change',()=>{this.state[key]=control.value;if(key==='view'){this.state.questionState=control.value==='questions'?'open':'any';status.value=this.state.questionState;if(control.value!=='all'){this.state.target='all';target.value='all';this.state.match='any';match.value='any';}}if(key==='target'){
   this.state.scope=scope.value='*';
   if(control.value==='papers'&&['questions','definitions'].includes(this.state.view)){
    this.state.view=view.value='all';this.state.questionState=status.value='any';
   }
  }if(key==='view'&&activeCount())advanced.open=true;schedule();});checkbox.addEventListener('change',()=>{this.state.includeDismissed=checkbox.checked;schedule();});
  component.registerEvent(this.app.workspace.on('research-library-search-updated',()=>{if(input.value!==this.state.q)input.value=this.state.q;for(const [control,key] of controlsAndKeys)control.value=this.state[key];checkbox.checked=this.state.includeDismissed;updateSummary();if(!panel&&activeCount())advanced.open=true;schedule(false);}));component.register(()=>{clearTimeout(timer);generation++;});await draw();
 }
 async renderCard(el,row,component,panel=null){
  const card=el.createDiv({cls:'research-card research-search-result'});card.dataset.researchPath=row.path;
  const title=card.createEl('h3'),link=this.plugin.button(title,row.title,()=>toggle());link.addClass('research-title-link');
  const labels=[kinds[row.kind] || ({paper:'Reading source',draft:'Your draft',annotation:'Annotation',result:'Saved result',note:'Research notes'})[row.type]];
  if(row.pinned)this.plugin.pinIndicator(title);
  if(row.parent&&row.parent.path!==row.path)labels.push(row.parent.title);if(row.m.source_page)labels.push('PDF p'+row.m.source_page);if(row.localOnly)labels.push('Local processing only');if(row.hasQuestions)labels.push(row.resolved?'Question resolved':'Open question');if(row.needsReview&&row.type!=='result')labels.push('Bibliographic metadata needs review');card.createEl('p',{text:labels.join(' · '),cls:'research-meta'});
  if(row.authors)card.createEl('p',{text:row.authors,cls:'research-authors'});if(['paper','draft'].includes(row.type))card.createEl('p',{text:row.m.pdf_version || 'Version not specified',cls:'research-meta'});
  if(row.type==='result')card.createEl('p',{text:ResultStatus.summary(row.m,row.statement,this.library.scope),cls:'research-meta research-result-status'});
  if(this.state.q&&row.matched.length)card.createEl('p',{text:'Matched in: '+row.matched.map(x=>({noteTitle:'note title',writing:'your writing',statement:'statement',comment:'original comment',passage:'captured passage',metadata:'paper metadata',title:'title',paperTitle:'paper title',author:'author',filename:'filename'})[x]).join(', '),cls:'research-meta'});
  const toggle=this.plugin.previews.bind(card,link,row,{close:()=>panel?.close(),expanded:this.state.view==='questions',extra:nav=>{
   const menu=this.plugin.reviewMenuItems(row.file,{search:false});
   if(row.hasQuestions)menu.push({title:row.resolved?'Reopen question':'Resolve question',icon:'circle-check',action:()=>this.setQuestion(row.file,row.resolved?'open':'resolved')});
   this.plugin.actionMenu(nav,menu,'More actions for '+row.title+(row.m.pdf_version?' · '+row.m.pdf_version:'')+(row.m.source_page?' · PDF page '+row.m.source_page:''));
  }});
 }
};
module.exports.makeEntry=makeEntry;module.exports.enrich=enrich;module.exports.queryEntries=queryEntries;module.exports.terms=terms;module.exports.paperMatches=paperMatches;module.exports.authorNames=authorNames;

module.exports.math=MathSearch;
