const yamlHeader=require('./front-matter');
const libraryWrites=require('./library-writes');
const discover=require('./library-discovery');
const PageLayout=require('./page-layout');
const Folders=require('./library-folders');
const Home=require('./home');
const RelatedResearch=require('./related');
const Previews=require('./preview');
const ReadingProgress=require('./reading-progress');
const ReadingPanes=require('./reading-panes');
const TexExport=require('./tex-export');
const Notebook=require('./notebook');
const Housekeeping=require('./housekeeping');
const ProofTracker=require('./proof-tracker');
const ResultsLibrary=require('./math-browser');
const ResearchLinks=require('./research-links');
const CitationLocator=require('./citation-locator');
const StableNoteView=require('./stable-note-view');
const ActionMenus=require('./action-menus');
const { Plugin, Modal, Menu, Setting, Notice, MarkdownRenderChild, loadPdfJs, normalizePath, setIcon, parseYaml } = require('obsidian');
const AnnotationWorkflow = require('./annotations');
const PdfAnnotations = require('./pdf-annotations');
const Projects = require('./projects');
const PaperImport = require('./paper-import');
const LibraryMaintenance = require('./library-maintenance');
const SearchReview = require('./search-review');
const Transcription = require('./transcription');
const Naming = require('./naming');
const Citations = require('./citations');
const PaperLayout=require('./paper-layout');
const ResultStatus=require('./result-status');
const ResultLayout=require('./result-layout');
const ResultWorkflow=require('./result-workflow');
const ResultConnections=require('./result-connections');
const ProjectReview=require('./project-review');
const SourceLinks=require('./source-links');

function revealPassage(container,layer,id){
  const mark=layer.getAnnotation(id)?.container;
  if(!container?.getBoundingClientRect||!mark?.isConnected||container.isConnected===false)return;
  const pane=container.getBoundingClientRect(),box=mark.getBoundingClientRect();
  if(!pane.width||!pane.height||!box.width||!box.height)return;
  const left=pane.left+(container.clientLeft||0),top=pane.top+(container.clientTop||0);
  const width=container.clientWidth||pane.width,height=container.clientHeight||pane.height;
  // The native highlight can navigate to the right page while retaining
  // horizontal scroll from a wider page. Only move the clipped axes.
  if(box.left<left||box.right>left+width)container.scrollLeft+=box.left-left+(box.width-width)/2;
  if(box.top<top||box.bottom>top+height)container.scrollTop+=box.top-top+(box.height-height)/2;
}

