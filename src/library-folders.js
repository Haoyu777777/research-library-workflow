const discover=require('./library-discovery');
// A view of the indexed paper versions. The native file tree stays untouched.
const VIEW='research-library-folders';
const compare=new Intl.Collator(undefined,{numeric:true,sensitivity:'base'}).compare;
function groups(entries,project,query,matches){
 const buckets=new Map();
 for(const e of entries){
  if(!['paper','draft'].includes(e.type)||project!=='*'&&!e.projectIDs.includes(project))continue;
  const folder=e.type==='draft'?'Drafts':e.folder||'Papers';
  if(query&&!matches(e.m,query)&&!folder.toLowerCase().includes(query.toLowerCase()))continue;
  if(!buckets.has(folder))buckets.set(folder,[]);
  buckets.get(folder).push(e);
 }
 const rank=f=>f==='Drafts'?0:f==='Papers'?1:2;
 return [...buckets].sort(([a],[b])=>rank(a)-rank(b)||compare(a,b))
  .map(([folder,items])=>({folder,items:items.sort((a,b)=>compare(a.title,b.title)||compare(a.path,b.path))}));
}
// Hide only known support trees. A new personal file makes the tree visible.
const guides=new Set([
 'AI connection and release checks','AI transcription','Backups and synchronization','Citations',
 'Design and navigation','Library setup','Pilot guide','Project review','Questions',
 'Research library naming guide','Result connections','Result reuse','Search and review','Troubleshooting'
].map(name=>'Help/'+name+'.md'));
function supportPaths(files,type){
 const roots=[
  ['Assets',/^Assets\/Excerpts(?:\/(?:[a-f0-9]{20}|[a-f0-9]{32})\.png)?$/],
  ['Sources',/^Sources\/Original files(?:\/[^/]+ - protected original\.pdf\.zip)?$/],
  ['Templates',/^Templates\/Paper note\.md$/],
  ['Inbox',/^Inbox\/Review inbox\.md$/],
  ['_Naming staging',/^_Naming staging\/[\da-f-]{36}$/],
 ];
 const paths=new Set(files.map(f=>f.path)),folders=[],indexes=[],children=new Map();
 for(const f of files){
  if(paths.has('Help/Start here.md')&&guides.has(f.path)&&!f.children)indexes.push(f.path);
  const parent=f.path.slice(0,f.path.lastIndexOf('/'));
  if(f.path.startsWith('Annotations/')){
   children.set(parent,(children.get(parent)||0)+1);
   if((f.path==='Annotations/All paper comments.md'&&type(f)==='annotation-catalog')||
      (f.path.endsWith('/_Comments.md')&&type(f)==='paper-annotation-index'))indexes.push(f.path);
  }
 }
 for(const [root,known] of roots){
  if(!paths.has(root))continue;
  const contents=files.filter(f=>f.path.startsWith(root+'/'));
  if(contents.every(f=>known.test(f.path)&&(root!=='_Naming staging'||Array.isArray(f.children))))folders.push(root);
 }
 for(const file of indexes){
  const parent=file.slice(0,file.lastIndexOf('/'));
  if(parent!=='Annotations'&&children.get(parent)===1)folders.push(parent);
 }
 return {folders,indexes};
}
function installFilter(p){
 const {setIcon,Notice}=require('obsidian'),{workspace:w,vault:v,metadataCache:cache}=p.app;
 const key='research-library-show-support-files';
 let show=p.app.loadLocalStorage(key)===true,timer,disposed=false;
 const views=new Map();
 let hidden=new Set();
 const selector='.tree-item-self[data-path]',marker='rl-support-hidden';
 function mark(row){
  row.classList.toggle(marker,!show&&hidden.has(row.dataset.path));
 }
 function paint(node){
  if(node.nodeType!==1)return;
  if(node.matches(selector)||node.classList.contains(marker))mark(node);
  node.querySelectorAll(selector).forEach(mark);
 }
 function watch(host,header,button){
  const observer=new MutationObserver(changes=>{
   for(const change of changes){
    if(change.type==='attributes')mark(change.target);
    else for(const node of change.addedNodes)paint(node);
   }
  });
  observer.observe(host,{subtree:true,childList:true,attributes:true,attributeFilter:['data-path']});
  return {header,button,remove(){
   observer.disconnect();button.remove();
   host.querySelectorAll('.'+marker).forEach(row=>row.classList.remove(marker));
  }};
 }
 function refresh(){
  if(disposed)return;
  const lib=discover(p),rows=lib.loaded().map(file=>({file,path:lib.scope.relative(file.path),children:file.children}));
  const relative=supportPaths(rows,row=>p.fields(row.file).type);
  const folders=new Set(relative.folders);
  hidden=new Set(relative.indexes.map(lib.scope.path));
  // Mark only known rows, including descendants of a verified support tree.
  for(const {path,file} of rows){
   let part=path;
   while(part){
    if(folders.has(part)){hidden.add(file.path);break;}
    const slash=part.lastIndexOf('/');
    if(slash<0)break;
    part=part.slice(0,slash);
   }
  }
  const active=new Set();
  for(const leaf of w.getLeavesOfType('file-explorer')){
   const host=leaf.view.containerEl,header=host.querySelector('.nav-buttons-container');
   if(!header)continue;
   active.add(host);
   if(views.get(host)?.header!==header){
    views.get(host)?.remove();
    const button=header.createEl('button',{cls:'clickable-icon nav-action-button rl-support-toggle',attr:{type:'button'}});
    button.onclick=toggle;
    views.set(host,watch(host,header,button));
   }
   const {button}=views.get(host);
   paint(host);
   const label=show?'Hide support files':'Show support files';
   if(button.title!==label){
    button.title=label;button.setAttribute('aria-label',label);
    setIcon(button,show?'eye-off':'eye');
   }
  }
  for(const [host,view] of views)if(!active.has(host)){view.remove();views.delete(host);}
 }
 function toggle(){
  show=!show;refresh();
  p.app.saveLocalStorage(key,show);
  new Notice(show?'Showing all files.':'Support files hidden in Files.');
 }
 function schedule(){clearTimeout(timer);timer=setTimeout(()=>p.run(refresh),100);}
 p.addCommand({id:'toggle-support-files',name:'Toggle support files in Files',callback:toggle});
 p.register(()=>{disposed=true;clearTimeout(timer);for(const view of views.values())view.remove();views.clear();});
 w.onLayoutReady(()=>{if(!disposed)p.run(refresh);});
 p.registerEvent(w.on('layout-change',schedule));
 p.registerEvent(cache.on('resolved',schedule));
 p.registerEvent(cache.on('changed',file=>{if(discover(p).scope.under(file.path,'annotations')&&['_Comments.md','All paper comments.md'].includes(file.name))schedule();}));
 for(const event of ['rename','delete','create'])p.registerEvent(v.on(event,discover(p).watch(schedule)));
}
function exportLabel(scope,file){
 if(file.extension==='bib')return file.basename;
 return file.path.slice(scope.paths.exports.length+1).replace(/\/main\.tex$/,'');
}
function install(p,Search){
 installFilter(p);
 const {ItemView}=require('obsidian'),w=p.app.workspace;
 class Folders extends ItemView{
  getViewType(){return VIEW;}
  getDisplayText(){return 'Library folders';}
  getIcon(){return 'folders';}
  async onOpen(){
   const host=this.contentEl;host.empty();host.addClass('rl-folders');
   const top=host.createDiv({cls:'rl-folder-links'});
   const button=(el,title,action)=>p.button(el,title,action);
   button(top,'Home',()=>p.open(discover(p).scope.paths.home));
   for(const tab of ['Notebook','Review'])button(top,tab,()=>p.openSection(tab,p.projects.active()));
   button(top,'Help',()=>p.openHelp());
   const scope=host.createDiv({cls:'rl-folder-scope'});
   const input=host.createEl('input',{attr:{type:'search',placeholder:'Title, author or folder…','aria-label':'Filter library folders'}});
   const tree=host.createDiv({cls:'rl-folder-tree'});
   let last='',timer;
   const draw=()=>{
    const project=p.projects.active(),q=input.value.trim();
    const refs=p.searchReview.references().map(r=>({...r,projectIDs:p.projects.ids(r.m),folder:p.projects.folderForPaper(r.file),pdf:p.paperInfo(r.file)}));
    const sections=groups(refs,project,q,Search.paperMatches);
    const projects=p.projects.all();
    const all=p.texExports?.list()||[],managed=new Set(all.map(item=>item.path));
    const match=text=>text.toLowerCase().includes(q.toLowerCase());
    const saved=all.filter(item=>match([item.label,...item.info.titles].join(' '))).sort((a,b)=>compare(a.label,b.label));
    const exports=discover(p).files().filter(f=>discover(p).scope.under(f.path,'exports')&&['bib','tex'].includes(f.extension)&&
     !(managed.has(f.parent.path)&&/^(?:main\.tex|print\.tex|references\.bib)$/.test(f.name))&&match(f.name)).sort((a,b)=>compare(a.path,b.path));
    const name=project==='*'?'All projects':projects.find(t=>t.id===project)?.title||'Selected project';
    const total=sections.reduce((n,g)=>n+g.items.length,0);
    scope.setText(name+' · '+total+(total===1?' source':' sources'));
    const key=JSON.stringify([project,q,projects,saved.map(e=>[e.path,e.label,e.pdf,e.mtime]),exports.map(f=>f.path),sections.map(g=>[g.folder,g.items.map(e=>[e.path,e.title,e.authors,e.m.author,e.m.year,e.m.pdf_version,e.m.source_sha256,e.pdf.path])])]);
    if(last===key)return;
    last=key;
    const expanded=new Set([...tree.querySelectorAll('details[open]')].map(d=>d.dataset.key));
    const scroll=tree.scrollTop;tree.empty();
    const groupHeader=(key,text,n,expandedByDefault=false)=>{
     const group=tree.createEl('details',{cls:'rl-folder-group'});
     group.dataset.key=key;group.open=expandedByDefault||expanded.has(key);
     const title=group.createEl('summary');
     title.createSpan({text});title.createEl('small',{text:String(n)});
     return group;
    };
    if(!q&&projects.length){
     const group=groupHeader('projects','Projects',projects.length);
     for(const t of projects)button(group,t.title,()=>p.open(t.path)).addClass('rl-folder-link');
    }
    if(!total&&!(q&&(saved.length||exports.length)))tree.createEl('p',{text:q?'No matching papers.':'No papers in this project.'});
    for(const {folder,items} of sections){
     const group=groupHeader('folder:'+folder,folder.replace(/^Papers\//,'').split('/').join(' › '),items.length,!!q||sections.length===1);
     for(const e of items){
      const paper=group.createEl('details',{cls:'rl-folder-paper'});
      paper.dataset.key=e.path;paper.open=expanded.has(e.path);
      const head=paper.createEl('summary',{attr:{title:e.path}});
      const label=head.createSpan({text:e.title});
      const authors=Search.authorNames(e.m.author);
      label.createEl('small',{text:[authors.length>1?authors[0]+' et al.':authors[0],e.m.year,e.m.pdf_version].filter(Boolean).join(' · ')});
      const links=paper.createDiv({cls:'rl-folder-links'});
      const act=fn=>()=>{
       if(p.app.vault.getAbstractFileByPath(e.path)!==e.file||p.paperInfo(e.file).path!==e.pdf.path||p.fields(e.file).source_sha256!==e.m.source_sha256)
        throw Error('The paper changed. Reopen its folder and try again.');
       return fn();
      };
      if(e.pdf.file)button(links,'PDF',act(()=>p.reading.read(e.file,e.pdf.path)));
      button(links,'Notes',act(()=>p.open(e.path)));
      if(e.pdf.file)button(links,'Comments',act(()=>p.annotationWorkflow.openPaperIndex(e.pdf.file,e.m.source_sha256)));
      if(e.m.source_pdf)button(links,'Results',act(()=>p.resultsLibrary.open('*','saved',e.file)));
      if(!e.pdf.file)paper.createEl('small',{text:'PDF unavailable'});
     }
    }
    if(exports.length||saved.length){
     const group=groupHeader('exports','Exports',exports.length+saved.length,!!q);
     for(const item of saved){
      const row=group.createDiv({cls:'rl-export-row'});
      const b=button(row,item.title,()=>p.texExports.open(item));
      b.addClass('rl-folder-link');b.title=item.tip;
      b.createEl('small',{text:item.detail});
      if(item.pdf){
       const edit=button(row,'Edit',()=>p.texExports.edit(item));
       edit.title='Edit LaTeX';
       edit.setAttribute('aria-label','Edit LaTeX · '+item.title);
      }
     }
     for(const f of exports){
      const bib=f.extension==='bib';
      const name=exportLabel(discover(p).scope,f);
      const b=button(group,name,()=>{
       if(p.app.vault.getAbstractFileByPath(f.path)!==f)throw Error('The export moved. Reopen Folders.');
       if(bib)return p.citations.openBib(f);
       require('./desktop').reveal(p.app.vault,f);
      });
      b.createEl('small',{text:bib?'BibTeX':'LaTeX · Show in '+require('./desktop').fileManager});
      b.addClass('rl-folder-link');b.title=bib?'Open bibliography':'Show LaTeX file in '+require('./desktop').fileManager;
     }
    }
    tree.scrollTop=q?0:scroll;
   };
   const refresh=()=>{clearTimeout(timer);timer=setTimeout(()=>p.run(draw),150);};
   this.register(()=>clearTimeout(timer));
   for(const event of ['create','rename','delete'])this.registerEvent(p.app.vault.on(event,discover(p).watch(refresh)));
   this.registerEvent(w.on('research-library-search-updated',refresh));
   this.registerEvent(w.on('research-home-filter',refresh));
   this.registerEvent(w.on('research-exports-updated',refresh));
   this.registerEvent(p.app.metadataCache.on('resolved',refresh));
   input.oninput=()=>p.run(draw);
   // A restored sidebar can open before the initial index finishes.
   w.onLayoutReady(()=>{
    if(p.disposed||!host.contains(tree))return;
    p.run(async()=>{await p.searchReview.ready;if(!p.disposed&&host.contains(tree))draw();});
   });
  }
  async onClose(){this.contentEl.empty();}
 }
 p.registerView(VIEW,leaf=>new Folders(leaf));
 p.openFolders=async()=>{
  const current=w.getLeavesOfType(VIEW)[0];
  const leaf=current||w.getLeftLeaf(false);
  if(!leaf)throw Error('Open the left sidebar and try again.');
  if(!current)await leaf.setViewState({type:VIEW,active:true});
  await w.revealLeaf(leaf);
 };
 p.addCommand({id:'open-library-folders',name:'Open library folders',callback:()=>p.run(p.openFolders)});
}
module.exports={groups,install,supportPaths,exportLabel};
