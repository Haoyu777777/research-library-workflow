const libraryWrites=require('./library-writes');
const {Modal,Component,MarkdownRenderer,Notice}=require('obsidian');
const {caption:sourceCaption}=require('./math-search');
const MathLibrary=require('./math-library');
const ResultStatus=require('./result-status');
const {labels,topics,index,filter}=MathLibrary;

function select(el,name,values,initial,change){
  const input=el.createEl('select',{cls:'dropdown',attr:{'aria-label':name}});
  for(const [key,label] of values)input.createEl('option',{value:key,text:label});
  input.value=initial;
  input.onchange=()=>change(input.value);
  return input;
}
const kindField=entry=>entry.type==='annotation'?'annotation_kind':entry.type==='result'?'kind':'review_kind';
function identity(m,key){
  return JSON.stringify([m.type,m.id,m.source_pdf,m.source_sha256,m.source_page,m.pdf_annotation_nm,
    m.annotation_external_id,m.annotation_id,m.annotation_title,m.title,m.selection,m[key],m.math_topics,m.math_title_ignored]);
}

class Organize extends Modal{
  constructor(browser,row){super(browser.app);this.browser=browser;this.row=row;}
  onOpen(){
    this.browser.plugin.keepDialogOpen(this);
    const {entry,kind,review}=this.row;
    this.modalEl.addClass('research-dialog','rl-organize');
    this.titleEl.setText(review?'Classify passage':'Organize result');
    const body=this.contentEl;
    body.createEl('p',{text:entry.title});
    const choices=Object.entries(labels).filter(([k])=>entry.type==='result'||k!=='passage');
    if(review)choices.push(['comment','Keep as comment']);
    const kindLabel=body.createEl('label',{text:'Mathematical type'});
    this.kind=select(kindLabel,'Mathematical type',choices,kind,()=>{this.input.disabled=this.kind.value==='comment';});
    const topicLabel=body.createEl('label',{text:'Topics'});
    this.original=topics({math_topics:entry.m.math_topics}).join(', ');
    this.input=topicLabel.createEl('input',{attr:{type:'text','aria-label':'Topics',placeholder:'Spectral gap, representation theory'}});
    this.input.value=this.original;
    const noteTags=topics({tags:entry.m.tags});
    body.createEl('small',{text:noteTags.length?'Also indexed from tags · '+noteTags.join(', '):'Separate topics with commas.'});
    const suggestions=body.createDiv({cls:'rl-suggestions'});
    const refresh=()=>{
      suggestions.empty();
      const used=new Set(topics({math_topics:this.input.value}).map(t=>t.toLowerCase()));
      for(const name of this.browser.names.filter(t=>!used.has(t.toLowerCase())).slice(0,8)){
        const b=suggestions.createEl('button',{text:name});
        b.onclick=()=>{this.input.value=[...topics({math_topics:this.input.value}),name].join(', ');refresh();this.input.focus();};
      }
    };
    this.input.oninput=refresh;refresh();
    const actions=body.createDiv({cls:'rl-math-actions'});
    actions.createEl('button',{text:'Cancel'}).onclick=()=>this.close();
    this.submit=actions.createEl('button',{text:'Save',cls:'mod-cta'});
    this.submit.onclick=()=>this.browser.plugin.run(()=>this.save());
    this.input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();this.submit.click();}};
    this.input.focus();
  }
  async save(){
    if(this.submit.disabled)return;
    this.submit.disabled=true;
    const {entry,review}=this.row,{file,path,m}=entry,kind=this.kind.value,field=kindField(entry);
    const p=this.browser.plugin,s=p.searchReview;
    try{
      if(!review&&kind===entry.kind&&this.input.value===this.original){this.close();return;}
      await p.pdfAnnotations.deletions.flushNote(file);
      if(file.path!==path||this.app.vault.getAbstractFileByPath(path)!==file)throw Error('The note moved. Open the library again.');
      await libraryWrites(p).processFrontMatter(file,current=>{
        if(identity(current,field)!==identity(m,field))throw Error('This result changed. Reopen it before editing.');
        if(kind==='comment'&&review){
          current.math_title_ignored=entry.title;
          return;
        }
        if(!Object.hasOwn(labels,kind))throw Error('Choose a mathematical type.');
        current[field]=kind==='passage'?'comment':kind;
        delete current.math_title_ignored;
        if(this.input.value!==this.original){
          const names=topics({math_topics:this.input.value});
          if(names.length)current.math_topics=names;
          else delete current.math_topics;
        }
      });
      await s.indexFile(file);s.emit();this.close();
      if(review)new Notice(kind==='comment'?'Kept as a comment.':'Added to the results library.');
    }finally{this.submit.disabled=false;}
  }
}