const yaml = value => JSON.stringify(value);
const frontmatter = fields => '---\n' + Object.entries(fields).map(([k,v]) => `${k}: ${yaml(v)}`).join('\n') + '\n---\n\n';
const slug = text => text.replace(/[\\/:*?"<>|#\[\]]/g, '-').trim().slice(0,110) || 'Untitled result';
const digest = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(b=>b.toString(16).padStart(2,'0')).join('');
const bibtexBlock = text => PaperLayout.bibtex(text);
class ResultModal {
  constructor(plugin,source){this.plugin=plugin;this.source=source;}
  open(){return this.plugin.resultWorkflow.open(this.source);}
}

class PdfModal extends Modal {
  constructor(plugin){super(plugin.app);this.plugin=plugin;}
  onOpen(){this.modalEl.addClass('research-dialog');
    this.contentEl.createEl('h2',{text:'Import existing PDF annotations'});
    this.contentEl.createEl('p',{text:'Imports highlights and typed comments into Markdown. Existing imported notes are skipped; the PDF is not changed.'});
    const pdfs=discover(this.plugin).files().filter(f=>discover(this.plugin).pdf(f));
    let path=pdfs[0]?.path;
    new Setting(this.contentEl).setName('PDF').addDropdown(c=>{c.selectEl.setAttribute('aria-label','PDF');for(const f of pdfs)c.addOption(f.path,f.basename);c.onChange(v=>path=v);});
    new Setting(this.contentEl).addButton(c=>c.setButtonText('Import annotations').setCta().onClick(()=>this.plugin.run(async()=>{
      if(!path)throw new Error('Add a PDF to this vault first.');
      const file=this.app.vault.getAbstractFileByPath(path);this.close();await this.plugin.importAnnotations(file);
    })));
  }
  onClose(){this.contentEl.empty();}
}

module.exports=class ResearchLibrary extends Plugin {
  storage(){
    const ProtectedData=require('./protected-data');
    if(typeof this.app.vault.adapter.getBasePath!=='function')throw Error('Research Library needs a local desktop vault for protected saves.');
    const base=this.app.vault.adapter.getBasePath();
    return this.protectedData??=new ProtectedData(require('path').join(base,require('./desktop').pluginDir(this)),msg=>new Notice(msg,8000),base);
  }
  async loadData(){
    try{return await this.storage().load(data=>{
      if(this.initializing&&!this.requireCurrentSetup&&data)
        throw Error('Settings appeared during setup. Finish syncing and reopen the vault.');
      if(this.requireCurrentSetup&&require('./upgrade').plan(data,true,this.manifest.version,this.folderIdentity).kind!=='current')
        throw Error('Library settings changed. Reopen setup before continuing.');
    });}
    catch(error){new Notice('Research Library paused. Check sync and the library backup before reopening.',12000);throw error;}
  }
  saveData(data){return this.storage().save(data);}
  async onload(){
    document.body.addClass('research-library-ui');
    this.register(()=>{this.disposed=true;document.body.removeClass('research-library-ui');});
    StableNoteView.trackTitles(this);
    ReadingPanes.install(this);
    TexExport.install(this);
    this.pageLayout=PageLayout;
    try{PageLayout.install(this);}catch(error){new Notice('Compact view unavailable. Existing sections remain visible.');}
    this.reading=new ReadingProgress(this);
    if(!discover(this).scope.root)this.keepReadingSession();
    this.pdfAnnotations=new PdfAnnotations(this);
    await this.pdfAnnotations.onload();
    if(this.disposed)return;
    this.projects=new Projects(this);
    this.naming=new Naming(this);this.naming.onload();
    this.paperImport=new PaperImport(this);
    this.maintenance=new LibraryMaintenance(this);this.maintenance.onload();
    this.annotationWorkflow=new AnnotationWorkflow(this);
    this.app.workspace.onLayoutReady(()=>{
      if(this.disposed)return;
      this.projectReady=this.run(async()=>{
        await this.pdfAnnotations.deletions.ready;
        if(!this.disposed)await this.projects.initialize();
      });
    });
    this.annotationWorkflow.onload();
    this.searchReview=new SearchReview(this);this.searchReview.onload();
    this.projectReview=new ProjectReview(this);
    this.paperImport.onload();
    this.transcription=new Transcription(this);this.transcription.onload();
    this.resultWorkflow=new ResultWorkflow(this);this.resultConnections=new ResultConnections(this);
    this.citations=new Citations(this);this.citations.onload();
    ResearchLinks.register(this);this.previews=new Previews(this);this.related=new RelatedResearch(this);
    this.resultsLibrary=new ResultsLibrary(this);this.proofs=new ProofTracker(this);this.notebook=new Notebook(this);
    Folders.install(this,SearchReview);
    for(const [id,name,fn] of [
      ['open-library','Open research library',()=>this.open(discover(this).scope.paths.home)],
      ['open-project-review-sheet','Open project review sheet',()=>this.projectReview.open()],
      ['save-result','Save a mathematical result',()=>new ResultModal(this,{...this.activeFields(),path:this.app.workspace.getActiveFile()?.path}).open()],
      ['import-annotations','Import PDF annotations',()=>new PdfModal(this).open()],
      ['export-latex','Export LaTeX',()=>TexExport(this)],
      ['export-bibtex','Export citations',()=>this.citations.open()],
      ['copy-bibtex','Copy current paper BibTeX',()=>this.copyBibtex(this.app.workspace.getActiveFile()?.path)],
      ['copy-citation','Copy current paper citation',()=>this.copyCitation(this.app.workspace.getActiveFile()?.path)],
      ['copy-citation-locator','Copy LaTeX citation…',()=>new CitationLocator(this,this.app.workspace.getActiveFile()?.path).open()],
      ['create-project','Create research project',()=>this.projects.newModal()],
      ['add-paper','Add a paper from PDF, arXiv or DOI',()=>this.paperImport.open()],
    ])this.addCommand({id,name,callback:()=>this.run(fn)});
    this.openHousekeeping=()=>{this.tidy?.close();this.tidy=new Housekeeping(this);this.tidy.open();};
    this.register(()=>this.tidy?.close());
    this.addCommand({id:'library-housekeeping',name:'Library housekeeping',callback:()=>this.openHousekeeping()});
    this.addRibbonIcon('library','Open research library',()=>this.open(discover(this).scope.paths.home));
    this.referenceFoldState=new Map();this.referenceControls=new WeakSet();
    this.registerMarkdownPostProcessor((el,ctx)=>{
      if(!discover(this).scope.isReference(ctx.sourcePath))return;
      const boxes=[...(el.matches?.('.callout[data-callout="info"]')?[el]:[]),...el.querySelectorAll('.callout[data-callout="info"]')];
      for(const box of boxes){const title=box.querySelector('.callout-title'),content=box.querySelector('.callout-content');if(!title||!content||!(['Reference details','Citation'].includes(title.textContent.trim()))||this.referenceControls.has(box))continue;
        const file=this.app.vault.getAbstractFileByPath(ctx.sourcePath),child=new MarkdownRenderChild(box);ctx.addChild(child);this.referenceControls.add(box);box.dataset.researchReference='true';
        const key=()=>file?.path||ctx.sourcePath,apply=()=>{const collapsed=this.referenceFoldState.get(key())!==false;box.classList.toggle('is-collapsed',collapsed);content.style.display=collapsed?'none':'';title.setAttribute('aria-expanded',String(!collapsed));content.setAttribute('aria-hidden',String(collapsed));};
        const toggle=event=>{event.preventDefault();event.stopImmediatePropagation();this.referenceFoldState.set(key(),box.classList.contains('is-collapsed')?false:true);apply();};
        title.setAttribute('role','button');title.setAttribute('tabindex','0');child.registerDomEvent(title,'click',toggle,{capture:true});child.registerDomEvent(title,'keydown',event=>{if(event.key==='Enter'||event.key===' ')toggle(event);},{capture:true});child.register(()=>{this.referenceControls.delete(box);delete box.dataset.researchReference;});apply();
      }
    });
    this.registerLibraryBlocks();
  }
  registerLibraryBlocks(){
    this.registerMarkdownCodeBlockProcessor('research-library',(source,el,ctx)=>{
      if(!discover(this).scope.contains(ctx.sourcePath))return;
      if(discover(this).scope.under(ctx.sourcePath,'templates')){el.createEl('pre',{text:source.trim()});return;}
      const child=new MarkdownRenderChild(el);ctx.addChild(child);
      // Live Preview can keep a code-block context after its note is renamed.
      // The file object follows note/folder moves; ctx.sourcePath can stay stale.
      const sourceFile=this.app.vault.getAbstractFileByPath(ctx.sourcePath);
      let timer,waitingForBlur,disposed=false;
      // A retained Markdown child follows the file even across library boundaries.
      const inScope=()=>{
        const {scope}=discover(this);
        return sourceFile&&scope.contains(sourceFile.path)&&!scope.under(sourceFile.path,'templates');
      };
      let stable=['notebook','paper','annotation','result','question-status','paper-annotations'].includes(source.trim())?new StableNoteView(el):null;
      if(stable)child.register(()=>stable.dispose());
      const refresh=()=>{
        if(disposed||this.disposed)return;
        if(!inScope()||this.app.vault.getAbstractFileByPath(sourceFile.path)!==sourceFile){
          if(stable){stable.dispose();stable=new StableNoteView(el);}
          el.empty();return;
        }
        return this.run(()=>stable?stable.render(target=>this.render(source.trim(),target,sourceFile.path,child),JSON.stringify([sourceFile.path,this.fields(sourceFile)])):this.render(source.trim(),el,sourceFile.path,child,()=>disposed||!inScope()));
      };
      const schedule=()=>{
        if(disposed)return;
        clearTimeout(timer);
        if(!inScope()){refresh();return;}
        const redraw=()=>{
          if(source.trim()==='home'&&el.contains(el.ownerDocument.activeElement)&&el.ownerDocument.activeElement.matches('input,select')){
            waitingForBlur?.removeEventListener('blur',schedule);
            waitingForBlur=el.ownerDocument.activeElement;
            waitingForBlur.addEventListener('blur',schedule,{once:true});return;
          }
          refresh();
        };
        timer=setTimeout(redraw,180);
      };
      if(source.trim()==='annotation'){child.registerEvent(this.app.workspace.on('research-library-comment-sync-updated',schedule));child.registerEvent(this.app.workspace.on('research-library-highlight-update',schedule));}
      if(['project-overview','project-results','project','projects'].includes(source.trim())||source.trim().startsWith('project-review')||source.trim()==='question-status'||source.trim()==='result'||source.trim()==='annotation')child.registerEvent(this.app.workspace.on('research-library-search-updated',schedule));
      if(source.trim()==='paper-annotations'){
        child.registerEvent(this.app.vault.on('modify',file=>{if(discover(this).pdf(file)&&file.path===this.fields(sourceFile).source_pdf)schedule();}));
        child.registerEvent(this.app.workspace.on('research-library-comment-sync-updated',schedule));
      }
      if(['home','home-overview','home-papers'].includes(source.trim()))child.registerEvent(this.app.workspace.on('research-home-filter',refresh));
      if(['home','home-overview'].includes(source.trim()))child.registerEvent(this.app.workspace.on('research-library-search-updated',schedule));
      if(['home','home-overview','home-papers','paper','project-papers'].includes(source.trim()))child.registerEvent(this.app.workspace.on('research-reading-updated',schedule));
      if(source.trim()!=='search-review'){
        child.registerEvent(this.app.metadataCache.on('changed',discover(this).watch(schedule)));
        child.registerEvent(this.app.metadataCache.on('deleted',discover(this).watch(schedule)));
        child.registerEvent(this.app.vault.on('delete',discover(this).watch(schedule)));
        child.registerEvent(this.app.vault.on('rename',discover(this).watch(schedule)));
      }
      child.register(()=>{disposed=true;clearTimeout(timer);waitingForBlur?.removeEventListener('blur',schedule);});refresh();
    });
  }
  keepReadingSession(){
    const workspace=this.app.workspace,key='research-library-reading-session';
    if(this.readingSessionInstalled||typeof workspace.getLayout!=='function'||typeof workspace.readWorkspaceFile!=='function'||
      typeof this.app.loadLocalStorage!=='function'||typeof this.app.saveLocalStorage!=='function')return;
    this.readingSessionInstalled=true;
    const read=workspace.readWorkspaceFile;
    const pdfReader=leaf=>leaf.view.viewer?.child?.pdfViewer?.pdfViewer;
    let positions={},restoring=false;
    const readSession=async (...args)=>{
      const shared=await read.apply(workspace,args);
      const local=this.app.loadLocalStorage(key);
      if(local?.main?.type!=='split')return shared;
      const {pdfPositions,...session}=local;
      positions=pdfPositions||{};
      return {...shared,...session};
    };
    workspace.readWorkspaceFile=readSession;
    this.register(()=>{if(workspace.readWorkspaceFile===readSession)workspace.readWorkspaceFile=read;});
    let last='';
    const capture=()=>{
      if(this.disposed||!workspace.layoutReady||restoring)return;
      const layout=workspace.getLayout();
      if(layout?.main?.type!=='split')return;
      layout.pdfPositions={};
      for(const leaf of workspace.getLeavesOfType('pdf')){
        const reader=pdfReader(leaf),file=leaf.view.file?.path,page=reader?.currentPageNumber;
        const bounds=reader?.getPageView(page-1)?.div?.getBoundingClientRect(),pane=reader?.container?.getBoundingClientRect();
        if(file&&bounds?.width&&bounds.height&&pane?.width){
          layout.pdfPositions[leaf.id]={file,page,scale:reader.currentScale,x:(pane.left-bounds.left)/bounds.width,y:(pane.top-bounds.top)/bounds.height};
        }else if(file&&positions[leaf.id]?.file===file)layout.pdfPositions[leaf.id]=positions[leaf.id];
      }
      positions=layout.pdfPositions;
      const serialized=JSON.stringify(layout);
      if(serialized===last)return;
      this.app.saveLocalStorage(key,layout);last=serialized;
    };
    workspace.onLayoutReady(()=>{
      if(this.disposed)return;
      restoring=true;
      const restore=async leaf=>{
        const pos=positions[leaf.id];
        if(!pos||leaf.view.file?.path!==pos.file||!Number.isInteger(pos.page)||pos.page<1||
          ![pos.scale,pos.x,pos.y].every(Number.isFinite)||pos.scale<=0)return;
        for(let attempt=0;attempt<40;attempt++){
          if(this.disposed||leaf.view.file?.path!==pos.file)return;
          const reader=pdfReader(leaf),page=reader?.getPageView(pos.page-1)?.div;
          if(page?.isConnected&&page.getBoundingClientRect().height&&reader.container?.getBoundingClientRect().width){
            reader.currentScale=pos.scale;
            await new Promise(resolve=>window.requestAnimationFrame(()=>window.requestAnimationFrame(resolve)));
            if(this.disposed||leaf.view.file?.path!==pos.file||pdfReader(leaf)!==reader||!page.isConnected)return;
            const pane=reader.container.getBoundingClientRect(),bounds=page.getBoundingClientRect();
            reader.container.scrollLeft+=bounds.left-pane.left+pos.x*bounds.width;
            reader.container.scrollTop+=bounds.top-pane.top+pos.y*bounds.height;
            reader.update?.();
            return;
          }
          await new Promise(resolve=>setTimeout(resolve,100));
        }
      };
      this.run(async()=>{
        try{await Promise.all(workspace.getLeavesOfType('pdf').map(restore));}
        finally{restoring=false;capture();}
      });
      this.registerEvent(workspace.on('layout-change',capture));
      this.registerEvent(workspace.on('active-leaf-change',capture));
      this.registerEvent(workspace.on('quit',capture));
      // Scrolling a PDF can change its view state without a layout event.
      this.registerInterval(window.setInterval(capture,1500));
    });
  }
  async run(fn){if(this.disposed)return;try{return await fn();}catch(e){console.error('Research Library:',e);if(!this.disposed)new Notice(e.message || String(e),7000);}}
  fields(file){return file&&discover(this).scope.contains(file.path)?this.app.metadataCache.getFileCache(file)?.frontmatter || {}:{};}
  activeFields(){return this.fields(this.app.workspace.getActiveFile());}
  references(){
    const lib=discover(this),refs=lib.markdown('references');
    return lib.scope.root?refs.filter(f=>lib.validSources(this.fields(f))):refs;
  }
  paperInfo(file,fields){
    const lib=discover(this);
    if(!lib.scope.contains(file?.path))return {};
    const m=fields??this.fields(file),candidates=[m.source_pdf,...(Array.isArray(m.attachments)?m.attachments:[]),...(Array.isArray(m.attachment)?m.attachment:[m.attachment])];
    for(const candidate of candidates){if(typeof candidate!=='string')continue;const path=(candidate.match(/\[\[([^|\]]+)/)?.[1] || candidate).split('#')[0];if(!lib.scope.contains(path))continue;const pdf=this.app.vault.getAbstractFileByPath(path) || this.app.metadataCache.getFirstLinkpathDest(path,file?.path || '');if(lib.pdf(pdf))return {file:pdf,path:pdf.path};}
    return {};
  }
  results(project='*'){
    const lib=discover(this);
    return lib.markdown('results').filter(f=>{
      const m=this.fields(f);
      return m.type==='research-result'&&lib.validSources(m)&&this.projects.contains(f,project);
    });
  }
  async openHelp(){
    const start=discover(this).scope.paths.help+'/Start here.md';
    const leaf=await this.open(start);
    if(leaf.view.file?.path===start&&leaf.view.getMode?.()!=='preview')
      await leaf.setViewState({type:'markdown',state:{file:start,mode:'preview'}});
  }
  async open(path){
    await new Promise(resolve=>this.app.workspace.onLayoutReady(resolve));
    if(this.disposed)throw Error("The library was closed.");
    if(!discover(this).scope.contains(path))throw Error('Choose a file in the library.');
    const f=this.app.vault.getAbstractFileByPath(path);if(!f)throw new Error(`File not found: ${path}`);
    return await this.annotationWorkflow.openNote(f);
  }
  async openPdf(link,sourcePath,reading=false){
    const path=String(link).split('#')[0],file=this.app.vault.getAbstractFileByPath(path) || this.app.metadataCache.getFirstLinkpathDest(path,sourcePath || '');
    if(!discover(this).pdf(file))throw new Error('The linked PDF is not available locally.');
    const origin=discover(this).scope.contains(sourcePath)&&this.app.vault.getAbstractFileByPath(sourcePath);
    // Obsidian mutates TFile.path on moves. Keep the resolved path and identity
    // across version checks, queued writes and PDF viewer reloads.
    const resolvedPath=file.path;
    const w=this.app.workspace,originLeaf=w.activeLeaf,request={};
    this.passageRequest=request;
    const superseded=()=>this.passageRequest!==request;
    const checkSource=()=>{
      const library=discover(this);
      if(this.disposed||!library.current(file,resolvedPath)||!library.pdf(file)||
         (origin&&!library.current(origin,sourcePath)))throw Error('The source changed or moved, or the library closed. Open the passage again.');
    };
    checkSource();
    if(origin?.extension?.toLowerCase()==='md'){
      const read=async f=>parseYaml((await this.app.vault.read(f)).match(yamlHeader)?.[1]||'')||{},m=await read(origin);
      checkSource();
      const linked=['research-result','research-annotation','imported-annotation'].includes(m.type);
      if(linked&&m.source_pdf&&m.source_pdf!==file.path)throw Error('This note points to a different source PDF. Check the saved source link.');
      if(linked&&m.type!=='research-result'&&m.source_sha256&&await this.pdfAnnotations.versionFor(file)!==m.source_sha256){
        throw Error('This annotation belongs to a different saved version of the PDF.');
      }
      if(m.type==='research-result'&&m.source_pdf===file.path&&m.source_sha256){
        await this.pdfAnnotations.deletions.ready;
        await this.pdfAnnotations.queues.get(resolvedPath);
        checkSource();
        const live=await this.pdfAnnotations.deletions.inspect(file);
        checkSource();
        if(this.pdfAnnotations.deletions.versionForState(file,live)!==m.source_sha256)throw new Error('This result belongs to a different saved PDF version. Restore the version you read before opening its source.');
        if(m.source_annotation||m.excerpt_image){
          const lib=discover(this),records=[];
          const direct=lib.annotationPath(m.source_annotation)&&this.app.vault.getAbstractFileByPath(m.source_annotation);
          const collect=async(candidate,name)=>{
            checkSource();
            if(!lib.annotationPath(name)||!lib.current(candidate,name))return;
            if(candidate!==direct){
              const cached=this.fields(candidate);
              if(cached.type&&!SourceLinks.matches(m,{m:cached}))return;
            }
            let fields;
            try{fields=await read(candidate);}catch{return;}
            const record={file:candidate,path:name,m:fields};
            if(lib.current(candidate,name)&&SourceLinks.matches(m,record))records.push(record);
          };
          if(direct)await collect(direct,m.source_annotation);
          if(!records.length){
            const candidates=lib.markdown('annotations').map(f=>[f,f.path]);
            for(const [candidate,name] of candidates)if(candidate!==direct)await collect(candidate,name);
          }
          const current=records.filter(r=>lib.current(r.file,r.path));
          const target=SourceLinks.resolve(m,current,live,String(link));link=target.link;if(target.status==='missing'||target.status==='ambiguous')new Notice('Source annotation unavailable; opened the saved PDF page.');
        }
      }
    }
    checkSource();
    if(superseded()||w.activeLeaf!==originLeaf)return null;
    const fragment=new URLSearchParams(String(link).split('#')[1] || ''),annotation=fragment.get('annotation');
    if(!reading&&fragment.has('page'))this.reading.pause(file.path);
    fragment.delete('annotation');const pageLink=annotation?file.path+(fragment.size?'#'+fragment.toString():''):link;
    const reader=this.readingLeaf(file);
    // The host can activate a leaf during either openFile or revealLeaf.
    // Never reclaim focus once the user moves away, even to the origin.
    const leftReader=previous=>superseded()||(w.activeLeaf!==previous&&w.activeLeaf!==reader);
    const beforeOpen=w.activeLeaf;
    const hash=pageLink.indexOf('#'),subpath=hash<0?'':pageLink.slice(hash);
    await reader.openFile(file,{active:true,eState:{subpath}});
    checkSource();
    if(leftReader(beforeOpen))return reader;
    const beforeReveal=w.activeLeaf;
    await w.revealLeaf(reader);
    checkSource();
    if(leftReader(beforeReveal))return reader;
    w.setActiveLeaf(reader,{focus:true});
    if(!annotation)return reader;
    // An Undo save reloads the PDF asynchronously. Obsidian can report the page
    // rendered while its old annotation layer has already been destroyed.
    // Wait for the current file bytes and a live layer before focusing a mark.
    await this.pdfAnnotations.queues.get(resolvedPath);
    checkSource();
    if(leftReader())return reader;
    const expected=await digest(await this.app.vault.readBinary(file)),pageNumber=Number(fragment.get('page') || 1),deadline=Date.now()+10000;
    this.pdfLoadedHashes ||= new WeakMap();
    const checkReader=()=>{
      checkSource();
      if(reader.view.file?.path!==resolvedPath)throw Error('The reader changed. Open the passage again.');
    };
    while(Date.now()<deadline){
      checkReader();
      if(leftReader())return reader;
      const leaf=reader;
      const child=leaf.view.viewer?.child,document=child?.pdfViewer?.pdfDocument;
      if(document){
        let loaded=this.pdfLoadedHashes.get(document);
        if(!loaded){loaded=document.getData().then(digest);this.pdfLoadedHashes.set(document,loaded);}
        let hash;try{hash=await loaded;}catch{this.pdfLoadedHashes.delete(document);}
        checkReader();
        if(leftReader())return reader;
        if(leaf.view.viewer?.child!==child||child.pdfViewer?.pdfDocument!==document)continue;
        const page=child.pdfViewer.pdfViewer.getPageView(pageNumber-1),layer=page?.annotationLayer?.annotationLayer;
        if(hash===expected&&page?.div?.dataset.loaded&&layer?.getAnnotation){
          if(!layer.getAnnotation(annotation)){new Notice('This highlight is no longer in the PDF; opened its page.');return leaf;}
          // Reopening the same annotation URL can replace the layer we just
          // checked. Focus the live mark directly, without another file load.
          const viewer=child.pdfViewer.pdfViewer,container=viewer.container;
          child.highlightAnnotation(pageNumber,annotation);
          const win=container?.ownerDocument?.defaultView;
          if(win?.requestAnimationFrame&&!container.ownerDocument.hidden)await new Promise(resolve=>win.requestAnimationFrame(resolve));
          if(!this.disposed&&!leftReader()&&leaf.view.file===file&&leaf.view.viewer?.child===child&&
             child.pdfViewer?.pdfDocument===document&&child.pdfViewer.pdfViewer===viewer&&
             viewer.getPageView(pageNumber-1)?.annotationLayer?.annotationLayer===layer){
            revealPassage(container,layer,annotation);
          }
          return leaf;
        }
      }
      await new Promise(resolve=>setTimeout(resolve,60));
    }
    throw new Error('The PDF is still reloading. Try opening the original passage again.');
  }
  button(el,text,fn,primary=false){const b=el.createEl('button',{text,cls:'research-button'+(primary?' mod-cta':''),attr:{type:'button'}});b.addEventListener('click',()=>this.run(fn));return b;}
  actionMenu(el,items,label='More annotation actions'){return (this.actionMenus ||= new ActionMenus(this)).create(el,items,label);}
  reviewMenuItems(file,{search=true}={}){
    const m=this.fields(file),entry=this.searchReview.entry(file.path),items=[];
    if(m.type!=='research-result'||m.selection==='accepted')items.push({title:entry?.pinned?'Unpin from review':'Pin for review',icon:'pin',action:()=>this.searchReview.togglePin(file)});
    if(!['paper','draft'].includes(entry?.type)||entry.hasQuestions)items.push({title:'Review settings',icon:'sliders-horizontal',action:()=>this.searchReview.openSettings(file)});
    const sheet=this.projectReview?.action(file);if(sheet)items.push(sheet);
    if(search)items.push({title:'Search and review',icon:'search',action:()=>this.searchReview.open()});return items;
  }
  citationMenu(file){
    const reference=this.referenceFor(file.path),items=reference?[
      {title:'Copy LaTeX citation…',icon:'copy',action:()=>new CitationLocator(this,file.path).open()},
      {title:'Copy BibTeX',icon:'quote',action:()=>this.copyBibtex(file.path)},
    ]:[];
    if(reference&&this.citations.canAdd(file,reference)){
      const m=this.fields(file);
      if(m.type==='research-result'&&m.selection==='accepted'&&!discover(this).scope.isPrivate({file,m}))
        items.unshift({title:'Copy statement with citation…',icon:'quote',action:()=>require('./cited-result').open(this,file)});
      items.push({title:'Add to citation list',icon:'list-plus',action:()=>this.citations.add(file)});
    }
    return {title:'Cite',icon:'quote',items};
  }
  organizePaperMenu(file){
    const checked=this.fields(file).metadata_status==='checked';
    return {title:'Organize',icon:'folder',items:[
      {title:'Edit paper details',icon:'file-pen',action:()=>this.paperImport.edit(file)},
      {title:'Assign to projects',icon:'folder',action:()=>this.projects.paperModal(file)},
      {title:'Move to folder',icon:'folder-input',action:()=>this.paperImport.moveModal(file)},
      {separator:true},
      {title:checked?'Mark metadata unchecked':'Mark metadata checked',icon:'check',action:()=>this.update(file,{metadata_status:checked?'needs-review':'checked'})},
    ]};
  }
  keepDialogOpen(dialog){
    // Intercept the backdrop before Obsidian handles it. Leave the close
    // button, keyboard and controls inside the dialog alone.
    const stop=event=>{
      if(dialog.modalEl.contains(event.target))return;
      event.preventDefault();event.stopImmediatePropagation();
    };
    for(const name of ['pointerdown','mousedown','click'])
      dialog.containerEl.addEventListener(name,stop,true);
  }
  pinIndicator(host){
    const icon=host.createSpan({cls:'rl-review-pin',attr:{role:'img','aria-label':'Pinned for review',title:'Pinned for review'}});
    setIcon(icon,'pin');
    host.prepend(icon);
  }
  pageToolbar(el,{context='',pinned=false,primary,secondary=[],navigation=[],menu=[],label='More page actions'}){
    const header=el.createDiv({cls:'rl-page-head'});
    const meta=header.createDiv({cls:'rl-page-meta'});
    if(pinned===true)this.pinIndicator(meta);
    if(context)meta.createSpan({text:context,cls:'research-meta'});
    this.button(meta,'Home',()=>this.open(discover(this).scope.paths.home)).addClass('rl-home-return');
    const actions=header.createDiv({cls:'research-actions research-page-primary'});
    if(primary)this.button(actions,primary.title,primary.action,true);
    for(const item of secondary)this.button(actions,item.title,item.action);
    if(menu.length)this.actionMenu(actions,menu,label);
    if(navigation.length){
      const nav=header.createDiv({cls:'research-actions research-page-navigation'});
      for(const item of navigation)this.button(nav,item.title,item.action);
    }
    return actions;
  }
  openSection(tab,project){
    return this.run(async()=>{
      this.homeState={tab,q:''};this.librarySearch='';this.libraryKind='*';this.libraryFolder='*';
      await this.projects.select(project);
      const leaf=await this.open(discover(this).scope.paths.home);this.app.workspace.trigger('research-home-filter');return leaf;
    });
  }
  async decideSuggestion(e,selection){
    if(!['accepted','dismissed'].includes(selection))throw Error('Unknown result decision.');
    const {file,path}=e;
    await this.pdfAnnotations.deletions.flushNote(file);
    if(this.app.vault.getAbstractFileByPath(path)!==file||file.stat.mtime!==e.modified)
      throw Error('This result changed. Reopen Suggestions before deciding.');
    await libraryWrites(this).processFrontMatter(file,m=>{
      if(m.type!=='research-result'||m.selection!==e.m.selection||m.id!==e.m.id||['accepted','dismissed'].includes(m.selection))
        throw Error('The result decision changed. Reopen Suggestions.');
      m.selection=selection;
    });
    await this.searchReview.indexFile(file);this.searchReview.emit();
    new Notice(selection==='accepted'?'Saved for reference.':'Suggestion dismissed. Note kept.');
  }
  async changeResultSelection(file,id,selection,reviewed){
    const path=file.path;
    await this.pdfAnnotations.deletions.flushNote(file);
    if(this.disposed)return;
    const stale=()=>Error('This result changed. Reopen it before changing its review status.');
    if(!discover(this).current(file,path)||await this.app.vault.read(file)!==reviewed||!discover(this).current(file,path))throw stale();
    if(this.disposed)return;
    await libraryWrites(this).processFrontMatter(file,m=>{
      if(this.disposed||m.type!=='research-result'||m.id!==id||m.selection!==selection)throw stale();
      m.selection=selection==='accepted'?'suggested':'accepted';
    });
    if(this.disposed)return;
    await this.searchReview.indexFile(file);
    if(!this.disposed)this.searchReview.emit();
  }
  async setTranscriptionChecked(file,checked){await this.pdfAnnotations.deletions.flushNote(file);const raw=await this.app.vault.read(file),m=parseYaml(raw.match(yamlHeader)?.[1]||'')||{};if(m.type!=='research-result')throw Error('Open a saved result first.');await this.update(file,ResultStatus.checkUpdates(ResultLayout.published(raw),checked));await this.searchReview.indexFile(file);this.searchReview.emit();}
  async update(file,fields){await libraryWrites(this).processFrontMatter(file,f=>Object.assign(f,fields));}
  async copyBibtex(path){
    const f=this.referenceFor(path);if(!f)throw new Error('Open a paper reference or linked result first.');
    const bib=await this.bibtexFor(f);
    await navigator.clipboard.writeText(bib);new Notice('BibTeX copied.');
  }
  referenceLookup(){
    return SourceLinks.referenceLookup(this.references().map(file=>({file,path:file.path,m:this.fields(file)})));
  }
  referenceFor(path){
    if(!discover(this).scope.contains(path))return null;
    const file=this.app.vault.getAbstractFileByPath(path||'');
    if(file?.extension?.toLowerCase()!=='md')return null;
    if(discover(this).scope.isReference(file.path))return discover(this).validSources(this.fields(file))?file:null;
    const candidates=this.references().map(candidate=>({
      file:candidate,path:candidate.path,m:this.fields(candidate),
    }));
    return SourceLinks.reference(this.fields(file),candidates)?.file||null;
  }
  readingStatusAction(file){
    const metadata={...this.fields(file)};
    if(discover(this).scope.isPrivate({file,m:metadata}))return [];
    const read=metadata.reading_status==='read',resume=read&&!!this.reading.get(metadata);
    return [{
      title:read?(resume?'Mark as in progress':'Mark as unread'):'Mark as read',
      icon:read?'book-open':'book-check',
      action:async()=>{
        await libraryWrites(this).processFrontMatter(file,m=>{
          if(m.source_pdf!==metadata.source_pdf||m.source_sha256!==metadata.source_sha256||
             m.reading_status!==metadata.reading_status||discover(this).scope.isPrivate({file,m}))
            throw Error('The paper or reading status changed. Reopen the menu and try again.');
          m.reading_status=resume?'reading':read?'unread':'read';
        });
        if(read)this.reading.pause(metadata.source_pdf);
      },
    }];
  }
  resultCopyAction(file,metadata,raw){
    const proposed=metadata.result_usage==='adaptation'&&!!ResultLayout.proposed(raw);
    const read=proposed?ResultLayout.proposed:ResultLayout.published;
    if(!read(raw))return [];
    const title=proposed?'Copy proposed statement':'Copy published statement';
    return [{title,icon:'copy',action:async()=>{
      const text=read(await this.app.vault.read(file));
      if(!text)throw Error('This statement is empty.');
      await navigator.clipboard.writeText(text);
      new Notice(proposed?'Proposed statement copied.':'Published statement copied.');
    }}];
  }
  async bibtexFor(file,{forExport=false}={}){
    const lib=discover(this),path=file.path;
    const check=()=>{
      if(this.disposed||discover(this)!==lib||!lib.scope.isReference(path)||!lib.current(file,path))
        throw Error('The reference moved or changed. Reopen the bibliography.');
    };
    check();
    const raw=await this.app.vault.read(file),canonical=parseYaml(raw.match(yamlHeader)?.[1]||'')||{};
    check();
    if(forExport&&(!lib.validSources(canonical)||lib.scope.isPrivate({file,m:canonical})))
      throw Error('This reference is private or its source changed. Review the paper before exporting.');
    if(canonical.bibliography_version===1)return this.paperImport.bibtexForRecord(canonical);
    const cached=bibtexBlock(raw);if(cached)return cached;
    throw new Error('Update this paper’s bibliography before exporting its citation.');
  }
  async copyCitation(path,locator=''){const f=this.referenceFor(path);const key=this.fields(f).citekey || this.fields(f).id;if(!key)throw new Error('No saved citation key.');await navigator.clipboard.writeText(CitationLocator.format(key,locator));new Notice('Citation command copied.');}
  renderAnnotationGroups(el,notes,collapsed=false,showLinks=true){
    const groups=this.annotationWorkflow.groups(notes);
    if(!groups.length){el.createEl('p',{text:'No annotation notes yet.'});return;}
    for(const group of groups){
      let container=el;
      const label=`${group.title}${group.edition?' · '+group.edition:''} · ${group.notes.length} ${group.notes.length===1?'comment':'comments'}`;
      if(collapsed){container=el.createEl('details',{cls:'research-paper-comments'});container.createEl('summary',{text:label});}
      else if(groups.length>1)container.createEl('h3',{text:label});
      const actions=showLinks?container.createDiv({cls:'research-actions research-row-actions'}):null;
      if(actions&&group.file)this.button(actions,'Open paper comments',()=>this.annotationWorkflow.openPaperIndex(group.file,group.version));
      if(actions&&group.reference)this.button(actions,'Paper details',()=>this.open(group.reference.path));
      if(groups.some(other=>other!==group&&other.title===group.title&&other.pdf!==group.pdf))container.createEl('p',{text:group.pdf,cls:'research-meta'});
      const list=container.createEl('ol');
      for(const file of group.notes){
        const m=this.fields(file),item=list.createEl('li'),entry=this.searchReview.entry(file.path);
        const title=this.button(item,`${m.annotation_title || file.basename} · p${m.source_page}`,()=>entry?toggle():this.open(file.path));
        const detached=this.pdfAnnotations.data.annotationLinks[file.path]?.status==='detached';
        if(detached)item.createSpan({text:' · PDF highlight unavailable',cls:'research-meta'});
        const toggle=entry&&this.previews.bind(item,title,entry,{options:{unavailable:detached}});
      }
    }
  }
  renderPaperCards(el,refs,options={}){
    el.empty();
    const query=options.query??this.librarySearch??'',kind=options.kind??this.libraryKind??'*',folder=options.folder??this.libraryFolder??'*';
    const visible=refs.filter(file=>{
      const metadata=this.fields(file),draft=discover(this).scope.isPrivate({file,m:metadata});
      if(kind==='draft'&&!draft||kind==='reading'&&draft)return false;
      if(['progress','read','unread'].includes(kind)&&ReadingProgress.helpers.state(metadata,this.reading.get(metadata))!==kind)return false;
      if(folder!=='*'&&this.projects.folderForPaper(file)!==folder)return false;
      return !query||SearchReview.paperMatches(metadata,query);
    });
    if(!options.ranked)visible.sort((a,b)=>(kind==='progress'?(this.reading.get(this.fields(b))?.time||0)-(this.reading.get(this.fields(a))?.time||0):0)||String(this.fields(a).title || a.basename).localeCompare(String(this.fields(b).title || b.basename),undefined,{numeric:true}));
    const home=!!el.closest?.('.rl-home');
    if(!home||visible.length!==refs.length)el.createEl('p',{text:visible.length===refs.length?`${visible.length} ${visible.length===1?'source':'sources'}`:`Showing ${visible.length} of ${refs.length} sources`,cls:'research-meta'});
    if(!visible.length)el.createEl('p',{text:refs.length?'No papers match these filters.':'No papers in this project yet.',cls:'research-meta'});
    const initial=home&&!query.trim()&&kind==='*'&&folder==='*'?8:Math.min(40,visible.length);
    const append=files=>{
     const notesFor=this.annotationWorkflow.paperNoteLookup();
     for(const f of files){
      const m=this.fields(f),draft=discover(this).scope.isPrivate({file:f,m}),paper=this.paperInfo(f),card=el.createDiv({cls:'research-card research-source-row'});card.dataset.researchPath=f.path;
      if(!home)card.createEl('p',{text:[draft?'Your draft':'Reading source',m.year,m.collection].filter(Boolean).join(' · '),cls:'research-meta'});
      const heading=card.createEl('h3');
      const entry=options.preview&&this.searchReview.entry(f.path);
      const title=this.button(heading,m.title || f.basename,()=>entry?toggle():this.open(f.path));
      title.addClass('research-title-link');
      const names=SearchReview.authorNames(m.author).join(', '),authors=home?[names,m.year,m.collection].filter(Boolean).join(' · '):names;if(authors)card.createEl('p',{text:authors,cls:'research-authors'});
      const pos=this.reading.get(m);
      card.createEl('p',{text:[m.pdf_version || 'Saved PDF',draft?(home?'Draft · Local processing only':'Local processing only'):m.reading_status==='read'?'Read':pos||m.reading_status==='reading'?'In progress':'Unread',pos?'Page '+pos.page+' of '+pos.total:null].filter(Boolean).join(' · '),cls:'research-meta'});
      if(pos&&m.reading_status!=='read')card.createEl('progress',{cls:'rl-reading',attr:{value:String(pos.page),max:String(pos.total),'aria-label':'Reading position'}});
      const toggle=entry&&this.previews.bind(card,title,entry);
      const row=card.createDiv({cls:'research-actions research-row-actions'});
      if(paper.path){
        this.button(row,this.reading.label(m),()=>this.reading.read(f,paper.path));
        const aw=this.annotationWorkflow,notes=notesFor(paper.path,m.source_sha256);
        const counts=aw.counts(paper.path,m.source_sha256,notes);
        if(paper.file&&counts)this.button(row,counts,()=>aw.openPaperIndex(paper.file,m.source_sha256));
      }
      this.actionMenu(row,[{title:draft?'Draft notes':'Paper notes',icon:'file-text',action:()=>this.open(f.path)},this.related.action(f),this.organizePaperMenu(f),this.citationMenu(f),...this.readingStatusAction(f)],`More actions for ${m.title || f.basename} — ${m.pdf_version || 'Saved PDF'}`);
    }};
    let shown=0;
    const next=amount=>{
      const batch=visible.slice(shown,shown+amount);
      if(!batch.length)return;
      append(batch);shown+=batch.length;
      if(shown===visible.length)return;
      const remaining=visible.length-shown;
      const label=remaining<=40?'Show all '+visible.length+' sources':'Show 40 more ('+remaining+' remaining)';
      const more=this.button(el,label,()=>{more.remove();next(40);});
      more.addClass('rl-home-all');
    };
    next(initial);
  }
  renderProjectPapers(el,project,refs){
    const papers=refs.filter(file=>this.projects.contains(file,project));
    const filters={query:'',kind:'*',folder:'*'};
    if(!this.projects.all().some(item=>item.id===project)){
      this.renderPaperCards(el,papers,filters);
      return;
    }
    this.projectPaperSelections ||= new Map();
    const actions=el.createDiv({cls:'research-actions'});
    const label=actions.createEl('label',{text:'Folder '});
    const select=label.createEl('select',{cls:'dropdown',attr:{'aria-label':'Paper folder'}});
    const allFolders=()=>this.projects.paperFolders(project,papers);
    const refreshOptions=()=>{
      const folders=allFolders(),root=this.projects.paperFolderRoot(project)+'/';
      select.replaceChildren();
      select.createEl('option',{value:'*',text:'All folders'});
      for(const path of folders)select.createEl('option',{value:path,text:path.startsWith(root)?path.slice(root.length):path});
      const current=this.projectPaperSelections.get(project);
      select.value=folders.includes(current)?current:'*';
    };
    this.button(actions,'New folder',()=>this.projects.newPaperFolderModal(project,folder=>{
      this.projectPaperSelections.set(project,folder);
      refreshOptions();
      refreshPapers();
    }));
    this.button(actions,'Add a paper',()=>this.paperImport.open(undefined,{
      project,folder:select.value==='*'?undefined:select.value,
    }));
    const cards=el.createDiv({cls:'research-paper-list'});
    const refreshPapers=()=>{
      const folder=select.value;
      const visible=folder==='*'?papers:papers.filter(file=>this.projects.folderForPaper(file)===folder);
      if(folder!=='*'&&!visible.length){
        cards.replaceChildren();
        cards.createEl('p',{text:'No papers in this folder yet.',cls:'research-meta'});
        return;
      }
      this.renderPaperCards(cards,visible,filters);
    };
    select.addEventListener('change',()=>{
      this.projectPaperSelections.set(project,select.value);
      refreshPapers();
    });
    refreshOptions();
    refreshPapers();
  }
  renderProjectOverview(el,project){
    el.addClass('research-dashboard');const refs=this.references().filter(f=>this.projects.contains(f,project)),drafts=refs.filter(f=>discover(this).scope.isPrivate({file:f,m:this.fields(f)})).length;
    const count=this.resultsLibrary.saved(project).length;
    const context=[(refs.length-drafts)+' papers',drafts+' drafts',count+' mathematical results'].join(' · ');
    this.pageToolbar(el,{context,
      primary:{title:'Show papers',action:()=>this.openSection('Papers',project)},
      secondary:[{title:'Results library',action:()=>this.resultsLibrary.open(project)},{title:'Review sheet',action:()=>this.projectReview.open(project)}],
      menu:[
        {title:'Save a result',icon:'bookmark-plus',action:()=>new ResultModal(this,{project_id:project}).open()},
        {title:'Research notebook',icon:'notebook-pen',action:()=>this.notebook.open(project)},
        {title:'Review',icon:'list-checks',items:[
          {title:'Open questions',action:()=>this.searchReview.open({view:'questions',project})},
          {title:'Pinned',action:()=>this.searchReview.open({view:'pinned',project})},
          {title:'Suggestions',action:()=>this.resultsLibrary.open(project,'review')},
        ]},
        {separator:true},{title:'Export citations',icon:'quote',action:()=>this.citations.open({project})},
        {title:'Export LaTeX',icon:'file-output',action:()=>TexExport(this)},
        {title:'New project',icon:'folder-plus',action:()=>this.projects.newModal()},
      ],label:'More project actions'});
  }
  async renderProjectResults(el,project,component){
    await this.searchReview.ready;
    const saved=this.resultsLibrary.saved(project);
    const selected=saved.filter(r=>r.entry.type==='result');
    const linked=saved.filter(r=>r.entry.type!=='result');
    if(linked.length){
      const list=el.createEl('details',{cls:'rl-linked-results'});
      list.open=linked.length<=5||!selected.length;
      list.createEl('summary',{text:'From comments and notes · '+linked.length});
      for(const {heading,entry:e} of linked){
        const holder=list.createDiv(),b=this.button(holder,heading,()=>toggle());
        const toggle=this.previews.bind(holder,b,e);
        b.dataset.researchPath=e.path;
        const caption=[e.parent?.title,e.m.source_page?'p. '+e.m.source_page:''].filter(Boolean).join(' · ');
        if(caption)b.createEl('small',{text:caption});
      }
    }
    if(!saved.length)el.createEl('p',{text:'No saved results yet. See Home → Review → Suggestions.',cls:'research-meta'});
    for(const {entry:e} of selected){
      const card=el.createDiv({cls:'research-card research-result-row'});card.dataset.researchPath=e.path;
      card.createEl('p',{text:(e.m.kind||'result')+' · '+ResultStatus.summary(e.m,e.statement,discover(this).scope),cls:'research-meta research-result-status'});
      const title=this.button(card.createEl('h3'),e.title,()=>toggle());title.addClass('research-title-link');
      const toggle=this.previews.bind(card,title,e);
    }
  }
  async render(mode,el,sourcePath,component,isViewDisposed){
    el.empty();el.addClass('research-shell');
    if(mode==='search-review'){await this.searchReview.render(el,component);return;}
    const actions=el.createDiv({cls:'research-actions'}),refs=this.references(),current=this.app.vault.getAbstractFileByPath(sourcePath),meta=this.fields(current);
    if(['paper','paper-annotations','annotation','result','project','project-overview','project-results','project-papers','project-comments','project-review','project-review-overview','project-review-items','project-review-questions','question-status','citation-list'].includes(mode)&&current?.extension?.toLowerCase()!=='md'){actions.remove();return;}
    if(['project-review','project-review-overview','project-review-items','project-review-questions'].includes(mode)){actions.remove();await this.projectReview.render(el,current,component,mode==='project-review'?'all':mode.slice('project-review-'.length));return;}
    if(mode==='notebook'){actions.remove();if(meta.type==='research-note'){this.notebook.toolbar(el,current,meta);this.proofs.renderAssumptions(el,current,meta);}return;}
    if(mode==='question-status'){actions.remove();await this.searchReview.renderQuestionState(el,current);return;}
    if(mode==='citation-list'){actions.remove();await this.citations.render(el,current);return;}
    if(['home','home-overview','home-papers'].includes(mode)){
      if(mode==='home-papers'){actions.remove();return;}
      const project=this.projects.active();
      const menu=[{title:'New project',icon:'folder-plus',action:()=>this.projects.newModal()},{title:'Review new PDFs',icon:'inbox',action:()=>this.paperImport.openInbox()},{title:'Import PDF annotations',icon:'highlighter',action:()=>new PdfModal(this).open()},{title:'Export citations',icon:'quote',action:()=>this.citations.open({project})},{title:'Export LaTeX',icon:'file-output',action:()=>TexExport(this)},{separator:true},{title:'AI transcription settings',icon:'scan-text',action:()=>this.transcription.settings()},{title:'Preview naming changes',icon:'text-cursor-input',action:()=>this.naming.preview()},{separator:true},{title:'Recover annotations',icon:'rotate-ccw',action:()=>this.pdfAnnotations.deletions.showRecovery()},{title:'Back up library',icon:'archive',action:()=>this.maintenance.backup()},{title:'Library Health',icon:'heart-pulse',action:()=>this.maintenance.showStatus()}];
      return Home.render(this,el,actions,refs,{Search:SearchReview,Reading:ReadingProgress,menu,isViewDisposed});
    }
    if(mode==='paper'){
      actions.remove();const paper=this.paperInfo(current);
      const authors=SearchReview.authorNames(meta.author);
      const byline=authors.length>2?authors[0]+' et al.':authors.join(', ');
      const context=[byline,meta.year,meta.pdf_version||'Saved PDF',meta.metadata_status==='checked'?(meta.bibliography_coverage==='partial'?'Citation incomplete':''):'Metadata needs review',discover(this).scope.isPrivate({file:current,m:meta})?'Local only':''].filter(Boolean).join(' · ');
      const menu=[this.related.action(current),this.organizePaperMenu(current),this.citationMenu(current),{title:'Review',icon:'list-checks',items:[...this.readingStatusAction(current),...this.reviewMenuItems(current)]}];
      this.pageToolbar(el,{context,pinned:meta.review_pinned,primary:paper.path?{title:this.reading.label(meta),action:()=>this.reading.read(current,paper.path)}:null,secondary:paper.file?[
        {title:'Comments and highlights',action:()=>this.annotationWorkflow.openPaperIndex(paper.file,meta.source_sha256)},
        {title:'Results',action:()=>this.resultsLibrary.open('*','saved',current)}
      ]:[],menu,label:'More paper actions'});return;
    }
    if(mode==='paper-annotations'){
      actions.remove();const paper=this.paperInfo(current),reference=this.referenceFor(current.path),r=this.fields(reference),notes=this.annotationWorkflow.paperNotes(paper.path,meta.source_sha256);if(meta.type!=='paper-annotation-index'){el.createEl('p',{text:notes.length+' comments · PDF page order',cls:'research-meta'});this.renderAnnotationGroups(el,notes);return;}this.pageToolbar(el,{context:[r.title,r.pdf_version,this.annotationWorkflow.counts(paper.path,meta.source_sha256,notes)].filter(Boolean).join(' · '),primary:paper.path?{title:'Read PDF',action:()=>this.openPdf(paper.path,current.path)}:null,secondary:[{title:'Browse all papers',action:()=>this.annotationWorkflow.openLibrary()},...(reference?[{title:'Paper details',action:()=>this.open(reference.path)}]:[])]});this.renderAnnotationGroups(el,notes,false,false);
      await this.annotationWorkflow.renderHighlightOnly(el,paper.file,meta.source_sha256,notes);
      return;
    }
    if(mode==='annotation-library'){
      actions.remove();const notes=this.annotationWorkflow.annotations();this.pageToolbar(el,{context:`${this.annotationWorkflow.groups(notes).length} paper versions · ${notes.length} comments`,primary:{title:'Search comments',action:()=>this.searchReview.open({view:'all',target:'notes',scope:'annotation',project:'*'})}});this.renderAnnotationGroups(el,notes,true);
      return;
    }
    if(mode==='project-list'){
      await this.searchReview.ready;
      if(this.disposed||!current||!discover(this).current(current,sourcePath))return;
      actions.addClass('research-page-navigation');this.button(actions,'New project',()=>this.projects.newModal());for(const project of this.projects.all()){const card=el.createDiv({cls:'research-card research-project-row'}),heading=card.createEl('h3');this.button(heading,project.title,()=>this.open(project.path)).addClass('research-title-link');card.createEl('p',{text:[this.references().filter(f=>this.projects.contains(f,project.id)).length+' sources',this.resultsLibrary.saved(project.id).length+' saved results'].join(' · '),cls:'research-meta'});}return;
    }
    if(mode==='annotation'){
      actions.remove();await this.annotationWorkflow.ensureQuestionWidget(current);this.annotationWorkflow.renderActions(el,current);this.proofs.renderAssumptions(el,current,meta);await this.resultConnections.renderAnnotation(el,current);return;
    }
    if(mode==='result'){
      actions.remove();await this.annotationWorkflow.ensureQuestionWidget(current);
      const raw=await this.app.vault.read(current),sourceStatement=ResultLayout.published(raw),transcriptionChecked=ResultStatus.transcriptionState(meta,sourceStatement)==='checked';
      const details=ResultStatus.render(el,meta,sourceStatement);
      const status=ResultStatus.summary(meta,sourceStatement,discover(this).scope);
      const menu=[
        {title:meta.result_usage==='adaptation'?'Continue adaptation':'Adapt this result',icon:'file-plus',action:()=>this.resultWorkflow.adapt(current)},
        {title:'Add question',icon:'message-square',action:()=>this.annotationWorkflow.writeQuestion(current)},
        this.related.action(current),
        {title:'Proof dependencies',icon:'network',action:()=>this.proofs.open(current)},
      {title:'Link results and questions…',icon:'link',action:()=>this.resultConnections.open(current)},
        ...this.resultCopyAction(current,meta,raw),this.citationMenu(current),
        {title:'Review',icon:'list-checks',items:this.reviewMenuItems(current)},
      ];
      if(discover(this).annotationPath(meta.source_annotation)&&this.app.vault.getAbstractFileByPath(meta.source_annotation))
        menu.push({title:'Source annotation',icon:'message-square',action:()=>this.open(meta.source_annotation)});
      const {id:resultId,selection}=meta;
      const decisions=[
        {icon:'undo-2',title:meta.selection==='accepted'?'Return to suggestions':'Accept for reference',action:()=>this.changeResultSelection(current,resultId,selection,raw)},
        {icon:'square',title:transcriptionChecked?'Mark transcription unchecked':'I checked the transcription',action:()=>this.setTranscriptionChecked(current,!transcriptionChecked)}
      ];
      if(meta.selection==='accepted')menu.push(decisions[0]);
      if(transcriptionChecked)menu.push(decisions[1]);
      if(meta.result_layout!==2)menu.push({title:'Update result layout',icon:'layout-template',action:()=>this.resultWorkflow.upgrade(current)});
      const source=meta.source_link||(meta.source_pdf?meta.source_pdf+(meta.source_page?'#page='+meta.source_page:''):null);
      this.pageToolbar(el,{context:status,pinned:meta.review_pinned,primary:{title:'Write my work',action:()=>this.resultWorkflow.write(current,meta.result_layout===2?(meta.result_usage==='adaptation'?'Proposed statement':'My work'):'Notes')},
        secondary:[
          ...(source?[{title:'Open original passage',action:()=>this.openPdf(source,current.path)}]:[]),
          ...(meta.selection==='accepted'?[{title:'Linked note',action:()=>this.notebook.quick({file:current})}]:[])
        ],
        navigation:decisions.filter((_,i)=>i===0?meta.selection!=='accepted':!transcriptionChecked),menu,label:'More result actions'});
      el.appendChild(details);this.proofs.renderAssumptions(el,current,meta);
      await this.resultConnections.render(el,current);return;
    }
    if(['project-overview','project-results','project-papers','project-comments'].includes(mode)){
      actions.remove();const project=this.projects.context(current);
      if(mode==='project-overview')this.renderProjectOverview(el,project);
      if(mode==='project-results')await this.renderProjectResults(el,project,component);
      if(mode==='project-papers')this.renderProjectPapers(el,project,refs);
      if(mode==='project-comments')this.renderAnnotationGroups(el,this.annotationWorkflow.annotations().filter(f=>this.projects.annotationContains(f,project)),true);
      return;
    }
    if(mode==='inbox'){
      actions.remove();
      const project=this.projects.active(),name=this.projects.all().find(t=>t.id===project)?.title||'All projects';
      this.pageToolbar(el,{context:name,primary:{title:'Suggestions',action:()=>this.resultsLibrary.open(project,'review')},
        secondary:[{title:'Review',action:()=>this.openSection('Review',project)}]});
      return;
    }
    if(mode==='project'){
      actions.remove();const project=this.projects.context(current);this.renderProjectOverview(el,project);
      el.createEl('h2',{text:'Saved results'});await this.renderProjectResults(el,project,component);
      el.createEl('h2',{text:'Papers'});this.renderProjectPapers(el,project,refs);
      el.createEl('h2',{text:'Comments'});this.renderAnnotationGroups(el,this.annotationWorkflow.annotations().filter(f=>this.projects.annotationContains(f,project)),true);
    }
  }
  async importAnnotations(file,options={}){
    await loadPdfJs();
    await this.pdfAnnotations.deletions.reconcile(file);
    const state=this.pdfAnnotations.data.pdfStates[file.path],data=await this.app.vault.readBinary(file);
    if(!state?.version||require('crypto').createHash('sha256').update(new Uint8Array(data)).digest('hex')!==state.currentHash)
      throw Error('The PDF changed. Reopen it before importing annotations.');
    const imports=this.annotationWorkflow.importIndex(file,state);
    const pdf=await require('./pdf-document')(window.pdfjsLib,new Uint8Array(data));
    let count=0,skipped=0;
    try{
      const numbers=options.pages?[...new Set(options.pages)].filter(n=>Number.isInteger(n)&&n>=1&&n<=pdf.numPages):Array.from({length:pdf.numPages},(_,i)=>i+1);
      for(const n of numbers){
        const page=await pdf.getPage(n),annotations=(await page.getAnnotations()).filter(a=>['Highlight','Text','FreeText','Underline','StrikeOut','Squiggly'].includes(a.subtype));
        if(!annotations.length){page.cleanup();continue;}const text=await page.getTextContent();
        for(const a of annotations){
          const marker=imports.match(n,a);
          if(imports.seen.has(marker)){skipped++;continue;}
          const bounds=a.rect,overlap=item=>{const x=item.transform?.[4],y=item.transform?.[5],height=item.height||10;return typeof x==='number'&&x<bounds[2]&&x+(item.width||0)>bounds[0]&&y<bounds[3]&&y+height>bounds[1];};
          const snippet=text.items.filter(overlap).map(i=>i.str).join(' ').trim();
          await this.annotationWorkflow.importAnnotation(file,state,marker,a,page,snippet);
          imports.seen.add(marker);count++;
        }
        page.cleanup();
      }
    }finally{await pdf.destroy();}
    if(!options.quiet)new Notice(`Imported ${count} annotations; skipped ${skipped} already present.`,6000);return {imported:count,skipped};
  }
};
