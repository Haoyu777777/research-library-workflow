const yamlHeader=require('./front-matter');
const discover=require('./library-discovery');
const writes=require('./library-writes');
const {Modal,Notice,parseYaml}=require('obsidian');
const Scan=require('./housekeeping-scan');
const labels={duplicates:'Identical copies',empty:'Empty notes',pdf:'Unregistered PDFs',excerpt:'Unlinked excerpts'};
const binary=buf=>Scan.digest(new Uint8Array(buf));
async function scan(p,stale){
  const v=p.app.vault,a=v.adapter,d=p.pdfAnnotations.data;
  await p.pdfAnnotations.deletions.ready;
  const lib=discover(p);
  const {scope}=lib,guard=writes(p);
  const snapshot=lib.files(),files=snapshot.map(f=>f.path),notes=new Map(),links=new Set(),hashes=new Map(),registered=new Set();
  const protectedNames=new Set(),protectedNotes=new Set(Object.keys(d.annotationLinks||{}));
  const source=p.app.metadataCache.resolvedLinks||{};
  for(const targets of Object.values(source))for(const path of Object.keys(targets))if(scope.contains(path))links.add(path);
  let incomplete=false;
  const protect=raw=>{
    Scan.references(raw,protectedNames);
    for(const x of raw.matchAll(/(?:^|["\[\n])([^"\n\[\]]+\.md)(?=["\]\n]|$)/g))protectedNotes.add(x[1]);
  };
  protect(JSON.stringify(d));
  const visit=async(dir,journal)=>{
    if(!await a.exists(dir))return;
    const list=await a.list(dir);
    for(const path of list.files){
      if(stale())return;
      if(journal?path.endsWith('.json'):/[.]md$/i.test(path))protect(await a.read(path));
    }
    for(const folder of list.folders)if(!stale())await visit(folder,journal);
  };
  try{
    if(!scope.root)await visit('.trash',false);
    await visit(require('./desktop').pluginDir(p)+'/'+require('./recovery-journal').namespace(scope),true);
  }catch{incomplete=true;}
  const opened=new Map();
  for(const leaf of p.app.workspace.getLeavesOfType('markdown')){
    const view=leaf.view;if(lib.scope.contains(view.file?.path)&&view.getMode?.()==='source'&&view.editor)opened.set(view.file.path,view.editor.getValue());
  }
  for(const f of snapshot){
    if(stale())return;
    if(!scope.contains(f.path)){incomplete=true;continue;}
    const path=f.path,relative=scope.relative(path),ext=f.extension.toLowerCase();
    if(ext!=='md'&&(Scan.ignored(relative)||ext!=='pdf'&&!Scan.excerpt(relative)))continue;
    const start=f.stat.mtime;
    try{
      if(scope.root)guard.checkFile(f,path);
      if(ext==='md'){
        const raw=opened.get(path)??await v.read(f);
        notes.set(path,raw);hashes.set(path,Scan.digest(raw));
        if(scope.isReference(path)){
          const fields=parseYaml(raw.match(yamlHeader)?.[1]||'');
          if(scope.importablePDF(fields?.source_pdf))registered.add(fields.source_pdf);
        }
        for(const ref of Scan.linkTargets(raw)){
          const dest=p.app.metadataCache.getFirstLinkpathDest(ref,path);if(scope.contains(dest?.path))links.add(dest.path);
        }
      }else hashes.set(path,binary(await v.readBinary(f)));
      if(f.stat.mtime!==start||f.path!==path||v.getAbstractFileByPath(path)!==f){incomplete=true;hashes.delete(path);}
    }catch{incomplete=true;}
  }
  if(lib.files().length!==snapshot.length)incomplete=true;
  return Scan.inspect({scope,files,notes,links,registered,protectedNames,protectedNotes,hashes,incomplete});
}
module.exports=class Housekeeping extends Modal{
  constructor(plugin){
    super(plugin.app);this.p=plugin;this.generation=0;
    this.pref='research-library-housekeeping:'+Scan.digest(this.app.vault.adapter.getBasePath?.()||this.app.vault.getName());
    if(plugin.libraryScope?.root)this.pref+=':'+Scan.digest(plugin.libraryScope.root);
    this.kept=new Set();
    try{this.kept=new Set(JSON.parse(localStorage.getItem(this.pref)||'[]'));}catch{}
  }
  onOpen(){
    this.modalEl.addClass('research-dialog','rl-tidy');
    this.titleEl.setText('Library housekeeping');
    const body=this.contentEl;
    this.summary=body.createDiv({cls:'research-meta',attr:{role:'status'}});
    const bar=body.createDiv({cls:'rl-tidy-bar'});
    this.filter=bar.createEl('select',{cls:'dropdown',attr:{'aria-label':'Housekeeping category'}});
    this.filter.onchange=()=>this.draw();
    this.refresh=bar.createEl('button',{text:'Scan again'});
    this.refresh.onclick=()=>this.start();
    this.list=body.createDiv({cls:'rl-tidy-list'});
    body.createDiv({cls:'research-meta',text:'Review only. Keep hides an item on this computer until its contents or path change.'});
    this.start();
  }
  async start(){
    const token=++this.generation,stale=()=>token!==this.generation;
    this.refresh.disabled=this.filter.disabled=true;this.list.empty();
    this.summary.setText('Checking notes, PDFs and source images…');
    try{
      const report=await scan(this.p,stale);if(stale())return;
      this.report=report;this.draw();
    }catch{if(!stale())this.summary.setText('Scan incomplete. Wait for local files to finish syncing and try again.');}
    finally{if(!stale()){this.refresh.disabled=false;this.filter.disabled=!this.report;}}
  }
  draw(){
    const {items,protectedCount,incomplete}=this.report;
    const todo=items.filter(x=>!this.kept.has(x.key)),saved=items.filter(x=>this.kept.has(x.key));
    this.summary.setText(incomplete?'Partial scan. Some files changed or could not be read. Only confirmed duplicates are shown.':
      todo.length+' to review · '+protectedCount+' recovery images protected');
    const chosen=this.filter.value||'all';this.filter.empty();
    this.filter.createEl('option',{value:'all',text:'All findings ('+todo.length+')'});
    for(const [value,title] of Object.entries(labels))
      this.filter.createEl('option',{value,text:title+' ('+todo.filter(r=>r.kind===value).length+')'});
    this.filter.createEl('option',{value:'kept',text:'Kept ('+saved.length+')'});
    this.filter.value=chosen;
    const rows=chosen==='kept'?saved:todo.filter(r=>chosen==='all'||r.kind===chosen);
    const scroll=this.list.scrollTop;this.list.empty();
    if(!rows.length)this.list.createEl('p',{text:incomplete?'No confirmed matches in this category.':'Nothing here to review.'});
    for(const r of rows){
      const card=this.list.createDiv({cls:'rl-tidy-item'});
      const top=card.createDiv({cls:'rl-tidy-bar'});
      top.createEl('strong',{text:labels[r.kind]});
      const keep=top.createEl('button',{text:chosen==='kept'?'Return to review':'Keep'});
      keep.onclick=()=>{
        const next=new Set(this.kept);if(next.has(r.key))next.delete(r.key);else next.add(r.key);
        try{localStorage.setItem(this.pref,JSON.stringify([...next]));}catch{new Notice('Could not save this preference.');return;}
        this.kept=next;this.draw();
      };
      card.createDiv({cls:'research-meta',text:r.detail});
      for(const path of r.paths){
        const f=this.app.vault.getAbstractFileByPath(path);
        if(!f){card.createSpan({text:'File moved. Scan again.'});continue;}
        if(r.kind==='excerpt')card.createEl('img',{attr:{src:this.app.vault.getResourcePath(f),loading:'lazy',alt:'Saved excerpt'}});
        if(r.used){
          const known=Object.entries(this.app.metadataCache.resolvedLinks||{}).find(([name,targets])=>discover(this.p).scope.contains(name)&&r.used.some(key=>targets[key]));
          const origin=known?.[0];
          const linked=origin&&this.app.vault.getAbstractFileByPath(origin);
          if(linked&&discover(this.p).scope.contains(origin)){
            const show=card.createEl('button',{cls:'rl-tidy-file',text:'In use · '+linked.basename});
            show.onclick=()=>this.p.run(async()=>{writes(this.p).checkFile(linked,origin);this.close();await this.app.workspace.getLeaf('tab').openFile(linked);});
          }
        }
        const open=card.createEl('button',{cls:'rl-tidy-file',text:path});
        open.onclick=()=>this.p.run(async()=>{
          writes(this.p).checkFile(f,path);
          if(this.app.vault.getAbstractFileByPath(path)!==f)throw Error('File changed. Scan again.');
          this.close();await this.app.workspace.getLeaf('tab').openFile(f);
        });
      }
    }
    this.list.scrollTop=scroll;
  }
  onClose(){this.generation++;this.contentEl.empty();}
};
