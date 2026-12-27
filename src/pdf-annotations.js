const libraryWrites=require('./library-writes');
const discover=require('./library-discovery');
const HighlightGeometry=require('./highlight-geometry');
const {Notice,parseYaml}=require('obsidian');
const DeletionSync=require('./deletion-sync');
const QuestionLayout=require('./question-status');
const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(x=>x.toString(16).padStart(2,'0')).join('');

// All annotation writes share PDF++'s queue. A comment edit is a revision of
// the same paper, not a newly downloaded mathematical version.
module.exports=class PdfAnnotations {
  constructor(plugin){this.plugin=plugin;this.app=plugin.app;this.queues=new Map();this.timers=new Map();this.saving=Promise.resolve();this.activeVersions=new Map();}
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
    require('./pdf-checkpoint').install(this,discover(this.plugin).scope.root,Notice);
    this.deletions=new DeletionSync(this);await this.deletions.loadJournal();
    if(this.plugin.disposed)return;
    this.deletions.onload();
    this.plugin.registerEvent(this.app.vault.on('modify',file=>{
      if(file.extension!=='md'||!discover(this.plugin).scope.under(file.path,'annotations')||this.plugin.naming?.applying)return;
      const first=!this.data.pendingCommentSync[file.path];
      if(first){
        const prior=this.commentInputs(this.data.annotationNoteBodies?.[file.path]);
        if(prior)(this.data.pendingCommentInputs||={})[file.path]=prior;
        else if(this.data.pendingCommentInputs)delete this.data.pendingCommentInputs[file.path];
      }
      this.data.pendingCommentSync[file.path]=++this.noteRevision;
      if(first){this.emitSyncState();this.plugin.run(()=>this.deletions.save());}
      this.scheduleNote(file.path);
    }));
    const resume=()=>{for(const path of Object.keys(this.data.pendingCommentSync))this.scheduleNote(path);};
    this.plugin.registerEvent(this.app.vault.on('rename',(file,oldPath)=>{
      const {scope}=discover(this.plugin);
      if(!scope.contains(oldPath)||!scope.contains(file.path))return;
      let changed=false;
      for(const path of Object.keys(this.data.pendingCommentSync))if(path===oldPath||path.startsWith(oldPath+'/')){
        const next=file.path+path.slice(oldPath.length);if(!discover(this.plugin).annotationPath(next))continue;this.data.pendingCommentSync[next]=++this.noteRevision;delete this.data.pendingCommentSync[path];
        if(this.data.pendingCommentInputs)delete this.data.pendingCommentInputs[path];
        clearTimeout(this.timers.get(path));this.timers.delete(path);this.scheduleNote(next);changed=true;
      }
      if(changed)this.plugin.run(()=>this.deletions.save());
    }));
    for(const event of ['layout-change','active-leaf-change','file-open'])this.plugin.registerEvent(this.app.workspace.on(event,resume));
    for(const event of ['create','rename','modify'])this.plugin.registerEvent(this.app.vault.on(event,file=>{if(discover(this.plugin).manages(file))resume();}));
    this.plugin.addCommand({id:'sync-pdf-comments',name:'Sync comments to PDFs',callback:()=>this.plugin.run(()=>this.syncNow())});
    this.plugin.register(()=>{this.stopped=true;for(const t of this.timers.values())clearTimeout(t);});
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
  syncState(path){return {pending:!!this.data.pendingCommentSync[path],problem:this.syncProblems?.get(path)||null};}
  async syncNow(path){
    await this.deletions.ready;
    const files=new Set(this.app.workspace.getLeavesOfType('markdown').map(l=>l.view.file).filter(f=>discover(this.plugin).scope.under(f?.path,'annotations')&&(!path||f.path===path)));
    for(const file of files){await this.deletions.flushNote(file);const raw=await this.app.vault.read(file),m=parseYaml(raw.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1]||'')||{};if(['research-annotation','imported-annotation'].includes(m.type)&&!this.data.pendingCommentSync[file.path]){this.data.pendingCommentSync[file.path]=++this.noteRevision;this.emitSyncState();await this.deletions.save();}}
    const result=await this.syncPending(true,path);new Notice(result.blocked?'PDF update pending. '+result.problems[0]:result.remaining?'PDF update still pending.':'PDF comments synced.');return result;
  }
  async flushPending(force=false,onlyPath){
    await this.deletions.ready;
    const result={completed:0,deferred:0,blocked:0,problems:[]};this.syncProblems ||= new Map();
    for(const path of onlyPath?[onlyPath]:Object.keys(this.data.pendingCommentSync)){
      if(this.stopped)break;
      if(!discover(this.plugin).annotationPath(path))continue;
      const revision=this.data.pendingCommentSync[path];if(!revision)continue;
      const file=this.app.vault.getAbstractFileByPath(path);
      if(file&&this.editingNote(file)&&!force){result.deferred++;continue;}
      if(file){
        try{
          if(force)await this.deletions.flushNote(file);
          const prior=this.data.pendingCommentInputs?.[path];
          let reviewOnly=false;
          if(prior&&!force){
            const now=this.commentInputs(await this.app.vault.read(file));
            reviewOnly=!!now&&now.pdf===prior.pdf&&now.review!==prior.review;
          }
          if(!reviewOnly){
            // Once a PDF write starts, a second edit must be compared with the
            // live PDF even when it returns to the older note text.
            if(prior)delete this.data.pendingCommentInputs[path];
            if(await this.syncNote(file,{deferWhileEditing:!force})===false){result.deferred++;continue;}
          }
          if(this.syncProblems.delete(path))this.emitSyncState();
        }catch(error){const message=error.message||String(error);result.blocked++;result.problems.push(message);if(this.syncProblems.get(path)!==message){this.syncProblems.set(path,message);this.emitSyncState();}continue;}
      }
      // A save can overlap another edit; keep that newer edit queued.
      if(this.data.pendingCommentSync[path]===revision){delete this.data.pendingCommentSync[path];if(this.data.pendingCommentInputs)delete this.data.pendingCommentInputs[path];this.syncProblems.delete(path);await this.deletions.save();result.completed++;this.emitSyncState();}
    }
    result.remaining=onlyPath?Number(!!this.data.pendingCommentSync[onlyPath]):Object.keys(this.data.pendingCommentSync).length;return result;
  }
  install(){
    if(this.stopped)throw Error('Research Library closed. Reopen the vault to retry.');
    if(this.io)return this.io;
    const plus=this.app.plugins.plugins['pdf-plus'];
    if(!plus)throw new Error('Enable PDF++ to save standard PDF annotations.');
    this.plus=plus;
    const native=plus.lib.highlight.writeFile.getPdfIo(),originalProcess=native.process;
    const lib=discover(this.plugin),owner=this;
    // Internal calls must never fall through to the unguarded native writer.
    const processLibrary=(file,callback,{nativeDeletion,preserveHighlights=false,beforeCommit}={})=>{
      const path=file.path;
      const checkWriter=()=>{
        lib.requirePDF(file,path);
        if(this.stopped||this.app.plugins.plugins['pdf-plus']!==plus||native.process!==bridge||discover(this.plugin)!==lib)
          throw Error('The PDF editor changed. Reopen the vault before saving.');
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
          const {result,bytes}=await this.io.read(file,async doc=>{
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
            if(await hash(await this.app.vault.readBinary(file))!==before.currentHash)
              throw Error('The PDF changed during recovery preparation. The newer file was kept.');
            checkWriter();
          }
          const pendingCheck=beforeCommit?.();
          if(pendingCheck){
            await pendingCheck;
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
    native.process=bridge;
    this.plugin.register(()=>{if(native.process===bridge)native.process=originalProcess;});
    this.io=new Proxy(native,{get(target,key){
      if(key==='process')return processLibrary;
      if(key==='read')return (file,...args)=>{lib.requirePDF(file);return target.read(file,...args);};
      const value=target[key];
      return typeof value==='function'?value.bind(target):value;
    }});
    // PDF++ routes its confirmed popup deletion through this specific method.
    // General PDF writes and sync reconciliation never receive this intent.
    if(typeof this.io.deleteAnnotation==='function'&&typeof this.io.findAnnotationRef==='function'){
      const original=native.deleteAnnotation;
      function confirmedDelete(file,page,id){
        if(owner.stopped||!lib.annotationPDF(file?.path))return original.apply(this,arguments);
        const path=file.path;
        return confirm(file,page,id,path);
      }
      const confirm=async(file,page,id,path)=>{
        lib.requirePDF(file,path);
        const warned=plus.settings.warnEveryAnnotationDelete===true;
        // Start reading the loaded documents before any await or queue wait.
        // A newer PDF can reuse the same object ID for a different highlight.
        const revision=await this.loadedPdfRevision(file);
        if(!warned&&!await this.deletions.confirmPdfDeletion(file,page))return false;
        lib.requirePDF(file,path);
        return processLibrary(file,doc=>{
          const target=doc.getPage(page-1),ref=this.io.findAnnotationRef(target,id);
          if(!ref)throw new Error('This highlight is no longer in the PDF. Reopen the PDF before deleting a highlight.');
          target.node.removeAnnot(ref);
        },{nativeDeletion:{page,id:String(id),revision,confirmed:true}});
      };
      native.deleteAnnotation=confirmedDelete;
      this.plugin.register(()=>{if(native.deleteAnnotation===confirmedDelete)native.deleteAnnotation=original;});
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
    const raw=await this.app.vault.read(note),m=parseYaml(raw.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1]||'')||{};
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
  commentInputs(raw){
    if(!raw)return null;
    try{
      const m=parseYaml(raw.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1]||'');
      if(!['research-annotation','imported-annotation'].includes(m?.type))return null;
      const digest=values=>require('crypto').createHash('sha256').update(JSON.stringify(values)).digest('hex');
      return {
        pdf:digest([m.type,m.source_pdf,m.source_sha256,m.source_page,m.annotation_id,m.annotation_rect,
          m.pdf_annotation_nm,m.annotation_external_id,m.annotation_title,this.contents(raw,m)]),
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
    raw='\n'+raw.replace(/\r\n?/g,'\n');
    const sections=['My thoughts','Questions to check','Possible changes / proof ideas'],parts=[];
    for(const heading of sections){
      const start=raw.indexOf(`\n## ${heading}\n`);if(start<0)continue;
      const rest=raw.slice(start+heading.length+5),end=rest.search(/^## /m),text=QuestionLayout.withoutWidgets(end<0?rest:rest.slice(0,end)).trim();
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
  async syncNote(file,{deferWhileEditing=false}={}){
    const path=file.path;
    if(!discover(this.plugin).annotationPath(path))return;
    if(this.plugin.naming?.applying||this.deletions.suppressed?.has(file.path))return false;
    await this.deletions.ready;
    if(!discover(this.plugin).current(file,path))return;
    const raw=await this.app.vault.read(file),m=parseYaml(raw.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1]||'')||{};
    if(!['research-annotation','imported-annotation'].includes(m.type))return;
    if(!m.annotation_id)throw new Error('The note has no linked PDF highlight yet.');
    if(!discover(this.plugin).annotationPath(file.path)||!discover(this.plugin).validSources(m)||!discover(this.plugin).annotationPDF(m.source_pdf))throw Error('The source PDF is outside the library.');
    const pdf=this.app.vault.getAbstractFileByPath(m.source_pdf);if(!pdf)throw new Error('The source PDF is unavailable locally.');
    if(!m.source_sha256||await this.versionFor(pdf)!==m.source_sha256)throw new Error('PDF version changed: comment sync paused to protect the version you read.');
    const contents=this.contents(raw,m),io=this.install(),prior=this.data.pdfStates?.[pdf.path];
    // Validate even when the popup already matches, and repeat on the queued document.
    const current=await io.read(pdf,doc=>{
      const mark=this.commentTarget(doc,m,prior);
      return {subtype:mark.subtype,text:io.getContentsFromAnnotation(mark.dict)};
    });
    if(current.text===null)throw Error('The linked PDF comment is unavailable.');
    if(current.text===contents||(!contents&&m.type==='research-annotation'&&current.text===m.annotation_title))return;
    if(deferWhileEditing&&this.editingNote(file))return false;
    await io.process(pdf,(doc,before)=>{
      if(before?.annotations&&m.pdf_annotation_nm)this.deletions.findRecoveryMark(before,m.pdf_annotation_nm,Number(m.source_page));
      if(this.activeVersions.get(pdf.path)!==m.source_sha256)throw new Error('PDF version changed: comment sync paused to protect the version you read.');
      if(!discover(this.plugin).current(file,path))throw Error('The note changed while waiting to sync.');
      const mark=this.commentTarget(doc,m,prior);
      if(mark.subtype!==current.subtype||io.getContentsFromAnnotation(mark.dict)!==current.text)throw Error('The PDF mark changed while waiting to sync.');
      io.setContentsToAnnotation(mark.dict,contents);
    },{preserveHighlights:true});
  }
  async backfill(file){
    await this.deletions.ready;
    if(!discover(this.plugin).annotationPath(file?.path))return false;
    await this.deletions.flushNote(file);
    const raw=await this.app.vault.read(file);
    const m=parseYaml(raw.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1]||'')||{};
    if(m.type!=='research-annotation'||m.annotation_id)return false;
    if(!m.source_sha256)throw Error('Verify the source version before adding the highlight.');
    if(!discover(this.plugin).annotationPath(file.path)||!discover(this.plugin).validSources(m)||!discover(this.plugin).annotationPDF(m.source_pdf))throw Error('The source PDF is outside the library.');
    const pdf=this.app.vault.getAbstractFileByPath(m.source_pdf);if(!pdf)return false;
    const marker=await this.ensure({file:pdf,expectedVersion:m.source_sha256,page:m.source_page,rect:m.annotation_rect,rects:m.source_quad_rects,comment:this.contents(raw,m)},m.capture_key,m.annotation_title);
    await this.plugin.update(file,{annotation_id:marker.id,pdf_annotation_nm:marker.nm,capture_source_link:m.source_link,source_link:`${pdf.path}#page=${m.source_page}&annotation=${marker.id}`});await this.deletions.remember(file,{...m,annotation_id:marker.id,pdf_annotation_nm:marker.nm});return true;
  }
};
