const discover=require('./library-discovery');
const {dedicated:Scope}=require('./library-scope');
// Prepare asynchronous note controls offscreen. Ordinary autosave/index events
// must not remove focused buttons, reopen menus or resize the editor widget.
module.exports=class StableNoteView {
  static managedPage(file,cache,scope=Scope){
    if(!file)return false;
    const m=cache?.frontmatter;
    return file.path===scope.paths.home||file.path===scope.paths.review||scope.under(file.path,'help')||
      scope.ownsNote(file.path,m);
  }
  static hasPageTitle(file,cache,scope=Scope){
    if(!file||!cache||!scope.contains(file.path))return false;
    const heading=cache.headings?.[0],first=cache.sections?.find(s=>s.type!=='yaml'&&s.type!=='frontmatter');
    if(heading?.level!==1||!first||first.type!=='heading'||heading.position.start.line!==first.position.start.line)return false;
    return /^(?:Home\.md$|(?:References|Annotations|Results|Projects|Notes|Proofs|Citation lists|Inbox|Help|Templates|Drafts)\/)/.test(scope.relative(file.path))||
      heading.heading.trim()===file.basename;
  }
  static trackTitles(plugin){
    const {workspace,metadataCache,vault}=plugin.app;
    const update=changed=>{
      for(const {view} of workspace.getLeavesOfType('markdown')){
        if(!view?.containerEl||changed&&changed!==view.file)continue;
        const scope=discover(plugin).scope;
        const file=scope.contains(view.file?.path)?view.file:null,cache=file&&metadataCache.getFileCache(file);
        view.containerEl.classList.toggle('rl-library-page',this.managedPage(file,cache,scope));
        view.containerEl.classList.toggle('rl-help',scope.under(file?.path,'help'));
        view.containerEl.classList.toggle('rl-help-index',file?.path===scope.paths.help+'/Start here.md');
        view.containerEl.classList.toggle('rl-page-title',!!file&&this.hasPageTitle(file,cache,scope));
      }
    };
    const refresh=()=>update();
    for(const name of ['file-open','layout-change','active-leaf-change'])
      plugin.registerEvent(workspace.on(name,refresh));
    plugin.registerEvent(metadataCache.on('changed',discover(plugin).watch(update)));
    plugin.registerEvent(metadataCache.on('resolved',refresh));
    plugin.registerEvent(vault.on('rename',discover(plugin).watch(refresh)));
    let active=true;
    workspace.onLayoutReady(()=>{if(active)refresh();});
    plugin.register(()=>{
      active=false;
      for(const {view} of workspace.getLeavesOfType('markdown'))view?.containerEl?.classList.remove('rl-library-page','rl-page-title','rl-help','rl-help-index');
    });
  }
  constructor(el){this.el=el;this.generation=0;this.signature=null;}
  dispose(){this.generation++;this.disposed=true;}
  async render(draw,metadata){
    const generation=++this.generation,staging=this.el.cloneNode(false);
    await draw(staging);
    if(this.disposed||generation!==this.generation)return;
    const signature=JSON.stringify([metadata,[...staging.attributes].map(a=>[a.name,a.value]),staging.innerHTML]);
    // Compare with the last committed render, not the live DOM: live controls
    // may have focus or an expanded menu that should survive an autosave.
    if(signature===this.signature)return;
    for(const attribute of [...this.el.attributes])if(!staging.hasAttribute(attribute.name))this.el.removeAttribute(attribute.name);
    for(const attribute of staging.attributes)if(this.el.getAttribute(attribute.name)!==attribute.value)this.el.setAttribute(attribute.name,attribute.value);
    this.el.replaceChildren(...staging.childNodes);this.signature=signature;
  }
};