const Comparison=require('./comparison');
function citation(e){
 return sourceCaption(e.localOnly,e.parent?.title||e.m.source_pdf?.split('/').pop(),e.parent?.m?.pdf_version,e.m.source_page?'p. '+e.m.source_page:'');
}
class Compare extends Modal{
 constructor(browser,row){super(browser.app);this.browser=browser;this.first=row;this.p=browser.plugin;}
 onOpen(){
  this.p.keepDialogOpen(this);
  this.modalEl.addClass('rl-compare');
  this.titleEl.setText('Compare results');
  this.pick();
 }
 reset(){
  this.component?.unload();this.component=null;
  this.contentEl.empty();this.contentEl.scrollTop=0;
 }
 pick(){
  this.reset();
  const el=this.contentEl,e=this.first.entry;
  el.createEl('strong',{text:this.first.heading});
  el.createDiv({text:citation(e),cls:'research-meta'});
  if(e.m.result_usage==='adaptation'||e.proposedStatement)
   this.p.button(el,'Compare with my adaptation',()=>this.show(this.first,true));
  const input=el.createEl('input',{attr:{type:'search','aria-label':'Choose second result',placeholder:'Search all saved results by title, paper or topic…'}});
  const list=el.createDiv({cls:'rl-choices'});
  const draw=()=>{
   list.empty();
   const rows=filter(this.browser.allRows,{query:input.value}).filter(r=>r.entry.path!==e.path);
   if(!rows.length)list.createEl('p',{text:'No other saved results match. Try fewer words or classify another passage.'});
   for(const row of rows){
    const b=this.p.button(list,row.heading,()=>this.show(row));
    b.createEl('small',{text:citation(row.entry)||row.entry.path});
   }
  };
  input.oninput=draw;draw();input.focus();
 }
 async show(other,paired=false){
  this.reset();
  const body=this.contentEl,p=this.p,search=p.searchReview,refs=search.references();
  const bar=body.createDiv({cls:'rl-math-actions'});
  p.button(bar,'Choose another',()=>this.pick());
  const c=this.component=new Component();c.load();
  const rows=[this.first,other],entries=rows.map(r=>search.entry(r.entry.path,refs));
  if(entries.some((e,i)=>!e||e.file!==rows[i].entry.file||this.app.vault.getAbstractFileByPath(e.path)!==e.file||!filter(index([e])).length)){
   body.createEl('p',{text:'A result moved or changed. Reopen the results library.'});return;
  }
  const graph=Comparison.graph([...search.records.keys()].map(k=>search.entry(k,refs)).filter(Boolean));
  const raw=await Promise.all(entries.map(e=>this.app.vault.read(e.file)));
  if(c!==this.component)return;
  const cols=entries.map((e,i)=>Comparison.column(e,raw[i],graph,paired&&i===1,paired));
  const grid=body.createDiv({cls:'rl-pair'});
  const go=fn=>()=>{this.close();this.browser.close();return fn();};
  for(const [i,e] of entries.entries()){
   const head=grid.createDiv({cls:'rl-pair-head'}),m=e.m;
   head.createEl('strong',{text:paired?(i?'My adaptation · Draft':'Original · '+rows[i].heading):rows[i].heading});
   head.createDiv({cls:'research-meta',text:citation(e)});
   if(e.type==='result'&&!(paired&&i))head.createEl('small',{text:ResultStatus.summary(m,e.statement)});
   const nav=head.createDiv({cls:'rl-math-actions'});
   p.button(nav,'Open note',go(()=>p.open(e.path)));
   if(m.source_pdf&&!(paired&&i))p.button(nav,'Original passage',go(()=>p.openPdf(m.source_link||m.source_pdf+(m.source_page?'#page='+m.source_page:''),e.path)));
   if(!paired&&m.result_usage==='adaptation')head.createEl('small',{text:'Showing original statement'});
  }
  const images=entries.map((e,i)=>!(paired&&i)&&e.m.excerpt_image&&this.app.vault.getAbstractFileByPath(e.m.excerpt_image));
  for(const label of Object.keys(cols[0])){
   if(label!=='Statement'&&!cols.some(col=>col[label]))continue;
   grid.createEl('h3',{text:paired&&label==='Assumptions'?'Assumptions and changes':label});
   for(const [i,e] of entries.entries()){
    const cell=grid.createDiv({cls:'rl-pair-cell'}),img=images[i],value=cols[i][label];
    if(label==='Statement'&&!(paired&&i)&&(!value||e.type==='annotation')){
     const fallback=()=>{if(e.passage||value)cell.createEl('p',{text:e.passage||value});else cell.createEl('small',{text:'See original passage.'});};
     if(img){p.previews.snapshot(cell,img.path,fallback);continue;}
     if(!value&&e.passage){fallback();continue;}
    }
    if(value){
     const safe=value.replace(/!\[/g,'[').replace(/<(?=\/?(?:img|iframe|video|audio|source|object|embed|script|style|link|svg|picture|input)\b[^>]*>)/gi,'&lt;').replace(/^(\s*)(`{3,}|~{3,}).*$/gm,'$1$2');
     await MarkdownRenderer.render(this.app,safe,cell,e.path,c);
     if(this.component!==c)return;
    }else cell.createEl('small',{text:label==='Statement'?(paired&&i?'No proposed statement yet.':'See original passage.'):'Not recorded'});
   }
  }
 }
 onClose(){this.reset();}
}

class Browser extends Modal{
  constructor(plugin,project,source){
    super(plugin.app);this.plugin=plugin;this.source=source;
    this.state={view:'saved',project:project||'*',kind:'*',topic:'*',work:'*',query:''};
  }
  onOpen(){
    const p=this.plugin,body=this.contentEl;
    p.keepDialogOpen(this);
    this.modalEl.addClass('research-dialog','rl-math');
    this.titleEl.setText('Mathematical results');
    if(this.source){
      const scope=body.createDiv({cls:'rl-math-actions rl-paper-scope'});
      scope.createEl('small',{text:p.fields(this.source).title||this.source.basename});
      p.button(scope,'All papers',()=>{this.source=null;scope.remove();this.refresh();});
    }
    this.tabs=body.createDiv({cls:'rl-math-tabs'});
    this.buttons={};
    for(const [key,name] of [['saved','Library'],['pinned','Pinned'],['review','Suggestions']]){
      const b=this.tabs.createEl('button',{attr:{'aria-label':name}});
      this.buttons[key]={b,name};
      b.onclick=()=>{this.state.view=key;this.draw();};
    }
    this.work=select(this.tabs,'My work',[['*','All activity'],['any','My work'],['notes','Notes'],['draft','Adaptations'],['open','Open questions'],['resolved','Resolved questions'],['proof','Proof links'],['check','Dependencies to check']],'*',v=>{this.state.work=v;this.draw();});
    const controls=body.createDiv({cls:'rl-math-controls'});
    this.search=controls.createEl('input',{attr:{type:'search','aria-label':'Search results library',placeholder:'Search titles, math or authors…'}});
    this.search.oninput=()=>{this.state.query=this.search.value;this.draw();};
    this.kind=select(controls,'Result type',[['*','All types'],...Object.entries(labels)],'*',v=>{this.state.kind=v;this.draw();});
    this.topic=select(controls,'Topic',[],'*',v=>{this.state.topic=v;this.draw();});
    this.project=select(controls,'Project',[['*','All projects'],...p.projects.all().map(t=>[t.id,t.title])],this.state.project,v=>{this.state.project=v;this.draw();});
    if(!this.project.value)this.project.value=this.state.project='*';
    this.list=body.createDiv({cls:'rl-math-list'});
    this.live=body.createDiv({cls:'rl-math-footer',attr:{role:'status'}});
    this.listener=this.app.workspace.on('research-library-search-updated',()=>{
      clearTimeout(this.refreshTimer);this.refreshTimer=setTimeout(()=>this.refresh(),120);
    });
    this.refresh();this.search.focus();
  }
  refresh(){
    if(this.closed)return;
    this.allRows=this.plugin.resultsLibrary.rows();
    this.rows=this.source?MathLibrary.forSource(this.allRows,this.plugin.fields(this.source)):this.allRows;
    const names=new Map();
    for(const row of this.rows)for(const name of row.topics)names.set(name.toLowerCase(),name);
    this.names=[...names.values()].sort((a,b)=>a.localeCompare(b));
    this.topic.empty();
    for(const [value,text] of [['*','All topics'],[':none','No topic'],...this.names.map(t=>[t.toLowerCase(),t])])
      this.topic.createEl('option',{text,value});
    this.topic.value=this.state.topic;
    if(!this.topic.value)this.topic.value=this.state.topic='*';
    this.draw(true);
  }
  draw(keep=false){
    const scroll=keep?this.list.scrollTop:0;
    const opened=keep?this.list.querySelector('details[open]')?.dataset.path:null;
    this.previewComponent?.unload();this.previewComponent=null;
    this.list.empty();
    const sets={};
    for(const [view,{b,name}] of Object.entries(this.buttons)){
      sets[view]=filter(this.rows,{...this.state,view});
      b.setText(name+'  '+sets[view].length);
      b.setAttribute('aria-pressed',String(this.state.view===view));
    }
    const view=this.state.view,rows=sets[view];
    if(!rows.length){
      const empty=this.list.createDiv({cls:'rl-math-empty'});
      empty.createEl('p',{text:!this.rows.length&&!this.source&&view==='saved'?'Save a lemma, theorem or definition from a comment with More → Save result…':view==='review'?'No suggestions match these filters.':view==='pinned'?'No pinned results match these filters.':'No results match these filters.'});
      if(view!=='review'&&sets.review.length)empty.createEl('button',{text:'See suggestions'}).onclick=()=>this.buttons.review.b.click();
      if(this.state.work!=='*'||this.state.kind!=='*'||this.state.query||this.state.topic!=='*'||this.state.project!=='*')
        empty.createEl('button',{text:'Clear filters'}).onclick=()=>{
          this.work.value=this.kind.value=this.topic.value=this.project.value='*';this.search.value='';
          Object.assign(this.state,{work:'*',kind:'*',topic:'*',project:'*',query:''});this.draw();
        };
    }
    let group;
    for(const row of rows){
      const e=row.entry,m=e.m;
      const key=JSON.stringify([m.source_pdf,m.source_sha256,e.parent?.path]);
      if(group!==key){
        group=key;
        const header=this.list.createDiv({cls:'rl-math-source'});
        header.createEl('strong',{text:e.parent?.title||m.source_pdf?.split('/').pop()?.replace(/\.pdf$/i,'')||'Research notes'});
        const subtitle=[e.authors,e.parent?.m?.pdf_version].filter(Boolean).join(' · ');
        if(subtitle)header.createEl('small',{text:subtitle});
      }
      const item=this.list.createEl('details',{cls:'rl-math-item'});item.dataset.path=e.path;
      const summary=item.createEl('summary');
      if(e.pinned)this.plugin.pinIndicator(summary);
      const caption=summary.createSpan({cls:'rl-math-caption'});
      caption.createSpan({text:row.heading});
      if(!row.heading.toLowerCase().startsWith(row.kind+' '))summary.createSpan({text:labels[row.kind],cls:'rl-math-kind'});
      const sub=sourceCaption(e.localOnly,row.review,...row.topics);
      if(sub.length)caption.createEl('small',{text:sub});
      if(row.work.labels.length)caption.createEl('small',{cls:'rl-work-summary',text:row.work.labels.join(' · ')});
      if(m.source_page)summary.createSpan({text:'p. '+m.source_page,cls:'rl-math-page'});
      item.ontoggle=()=>{
        if(!item.isConnected)return;
        if(!item.open){
          if(this.activeItem===item){this.previewComponent?.unload();this.previewComponent=null;this.activeItem=null;}
          item.querySelector('.rl-math-preview')?.remove();return;
        }
        if(this.activeItem&&this.activeItem!==item)this.activeItem.open=false;
        this.activeItem=item;
        this.previewComponent?.unload();
        const component=this.previewComponent=new Component();component.load();
        this.plugin.run(()=>this.preview(item,row,component));
        requestAnimationFrame(()=>{
          if(!item.isConnected||!item.open)return;
          const y=item.getBoundingClientRect().top-this.list.getBoundingClientRect().top;
          if(y<0||y>this.list.clientHeight*.38)this.list.scrollTop+=y-56;
        });
      };
      if(e.path===opened)item.open=true;
    }
    this.live.setText(this.plugin.searchReview.failures.size?'Some notes could not be indexed.':view==='review'?
      'Title matches need classification. Open suggested results to review them.':
      'Expand a row to see the passage. Add more through Review settings → Mathematical type.');
    this.list.scrollTop=scroll;
  }
  async preview(item,row,component){
    const p=this.plugin,e=row.entry,m=e.m;
    const box=item.createDiv({cls:'rl-math-preview'});
    const nav=box.createDiv({cls:'rl-math-actions'});
    const go=fn=>()=>{this.close();return fn();};
    p.button(nav,'Open note',go(()=>p.open(e.file.path)));
    if(m.source_pdf)p.button(nav,'Original passage',go(()=>p.openPdf(m.source_link||m.source_pdf+(m.source_page?'#page='+m.source_page:''),e.file.path)));
    if(row.review==='Suggested result'){
      p.button(nav,'Accept for reference',()=>p.decideSuggestion(e,'accepted'));
      p.button(nav,'Dismiss',()=>p.decideSuggestion(e,'dismissed'));
    }else p.button(nav,row.review?'Classify':'Organize',()=>new Organize(this,row).open());
    if(!row.review)p.button(nav,'Compare',()=>{this.compare=new Compare(this,row);this.compare.open();});
    if(!row.review)p.button(nav,'Dependencies',()=>p.proofs.open(e.file,this));
    if(!row.review)p.button(nav,e.pinned?'Unpin':'Pin',()=>p.searchReview.togglePin(e.file));
    if(e.type==='result')box.createEl('small',{text:ResultStatus.summary(m,e.statement)});
    for(const link of row.work.links)box.createDiv({cls:'rl-work-detail',text:link.text});
    if(row.work.used.length)box.createDiv({cls:'rl-work-detail',text:'Used by · '+row.work.used.join(' · ')});
    p.previews.render(box,e);
    box.appendChild(nav);
  }
  onClose(){
    this.compare?.close();this.closed=true;clearTimeout(this.refreshTimer);
    if(this.listener)this.app.workspace.offref(this.listener);
    this.previewComponent?.unload();this.contentEl.empty();
  }
}
module.exports=class ResultsLibrary{
  constructor(plugin){
    this.plugin=plugin;
    plugin.addCommand({id:'open-mathematical-results',name:'Open mathematical results library',callback:()=>plugin.run(()=>this.open())});
    plugin.register(()=>this.modal?.close());
  }
  rows(){
    const search=this.plugin.searchReview,refs=search.references();
    const entries=[...search.records.keys()].map(key=>search.entry(key,refs)).filter(Boolean);
    return Comparison.workIndex(index(entries),entries);
  }
  saved(project='*'){
    return filter(this.rows(),{project,view:'saved'});
  }
  counts(entries){
    return MathLibrary.counts(entries);
  }
  async open(project='*',view='saved',source=null){
    await this.plugin.searchReview.ready;
    this.modal?.close();
    this.modal=new Browser(this.plugin,project,source);this.modal.state.view=view;this.modal.open();
  }
};
