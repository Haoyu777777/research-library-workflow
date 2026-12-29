const {Modal}=require('obsidian');
const discover=require('./library-discovery');
const Similarity=require('./similarity');
const ResultStatus=require('./result-status');
function group(e){
 if(e.kind==='definition')return 'Definitions';
 if(e.type==='result'||['lemma','theorem','corollary','proof','proposition'].includes(e.kind))return 'Results';
 if(e.type==='annotation')return 'Comments';
 return e.type==='note'?'Notes':'Papers';
}
function initial(){
 return {type:'All items',outside:false,privateOnly:false,expanded:new WeakSet(),seen:new WeakSet(),last:null,limit:6,scroll:0,inside:new WeakMap()};
}
class Related extends Modal{
 constructor(owner,source,items,state,includePrivate){
  super(owner.p.app);Object.assign(this,{owner,p:owner.p,source,items,state,includePrivate});
 }
 onOpen(){
  const {source,p,items,contentEl:el,state}=this;
  this.modalEl.addClass('rl-related');this.titleEl.setText('Related research');
  el.createEl('strong',{text:source.title});
  const meta=el.createDiv({cls:'rl-related-meta'});
  const info=meta.createSpan({cls:'research-meta',attr:{'aria-live':'polite'}});
  const reset=p.button(meta,'Reset',()=>{
   Object.assign(state,initial());
   type.value=state.type;outside.checked=priv.checked=only.checked=false;
   refresh();
  });
  reset.title='Clear viewed markers and filters for this source';
  const bar=el.createDiv({cls:'rl-related-bar'});
  const type=bar.createEl('select',{cls:'dropdown',attr:{'aria-label':'Suggestion type'}});
  for(const name of ['All items','Papers','Results','Definitions','Comments','Notes'])type.createEl('option',{text:name,value:name});
  function option(name){
   const label=bar.createEl('label'),input=label.createEl('input',{attr:{type:'checkbox'}});
   label.createSpan({text:name});return input;
  }
  const outside=option('Exclude same paper'),priv=option('Include private'),only=option('Private only');
  outside.parentElement.hidden=!source.m.source_pdf;
  type.value=state.type;outside.checked=state.outside&&!!source.m.source_pdf;priv.checked=this.includePrivate;
  only.checked=priv.checked&&state.privateOnly;
  const list=el.createDiv({cls:'rl-related-list'});
  let hits,rows=[],stop=()=>{};
  this.remember=()=>{
   stop();
   state.scroll=list.scrollTop;
   for(const {file,panel} of rows)if(!panel.hidden)state.inside.set(file,panel.scrollTop);
  };
  const draw=()=>{
   stop();this.disconnectList?.();list.empty();rows=[];
   only.parentElement.hidden=!priv.checked;
   const filtered=hits.filter(h=>(!outside.checked||!h.same)&&(type.value==='All items'||group(h.e)===type.value));
   const {matches,privateCount}=Similarity.scope(filtered,{includePrivate:priv.checked,privateOnly:only.checked});
   const total=matches.length+(only.checked?' private':'')+(matches.length===1?' match':' matches');
   const summary=privateCount===null||only.checked?total:total+' · '+privateCount+' private';
   const update=()=>{
    const seen=matches.filter(h=>state.seen.has(h.e.file)).length;
    info.setText(summary+' · '+seen+' viewed');
    reset.hidden=!seen&&!outside.checked&&!priv.checked&&type.value==='All items'&&!state.last;
    for(const {file,badge} of rows){
     badge.hidden=!state.seen.has(file);
     badge.setText(file===state.last?'Last opened':'Viewed');
    }
   };
   if(!matches.length)list.createEl('p',{text:only.checked?'No private matches with these filters. Clear Private only or try All items.':!items.some(e=>e?.path!==source.path&&Similarity.usable(e))?'Add another paper or write a note on a similar topic to find connections.':'No close matches. Try a broader filter or add a specific topic to the note.'});
   const show=()=>{
    for(const {e,reasons,private:local} of matches.slice(rows.length,state.limit)){
     const file=e.file,row=list.createDiv({cls:'rl-related-row'});
     const check=()=>{if(this.app.vault.getAbstractFileByPath(e.path)!==file)throw Error('This item moved. Reopen Related research.');};
     const head=row.createDiv({cls:'rl-related-head'});
     const link=p.button(head,e.title,()=>{
      stop();toggle();
      if(panel.hidden)state.expanded.delete(file);
      else{state.expanded.add(file);state.seen.add(file);}
      update();
     });
     link.addClass('rl-related-title');link.title=e.path;
     const badge=head.createSpan({cls:'rl-related-seen'});
     row.createEl('small',{text:[group(e),e.parent?.title===e.title?null:e.parent?.title,['paper','draft'].includes(e.type)?e.authors:null,e.m.source_page?'p. '+e.m.source_page:'',local?'Private':'',e.type==='result'?ResultStatus.summary(e.m,e.statement):''].filter(Boolean).join(' · ')});
     row.createDiv({cls:'rl-reasons',text:'Shared · '+reasons.join(' · ')});
     const toggle=p.previews.bind(row,link,e,{guard:check,sourcePath:source.path,expanded:state.expanded.has(file),close:leaf=>{
      if(!el.isConnected)return;
      state.last=file;state.seen.add(file);
      this.owner.offerReturn(source.file,priv.checked,leaf);
      this.close();
     }});
     const panel=row.querySelector('.rl-related-preview');
     rows.push({file,panel,badge});
    }
    update();
   };
   show();
   // Keep loaded depth across filter changes and fill short or resized windows.
   const fill=()=>{
    while(rows.length<matches.length&&list.clientHeight&&list.scrollHeight-list.scrollTop-list.clientHeight<100){
     state.limit+=6;
     show();
    }
   };
   list.onscroll=fill;
   const size=new ResizeObserver(fill);
   size.observe(list);
   this.disconnectList=()=>{size.disconnect();list.onscroll=null;};
   // Snapshots and first pages load after the text. Stop restoring as soon as the reader interacts.
   const restore=()=>{
    list.scrollTop=state.scroll;
    for(const {file,panel} of rows)if(!panel.hidden)panel.scrollTop=state.inside.get(file)||0;
   };
   const observer=new ResizeObserver(restore);
   const events=['wheel','pointerdown','keydown','touchstart'];
   const release=()=>stop();
   const timer=setTimeout(release,3500);
   stop=()=>{clearTimeout(timer);observer.disconnect();for(const event of events)list.removeEventListener(event,release,true);};
   for(const event of events)list.addEventListener(event,release,true);
   for(const {panel} of rows)if(!panel.hidden)observer.observe(panel);
   observer.observe(list);restore();
  };
  const refresh=()=>{hits=Similarity.related(source,items,priv.checked);draw();};
  priv.onchange=only.onchange=type.onchange=outside.onchange=event=>{
   if(!priv.checked)only.checked=false;
   state.type=type.value;state.outside=outside.checked;state.privateOnly=only.checked;
   state.scroll=0;
   if(event.target===priv)refresh();else draw();
  };
  if(!priv.checked&&state.privateOnly){state.privateOnly=false;state.limit=6;state.scroll=0;}
  refresh();
 }
 close(){
  if(this.owner.modal===this)this.owner.modal=null;
  this.disconnectList?.();this.disconnectList=null;
  this.remember?.();this.remember=null;
  super.close();
 }
}
module.exports=class RelatedResearch{
 constructor(p){
  this.p=p;this.sessions=new WeakMap();
  p.register(()=>{this.closed=true;this.modal?.close();this.dismiss();});
  p.registerEvent(p.app.workspace.on('file-open',()=>{
   if(this.bar&&this.destinationView.file!==this.destination)this.dismiss();
  }));
  p.addCommand({id:'related-research',name:'Related research',callback:()=>p.run(()=>this.open(p.app.workspace.getActiveFile()))});
  p.addCommand({id:'back-to-matches',name:'Back to matches',checkCallback:checking=>{
   if(!this.back)return false;
   if(!checking)p.run(this.back);
   return true;
  }});
 }
 dismiss(){this.bar?.remove();this.bar=null;this.back=null;this.destinationView=null;this.destination=null;}
 offerReturn(file,includePrivate,leaf){
  if(this.closed)return;
  this.dismiss();
  // Opening a preview can finish after a tab was closed or reused.
  const view=leaf?.view,host=view?.containerEl,lib=discover(this.p);
  if(!host?.isConnected||!view.file||!lib.current(view.file,view.file.path)||!lib.current(file,file.path))return;
  const content=host.querySelector(':scope > .view-content');
  const bar=this.bar=host.createDiv({cls:'rl-related-return'});
  host.insertBefore(bar,content||host.firstChild);
  this.destination=view.file;
  this.destinationView=view;
  this.back=()=>this.open(file,includePrivate);
  const go=this.p.button(bar,'← Back to matches',this.back);
  go.title='Return to Related research';
  const close=this.p.button(bar,'×',()=>this.dismiss());
  close.setAttribute('aria-label','Dismiss return shortcut');
 }
 action(file){return {title:'Related research',icon:'waypoints',action:()=>this.open(file)};}
 async open(file,includePrivate=false){
  const p=this.p,s=p.searchReview;await s.ready;
  if(this.closed)return;
  if(file?.extension?.toLowerCase()==='pdf'){
   const refs=p.references().filter(f=>p.fields(f).source_pdf===file.path);file=refs.length===1?refs[0]:null;
  }
  if(!file||p.app.vault.getAbstractFileByPath(file.path)!==file)throw Error('Open a paper, comment, saved result or active notebook entry.');
  const path=file.path;
  if(file.extension?.toLowerCase()==='md')await s.indexFile(file);
  if(this.closed||file.path!==path||p.app.vault.getAbstractFileByPath(path)!==file)return;
  const refs=s.references(),source=!s.failures.has(file.path)&&s.entry(file.path,refs);
  if(!Similarity.usable(source))throw Error('Open a paper, comment, saved result or active notebook entry.');
  const items=[...s.records.keys()].filter(k=>!s.failures.has(k)).map(k=>s.entry(k,refs));
  if(!this.sessions.has(file))this.sessions.set(file,initial());
  this.dismiss();
  this.modal?.close();
  this.modal=new Related(this,source,items,this.sessions.get(file),includePrivate);
  this.modal.open();
 }
};
