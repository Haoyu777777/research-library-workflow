const libraryWrites=require('./library-writes');
const discover=require('./library-discovery');
const {Modal,Setting,Notice}=require('obsidian');
const {randomUUID}=require('crypto');
const G=require('./proof-graph');
const fieldIds=(m,field)=>{const value=m[field];if(value==null)return [];if(!Array.isArray(value)||value.some(id=>typeof id!=='string'||!id.trim()))throw Error('Result connections have an unsupported format. Your data was kept.');return [...new Set(value.map(id=>id.trim()))];};
const ids=m=>fieldIds(m,'uses_results'),questionIds=m=>fieldIds(m,'related_questions');
const same=(a,b)=>a.length===b.length&&[...a].sort().every((v,i)=>v===[...b].sort()[i]);
const identity=G.identity;

class ConnectionPicker extends Modal {
 constructor(service,file){super(service.app);this.service=service;this.file=file;this.saving=false;}
 onOpen(){this.modalEl.addClass('research-dialog','research-sheet-picker','research-connection-dialog');this.titleEl.setText('Link results and questions');this.ready=this.load().catch(e=>{if(!this.closed)this.contentEl.createEl('p',{text:e.message,attr:{role:'alert'}});});}
 async load(){const s=this.service;await s.prepare(this.file);this.snapshot=s.snapshot(this.file);this.baseline=ids(this.snapshot.owner.m);this.selected=new Set(this.baseline);this.questionBaseline=questionIds(this.snapshot.owner.m);this.questionSelection=new Set(this.questionBaseline);if(this.closed)return;const body=this.contentEl.createDiv({cls:'research-sheet-picker-body'});body.createEl('p',{text:this.snapshot.owner.title,cls:'research-meta research-connection-context'});body.createEl('p',{text:'Connect results and questions from your annotations.',cls:'research-meta'});this.search=body.createEl('input',{attr:{type:'search',placeholder:'Find a result, question, paper or author','aria-label':'Find connected results'}});this.search.addEventListener('input',()=>this.draw());this.list=body.createDiv({cls:'research-sheet-choice-list'});this.count=body.createEl('p',{cls:'research-meta',attr:{'aria-live':'polite'}});this.error=body.createEl('p',{cls:'research-form-error',attr:{role:'alert'}});const footer=this.contentEl.createDiv({cls:'research-result-footer'});new Setting(footer).addButton(b=>{this.saveButton=b;b.setButtonText('Save connections').setCta().onClick(()=>this.save());}).addButton(b=>{this.cancelButton=b;b.setButtonText('Cancel').onClick(()=>this.close());});this.draw();this.search.focus();}
 countText(){const n=this.selected.size+this.questionSelection.size;this.count.setText(n+(n===1?' connection':' connections'));}
 draw(){const s=this.service,q=this.search.value.trim(),matches=s.matches(q),view=this.snapshot;this.list.empty();
  for(const [title,choices,selection]of [['Uses',s.choices(view),this.selected],['Related questions',s.questionChoices(view),this.questionSelection]]){const shown=choices.filter(item=>!q||item.row&&matches.has(item.row.file)||!item.row&&item.id.toLowerCase().includes(q.toLowerCase()));this.list.createEl('h3',{text:title,cls:'research-connection-heading'});for(const item of shown){const label=this.list.createEl('label',{cls:'research-sheet-choice'}),input=label.createEl('input',{attr:{type:'checkbox','aria-label':title+' '+(item.row?.title||item.issue)}});input.checked=selection.has(item.id);input.disabled=this.saving||!!item.issue&&!input.checked;input.addEventListener('change',()=>{if(input.checked)selection.add(item.id);else selection.delete(item.id);this.countText();});const text=label.createSpan();text.createSpan({text:item.row?.title||item.issue,cls:'research-sheet-choice-title'});text.createSpan({text:[item.issue,item.row?s.context(item.row):''].filter(Boolean).join(' · '),cls:'research-meta'});if(title==='Related questions'&&item.row?.questionText){const preview=item.row.localOnly?'':item.row.questionText.replace(/\s+/g,' ').slice(0,180);if(preview)text.createSpan({text:preview,cls:'research-meta research-connection-question-preview'});}}
   if(!shown.length)this.list.createEl('p',{text:q?'No matches.':title==='Uses'?'Save another result to connect it here.':'Write under Questions to check in an annotation to include it here.',cls:'research-meta'});
  }
  if(!q&&view.usedBy.length){this.list.createEl('h3',{text:'Used by',cls:'research-connection-heading'});for(const row of view.usedBy){const item=this.list.createDiv({cls:'research-connection-item'});s.plugin.button(item,row.title,()=>{this.close();return s.plugin.open(row.path);}).addClass('research-title-link');item.createEl('p',{text:s.context(row),cls:'research-meta'});}}this.countText();}
 async save(){if(this.saving)return;this.saving=true;this.saveButton.setDisabled(true);this.cancelButton.setDisabled(true);this.search.disabled=true;this.draw();try{await this.service.apply(this.file,this.baseline,[...this.selected],this.snapshot.id,{baseline:this.questionBaseline,desired:[...this.questionSelection]});if(!this.closed){this.close();new Notice('Result connections saved.');}}catch(e){if(!this.closed)this.error.setText(e.message);}finally{this.saving=false;if(!this.closed){this.saveButton.setDisabled(false);this.cancelButton.setDisabled(false);this.search.disabled=false;this.draw();}}}
 onClose(){this.closed=true;this.contentEl.empty();}
}

