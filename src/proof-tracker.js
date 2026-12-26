const libraryWrites=require('./library-writes');
const {Modal,Notice}=require('obsidian');
const G=require('./proof-graph');
const statuses={check:'Check assumptions',direct:'Use directly',adapt:'Needs adaptation'};
const context=e=>[e.parent?.title,e.m.source_page?'p. '+e.m.source_page:null].filter(Boolean).join(' · ');
const norm=s=>String(s).normalize('NFKD').toLowerCase().replace(/[\p{M}_{}]/gu,'');
function snapshot(p,file){
  const s=p.searchReview,refs=s.references(),entries=[...s.records.keys()].map(k=>s.entry(k,refs)).filter(e=>e&&['result','annotation','note'].includes(e.type)&&p.app.vault.getAbstractFileByPath(e.path)===e.file);
  const owner=entries.find(e=>e.file===file);
  if(!owner)throw Error('Open a result, annotation or research note first.');
  const graph=G.graph(entries),id=G.key(owner.m);
  if(id&&graph.get(id)!==owner)throw Error('Duplicate note identity. Check Library Health first.');
  return {owner,graph,id};
}
const parts=require('./proof-math'),{typeset}=parts;
const buildMap=require('./proof-map');
class ProofMap extends Modal{
 constructor(service,file,tracker=null){
  super(service.app);this.service=service;this.file=file;this.tracker=tracker;
 }
 onOpen(){
  this.service.p.keepDialogOpen(this);
  this.modalEl.addClass('rl-map');
  this.titleEl.setText('Proof map');
  const p=this.service.p,t=this.tracker,view=t||snapshot(p,this.file);
  const {rows,root,issues}=buildMap(view.owner,view.graph,t?.list);
  const dirty=t&&!t.saveButton.disabled;
  const el=this.contentEl,bar=el.createDiv({cls:'rl-map-tools'});
  const count=rows.length-1;
  bar.createEl('small',{text:count+' '+(count===1?'link':'links')+' · '+issues+' to review'+(dirty?' · Unsaved preview':'')});
  const edit=p.button(bar,count?'Edit links':'Add dependency',()=>{
   this.close();if(t)t.input.focus();else return this.service.open(this.file);
  });
  edit.disabled=!!root.problem;
  if(!count&&!root.problem)el.createEl('p',{text:'No dependencies recorded. Add a result this proof relies on to start a branch.'});
  if(dirty)el.createEl('small',{text:'Return to the editor to save or cancel changes before opening notes.'});
  const tree=el.createDiv({cls:'rl-map-tree'});
  let filterButton;
  const jump=r=>{
   if(r.box.hidden)filterButton?.click();
   for(let n=r.parent;n;n=n.parent)if(n.branch)n.branch.open=true;
   r.card.focus();r.card.scrollIntoView({block:'nearest'});
  };
  const visit=e=>{
   if(dirty)return;
   this.close();t?.close();t?.browser?.close();return p.open(e.file.path);
  };
  for(const r of rows){
   const host=r.parent?.branch||tree;
   const box=r.box=host.createDiv({cls:'rl-map-node'});
   const card=r.card=box.createDiv({cls:'rl-map-card',attr:{tabindex:'-1'}});
   const line=card.createDiv({cls:'rl-map-line'});
   line.createSpan({text:String(r.number),cls:'rl-map-number'});
   const title=r.entry?.title||r.label;
   if(r.entry&&!dirty){
    const link=p.button(line,title,()=>visit(r.entry));link.addClass('rl-map-title');link.title=r.entry.path;
   }else line.createEl('strong',{text:title});
   if(r.state)line.createSpan({text:r.state,cls:r.issue?'rl-map-alert':'rl-map-ok'});
   if(r.entry&&context(r.entry))card.createEl('small',{text:context(r.entry)});
   if(r.problem)card.createEl('small',{text:r.problem});
   if(r.memo)typeset(card.createDiv({cls:'rl-map-memo'}),r.memo);
   if(r.shared)p.button(card,(r.state==='Circular link'?'Back to ':'Shared · See ')+r.shared.number,()=>jump(r.shared));
   if(r.children.length){
    r.branch=box.createEl('details');r.branch.open=true;
    r.summary=r.branch.createEl('summary',{text:'Uses '+r.children.length});
   }
  }
  if(issues){
   const button=filterButton=p.button(bar,'Needs review',()=>{
    const only=button.getAttribute('aria-pressed')!=='true';
    button.setAttribute('aria-pressed',String(only));
    button.setText(only?'Show all':'Needs review');
    for(const r of rows){
     r.box.hidden=only&&!r.show;
     if(r.branch){
      const n=r.children.filter(c=>!only||c.show).length;
      r.branch.hidden=!n;r.branch.open=true;r.summary.setText('Uses '+n);
     }
    }
   });button.setAttribute('aria-pressed','false');
  }
  const incoming=view.graph.incoming(view.id);
  if(incoming.length){
   tree.createEl('h4',{text:'Used by'});
   for(const e of incoming)p.button(tree,e.title,()=>visit(e)).disabled=!!dirty;
  }
  if(!count&&!root.problem)edit.focus();
 }
}

