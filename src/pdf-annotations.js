const yamlHeader=require('./front-matter');
const onDocument=require('./workspace-events');
const libraryWrites=require('./library-writes');
const discover=require('./library-discovery');
const {pdfCompatible}=require('./setup-policy');
const HighlightGeometry=require('./highlight-geometry');
const {Modal,Notice,Setting,parseYaml}=require('obsidian');
const DeletionSync=require('./deletion-sync');
const QuestionLayout=require('./question-status');
const ResultLayout=require('./result-layout');
// PDF++ 0.40.31 invokes deleteAnnotation synchronously from its dialog.
// A setting or a backlink alone is not proof of a click. Unrecognized
// dialogs, other windows and direct API calls get our own confirmation.
function confirmedInPdfPlus(app,plus,file,page,id,used){
  const view=app.workspace?.activeLeaf?.view;
  if(view?.file!==file)return false;
  const click=view.containerEl?.ownerDocument?.defaultView?.event;
  if(click?.type!=='click'||used.has(click))return false;
  const button=click.target?.closest?.('button.mod-warning');
  const title=button?.closest('.modal')?.querySelector('.modal-title')?.textContent?.trim();
  if(title!=='PDF++: delete annotation')return false;
  used.add(click);
  if(plus.settings.warnEveryAnnotationDelete===true)return true;
  if(plus.settings.warnBacklinkedAnnotationDelete!==true)return false;
  try{return plus.lib.isBacklinked?.(file,{page,annotation:id})===true;}
  catch{return false;}
}
// Stop an in-flight automatic save without treating a resumed edit as a failure.
class DeferredSync extends Error{}
class ReplacedComment extends Error{}
class QueuedNoteConflict extends Error{
  constructor(){super('The note differs from the queued edit. PDF sync paused. Review both copies with More → PDF highlight → Sync PDF comment.');}
}
const popupDigest=text=>require('crypto').createHash('sha256').update(text.replace(/\r\n?/g,'\n')).digest('hex');
const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(x=>x.toString(16).padStart(2,'0')).join('');