module.exports=class ResultConnections {
 constructor(plugin){this.plugin=plugin;this.app=plugin.app;this.queue=Promise.resolve();}
 // Older saved results predate UUIDs. Upgrade only the owner and accepted
 // candidates on explicit connection opening; never rewrite existing IDs or
 // assign relationships. Atomic frontmatter edits preserve all research text.
 prepare(file){
  const job=async()=>{
   const p=this.plugin,s=p.searchReview,lib=discover(p);
   await s.ready;
   let indexedOwner=false;
   for(const {view} of lib.editors(this.app.workspace)){
    const note=view.file,path=note?.path;
    if(!note||!(note===file||lib.scope.under(path,'results')||lib.scope.under(path,'annotations')))continue;
    await view.save?.();
    if(lib.current(note,path)){await s.indexFile(note);if(note===file)indexedOwner=true;}
   }
   if(!indexedOwner)await s.indexFile(file);
   await this.refresh(true);
   await this.refreshQuestions(true);
   const results=this.rows();
   if(!results.some(row=>row.file===file))throw Error('Open a saved result first.');
   let changed=false;
   const candidates=results.filter(row=>row.file===file||row.m.selection==='accepted');
   // Only legacy annotations without IDs need question text and parent resolution.
   const refs=s.references?.();
   for(const [path,record] of s.records){
    if(record.type!=='annotation'||record.m.id!=null&&record.m.id!=='')continue;
    if(!lib.current(record.file,path))continue;
    const row=s.entry(path,refs);
    if(row?.hasQuestions)candidates.push(row);
   }
   for(const row of candidates){
    if(identity(row.m)||row.file!==file&&row.m.id!=null&&row.m.id!=='')continue;
    await p.pdfAnnotations.deletions.flushNote(row.file);
    if(!lib.current(row.file,row.path))continue;
    // Recheck legacy candidates after flushing, even on a same-size synced edit.
    await s.indexFile(row.file);
    const latest=s.entry(row.path,refs);
    if(latest?.file!==row.file||latest.type!==row.type||row.type==='annotation'&&!latest.hasQuestions)continue;
    let assigned=false;
    await libraryWrites(p).processFrontMatter(row.file,m=>{
     if(identity(m))return;
     if(row.type==='annotation'){
      if(!['research-annotation','imported-annotation'].includes(m.type))return;
     }else if(m.type!=='research-result'||row.file!==file&&m.selection!=='accepted')return;
     if(m.id!=null&&m.id!=='')throw Error('A result has an unsupported identifier. Its original metadata was kept.');
     m.id=randomUUID();assigned=true;
    });
    if(assigned){changed=true;await s.indexFile(row.file);}
   }
   if(changed)s.emit();
  };
  const pending=this.queue.catch(()=>{}).then(job);this.queue=pending;return pending;
 }
 // Saving deliberately uses a full refresh, even on files with unchanged stats.
 async refresh(reuse=false){
  const s=this.plugin.searchReview;await s.ready;
  for(const file of this.plugin.results('*'))if(!reuse||!s.isIndexed?.(file))await s.indexFile(file);
 }
 async refreshQuestions(reuse=false){
  const s=this.plugin.searchReview,files=new Set(discover(this.plugin).markdown('annotations'));
  for(const [path,row] of s.records)if(row.type==='annotation'&&this.app.vault.getAbstractFileByPath(path)===row.file)files.add(row.file);
  for(const file of files)if(!reuse||!s.isIndexed?.(file))await s.indexFile(file);
 }
 currentRows(type){
  const s=this.plugin.searchReview,refs=s.references?.(),rows=[];
  for(const [path,record] of s.records){
   if(record.type&&record.type!==type)continue;
   const row=s.entry(path,refs);
   if(row?.type===type&&this.app.vault.getAbstractFileByPath(row.path)===row.file)rows.push(row);
  }
  return rows;
 }
 rows(){return this.currentRows('result');}
 annotationRows(){return this.currentRows('annotation');}
 questionGroups(){const groups=new Map();for(const row of this.annotationRows()){const id=identity(row.m);if(id){if(!groups.has(id))groups.set(id,[]);groups.get(id).push(row);}}return groups;}
 snapshot(file){const rows=this.rows(),owner=rows.find(row=>row.file===file);if(!owner)throw Error('Open a saved result first.');const id=identity(owner.m);if(!id)throw Error('This result is missing its stable identity. Your note was kept.');const groups=new Map();for(const row of rows){const key=identity(row.m);if(key){if(!groups.has(key))groups.set(key,[]);groups.get(key).push(row);}}if(groups.get(id)?.length!==1)throw Error('This result has a duplicate identity. Resolve the duplicate before connecting it.');const uses=ids(owner.m).map(key=>{const group=groups.get(key)||[],row=group.length===1?group[0]:null;return {id:key,row,issue:key===id?'Self connection':group.length>1?'Ambiguous result link':!row?'Unavailable result':row.m.selection!=='accepted'?'Needs acceptance':''};});const usedBy=rows.filter(row=>row!==owner&&identity(row.m)&&groups.get(identity(row.m))?.length===1&&(()=>{try{return ids(row.m).includes(id);}catch{return false;}})());const questionGroups=this.questionGroups(),questions=questionIds(owner.m).map(id=>{const group=questionGroups.get(id)||[],row=group.length===1?group[0]:null;return {id,row,issue:group.length>1?'Ambiguous question link':!row?'Unavailable question':!row.hasQuestions?'Question section is empty':''};});return {owner,id,uses,usedBy,groups,questions,questionGroups};}
 choices(view){const existing=new Map(view.uses.map(item=>[item.id,item]));for(const[id,group]of view.groups)if(id!==view.id&&group.length===1&&group[0].m.selection==='accepted'&&!existing.has(id))existing.set(id,{id,row:group[0],issue:''});return [...existing.values()].sort((a,b)=>(a.row?.title||a.issue).localeCompare(b.row?.title||b.issue));}
 questionChoices(view){const existing=new Map(view.questions.map(item=>[item.id,item]));for(const[id,group]of view.questionGroups)if(group.length===1&&group[0].hasQuestions&&!existing.has(id))existing.set(id,{id,row:group[0],issue:''});return [...existing.values()].sort((a,b)=>(a.row?.parent?.m.title||'').localeCompare(b.row?.parent?.m.title||'')||(a.row?.m.source_page||0)-(b.row?.m.source_page||0)||(a.row?.title||a.issue).localeCompare(b.row?.title||b.issue));}
 matches(q){return new Set(this.plugin.searchReview.search({q,target:'notes',match:'any',scope:'*',view:'all',project:'*',kind:'*',questionState:'any',sort:'source',includeDismissed:true}).map(row=>row.file));}
 context(row){return [row.parent?.m.title,row.m.source_page?'PDF page '+row.m.source_page:'',row.localOnly?'Local only':'',row.type==='annotation'?(row.resolved?'Resolved question':'Open question'):row.m.selection!=='accepted'?'Suggested':''].filter(Boolean).join(' · ');}
 apply(file,baseline,desired,expectedId,questionChange){const job=async()=>{await this.plugin.pdfAnnotations.deletions.flushNote(file);await this.refresh();if(questionChange)await this.refreshQuestions();const view=this.snapshot(file),next=ids({uses_results:desired}),oldQuestions=questionIds(view.owner.m),nextQuestions=questionChange?questionIds({related_questions:questionChange.desired}):oldQuestions;if(questionChange&&!same(oldQuestions,questionChange.baseline))throw Error('Question connections changed while this dialog was open. Reopen it before saving.');if(questionChange)for(const id of nextQuestions){if(questionChange.baseline.includes(id))continue;const group=view.questionGroups.get(id);if(group?.length!==1||!group[0].hasQuestions)throw Error('A selected question is no longer available. Reopen the connections.');}if(expectedId&&view.id!==expectedId)throw Error('This result identity changed. Reopen its connections.');if(!same(ids(view.owner.m),baseline))throw Error('Connections changed while this dialog was open. Reopen it before saving.');for(const id of next){if(id===view.id)throw Error('A result cannot use itself.');if(baseline.includes(id))continue;const group=view.groups.get(id);if(group?.length!==1||group[0].m.selection!=='accepted')throw Error('A selected result is no longer available or accepted. Reopen the connections.');}
  this.plugin.proofs?.validateLinks(file,next.filter(id=>!baseline.includes(id)));
  await libraryWrites(this.plugin).processFrontMatter(file,m=>{if(m.type!=='research-result'||identity(m)!==view.id||!same(ids(m),baseline)||questionChange&&!same(questionIds(m),questionChange.baseline))throw Error('This result changed while saving. Reopen its connections.');
   if(!same(next,baseline)){
    // Only an explicit unlink may discard its memo. Refuse a partial parse.
    G.edges(m);
    if(Array.isArray(m.proof_dependencies))m.proof_dependencies=m.proof_dependencies.filter(item=>{
     const target=item.target.trim();
     return !target.startsWith('r:')||next.includes(target.slice(2).trim());
    });
    if(next.length)m.uses_results=next;else delete m.uses_results;
   }
   if(questionChange){if(nextQuestions.length)m.related_questions=nextQuestions;else delete m.related_questions;}});await this.plugin.searchReview.indexFile(file);this.plugin.searchReview.emit();return next.length;};const pending=this.queue.catch(()=>{}).then(job);this.queue=pending;return pending;}
 open(file){const modal=new ConnectionPicker(this,file);modal.open();return modal;}
 async render(el,file){await this.refresh(true);let view;try{view=this.snapshot(file);}catch(e){const row=this.rows().find(row=>row.file===file);if(row&&!identity(row.m)&&row.m.uses_results==null&&row.m.related_questions==null)return;el.createEl('p',{text:e.message,cls:'research-meta'});return;}if(!view.uses.length&&!view.usedBy.length&&!view.questions.length)return;const host=el.createDiv({cls:'research-result-connections'});for(const [title,items]of [['Uses',view.uses],['Related questions',view.questions],['Used by',view.usedBy.map(row=>({row,issue:''}))]]){if(!items.length)continue;const group=host.createDiv({cls:'research-connection-group'});group.createEl('p',{text:title,cls:'research-meta research-connection-heading'});for(const item of items){const line=group.createDiv({cls:'research-connection-item'});if(item.row)this.plugin.button(line,item.row.title,()=>this.plugin.open(item.row.path)).addClass('research-title-link');else line.createSpan({text:item.issue,cls:'research-meta'});const context=item.row?this.context(item.row):'';if(item.issue&&item.row||context)line.createEl('p',{text:[item.issue,context].filter(Boolean).join(' · '),cls:'research-meta'});}}}
 async renderAnnotation(el,file){await this.refresh(true);await this.plugin.searchReview.indexFile(file);const row=this.plugin.searchReview.entry(file.path),id=row&&identity(row.m);if(!id||this.questionGroups().get(id)?.length!==1)return;const results=this.rows().filter(result=>{try{return questionIds(result.m).includes(id);}catch{return false;}});if(!results.length)return;const host=el.createDiv({cls:'research-result-connections'});host.createEl('p',{text:'Related results',cls:'research-meta research-connection-heading'});for(const result of results){const line=host.createDiv({cls:'research-connection-item'});this.plugin.button(line,result.title,()=>this.plugin.open(result.path)).addClass('research-title-link');line.createEl('p',{text:this.context(result),cls:'research-meta'});}}

};
module.exports.ids=ids;
module.exports.questionIds=questionIds;
