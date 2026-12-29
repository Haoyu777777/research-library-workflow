const yamlHeader=require('./front-matter');
const {submitOnEnter,nameToggle,tabNavigation}=require('./accessibility');
const libraryWrites=require('./library-writes');
const discover=require('./library-discovery');
const Desktop=require('./desktop');
const {Modal,Setting,ButtonComponent,Notice,FileView,parseYaml}=require('obsidian');
const {randomUUID,createHash}=require('crypto');
const Aliases=require('./citation-aliases');
const VIEW='research-library-bibtex';
async function copyBibtex(text){
 await navigator.clipboard.writeText(text);
 new Notice('BibTeX copied.');
}
const fm=m=>'---\n'+Object.entries(m).filter(([,v])=>v!==undefined).map(([k,v])=>k+': '+JSON.stringify(v)).join('\n')+'\n---\n\n';
const header=raw=>parseYaml(raw.match(yamlHeader)?.[1]||'')||{};
const sha=text=>createHash('sha256').update(text).digest('hex');
const safe=value=>{let s=String(value||'').normalize('NFKC').replace(/[\\/:*?"<>|#\[\]\r\n]/g,' ').replace(/\s+/g,' ').replace(/^[. ]+|[. ]+$/g,'');while(Buffer.byteLength(s)>150)s=Array.from(s).slice(0,-1).join('');return Desktop.portable(s);};
const labelAuthors=m=>(m.author||[]).map(a=>typeof a==='string'?a:a.literal||[a.given,a.family].filter(Boolean).join(' ')).join(' · ');
const count=(n,word)=>n+' '+word+(n===1?'':'s');
const normalized=s=>String(s||'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase();
class BibtexView extends FileView {
 constructor(leaf,service){super(leaf);this.service=service;this.data='';this.registerEvent(this.app.vault.on('modify',file=>{if(file===this.file)this.onLoadFile(file);}));}
 getViewType(){return VIEW;}
 getDisplayText(){return this.file?.name||'Bibliography';}
 getIcon(){return 'quote';}
 canAcceptExtension(extension){return extension.toLowerCase()==='bib';}
 async onOpen(){this.contentEl.empty();this.contentEl.addClass('research-bibtex-view');this.heading=this.contentEl.createEl('h1',{text:'Bibliography'});this.info=this.contentEl.createEl('p',{cls:'research-meta'});const actions=this.contentEl.createDiv({cls:'research-actions'});this.service.plugin.button(actions,'Copy BibTeX',()=>copyBibtex(this.data),true);this.service.plugin.button(actions,'Citation lists',()=>this.service.open());this.contentEl.createEl('p',{text:'This is an exported bibliography. Change its selection in the citation list; update citation details on the source paper.',cls:'research-meta'});this.code=this.contentEl.createEl('pre',{cls:'research-bibtex-code'});this.draw();}
 async onLoadFile(file){const scope=discover(this.service.plugin).scope;if(scope.root&&!scope.exportKind(file.path))throw Error('Choose a library bibliography.');const data=await this.app.vault.read(file);if(file===this.file){this.data=data;this.draw();}}
 async onUnloadFile(){this.data='';this.draw();}
 draw(){this.heading?.setText(this.file?.name||'Bibliography');this.info?.setText(count((this.data.match(/^@\w+\s*\{/gm)||[]).length,'citation entry').replace('entrys','entries'));this.code?.setText(this.data);}
}
class CitationModal extends Modal {
 constructor(service,options,lists){super(service.app);this.service=service;this.options=options;this.lists=lists;this.project=options.project;this.filterProject=options.project;this.selected=new Set();this.mode='papers';this.query='';this.drafts=new Map();}
 onOpen(){
  this.modalEl.addClass('research-dialog','research-citation-dialog');this.titleEl.setText('Export citations');this.contentEl.createEl('p',{text:'Choose only what you cite. Saved results use their source paper’s citation; repeated sources appear once.'});
  new Setting(this.contentEl).setName('Citation list').addDropdown(c=>{this.listControl=c;c.selectEl.setAttribute('aria-label','Citation list');this.fillLists('new');c.onChange(id=>{this.drafts.set(this.currentID||'new',this.snapshot());this.load(id);});});
  new Setting(this.contentEl).setName('List name').addText(c=>{this.nameControl=c;c.inputEl.setAttribute('aria-label','List name');c.onChange(v=>{this.name=v;this.summary();});});
  const filters=this.contentEl.createDiv({cls:'research-citation-filters'}),search=filters.createEl('input',{type:'search',attr:{placeholder:'Title, author or result','aria-label':'Find citations'}});search.addEventListener('input',()=>{this.query=search.value;this.rows();});
  const scope=filters.createEl('select',{attr:{'aria-label':'Show papers from'}});scope.createEl('option',{value:'*',text:'All projects'});for(const p of this.service.plugin.projects.all())scope.createEl('option',{value:p.id,text:p.title});scope.value=this.filterProject;scope.addEventListener('change',()=>{this.filterProject=scope.value;this.rows();});this.scopeControl=scope;
  const tabs=this.contentEl.createDiv({cls:'research-actions research-citation-tabs',attr:{role:'tablist','aria-label':'Citation items'}});
  const panelId='rl-citations-'+randomUUID();
  this.tabs={};
  for(const [id,text]of [['papers','Papers'],['results','Saved results'],['selected','Selected']]){
   const b=this.service.plugin.button(tabs,text,()=>{this.mode=id;this.rows();});
   b.id=panelId+'-'+id;
   b.setAttribute('role','tab');b.setAttribute('aria-controls',panelId);
   this.tabs[id]=b;
  }
  tabNavigation(Object.values(this.tabs));
  this.summaryEl=this.contentEl.createEl('p',{cls:'research-meta',attr:{role:'status','aria-live':'polite'}});
  this.rowsEl=this.contentEl.createDiv({cls:'research-citation-items',attr:{id:panelId,role:'tabpanel',tabindex:'0'}});
  const options=this.contentEl.createEl('details',{cls:'research-citation-options'});options.createEl('summary',{text:'Options'});new Setting(options).setName('Include older citation keys').setDesc('Use this only if an existing manuscript cites keys retained from an earlier library import.').addToggle(c=>{this.aliasControl=nameToggle(c,'Include older citation keys');c.onChange(v=>this.aliases=v);});
  this.statusEl=this.contentEl.createEl('p',{cls:'research-meta',attr:{role:'status','aria-live':'polite'}});const footer=this.contentEl.createDiv({cls:'research-citation-footer'});this.saveButton=new ButtonComponent(footer).setButtonText('Save list').onClick(()=>this.perform(false));this.exportButton=new ButtonComponent(footer).setButtonText('Export .bib').setCta().onClick(()=>this.perform(true));new ButtonComponent(footer).setButtonText('Cancel').onClick(()=>this.close());
  submitOnEnter(this.nameControl.inputEl,this.saveButton.buttonEl);
  const last=this.service.lastList(this.project),initial=this.options.list?.m.id||this.lists.find(l=>l.m.id===last)?.m.id||'new';this.load(initial);if(this.options.seed){this.selected.add(this.options.seed);this.rows();}
 }
 fillLists(id){const select=this.listControl.selectEl;select.empty();this.listControl.addOption('new','New citation list');for(const l of this.lists)this.listControl.addOption(l.m.id,l.m.title||l.file.basename);this.listControl.setValue(id);}
 snapshot(){return {file:this.file,expectedRaw:this.expectedRaw,name:this.name,project:this.project,selected:[...this.selected],aliases:this.aliases};}
 load(id){this.currentID=id;const draft=this.drafts.get(id),list=this.lists.find(l=>l.m.id===id);if(draft){Object.assign(this,{file:draft.file,expectedRaw:draft.expectedRaw,name:draft.name,project:draft.project,aliases:draft.aliases});this.selected=new Set(draft.selected);}else if(list){this.file=list.file;this.expectedRaw=list.raw;this.name=list.m.title;this.project=list.m.project||'*';this.selected=new Set([...(list.m.paper_ids||[]).map(v=>'paper:'+v),...(list.m.result_ids||[]).map(v=>'result:'+v)]);this.aliases=!!list.m.include_legacy_keys;}else{this.file=null;this.expectedRaw=null;this.project=this.options.project;this.name=this.service.projectName(this.project)+' citations';this.selected=new Set();this.aliases=false;}this.nameControl.setValue(this.name);this.aliasControl.setValue(this.aliases);this.listControl.setValue(id);this.statusEl?.setText('');this.rows();}
 rows(){if(!this.rowsEl)return;const catalog=this.service.catalog();this.catalog=catalog;this.rowsEl.empty();
  for(const[id,b]of Object.entries(this.tabs)){
   b.tabIndex=this.mode===id?0:-1;
   b.setAttribute('aria-selected',String(this.mode===id));
  }
  this.rowsEl.setAttribute('aria-labelledby',this.tabs[this.mode].id);
  const selectedSources=new Set([...this.selected].map(k=>catalog.byKey.get(k)?.paper?.key).filter(Boolean));let values=this.mode==='papers'?catalog.papers:this.mode==='results'?catalog.results:[...this.selected].map(k=>catalog.byKey.get(k)||{key:k,title:'Unavailable selection',detail:'Remove this item before exporting.',missing:true});const terms=normalized(this.query).split(/\s+/).filter(Boolean);values=values.filter(r=>this.mode==='selected'||this.filterProject==='*'||this.service.plugin.projects.contains(r.file,this.filterProject)).filter(r=>terms.every(t=>normalized(r.title+' '+r.detail).includes(t)));
  if(!values.length)this.rowsEl.createEl('p',{text:this.mode==='selected'?'No citations selected yet.':'No matching items.',cls:'research-meta'});
  for(const row of values){const label=this.rowsEl.createEl('label',{cls:'research-citation-row'});label.dataset.citationKey=row.key;const input=label.createEl('input',{type:'checkbox',attr:{'aria-label':'Select '+row.title}});input.checked=this.selected.has(row.key);const text=label.createDiv();text.createDiv({text:row.title,cls:'research-citation-title'});text.createDiv({text:row.detail+(row.kind==='paper'&&!input.checked&&selectedSources.has(row.key)?' · Included through a selected result':''),cls:'research-meta'});input.addEventListener('change',()=>{if(input.checked)this.selected.add(row.key);else this.selected.delete(row.key);if(this.mode==='selected'){
    const index=values.indexOf(row);
    this.rows();
    const remaining=this.rowsEl.querySelectorAll('input[type=checkbox]');
    (remaining[index]||remaining[index-1]||this.rowsEl).focus();
   }else this.summary();});}this.summary();
 }
 summary(){if(!this.summaryEl)return;const catalog=this.service.catalog(),sources=new Set();let missing=0;for(const key of this.selected){const row=catalog.byKey.get(key);if(!row||catalog.duplicates.has(key)||catalog.duplicates.has(row.paper?.key)){missing++;continue;}sources.add((row.kind==='paper'?row:row.paper).key);}this.summaryEl.setText(count(this.selected.size,'selected item')+' · '+count(sources.size,'source paper')+(missing?' · '+missing+' unavailable':''));const disabled=this.busy||!this.selected.size||!this.name?.trim()||!!missing;this.saveButton?.setDisabled(!!disabled);this.exportButton?.setDisabled(!!disabled);}
 async perform(exporting){if(this.busy)return;this.busy=true;this.summary();try{const saved=await this.service.saveList({file:this.file,expectedRaw:this.expectedRaw,name:this.name,project:this.project,selected:[...this.selected],aliases:this.aliases});this.file=saved.file;this.expectedRaw=saved.raw;this.currentID=saved.m.id;this.selected=new Set([...(saved.m.paper_ids||[]).map(v=>'paper:'+v),...(saved.m.result_ids||[]).map(v=>'result:'+v)]);this.lists=await this.service.lists();this.fillLists(saved.m.id);if(exporting){const result=await this.service.exportList(saved.file);this.close();await this.service.openBib(result.file);new Notice(count(result.sources,'selected source paper')+' exported to '+result.file.path+'.');}else{this.statusEl.setText('Citation list saved.');new Notice('Citation list saved.');}}catch(e){this.statusEl.setText(e.message);}finally{this.busy=false;this.summary();}}
}
module.exports=class Citations {
 constructor(plugin){this.plugin=plugin;this.app=plugin.app;this.saving=false;this.exporting=new Set();}
 onload(){this.plugin.registerView(VIEW,leaf=>new BibtexView(leaf,this));this.plugin.register(()=>this.app.workspace.detachLeavesOfType(VIEW));if(!discover(this.plugin).scope.root&&!this.app.viewRegistry.getTypeByExtension?.('bib'))this.plugin.registerExtensions(['bib'],VIEW);}
 projectName(project){return this.plugin.projects.all().find(p=>p.id===project)?.title||'Selected';}
 storagePath(){
  const {root}=discover(this.plugin).scope,adapter=this.app.vault.adapter;
  const base=adapter?.basePath||adapter?.getBasePath?.();
  return base?base+(root?'/'+root:''):null;
 }
 lastList(project){
  try{
   const path=this.storagePath();
   return path?localStorage.getItem('research-citations:'+path+':'+project):null;
  }catch{return null;}
 }
 async read(file){if(!discover(this.plugin).scope.under(file?.path,'citations'))throw Error('Choose a library citation list.');const raw=await this.app.vault.read(file);return {file,raw,m:header(raw)};}
 async lists(){const out=[];for(const f of discover(this.plugin).markdown('citations')){const r=await this.read(f);if(r.m.type==='research-citation-list')out.push(r);}return out.sort((a,b)=>String(a.m.title).localeCompare(String(b.m.title)));}
 paperId(m,file){return discover(this.plugin).scope.isPrivate({file,m})?null:m.id||m.citekey||null;}
 canAdd(file,reference){return !!this.paperId(this.plugin.fields(reference),reference)&&(file===reference||this.plugin.fields(file).selection!=='dismissed');}
 catalog(){const papers=[],results=[],byKey=new Map(),duplicates=new Set();const add=row=>{if(byKey.has(row.key))duplicates.add(row.key);else byKey.set(row.key,row);};
  for(const file of this.plugin.references()){const m=this.plugin.fields(file),id=this.paperId(m,file);if(!id)continue;const row={kind:'paper',key:'paper:'+id,id,file,title:m.title||file.basename,detail:[labelAuthors(m),m.issued?.['date-parts']?.[0]?.[0]||m.year||'Year unknown',m.pdf_version].filter(Boolean).join(' · ')};row.paper=row;papers.push(row);add(row);}
  const refs=this.plugin.referenceLookup?.(),byFile=new Map(papers.map(p=>[p.file,p]));
  for(const file of this.plugin.results('*')){const m=this.plugin.fields(file);if(m.selection==='dismissed')continue;const source=refs?refs(m)?.file:this.plugin.referenceFor(file.path),paper=byFile.get(source);if(!paper)continue;const id=m.id||m.transcription_id,row={kind:'result',key:id?'result:'+id:'path:'+file.path,id,file,paper,title:m.title||file.basename,detail:[m.kind||'result',m.selection==='accepted'?'Saved result':'Suggestion — not accepted',paper.title].join(' · ')};results.push(row);add(row);}
  papers.sort((a,b)=>a.title.localeCompare(b.title));results.sort((a,b)=>a.title.localeCompare(b.title));return {papers,results,byKey,duplicates};
 }
 async open(options={}){await this.plugin.projectReady;await this.plugin.searchReview.ready;const project=options.project||this.plugin.projects.active()||'*',lists=await this.lists();new CitationModal(this,{...options,project},lists).open();}
 async add(file){const row=[...this.catalog().byKey.values()].find(r=>r.file===file);if(!row)throw Error('This item has no reading-paper citation to add.');return this.open({seed:row.key,project:this.plugin.projects.active()});}
 async build(selected,{aliases=false}={}){
  const p=this.plugin,lib=discover(p),catalog=this.catalog(),sources=new Map(),paths=new Map();
  for(const key of selected){
   const row=catalog.byKey.get(key);
   if(!row||catalog.duplicates.has(key))throw Error('A selected item is missing or has a conflicting identity. Remove it before exporting.');
   const paper=row.kind==='paper'?row:row.paper;
   if(catalog.duplicates.has(paper.key))throw Error('The source paper has a conflicting identity. Review it before exporting.');
   sources.set(paper.key,paper);
   paths.set(paper.file,paper.file.path);
  }
  if(!sources.size)throw Error('Select at least one paper or saved result.');
  const check=paper=>{
   const file=paper.file,path=paths.get(file),changed='A reference moved or changed. Review the selection before exporting.';
   if(p.disposed||discover(p)!==lib||!lib.scope.isReference(path)||!lib.current(file,path))throw Error(changed);
   const m=p.fields(file);
   if(this.paperId(m,file)!==paper.id||!lib.validSources(m))throw Error(changed);
   return m;
  };
  const entries=new Map();
  for(const paper of sources.values()){
   check(paper);
   const bib=await p.bibtexFor(paper.file,{forExport:true});
   const m=check(paper),key=bib.match(/^\s*@\w+\s*\{\s*([^,\s]+)/)?.[1];
   if(key!==(m.citekey||m.id))throw Error('The saved citation key does not match its bibliography: '+paper.title);
   for(const entry of Aliases.entriesFor(bib,aliases?(m.citation_aliases||[]):[])){
    if(entries.has(entry.key)&&entries.get(entry.key)!==entry.bib)throw Error('Different citations share the key '+entry.key+'. Review them before exporting.');
    entries.set(entry.key,entry.bib);
   }
  }
  // A later read can overlap an earlier paper's move or change of privacy.
  for(const paper of sources.values())check(paper);
  return {text:[...entries.values()].join('\n\n')+'\n',sources:[...sources.values()],entryCount:entries.size};
 }
 async saveList(input){if(this.saving)throw Error('A citation list is already being saved.');this.saving=true;try{const name=String(input.name||'').trim(),stem=safe(name);if(!stem)throw Error('Give this citation list a name.');if(input.project&&input.project!=='*'&&!this.plugin.projects.all().some(p=>p.id===input.project))throw Error('Choose an existing project.');const lists=await this.lists();if(lists.some(l=>l.file!==input.file&&normalized(l.m.title)===normalized(name)))throw Error('A citation list already has this name. Choose it above, or use another name.');const previous=input.file?await this.read(input.file):null;if(previous&&(previous.m.type!=='research-citation-list'||previous.raw!==input.expectedRaw))throw Error('The citation list changed. Reopen it to preserve the latest notes.');const catalog=this.catalog(),rows=input.selected.map(k=>{const r=catalog.byKey.get(k);if(!r||catalog.duplicates.has(k))throw Error('A selected item is unavailable. Refresh the selection before saving.');return r;});await this.build(input.selected,{aliases:input.aliases});const paperIDs=[],resultIDs=[];
  for(const row of rows){if(row.kind==='paper')paperIDs.push(row.id);else{let id=row.id;if(!id){id=randomUUID();await libraryWrites(this.plugin).processFrontMatter(row.file,m=>{if(m.id||m.transcription_id)id=m.id||m.transcription_id;else m.id=id;});for(let n=0;n<80;n++){const m=this.plugin.fields(row.file);if((m.id||m.transcription_id)===id)break;await new Promise(r=>setTimeout(r,25));}if((this.plugin.fields(row.file).id||this.plugin.fields(row.file).transcription_id)!==id)throw Error('The result identity is still indexing. Try saving again.');}resultIDs.push(id);}}
  const folder=discover(this.plugin).scope.paths.citations;
  if(!this.app.vault.getAbstractFileByPath(folder))await libraryWrites(this.plugin).createFolder(folder);const fields={...(previous?.m||{}),type:'research-citation-list',id:previous?.m.id||randomUUID(),title:name,project:input.project==='*'?null:input.project,paper_ids:[...new Set(paperIDs)],result_ids:[...new Set(resultIDs)],include_legacy_keys:!!input.aliases};let file=input.file;
  if(file){await libraryWrites(this.plugin).process(file,raw=>{if(raw!==input.expectedRaw)throw Error('The citation list changed while saving. Reopen it.');return libraryWrites.rewriteHeader(raw,fm(fields),body=>body.replace(new RegExp('^# '+String(previous.m.title).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'$','m'),()=>'# '+name));});}else{const target=folder+'/'+stem+'.md';if(this.app.vault.getAbstractFileByPath(target))throw Error('A file already uses this name. Choose another list name.');file=await libraryWrites(this.plugin).create(target,fm(fields)+'# '+name+'\n\n```research-library\ncitation-list\n```\n');}
  try{const path=this.storagePath();if(path)localStorage.setItem('research-citations:'+path+':'+(input.project||'*'),fields.id);}catch{}return this.read(file);
 }finally{this.saving=false;}}
 planExport(list){const scope=discover(this.plugin).scope;if(list.m.export_path){if(scope.exportKind(list.m.export_path)!=='bib')throw Error('Choose a citation export inside this library.');return list.m.export_path;}const stem=safe(list.m.title)||'Selected citations';let n=1,target;do{target=scope.paths.exports+'/'+stem+(n===1?'':' ('+n+')')+'.bib';n++;}while(this.app.vault.getAbstractFileByPath(target));return target;}
 async exportList(file){if(this.exporting.has(file.path))throw Error('This citation list is already being exported.');this.exporting.add(file.path);try{return await this.performExport(file);}finally{this.exporting.delete(file.path);}}
 async performExport(file){const list=await this.read(file);if(list.m.type!=='research-citation-list')throw Error('Open a saved citation list.');const selected=[...(list.m.paper_ids||[]).map(id=>'paper:'+id),...(list.m.result_ids||[]).map(id=>'result:'+id)],built=await this.build(selected,{aliases:!!list.m.include_legacy_keys}),target=this.planExport(list);const scope=discover(this.plugin).scope;if(scope.exportKind(target)!=='bib')throw Error('The export path must be a .bib file inside Exports.');await libraryWrites(this.plugin).ensureFolder(scope.paths.exports);let output=this.app.vault.getAbstractFileByPath(target),old=null;if(output){old=await this.app.vault.read(output);if(!list.m.export_sha256||sha(old)!==list.m.export_sha256)throw Error('The exported file changed outside this citation list. Preserve it and save a new citation list for another export.');await libraryWrites(this.plugin).replace(output,old,built.text);}else output=await libraryWrites(this.plugin).create(target,built.text);
  try{await libraryWrites(this.plugin).process(file,raw=>{if(raw!==list.raw)throw Error('Citation list changed while exporting. Export it again.');return libraryWrites.rewriteHeader(raw,fm({...list.m,export_path:target,export_sha256:sha(built.text)}));});}catch(e){if(await this.app.vault.read(output)===built.text){if(old===null)await libraryWrites(this.plugin).rollback(output,built.text);else await libraryWrites(this.plugin).replace(output,built.text,old);}throw e;}return {file:output,text:built.text,sources:built.sources.length,entryCount:built.entryCount};
 }
 async openBib(file){const existing=this.app.workspace.getLeavesOfType(VIEW).find(l=>l.view.file===file),leaf=existing||this.app.workspace.getLeaf('tab');await leaf.setViewState({type:VIEW,state:{file:file.path},active:true});this.app.workspace.setActiveLeaf(leaf,{focus:true});return leaf;}
 async render(el,file){const list=await this.read(file);this.plugin.pageToolbar(el,{context:'Citation list · '+((list.m.paper_ids||[]).length+(list.m.result_ids||[]).length)+' selected',primary:{title:'Edit selection',action:()=>this.open({list,project:list.m.project||'*'})},secondary:[{title:'Export .bib',action:async()=>{const r=await this.exportList(file);await this.openBib(r.file);}}],menu:[{title:'Copy bibliography',action:async()=>{const r=await this.build([...(list.m.paper_ids||[]).map(v=>'paper:'+v),...(list.m.result_ids||[]).map(v=>'result:'+v)],{aliases:!!list.m.include_legacy_keys});await copyBibtex(r.text);}},{title:'Open exported file',action:async()=>{const f=this.app.vault.getAbstractFileByPath(list.m.export_path||'');if(f?.extension!=='bib')throw Error('Export this list first.');await this.openBib(f);}}],label:'More citation list actions'});
  try{const built=await this.build([...(list.m.paper_ids||[]).map(v=>'paper:'+v),...(list.m.result_ids||[]).map(v=>'result:'+v)]);el.createEl('p',{text:count(built.sources.length,'source paper')+' · results cite their original source',cls:'research-meta'});const ul=el.createEl('ul');for(const source of built.sources)this.plugin.button(ul.createEl('li'),source.title,()=>this.plugin.open(source.file.path));}catch(e){el.createEl('p',{text:e.message,cls:'research-meta'});}
 }
};
module.exports.VIEW=VIEW;