class ProofModal extends Modal{
  constructor(service,file,view){super(service.app);Object.assign(this,{service,file,...view});this.p=service.p;}
  onOpen(){
    this.p.keepDialogOpen(this);
    this.modalEl.addClass('research-dialog','rl-proof');
    this.titleEl.setText('Proof dependencies');
    const body=this.contentEl;
    body.createEl('strong',{text:this.owner.title});
    this.changed=new WeakSet();
    this.list=G.edges(this.owner.m);
    this.initial=JSON.stringify(this.list);
    this.key=G.baseline(this.owner.m);
    this.input=body.createEl('input',{attr:{type:'search','aria-label':'Find dependency',placeholder:'Add a result by name, topic, paper or author…'}});
    this.results=body.createDiv({cls:'rl-proof-search'});
    this.input.oninput=()=>this.p.run(()=>this.search());
    this.panel=body.createDiv({cls:'rl-proof-panel'});
    this.info=body.createEl('small',{attr:{role:'status'}});
    const footer=body.createDiv({cls:'rl-math-actions'});
    this.p.button(footer,'Proof map',()=>this.service.map(this.file,this));
    this.p.button(footer,'Cancel',()=>this.close());
    this.saveButton=this.p.button(footer,'Save links',()=>this.save(),true);
    this.draw();this.input.focus();
  }
  search(){
    const q=norm(this.input.value.trim());this.results.empty();if(!q)return;
    const terms=q.split(/\s+/);
    let n=0;
    for(const [id] of this.graph.groups){
      const e=this.graph.get(id);
      if(!this.graph.eligible(e)||e===this.owner||this.list.some(x=>x.target===id))continue;
      const text=norm([e.title,e.kind,e.authors,e.m.math_topics,e.m.tags,context(e),e.passage,e.statement].join(' '));
      if(!terms.every(t=>text.includes(t)))continue;
      const branch=this.graph.trace(id),cycle=branch.seen.has(this.id);
      const b=this.results.createEl('button',{text:e.title});
      b.createEl('small',{text:cycle?'Would create a circular dependency':branch.problem||context(e)});
      b.disabled=cycle||!!branch.problem;
      b.onclick=()=>{
        this.list.push({target:id,status:'check',assumptions:'',label:e.title});
        this.input.value='';this.search();this.draw();this.panel.scrollTop=0;
      };
      if(++n===15)break;
    }
    if(!n)this.results.createEl('small',{text:'No matching saved results or classified notes.'});
  }
  update(){
    this.saveButton.disabled=this.initial===JSON.stringify(this.list);
    const open=this.list.filter(d=>this.changed.has(d)||d.status!=='direct'||!this.graph.eligible(this.graph.get(d.target))).length;
    this.info.setText(this.list.length?this.list.length+' direct · '+open+' to check or adapt':'Add a dependency to record how you use it.');
  }
  draw(){
    const host=this.panel,g=this.graph;
    host.empty();
    const indirect=new Set(),direct=new Set(this.list.map(d=>d.target));
    for(const d of [...this.list].reverse()){
      const e=g.get(d.target),available=g.eligible(e);
      const box=host.createDiv({cls:'rl-proof-step'}),bar=box.createDiv({cls:'rl-proof-row'});
      bar.createEl('strong',{text:e?.title||d.label||'Unavailable result'});
      const remove=this.p.button(bar,'Unlink',()=>{this.list=this.list.filter(x=>x!==d);this.draw();this.search();});
      remove.title='Remove this connection only';
      if(!available){box.createEl('small',{text:'Missing, ambiguous or no longer classified. The link is preserved.'});this.editMemo(box,d,'',false);continue;}
      box.createEl('small',{text:context(e)});
      const branch=g.trace(d.target),reachable=branch.seen;
      const stale=d.status!=='check'&&d.stamp!==G.stamp(e);
      if(stale||branch.problem)this.changed.add(d);
      else this.changed.delete(d);
      const warning=branch.problem||stale?box.createEl('small',{text:branch.problem||'Source changed. Recheck the assumptions.'}):null;
      for(const target of reachable)indirect.add(target);
      if(reachable.has(this.id))box.createEl('small',{text:'Circular dependency detected.'});
      const select=box.createEl('select',{cls:'dropdown',attr:{'aria-label':'How to use '+e.title}});
      for(const [value,text]of Object.entries(statuses))select.createEl('option',{value,text});
      let prior;
      if(stale){
        prior=select.createEl('option',{value:'',text:'Previously: '+statuses[d.status]});
        prior.disabled=true;
      }
      select.disabled=!!branch.problem;
      select.value=stale?'':d.status;
      select.onchange=()=>{
        d.status=select.value;
        if(d.status==='check')delete d.stamp;
        else d.stamp=G.stamp(e);
        this.changed.delete(d);prior?.remove();warning?.remove();
        this.update();
      };
      this.editMemo(box,d,e.title,!branch.problem);
      const go=this.p.button(box,'Open note',()=>this.visit(e));go.addClass('research-title-link');
    }
    for(const [name,entries] of [['Indirect dependencies',[...indirect].filter(x=>!direct.has(x)&&x!==this.id).map(g.get)],['Used by',g.incoming(this.id)]]){
      if(!entries.length)continue;
      host.createEl('h4',{text:name});
      for(const e of entries)if(e)this.p.button(host,e.title,()=>this.visit(e)).title=context(e);else host.createEl('small',{text:'Unresolved link'});
    }
    this.update();
  }
  editMemo(box,d,title,editable=true){
    if(!editable){
      if(d.assumptions.trim())typeset(box.createDiv({cls:'rl-proof-preview'}),d.assumptions);
      return;
    }
    const label=box.createEl('label',{cls:'rl-proof-label',text:'Assumptions'});
    const memo=label.createEl('textarea',{attr:{rows:3,'aria-label':'Assumptions for '+title,placeholder:'Which assumptions hold? What needs to change?'}});
    const preview=box.createDiv({cls:'rl-proof-preview',attr:{'aria-label':'Assumptions preview'}});
    const refresh=()=>{
      preview.hidden=!parts(d.assumptions).some(part=>part.tex);
      if(!preview.hidden)typeset(preview,d.assumptions);
    };
    memo.value=d.assumptions;refresh();
    let timer;
    memo.oninput=()=>{
      d.assumptions=memo.value;this.update();
      clearTimeout(timer);timer=setTimeout(()=>{if(preview.isConnected)refresh();},160);
    };
  }
  close(){
    if(this.saving)return;
    if(this.saveButton&&!this.saveButton.disabled){
      if(this.warning?.isConnected){this.saveButton.focus();return;}
      const warning=this.warning=this.contentEl.createDiv({cls:'rl-proof-warning',attr:{role:'alert'}});
      warning.createSpan({text:'Unsaved changes. Save links before closing?'});
      this.p.button(warning,'Keep editing',()=>warning.remove());
      this.p.button(warning,'Discard changes',()=>this.dismiss());
      this.saveButton.focus();return;
    }
    this.dismiss();
  }
  dismiss(){super.close();}
  visit(e){
    if(this.saving||!this.saveButton.disabled)throw Error('Save or cancel your edits before opening another note.');
    this.close();this.browser?.close();return this.p.open(e.path);
  }
  async save(){
    if(this.saving)return;
    this.saving=true;this.contentEl.inert=true;
    try{
      await this.service.save(this.file,this.key,this.list,this.graph);
      this.dismiss();new Notice('Proof dependencies saved.');
    }finally{this.saving=false;this.contentEl.inert=false;}
  }
}
module.exports=class ProofTracker{
  constructor(p){
    this.p=p;this.app=p.app;
    p.addCommand({id:'proof-dependencies',name:'Proof dependencies',callback:()=>p.run(()=>this.open(this.app.workspace.getActiveFile()))});
    p.addCommand({id:'proof-map',name:'Proof map',callback:()=>p.run(()=>this.map(this.app.workspace.getActiveFile()))});
    p.register(()=>{this.mapModal?.close();this.modal?.dismiss();});
  }
  renderAssumptions(el,file,m){
    if(!m.proof_dependencies?.length)return;
    let saved;
    try{saved=G.edges(m).filter(d=>d.assumptions.trim());}
    catch{el.createDiv({cls:'research-meta',text:'Proof links need review.'});return;}
    if(!saved.length)return;
    const group=el.createDiv({cls:'rl-proof-saved'});
    const p=this.p;
    p.button(group,'Proof assumptions',()=>this.open(file)).addClass('research-title-link');
    const rows=new Map();
    for(const entry of p.searchReview.records.values()){
      const key=G.key(entry.m);
      if(key)rows.set(key,rows.has(key)?null:entry);
    }
    for(const d of saved){
      const target=rows.get(d.target);
      const item=group.createDiv({cls:'rl-proof-saved-item'});
      item.createDiv({cls:'research-meta',text:target?.title||d.label||'Linked result'});
      typeset(item.createDiv(),d.assumptions);
    }
  }
  async map(file,tracker=null){
    if(!file)throw Error('Open a research note first.');
    await this.p.searchReview.ready;
    if(!tracker)await this.p.searchReview.indexFile(file);
    this.mapModal?.close();this.mapModal=new ProofMap(this,file,tracker);this.mapModal.open();
  }
  async open(file,browser=null){
    if(!file)throw Error('Open a research note first.');
    await this.p.searchReview.ready;
    await this.p.pdfAnnotations.deletions.flushNote(file);
    await this.p.searchReview.indexFile(file);
    const initial=snapshot(this.p,file);
    const parsed=G.inspect(initial.owner.m);
    if(parsed.problem)return this.map(file);
    for(const d of parsed.links){
      const target=initial.graph.get(d.target);
      if(target)await this.p.searchReview.indexFile(target.file);
    }
    const view=snapshot(this.p,file);
    if(G.inspect(view.owner.m).problem)return this.map(file);
    if(this.modal?.modalEl.isConnected){this.modal.close();if(this.modal.modalEl.isConnected)return;}
    this.modal=new ProofModal(this,file,view);this.modal.browser=browser;this.modal.open();
  }
  validateLinks(file,ids){
    const {graph,id}=snapshot(this.p,file);
    for(const other of ids){
      const branch=graph.trace('r:'+other.trim());
      if(branch.seen.has(id))throw Error('Circular proof dependency.');
      if(branch.problem)throw Error(branch.problem);
    }
  }
  save(file,baseline,list,old){
    const p=this.p,s=p.searchReview,queue=p.resultConnections;
    const job=async()=>{
      await p.pdfAnnotations.deletions.flushNote(file);
      for(const f of new Set([file,...list.map(d=>old.get(d.target)?.file).filter(Boolean)]))await s.indexFile(f);
      const {owner,graph}=snapshot(p,file);
      if(G.baseline(owner.m)!==baseline)throw Error('This proof changed. Reopen its dependencies.');
      graph.validate(owner,list);
      await libraryWrites(this.p).processFrontMatter(file,m=>{
        if(G.baseline(m)!==baseline)throw Error('Links changed while saving. Reopen this proof.');
        G.apply(m,list);
      });
      await s.indexFile(file);s.emit();
    };
    return queue.queue=queue.queue.catch(()=>{}).then(job);
  }
};