// All annotation writes share PDF++'s queue. A comment edit is a revision of
// the same paper, not a newly downloaded mathematical version.
module.exports=class PdfAnnotations {
  constructor(plugin){this.plugin=plugin;this.app=plugin.app;this.queues=new Map();this.timers=new Map();this.pendingFiles=new Map();this.saving=Promise.resolve();this.activeVersions=new Map();}
  async onload(){
    let data=await this.plugin.loadData();
    if(this.plugin.disposed)return;
    const adapter=this.app.vault.adapter,path=require('./desktop').pluginDir(this.plugin)+'/data.json';
    if(!data||!Object.keys(data).length){
      // A short read during Drive replacement must never become an empty save.
      if(await adapter.exists(path)){
        data=JSON.parse((await adapter.read(path)).replace(/^\uFEFF/,''));
        if(!data||!Object.keys(data).length)throw Error('Library settings are empty. Wait for sync and reopen the vault.');
      }
    }
    if(this.plugin.disposed)return;
    this.data=data||{};this.data.pdfRevisions ||= {};this.data.pendingCommentSync ||= {};this.noteRevision=Math.max(0,...Object.values(this.data.pendingCommentSync).filter(Number.isFinite));this.stopped=false;
    // A fresh file object at the saved path proves nothing about its contents.
    // Keep the pending copy separate from the note cache refreshed at startup.
    this.restoredInputs=new WeakSet();
    const bindPending=path=>{
      if(this.pendingFiles.has(path)||!discover(this.plugin).annotationPath(path))return;
      const file=this.app.vault.getAbstractFileByPath(path);
      if(file)this.pendingFiles.set(path,file);
    };
    // Bind restored work as soon as the vault index is available. A new file
    // can appear at the same path before the delayed sync runs.
    for(const path of Object.keys(this.data.pendingCommentSync)){
      if(!discover(this.plugin).annotationPath(path))continue;
      bindPending(path);
      // Older saves could drop the baseline before a failed PDF write.
      // An empty record requires review if the two texts still differ.
      const prior=(this.data.pendingCommentInputs||={})[path]??={};
      if(!('queuedBody' in prior))prior.queuedBody=this.data.annotationNoteBodies?.[path]??null;
      this.restoredInputs.add(prior);
    }
    require('./pdf-checkpoint').install(this,discover(this.plugin).scope.root,Notice);
    this.deletions=new DeletionSync(this);await this.deletions.loadJournal();
    if(this.plugin.disposed)return;
    this.deletions.onload();
    const savedDigests=new WeakMap();
    this.plugin.registerEvent(this.app.vault.on('modify',file=>{
      const lib=discover(this.plugin),path=file.path;
      if(file.extension?.toLowerCase()!=='md'||!lib.annotationPath(path)||this.plugin.naming?.applying)return;
      const first=!this.data.pendingCommentSync[path];
      // The path alone can be reused between edits or before a retry. Keep the
      // original Obsidian file object in memory, never in saved plugin data.
      if(first||!this.pendingFiles.has(path))this.pendingFiles.set(path,file);
      if(first){
        const prior=this.commentInputs(this.data.annotationNoteBodies?.[path]);
        if(prior)(this.data.pendingCommentInputs||={})[path]=prior;
        else if(this.data.pendingCommentInputs)delete this.data.pendingCommentInputs[path];
      }
      const revision=this.data.pendingCommentSync[path]=++this.noteRevision;
      // The metadata cache can still hold the previous edit when sync takes
      // a file offline. Fingerprint the saved revision while it is bound.
      savedDigests.delete(file);
      const current=()=>this.data.pendingCommentSync[path]===revision&&this.pendingFiles.get(path)===file&&
        discover(this.plugin)===lib&&lib.current(file,path);
      this.deletions.run(async()=>{
        if(!current())return;
        let body;
        try{body=await this.app.vault.read(file);}catch{return;}
        if(!current())return;
        savedDigests.set(file,popupDigest(body));
        const prior=this.data.pendingCommentInputs?.[path];
        // A change from the sync provider can also fire modify on startup.
        // Never let that change replace an unverified saved revision.
        if(prior&&!this.restoredInputs.has(prior)&&!prior.returnDigest&&prior.queuedBody!==body){
          prior.queuedBody=body;
          await this.deletions.save();
        }
      });
      if(first){this.emitSyncState();this.plugin.run(()=>this.deletions.save());}
      this.scheduleNote(path);
    }));
    const resume=()=>{for(const path of Object.keys(this.data.pendingCommentSync)){bindPending(path);this.scheduleNote(path);}};
    this.plugin.registerEvent(this.app.vault.on('create',file=>{
      if(this.data.pendingCommentSync[file.path])this.scheduleNote(file.path);
    }));
    this.plugin.registerEvent(this.app.vault.on('delete',file=>{
      const {path}=file;
      if(!discover(this.plugin).scope.contains(path))return;
      let changed=false;
      for(const key of Object.keys(this.data.pendingCommentSync)){
        if(key!==path&&(file.extension||!key.startsWith(path+'/')))continue;
        changed=true;
        if(this.deletions.suppressed.has(key)){this.clearPending(key);continue;}
        // A sync provider can report delete/create for the same note. Retire
        // the old file object and in-flight writes, keeping the popup baseline.
        const prior=(this.data.pendingCommentInputs||={})[key]??={};
        prior.returnDigest??=savedDigests.get(this.pendingFiles.get(key))??popupDigest(this.data.annotationNoteBodies[key]||'');
        this.data.pendingCommentSync[key]=++this.noteRevision;
        this.pendingFiles.delete(key);
        clearTimeout(this.timers.get(key));this.timers.delete(key);
      }
      if(changed){this.emitSyncState();this.plugin.run(()=>this.deletions.save());}
    }));
    this.plugin.registerEvent(this.app.vault.on('rename',(file,oldPath)=>{
      const lib=discover(this.plugin);
      if(file.path===oldPath)return;
      const inside=lib.scope.contains(oldPath),incoming=lib.scope.contains(file.path);
      if(!inside&&!incoming)return;
      let changed=false,canceled=false;
      const inputs=this.data.pendingCommentInputs,paths=Object.keys(this.data.pendingCommentSync);
      const remove=path=>{this.clearPending(path);changed=true;};
      // External moves have already happened. Never replay another note's
      // queued write against a newly occupied destination.
      const conflicts=new Set(incoming?paths.filter(p=>p===file.path||p.startsWith(file.path+'/')):[]);
      for(const path of conflicts)remove(path);
      if(inside)for(const path of paths)if(path===oldPath||path.startsWith(oldPath+'/')){
        const next=file.path+path.slice(oldPath.length);
        const prior=inputs?.[path],problem=this.syncProblems?.get(path),bound=this.pendingFiles.get(path);
        remove(path);
        if(conflicts.has(next))continue;
        // Dedicated bulk renames temporarily park notes outside Annotations.
        // Keep their queue entries dormant until the final move or rollback.
        const staged=this.plugin.naming?.applying&&!lib.scope.root&&lib.scope.contains(next)&&
          next.startsWith('_Naming staging/')&&/[.]md$/i.test(next);
        if(!lib.annotationPath(next)&&!staged){canceled=true;continue;}
        this.data.pendingCommentSync[next]=++this.noteRevision;
        if(bound)this.pendingFiles.set(next,bound);
        // Keep the pre-edit comparison so a pin or topic change stays review-only.
        if(prior)inputs[next]=prior;else if(inputs)delete inputs[next];
        if(problem)this.syncProblems.set(next,problem);else this.syncProblems?.delete(next);
        if(!staged)this.scheduleNote(next);
      }
      if(changed){this.emitSyncState();this.plugin.run(()=>this.deletions.save());}
      if(conflicts.size)new Notice('Another comment had a pending update at the new location. Check the Markdown and PDF before syncing manually.',10000);
      if(canceled)new Notice('PDF sync canceled for comments moved outside Annotations. Your Markdown was kept.');
    }));
    for(const event of ['layout-change','active-leaf-change','file-open'])this.plugin.registerEvent(this.app.workspace.on(event,resume));
    for(const event of ['create','rename','modify'])this.plugin.registerEvent(this.app.vault.on(event,file=>{if(discover(this.plugin).manages(file))resume();}));
    this.plugin.addCommand({id:'sync-pdf-comments',name:'Sync comments to PDFs',callback:()=>this.plugin.run(()=>this.syncNow())});
    // The desktop app can reload PDF++ without reopening this vault. Its
    // styles change during reload, sometimes before the new writer is ready.
    const reconnect=()=>{
      if(this.stopped||!this.watchingPdf)return;
      const old=this.io;
      try{if(this.install()!==old)resume();}catch{/* The next PDF action reports the dependency issue. */}
    };
    this.plugin.registerEvent(this.app.workspace.on('css-change',()=>{
      clearTimeout(this.reconnectTimer);this.reconnectTimer=setTimeout(reconnect,100);
    }));
    this.plugin.registerEvent(this.app.workspace.on('file-open',reconnect));
    onDocument(this.plugin,'contextmenu',reconnect,true);
    this.plugin.register(()=>{this.stopped=true;clearTimeout(this.reconnectTimer);this.conflictModal?.close();for(const t of this.timers.values())clearTimeout(t);});
    this.app.workspace.onLayoutReady(()=>{if(this.stopped)return;try{this.install();this.deletions.ready=this.deletions.initialize();}catch(e){this.deletions.ready=Promise.reject(e);}this.deletions.ready.then(resume).catch(e=>this.plugin.run(()=>{throw e;}));});
  }
  editingNote(file){
    // Keep the neighbouring PDF stable for the entire editing session, including
    // pauses and switching focus to read it. Preview mode ends that session.
    return this.app.workspace.getLeavesOfType('markdown').some(leaf=>leaf.view.file===file&&leaf.view.getMode?.()==='source');
  }
  scheduleNote(path){
    if(this.stopped||!discover(this.plugin).annotationPath(path))return;
    clearTimeout(this.timers.get(path));
    this.timers.set(path,setTimeout(()=>{this.timers.delete(path);this.plugin.run(()=>this.syncPending(false,path));},1000));
  }
  syncPending(force=false,onlyPath){
    return this.syncingNotes=(this.syncingNotes||Promise.resolve()).catch(()=>{}).then(()=>this.flushPending(force,onlyPath));
  }
  emitSyncState(){this.app.workspace.trigger?.('research-library-comment-sync-updated');}
  clearPending(path){
    clearTimeout(this.timers.get(path));this.timers.delete(path);
    this.pendingFiles.delete(path);
    delete this.data.pendingCommentSync[path];
    if(this.data.pendingCommentInputs)delete this.data.pendingCommentInputs[path];
    this.syncProblems?.delete(path);
  }
  syncState(path){return {pending:!!this.data.pendingCommentSync[path],problem:this.syncProblems?.get(path)||null};}
  popupDigest(text){return popupDigest(text);}
  restoreCommentQueue(file,record,body){
    const path=record.link.note,before=this.commentInputs(record.body),after=this.commentInputs(body);
    if(!before||!after||this.stopped||!discover(this.plugin).current(file,path))return false;
    if(this.pendingFiles.has(path)&&this.pendingFiles.get(path)!==file)return false;
    let base=record.commentBaseline;
    if(record.reason==='comment-only'&&base===undefined){
      // Older records removed the popup text down to the imported comment.
      const m=parseYaml(record.body.match(yamlHeader)?.[1]||'');
      base=popupDigest(m.annotation_comment||'');
    }
    if(!base&&before.popup!==after.popup)base=before.popup;
    if(!base||base===after.popup){
      // Updating annotation_id and source_link fires a normal modify event.
      // Rebase that metadata change without mirroring the note over the
      // native text that was just recovered from the PDF snapshot.
      if(!this.data.pendingCommentSync?.[path])return false;
      (this.data.pendingCommentInputs||={})[path]={...after,queuedBody:body};
    }else{
      (this.data.pendingCommentInputs||={})[path]={popup:base,queuedBody:body};
      (this.data.pendingCommentSync||={})[path]=++this.noteRevision;
      this.pendingFiles.set(path,file);
    }
    return true;
  }
  async syncNow(path){
    await this.deletions.ready;
    const lib=discover(this.plugin),files=new Map();
    for(const {view} of this.app.workspace.getLeavesOfType('markdown')){
      const file=view.file;
      if(file&&lib.annotationPath(file.path)&&(!path||file.path===path))files.set(file,file.path);
    }
    for(const [file,name] of files){
      const check=()=>{
        if(this.stopped||discover(this.plugin)!==lib||!lib.current(file,name))
          throw Error('The comment moved or changed. Reopen it before syncing.');
      };
      check();
      await this.deletions.flushNote(file);
      check();
      const raw=await this.app.vault.read(file);
      check();
      const m=parseYaml(raw.match(yamlHeader)?.[1]||'')||{};
      if(['research-annotation','imported-annotation'].includes(m.type)&&!this.data.pendingCommentSync[name]){
        this.pendingFiles.set(name,file);
        const baseline=this.commentInputs(raw);
        // A manual retry still needs to check the live popup after reopening.
        if(baseline)(this.data.pendingCommentInputs||={})[name]={popup:baseline.popup,queuedBody:raw};
        this.data.pendingCommentSync[name]=++this.noteRevision;
        this.emitSyncState();await this.deletions.save();
      }
    }
    const result=await this.syncPending(true,path);new Notice(result.blocked?(result.remaining?'PDF update pending. ':'')+result.problems[0]:result.remaining?'PDF update still pending.':'PDF comments synced.');return result;
  }
  async flushPending(force=false,onlyPath){
    await this.deletions.ready;
    const result={completed:0,deferred:0,blocked:0,problems:[]};this.syncProblems ||= new Map();
    for(const path of onlyPath?[onlyPath]:Object.keys(this.data.pendingCommentSync)){
      if(this.stopped)break;
      const lib=discover(this.plugin);
      if(!lib.annotationPath(path))continue;
      const revision=this.data.pendingCommentSync[path];if(!revision)continue;
      const file=this.app.vault.getAbstractFileByPath(path);
      if(file){
        if(!this.pendingFiles.has(path))this.pendingFiles.set(path,file);
        const bound=this.pendingFiles.get(path);
        const checkPending=()=>{
          if(this.stopped||discover(this.plugin)!==lib||!lib.current(bound,path)||
             this.data.pendingCommentSync[path]!==revision||(!force&&this.editingNote(bound)))
            throw new DeferredSync();
        };
        try{
          checkPending();
          if(force){await this.deletions.flushNote(file);checkPending();}
          const prior=this.data.pendingCommentInputs?.[path];
          const restored=this.restoredInputs?.has(prior),reviewConflict=force&&!!onlyPath;
          let raw,unchanged=false,queuedConflict=false;
          if(prior&&(!force||prior.returnDigest||restored)){
            raw=await this.app.vault.read(file);
            checkPending();
            if(restored){
              queuedConflict=typeof prior.queuedBody!=='string'||popupDigest(raw)!==popupDigest(prior.queuedBody);
              if(queuedConflict&&!reviewConflict)throw new QueuedNoteConflict();
              if(!queuedConflict)this.restoredInputs.delete(prior);
            }
            if(prior.returnDigest&&!queuedConflict){
              if(popupDigest(raw)!==prior.returnDigest)throw new ReplacedComment();
              delete prior.returnDigest;
            }
            // Tags and other user fields can change without touching the popup.
            // Several moves can precede one retry. Ignore only the path change
            // for a tracked mark. The original digest still checks all its text.
            const now=!force&&this.commentInputs(raw,undefined,this.data.annotationLinks?.[path],prior.sourcePath);
            unchanged=!!now&&now.pdf===prior.pdf;
          }
          if(!unchanged){
            if(await this.syncNote(file,{raw,deferWhileEditing:!force,revision,reviewConflict,queuedConflict})===false){result.deferred++;continue;}
          }
          if(this.syncProblems.delete(path))this.emitSyncState();
        }catch(error){
          const current=this.app.vault.getAbstractFileByPath(path);
          if(!current){result.deferred++;continue;}
          if(this.data.pendingCommentSync[path]===revision&&(bound!==current||error instanceof ReplacedComment)){
            const message='PDF sync stopped because the comment was replaced. Check both copies before syncing again.';
            this.clearPending(path);this.emitSyncState();
            result.blocked++;result.problems.push(message);
            if(!force)new Notice(message,10000);
            await this.deletions.save();
            continue;
          }
          if(error instanceof DeferredSync){result.deferred++;continue;}
          const message=error.message||String(error);
          result.blocked++;result.problems.push(message);
          if(this.data.pendingCommentSync[path]===revision&&this.syncProblems.get(path)!==message){
            this.syncProblems.set(path,message);this.emitSyncState();
            if(!force&&error instanceof QueuedNoteConflict)new Notice(message,12000);
          }
          continue;
        }
      }else{
        // A lookup miss alone cannot confirm deletion. Keep the revision,
        // baseline and file binding until a retry or an explicit delete event.
        result.deferred++;continue;
      }
      // A save can overlap another edit; keep that newer edit queued.
      if(this.data.pendingCommentSync[path]===revision){this.clearPending(path);await this.deletions.save();result.completed++;this.emitSyncState();}
    }
    result.remaining=onlyPath?Number(!!this.data.pendingCommentSync[onlyPath]):Object.keys(this.data.pendingCommentSync).length;return result;
  }
  install(){
    if(this.stopped)throw Error('Research Library closed. Reopen the vault to retry.');
    const plus=this.app.plugins?.plugins?.['pdf-plus'];
    const writer=()=>plus?.lib?.highlight?.writeFile?.getPdfIo?.();
    let native;
    try{native=writer();}catch{/* Incomplete dependency initialization. */}
    if(this.connection&&this.plus===plus&&this.connection.native===native){
      this.connection.check();return this.io;
    }
    this.connection?.release();
    if(!plus)throw new Error('Enable PDF++ to save standard PDF annotations.');
    if(!native||!pdfCompatible(plus,native))throw Error('PDF++ is incompatible or still loading. Check PDF++ and reopen the PDF.');
    const originalProcess=native.process,original=native.deleteAnnotation;
    const ownProcess=Object.hasOwn(native,'process'),ownDelete=Object.hasOwn(native,'deleteAnnotation');
    const lib=discover(this.plugin),owner=this;
    const check=()=>{
      if(!owner.app.plugins?.plugins?.['pdf-plus'])throw Error('Enable PDF++ to save standard PDF annotations.');
      if(owner.stopped||owner.connection!==connection||owner.app.plugins.plugins['pdf-plus']!==plus||
          writer()!==native||native.process!==bridge||native.deleteAnnotation!==confirmedDelete||discover(owner.plugin)!==lib)
        throw Error('The PDF editor changed. Reopen the vault before saving.');
    };
    // Internal calls must never fall through to the unguarded native writer.
    const processLibrary=(file,callback,{nativeDeletion,preserveHighlights=false,verifySource,beforeCommit}={})=>{
      const path=file.path;
      const checkWriter=()=>{
        lib.requirePDF(file,path);
        check();
      };
      return this.enqueue(file,async()=>{
        checkWriter();
        const before=await this.deletions.inspect(file),version=this.deletions.versionForState(file,before);
        if(nativeDeletion&&before.currentHash!==nativeDeletion.revision){
          throw new Error('The PDF changed before deletion. Reopen the PDF and select the highlight again.');
        }
        const confirmedMarker=nativeDeletion?.confirmed&&before.annotations.find(mark=>mark.page===nativeDeletion.page&&mark.id===nativeDeletion.id);
        if(confirmedMarker?.nm&&before.annotations.filter(a=>a.nm===confirmedMarker.nm).length!==1)
          throw Error('More than one highlight has this identity. Both were kept.');
        let discard,attempted=false;
        this.activeVersions.set(path,version);
        try{
          const {result,bytes}=await io.read(file,async doc=>{
            const result=await callback(doc,before);
            if(!preserveHighlights)this.normalizeNewHighlights(doc,before);
            this.deletions.cleanDeletedPopups(doc,before);
            return {result,bytes:await doc.save()};
          });
          const writtenHash=await hash(bytes);
          checkWriter();
          const previous=await this.app.vault.readBinary(file);
          if(this.app.vault.getAbstractFileByPath(file.path)!==file||await hash(previous)!==before.currentHash){
            throw new Error('The PDF changed while saving. The newer copy was kept. Try the action again.');
          }
          checkWriter();
          if(this.checkpoint){
            discard=await this.checkpoint(path,previous);
            checkWriter();
          }
          // Re-read the source before the final PDF hash. A comment edit should
          // not need an extra full PDF read just to check a Markdown note.
          if(verifySource){await verifySource();checkWriter();}
          if(this.checkpoint||verifySource){
            if(await hash(await this.app.vault.readBinary(file))!==before.currentHash)
              throw Error('The PDF changed during recovery preparation. The newer file was kept.');
            checkWriter();
          }
          const pendingCheck=beforeCommit?.();
          if(pendingCheck){
            await pendingCheck;
            checkWriter();
            if(await hash(await this.app.vault.readBinary(file))!==before.currentHash)
              throw Error('The PDF changed before saving. The newer file was kept.');
            checkWriter();
          }
          attempted=true;
          await this.writePDF(file,previous,bytes,writtenHash,checkWriter);
          checkWriter();
          const after=await this.deletions.inspect(file);
          checkWriter();
          // This PDF++ I/O entrypoint writes annotations. pdf-lib may add harmless
          // q/Q content wrappers on its first save; that is still the same paper.
          (this.data.pdfContentVersions[file.path] ||= {})[before.contentHash]=version;
          const ours=after.currentHash===writtenHash;
          await this.deletions.accept(file,after,ours?version:this.deletions.versionForState(file,after),ours&&confirmedMarker?{before,marker:confirmedMarker}:null);
          if(!ours)throw new Error('The PDF was replaced during the save. Your saved notes were kept. Reopen the PDF and try again.');
          if(discard)await discard().catch(()=>this.warnCheckpoint());
          return result;
        }catch(error){
          if(discard&&!attempted)await discard().catch(()=>this.warnCheckpoint());
          else if(discard)this.warnCheckpoint();
          throw error;
        }finally{this.activeVersions.delete(path);}
      });
    };
    function bridge(file,...args){
      if(owner.stopped||!lib.annotationPDF(file?.path))return originalProcess.apply(this,[file,...args]);
      return processLibrary(file,args[0],{preserveHighlights:args[1]?.preserveHighlights});
    }
    const io=new Proxy(native,{get(target,key){
      if(key==='process')return processLibrary;
      if(key==='read')return (file,...args)=>{lib.requirePDF(file);check();return target.read(file,...args);};
      const value=target[key];
      return typeof value==='function'?value.bind(target):value;
    }});
    // PDF++ routes its confirmed popup deletion through this specific method.
    // General PDF writes and sync reconciliation never receive this intent.
    const usedClicks=new WeakSet();
    function confirmedDelete(file,page,id){
      if(owner.stopped||!lib.annotationPDF(file?.path))return original.apply(this,arguments);
      const path=file.path;
      return confirm(file,page,id,path);
    }
    const confirm=async(file,page,id,path)=>{
      lib.requirePDF(file,path);
      check();
      const warned=confirmedInPdfPlus(this.app,plus,file,page,id,usedClicks);
      // Start reading the loaded documents before any await or queue wait.
      // A newer PDF can reuse the same object ID for a different highlight.
      const revision=await this.loadedPdfRevision(file);
      if(!warned&&!await this.deletions.confirmPdfDeletion(file,page))return false;
      lib.requirePDF(file,path);
      return processLibrary(file,doc=>{
        const target=doc.getPage(page-1),ref=io.findAnnotationRef(target,id);
        if(!ref)throw new Error('This highlight is no longer in the PDF. Reopen the PDF before deleting a highlight.');
        target.node.removeAnnot(ref);
      },{nativeDeletion:{page,id:String(id),revision,confirmed:true}});
    };
    const connection={native,check,release(){
      if(native.deleteAnnotation===confirmedDelete){
        if(ownDelete)native.deleteAnnotation=original;else delete native.deleteAnnotation;
      }
      if(native.process===bridge){
        if(ownProcess)native.process=originalProcess;else delete native.process;
      }
      if(owner.connection===connection){owner.connection=null;owner.plus=null;owner.io=null;}
    }};
    try{
      native.process=bridge;native.deleteAnnotation=confirmedDelete;
      if(native.process!==bridge||native.deleteAnnotation!==confirmedDelete)throw Error('Writer refused hooks');
    }catch(error){
      connection.release();
      throw Error('Cannot install PDF++ editing safeguards. Reopen the vault.',{cause:error});
    }
    this.connection=connection;this.plus=plus;this.io=io;
    if(!this.watchingPdf){
      this.watchingPdf=true;
      this.plugin.register(()=>this.connection?.release());
    }
    return this.io;
  }
  async loadedPdfRevision(file){
    discover(this.plugin).requirePDF(file);
    const documents=this.app.workspace.getLeavesOfType('pdf')
      .filter(leaf=>leaf.view.file===file)
      .map(leaf=>leaf.view.viewer?.child?.pdfViewer?.pdfDocument);
    if(!documents.length||documents.some(document=>typeof document?.getData!=='function')){
      throw new Error('Reopen the PDF before deleting this highlight.');
    }
    let revisions;
    try{revisions=await Promise.all(documents.map(async document=>hash(await document.getData())));}
    catch{throw new Error('Reopen the PDF before deleting this highlight.');}
    if(revisions.some(revision=>revision!==revisions[0])){
      throw new Error('The PDF panes show different copies. Reopen the PDF before deleting this highlight.');
    }
    return revisions[0];
  }
  enqueue(file,task){
    const path=file.path,previous=this.queues.get(path)||Promise.resolve();
    const next=previous.catch(()=>{}).then(()=>{
      if(this.stopped)throw Error('Research Library closed. Reopen the vault to retry.');
      if(file.path!==path)throw Error('The PDF moved. Reopen it before continuing.');
      return task();
    });
    this.queues.set(path,next);
    const cleanup=()=>{if(this.queues.get(path)===next)this.queues.delete(path);};
    next.then(cleanup,cleanup);
    return next;
  }
  normalizeNewHighlights(doc,before){
    const known=new Set(before.annotations.map(a=>a.id));
    for(const page of doc.getPages())for(const ref of page.node.Annots()?.asArray()||[]){
      const id=`${ref.objectNumber}R${ref.generationNumber?ref.generationNumber:''}`;if(known.has(id))continue;
      const c=page.node.context,d=c.lookup(ref);if(String(d?.get?.(c.obj('Subtype')))!=='/Highlight')continue;
      const values=d.get(c.obj('QuadPoints'))?.asArray?.().map(n=>n.asNumber())||[];let rects;
      try{rects=HighlightGeometry.fromQuads(values,{alignLines:true});}catch{continue;}
      d.set(c.obj('QuadPoints'),c.obj(this.plus.lib.highlight.geometry.rectsToQuadPoints(rects)));d.set(c.obj('Rect'),c.obj(HighlightGeometry.bounds(rects)));d.set(c.obj('CA'),c.obj(.3));d.delete(c.obj('AP'));
    }
  }
  async identify(file,bytes){
    discover(this.plugin).requirePDF(file);
    const currentHash=await hash(bytes || await this.app.vault.readBinary(file)),known=this.data.pdfRevisions[file.path];
    if(known?.currentHash===currentHash)return known.versionId;
    if(this.deletions.states[file.path]||this.deletions.journal?.hasPaper(file.path)){const state=await this.deletions.inspect(file);return this.deletions.versionForState(file,state);}
    return currentHash;
  }
  async versionFor(file){await this.deletions.ready;await this.queues.get(file.path);return this.identify(file);}
  find(page,id,nm){
    const io=this.install(),context=page.node.context;
    for(const ref of page.node.Annots()?.asArray() || []){
      const dict=context.lookup(ref);if(!dict?.get)continue;
      const objectId=`${ref.objectNumber}R${ref.generationNumber?ref.generationNumber:''}`;
      if((nm&&(dict.lookup?.(context.obj('NM'))??dict.get(context.obj('NM')))?.decodeText?.()===nm)||(!nm&&objectId===id))return {dict,id:objectId,ref};
    }
    return null;
  }
  setString(dict,name,text){
    const io=this.install(),ctx=dict.context;
    // Use PDF++'s own pdf-lib string class (Unicode-safe, same library instance).
    const key=ctx.obj('T'),author=dict.get(key);
    try{
      io.setAuthorToAnnotation(dict,'Research notes');
      const Hex=dict.get(key).constructor;dict.set(ctx.obj(name),Hex.fromText(String(text)));
    }finally{
      // Stamping a stable name on an existing mark must preserve even an indirect author.
      if(name==='NM'){
        if(author===undefined)dict.delete(key);else dict.set(key,author);
      }
    }
  }
  async ensure(source,key,title){
    await this.deletions.ready;
    const io=this.install(),nm=source.annotationNm || `research-${key}`;
    return io.process(source.file,(doc,before)=>{
      if(source.revision&&before?.currentHash!==source.revision)throw Error('The PDF changed. Reopen it and choose the highlight again.');
      if(source.expectedVersion){
        if(this.activeVersions.get(source.file.path)!==source.expectedVersion)throw Error('The source PDF is a different version.');
        this.deletions.findRecoveryMark(before,nm,source.page);
      }
      const page=doc.getPage(source.page-1),existing=this.find(page,source.annotationId,source.annotationId?source.annotationNm:nm);
      if(existing){
        const dict=existing.dict,context=dict.context;
        let name=(dict.lookup?.(context.obj('NM'))??dict.get(context.obj('NM')))?.decodeText?.()||null;
        if(source.annotationId&&name&&!source.annotationNm)throw Error('This PDF mark now has a different identity.');
        if(!name&&source.annotationId&&source.revision){
          this.setString(dict,'NM',nm);
          name=nm;
        }
        return {id:existing.id,nm:name};
      }
      // A broken link to an existing annotation must not create a second mark.
      if(source.annotationId)throw new Error('The linked PDF annotation is missing. Select the passage again.');
      const rects=HighlightGeometry.union(source.rects?.length?source.rects:(source.rect?[source.rect]:[])),size=page.getSize();
      const rect=rects.length?this.plus.lib.highlight.geometry.mergeRectangles(...rects):[size.width-42,size.height-42,size.width-20,size.height-20];
      const fields={Subtype:rects.length?'Highlight':'Text',Rect:rect,C:[1,.816,0],F:4,CA:rects.length?.3:1};
      if(rects.length)fields.QuadPoints=this.plus.lib.highlight.geometry.rectsToQuadPoints(rects);
      else {fields.Name='Comment';fields.Open=false;}
      const ref=io.addAnnotation(page,fields),dict=page.node.context.lookup(ref);
      io.setContentsToAnnotation(dict,source.highlightOnly?'':source.comment || title);
      this.setString(dict,'NM',nm);this.setString(dict,'Subj',title);
      const id=`${ref.objectNumber}R${ref.generationNumber?ref.generationNumber:''}`;return {id,nm};
    },{preserveHighlights:true});
  }
  async restoreLinkedHighlight(note){
    await this.deletions.ready;
    await this.deletions.flushNote(note);
    if(this.app.vault.getAbstractFileByPath(note.path)!==note)throw Error('The comment is no longer in the library.');
    const raw=await this.app.vault.read(note),m=parseYaml(raw.match(yamlHeader)?.[1]||'')||{};
    const link=this.deletions.linkFor(note,m),pdf=link&&this.app.vault.getAbstractFileByPath(link.pdf);
    const prefix=link&&`${link.pdf}#page=${link.page}&selection=`;
    if(m.type!=='research-annotation'||!link?.nm?.startsWith('research-')||
      typeof m.capture_source_link!=='string'||!m.capture_source_link.startsWith(prefix)||
      pdf?.extension?.toLowerCase()!=='pdf'||!Array.isArray(m.source_quad_rects)||!m.source_quad_rects.length){
      throw Error('This comment has no saved text selection that can restore a PDF highlight.');
    }
    const rects=HighlightGeometry.union(m.source_quad_rects);
    if(!rects.length)throw Error('The saved highlight geometry is empty.');
    const state=await this.deletions.inspect(pdf);
    if(this.deletions.versionForState(pdf,state)!==link.version)throw Error('The comment belongs to a different saved PDF version.');
    const existing=this.deletions.findRecoveryMark(state,link.nm,link.page);
    const marker=existing||await this.ensure({
      file:pdf,page:link.page,rects,expectedVersion:link.version,annotationNm:link.nm,comment:this.contents(raw,m),
    },m.capture_key,m.annotation_title);
    const fields={annotation_id:marker.id,pdf_annotation_nm:link.nm,source_link:`${link.pdf}#page=${link.page}&annotation=${marker.id}`};
    await this.plugin.update(note,fields);
    await this.deletions.remember(note,{...m,...fields});
    this.emitSyncState();
    new Notice('PDF highlight restored.');
    return marker;
  }
  commentInputs(raw,popup,tracked,originalPath){
    if(!raw)return null;
    try{
      const m=parseYaml(raw.match(yamlHeader)?.[1]||'');
      if(!['research-annotation','imported-annotation'].includes(m?.type))return null;
      const digest=values=>require('crypto').createHash('sha256').update(JSON.stringify(values)).digest('hex');
      const contents=popup??this.contents(raw,m);
      const moved=originalPath&&tracked&&tracked.pdf===m.source_pdf&&tracked.version===m.source_sha256&&
        tracked.id===m.annotation_id&&tracked.page===m.source_page;
      return {
        sourcePath:m.source_pdf,
        pdf:digest([m.type,moved?originalPath:m.source_pdf,m.source_sha256,m.source_page,m.annotation_id,m.annotation_rect,
          m.pdf_annotation_nm,m.annotation_external_id,m.annotation_title,contents]),
        popup:popupDigest(contents),
        review:digest([m.annotation_kind,m.math_topics,m.math_title_ignored,m.review_pinned,m.proof_dependencies,m.question_status,m.resolved_question_hash])
      };
    }catch{return null;}
  }
  async writePDF(file,previous,bytes,expected,check){
    const vault=this.app.vault,writes=libraryWrites(this.plugin);
    let failure;
    try{await writes.modifyBinary(file,bytes);}catch(e){failure=e;}
    check();
    const saved=await vault.readBinary(file);
    if(await hash(saved)===expected)return;
    const {Buffer}=require('buffer');
    const actual=Buffer.from(saved);
    if(actual.equals(new Uint8Array(previous)))throw failure||Error('PDF save failed. The original is unchanged.');
    // Only repair a short write of our own output, never a competing edit.
    const intended=Buffer.from(bytes.buffer??bytes,bytes.byteOffset,bytes.byteLength);
    if(actual.length<intended.length&&actual.equals(intended.subarray(0,actual.length))){
      check();
      if(actual.equals(new Uint8Array(await vault.readBinary(file)))){
        check();
        await writes.modifyBinary(file,previous);
        if(Buffer.from(await vault.readBinary(file)).equals(new Uint8Array(previous)))
          throw Error('Incomplete PDF save. The original was restored. Retry the edit.');
      }
    }
    throw Error('The PDF changed during the save and may be damaged. Compare it with the original in “Show PDF recovery copies” before retrying.');
  }
  contents(raw,m){
    raw=raw.replace(/\r\n?/g,'\n');
    const lines=raw.split('\n'),headings=ResultLayout.sections(raw).filter(h=>h.level===2);
    const sections=['My thoughts','Questions to check','Possible changes / proof ideas'],parts=[];
    for(const heading of sections){
      const index=headings.findIndex(h=>h.title===heading);if(index<0)continue;
      const body=lines.slice(headings[index].start+1,headings[index+1]?.start).join('\n');
      const text=QuestionLayout.withoutWidgets(body).trim();
      if(text)parts.push(`${heading}\n${text}`);
    }
    const original=m.annotation_comment;
    return [original,parts.length?parts.join('\n\n'):null].filter(Boolean).join('\n\n');
  }
  commentTarget(doc,m,priorState){
    if(!Number.isInteger(m.source_page)||m.source_page<1)throw Error('The saved PDF page is invalid.');
    const name=m.pdf_annotation_nm||m.annotation_external_id,id=String(m.annotation_id);
    if(name&&(typeof name!=='string'||!name.trim()))throw Error('The saved PDF annotation name is invalid.');
    const matches=[];
    // Names survive renumbering. They must identify one mark in the whole
    // document, even if one of two conflicting names is on the expected page.
    for(let i=0;i<doc.getPageCount();i++){
      const page=doc.getPage(i),ctx=page.node.context;
      for(const ref of page.node.Annots()?.asArray()||[]){
        const objectId=`${ref.objectNumber}R${ref.generationNumber||''}`;
        if(!name&&objectId!==id)continue;
        const dict=ctx.lookup(ref);if(!dict?.get)continue;
        const rawName=(dict.lookup?.(ctx.obj('NM'))??dict.get(ctx.obj('NM'))),nm=rawName?.decodeText?.();
        if(!name&&rawName&&nm==null)throw Error('The PDF annotation name is unreadable.');
        if(name&&nm!==name)continue;
        matches.push({page,number:i+1,ref,dict,nm,subtype:String((dict.lookup?.(ctx.obj('Subtype'))??dict.get(ctx.obj('Subtype'))))});
      }
    }
    if(matches.length>1)throw Error('More than one PDF mark has this identity. Comment sync paused.');
    const mark=matches[0];
    if(!mark||mark.number!==m.source_page||!['/Highlight','/Text','/Underline','/FreeText','/StrikeOut','/Squiggly'].includes(mark.subtype)){
      throw Error('The linked PDF mark is unavailable on the original page.');
    }
    if(!name){
      // A legacy object number alone can refer to an entirely new annotation.
      const {page,dict,ref}=mark,rect=dict.get(page.node.context.obj('Rect'))?.asArray?.().map(n=>n.asNumber());
      const valid=r=>Array.isArray(r)&&r.length===4&&r.every(Number.isFinite);
      if(mark.nm||!valid(rect)||!valid(m.annotation_rect)||!rect.every((n,i)=>Math.abs(n-m.annotation_rect[i])<.1)){
        throw Error('Cannot verify the original PDF mark. Its object number may have been reused.');
      }
      const prior=priorState?.version===m.source_sha256&&priorState.annotations.find(a=>a.page===m.source_page&&a.id===id);
      if(prior?.snapshot&&!this.deletions.matchesSnapshot(page,ref,prior.snapshot)){
        throw Error('The original PDF mark has changed. Comment sync paused.');
      }
    }
    return mark;
  }
  confirmCommentReplacement(file,popup,proposed,queued){
    return new Promise(resolve=>{
      const modal=this.conflictModal=new Modal(this.app);
      modal.onOpen=()=>{
        modal.modalEl.addClass('research-dialog');
        const reviewing=queued!==undefined,identical=popup===proposed;
        modal.titleEl.setText(reviewing?'Review the queued comment':'Replace the PDF comment?');
        const el=modal.contentEl;
        el.createEl('p',{text:file.basename});
        el.createEl('p',{text:reviewing?
          'The saved edit could not be verified after reopening. Copy any writing you want to keep. Confirming clears the queued copy. Cancel to keep it and edit the note.':
          'The PDF comment changed separately. Copy any text you want to keep before replacing it. Your Markdown note stays unchanged.'});
        const versions=[['Current PDF comment',popup],['From your note',proposed]];
        if(typeof queued==='string')versions.push(['Previously queued Markdown',queued]);
        for(const [label,value] of versions){
          const group=el.createEl('label',{text:label,cls:'rl-comment-comparison'});
          const box=group.createEl('textarea',{attr:{rows:'4',readonly:'',placeholder:'Empty comment'}});
          box.value=value;
        }
        new Setting(el).addButton(b=>{
          b.setButtonText('Cancel').onClick(()=>modal.close());
          b.buttonEl.focus();
        }).addButton(b=>b.setButtonText(identical?'Keep current comment':'Replace PDF comment').setWarning().onClick(()=>{resolve(true);modal.close();}));
      };
      modal.onClose=()=>{this.conflictModal=null;modal.contentEl.empty();resolve(false);};
      modal.open();
    });
  }
  async syncNote(file,{raw,deferWhileEditing=false,revision,reviewConflict=false,queuedConflict=false}={}){
    const path=file.path,lib=discover(this.plugin);
    if(!lib.annotationPath(path))return;
    if(this.plugin.naming?.applying||this.deletions.suppressed?.has(file.path))return false;
    await this.deletions.ready;
    const checkSource=()=>{
      if(this.stopped||discover(this.plugin)!==lib||!lib.current(file,path)||!lib.annotationPath(path)||
         this.plugin.naming?.applying||this.deletions.suppressed?.has(path)||
         (revision!=null&&this.data.pendingCommentSync[path]!==revision))
        throw Error('The note changed while waiting to sync.');
      if(deferWhileEditing&&this.editingNote(file))throw new DeferredSync();
    };
    checkSource();
    raw??=await this.app.vault.read(file);
    const m=parseYaml(raw.match(yamlHeader)?.[1]||'')||{};
    checkSource();
    if(!['research-annotation','imported-annotation'].includes(m.type)){
      if(queuedConflict)throw new QueuedNoteConflict();
      return;
    }
    if(!m.annotation_id)throw new Error('The note has no linked PDF highlight yet.');
    if(!lib.validSources(m)||!lib.annotationPDF(m.source_pdf))throw Error('The source PDF is outside the library.');
    const pdf=this.app.vault.getAbstractFileByPath(m.source_pdf);if(!pdf)throw new Error('The source PDF is unavailable locally.');
    if(!m.source_sha256||await this.versionFor(pdf)!==m.source_sha256)throw new Error('PDF version changed: comment sync paused to protect the version you read.');
    const contents=this.contents(raw,m),io=this.install(),prior=this.data.pdfStates?.[pdf.path];
    // Validate even when the popup already matches, and repeat on the queued document.
    const current=await io.read(pdf,doc=>{
      const mark=this.commentTarget(doc,m,prior);
      return {subtype:mark.subtype,text:io.getContentsFromAnnotation(mark.dict)};
    });
    if(typeof current.text!=='string')throw Error('The linked PDF comment is unavailable.');
    const alreadySynced=current.text===contents||(!contents&&m.type==='research-annotation'&&current.text===m.annotation_title);
    if(alreadySynced&&!queuedConflict)return;
    if(deferWhileEditing&&this.editingNote(file))return false;
    // The popup may have changed while the note was still open, before
    // this first PDF read. Bulk sync must never approve a replacement.
    const baseline=revision!=null&&this.data.pendingCommentInputs?.[path];
    // 0.5.1 stored one digest for the target fields and the previous text.
    // Compare that digest with the live text substituted into the same fields.
    const matches=text=>baseline.popup?popupDigest(text)===baseline.popup:
      !!baseline.pdf&&this.commentInputs(raw,text)?.pdf===baseline.pdf;
    if(queuedConflict){
      if(!reviewConflict||!await this.confirmCommentReplacement(file,current.text,contents,baseline.queuedBody))throw new QueuedNoteConflict();
      checkSource();
    }else if(baseline&&!matches(current.text)&&
        !(m.type==='research-annotation'&&current.text===m.annotation_title&&matches(''))){
      checkSource();
      if(!reviewConflict||!await this.confirmCommentReplacement(file,current.text,contents)){
        if(!baseline.popup&&!baseline.pdf)
          throw Error('The earlier PDF comment could not be verified. Both versions were kept. Review this note with More → PDF highlight → Sync PDF comment.');
        throw Error('The PDF comment changed separately. Both versions were kept. Review this note with More → PDF highlight → Sync PDF comment.');
      }
      checkSource();
    }
    const verifySource=async()=>{
      checkSource();
      if(await this.app.vault.read(file)!==raw)throw Error('The note changed while waiting to sync.');
      checkSource();
    };
    if(alreadySynced){await verifySource();return;}
    // Recheck identity and revision synchronously after the last PDF read.
    await io.process(pdf,(doc,before)=>{
      if(before?.annotations&&m.pdf_annotation_nm)this.deletions.findRecoveryMark(before,m.pdf_annotation_nm,Number(m.source_page));
      if(this.activeVersions.get(pdf.path)!==m.source_sha256)throw new Error('PDF version changed: comment sync paused to protect the version you read.');
      checkSource();
      if(!lib.current(pdf,m.source_pdf))throw Error('The source PDF moved while waiting to sync.');
      const mark=this.commentTarget(doc,m,prior);
      if(mark.subtype!==current.subtype||io.getContentsFromAnnotation(mark.dict)!==current.text)throw Error('The PDF mark changed while waiting to sync.');
      io.setContentsToAnnotation(mark.dict,contents);
    },{preserveHighlights:true,verifySource,beforeCommit:checkSource});
    // A second edit can arrive during the disk write, even reverting the
    // note to its original text. Compare its retry with what actually saved.
    if(baseline&&this.data.pendingCommentInputs?.[file.path]===baseline&&this.data.pendingCommentSync[file.path]!==revision){
      Object.assign(baseline,this.commentInputs(raw));
      await this.deletions.save();
    }
  }
  async backfill(file){
    await this.deletions.ready;
    if(!discover(this.plugin).annotationPath(file?.path))return false;
    await this.deletions.flushNote(file);
    const raw=await this.app.vault.read(file);
    const m=parseYaml(raw.match(yamlHeader)?.[1]||'')||{};
    if(m.type!=='research-annotation'||m.annotation_id)return false;
    if(!m.source_sha256)throw Error('Verify the source version before adding the highlight.');
    if(!discover(this.plugin).annotationPath(file.path)||!discover(this.plugin).validSources(m)||!discover(this.plugin).annotationPDF(m.source_pdf))throw Error('The source PDF is outside the library.');
    const pdf=this.app.vault.getAbstractFileByPath(m.source_pdf);if(!pdf)return false;
    const marker=await this.ensure({file:pdf,expectedVersion:m.source_sha256,page:m.source_page,rect:m.annotation_rect,rects:m.source_quad_rects,comment:this.contents(raw,m)},m.capture_key,m.annotation_title);
    await this.plugin.update(file,{annotation_id:marker.id,pdf_annotation_nm:marker.nm,capture_source_link:m.source_link,source_link:`${pdf.path}#page=${m.source_page}&annotation=${marker.id}`});await this.deletions.remember(file,{...m,annotation_id:marker.id,pdf_annotation_nm:marker.nm});return true;
  }
};
