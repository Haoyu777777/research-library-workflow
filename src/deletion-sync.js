const yamlHeader=require('./front-matter');
const onDocument=require('./workspace-events');
const libraryWrites=require('./library-writes');
const discover=require('./library-discovery');
const {Notice,Modal,Setting,parseYaml}=require('obsidian');
const contentStream=require('./pdf-content-stream');
const Recovery=require('./recovery-journal');
const Snapshot=require('./annotation-snapshot');
const SourceLinks=require('./source-links');
const ResultLayout=require('./result-layout');
const sha=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(x=>x.toString(16).padStart(2,'0')).join('');
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

class DeleteConfirmation extends Modal {
  constructor(app,annotationTitle,resolve,action,keepsHighlight,hasMark){super(app);Object.assign(this,{annotationTitle,resolve,action,keepsHighlight,hasMark});}
  onOpen(){this.modalEl.addClass('research-dialog');
    this.titleEl.setText(this.action+'?');
    this.contentEl.createEl('p',{text:this.annotationTitle});
    const description=this.pdfOnly?'This removes the PDF mark and moves any linked comment to recovery. Only the latest standalone highlight deletion can be undone in this session, before the PDF changes or moves. Other unlinked marks have no Undo.':this.keepsHighlight?'The PDF highlight stays in place. You can restore the comment with Undo.':this.hasMark?'The comment and its linked PDF mark will be moved to recovery. You can restore them with Undo.':'The comment will be moved to recovery. You can restore it with Undo.';
    this.contentEl.createEl('p',{text:description});
    new Setting(this.contentEl).addButton(button=>{
      button.setButtonText('Cancel').onClick(()=>this.close());setTimeout(()=>button.buttonEl.focus(),0);
    }).addButton(button=>button.setButtonText(this.keepsHighlight?'Keep highlight only':'Delete').setWarning().onClick(()=>{this.resolve(true);this.close();}));
  }
  onClose(){this.resolve(false);this.contentEl.empty();}
}

module.exports=class DeletionSync {
  constructor(owner){this.owner=owner;this.plugin=owner.plugin;this.app=owner.app;this.suppressed=new Set();this.timers=new Map();this.jobs=new Set();this.stopped=false;}
  get io(){return this.owner.io??this.owner.install();}
  get links(){return this.owner.data.annotationLinks;}
  get states(){return this.owner.data.pdfStates;}
  get pending(){return this.owner.data.pendingAnnotationDeletes;}
  onload(){
    const data=this.owner.data;data.annotationLinks ||= {};data.pdfStates ||= {};data.pendingAnnotationDeletes ||= {};data.pdfContentVersions ||= {};data.annotationNoteBodies ||= {};data.annotationDeletionHistory ||= [];
    this.plugin.addCommand({id:'undo-annotation-deletion',name:'Undo annotation deletion',checkCallback:checking=>{const record=this.latestDeletion();if(!record)return false;if(!checking){if(record.status==='deleted')this.plugin.run(()=>this.undo(record.key));else this.showRecovery(new Set([record.link.note]));}return true;}});
    this.plugin.addCommand({id:'review-annotation-recovery',name:'Review annotation recovery',callback:()=>this.showRecovery()});
    onDocument(this.plugin,'keydown',event=>{
      if(!(event.metaKey||event.ctrlKey)||event.altKey||event.shiftKey||event.key.toLowerCase()!=='z'||event.defaultPrevented)return;
      if(event.target?.closest?.('input,textarea,[contenteditable="true"],.cm-editor,.modal-container'))return;
      const leaf=this.app.workspace.activeLeaf,record=this.latestDeletion();
      if(leaf?.view.getViewType()!=='pdf'||!discover(this.plugin).manages(leaf.view.file)||record?.status!=='deleted'||record.link.pdf!==leaf.view.file?.path)return;
      event.preventDefault();event.stopPropagation();this.plugin.run(()=>this.undo(record.key));
    },true);
    this.plugin.registerEvent(this.app.metadataCache.on('changed',(file,_text,cache)=>{if(file.extension?.toLowerCase()==='md'&&discover(this.plugin).annotationPath(file.path))this.run(async()=>{await this.ready;await this.remember(file,cache?.frontmatter);});}));
    this.plugin.registerEvent(this.app.vault.on('delete',file=>{this.invalidateMovedMark(file,file.path);if(!discover(this.plugin).scope.contains(file.path))return;if(file.extension?.toLowerCase()==='md')this.run(()=>this.noteDeleted(file));else if(!file.extension)for(const path of Object.keys(this.links))if(path.startsWith(file.path+'/'))this.run(()=>this.noteDeleted({path}));}));
    this.plugin.registerEvent(this.app.vault.on('modify',file=>{if(discover(this.plugin).pdf(file))this.schedule(file);}));
    this.plugin.registerEvent(this.app.vault.on('create',file=>{if(discover(this.plugin).pdf(file))this.schedule(file);}));
    this.plugin.registerEvent(this.app.vault.on('rename',(file,oldPath)=>{
      const {scope}=discover(this.plugin);
      if(!scope.contains(oldPath)||!scope.contains(file.path)){
        this.invalidateMovedMark(file,oldPath);
        return;
      }
      // Obsidian reuses the same object for successive moves. Capture the
      // destination now and finish each remap before processing the next.
      const bulk=!!this.plugin.naming?.applying,destination=file.path,previous=this.renameTail;
      this.renameTail=this.run(async()=>{
        if(previous)await previous;
        if(!this.stopped)await this.renamed(file,oldPath,bulk,destination);
      }).catch(()=>{}); // run() reports the error. Later moves still need processing.
    }));
    this.plugin.register(()=>{this.stopped=true;this.standalone=null;for(const timer of this.timers.values())clearTimeout(timer);});
  }
  run(task){const job=Promise.resolve().then(()=>{if(!this.stopped)return task();});this.jobs.add(job);job.catch(e=>{console.error('Annotation deletion sync:',e);new Notice(e.message || String(e),7000);}).finally(()=>this.jobs.delete(job));return job;}
  async loadJournal(){
    const data=this.owner.data;
    data.annotationDeletionHistory ||= [];
    this.journal=new Recovery.Journal(this.plugin);
    const damaged=await this.journal.read(data,{skipDamaged:true});
    if(damaged?.length)new Notice('Some recovery files are incomplete. The originals were kept. Check sync and reopen before relying on Undo.',12000);
    // Closing a pop-out can focus the main window while file callbacks from
    // that transition still cannot settle. Keep that work off the save queue
    // until focus settles. Ordinary edits and explicit saves stay immediate.
    let refresh;
    this.plugin.registerDomEvent(window,'focus',()=>{
      clearTimeout(refresh);
      refresh=setTimeout(()=>this.run(async()=>{
        await this.ready;
        if(this.stopped||this.plugin.disposed)return;
        await this.save(true);
        if(!this.stopped&&!this.plugin.disposed)this.plugin.maintenance?.scheduleHealth();
      }),350);
    });
    this.plugin.register(()=>clearTimeout(refresh));
  }
  async save(refresh=false){
    this.owner.saving=this.owner.saving.catch(()=>{}).then(async()=>{
      if(refresh)await this.journal.read(this.owner.data,{skipDamaged:true});
      await this.journal?.persist(this.owner.data);
      if(!refresh)await this.plugin.saveData(this.owner.data);
    });
    await this.owner.saving;
  }
  schedule(file){
    const lib=discover(this.plugin),path=file.path;
    if(!lib.manages(file))return;
    clearTimeout(this.timers.get(path));
    this.timers.set(path,setTimeout(()=>{
      this.timers.delete(path);
      this.run(async()=>{
        await this.ready;
        if(!lib.current(file,path)||!lib.manages(file))return;
        await this.reconcile(file);
        if(lib.current(file,path))await this.retry(path);
      });
    },400));
  }
  async initialize(){
    if(this.stopped)return;
    const lib=discover(this.plugin),notes=lib.markdown().filter(f=>lib.indexPath(f.path)),paths=new Set([...Object.values(this.links).map(x=>x.pdf),...Object.values(this.pending).map(x=>x.pdf)]);
    for(const note of notes){
      if(!lib.scope.under(note.path,'annotations'))continue;
      const fields=this.plugin.fields(note);
      if(!lib.validSources(fields))continue;
      const link=this.linkFor(note,fields);if(link)paths.add(link.pdf);
    }
    // Include papers whose last mark was removed. Their paper note still
    // needs a verified edition even when no annotation notes remain.
    for(const note of notes){
      if(!lib.scope.isReference(note.path))continue;
      const pdf=this.plugin.fields(note)?.source_pdf;
      if(pdf&&this.journal&&!paths.has(pdf)){
        const state=this.states[pdf];
        if(!state||this.journal.version(pdf,state.contentHash)!==state.version)paths.add(pdf);
      }
    }
    // Old queued deletions did not distinguish vanished notes from confirmed deletions.
    for(const [path,link] of Object.entries({...this.pending})){
      if(this.stopped)return;
      if(path!==link.note||!lib.annotationLink(link)||this.confirmedRecord(link))continue;
      delete this.pending[path];
      if(!this.app.vault.getAbstractFileByPath(path))await this.rememberMissingNote(path,link);
    }
    // A missing item observed during startup is a recovery case.
    for(const path of paths){if(this.stopped)return;if(!lib.annotationPDF(path))continue;const file=this.app.vault.getAbstractFileByPath(path);if(lib.pdf(file))try{await this.reconcile(file);}catch(e){new Notice(`Could not read ${file.basename}; linked notes were kept.`,7000);}}
    for(const [path,link] of Object.entries({...this.links})){
      if(this.stopped)return;
      if(path===link.note&&lib.annotationLink(link)&&!this.app.vault.getAbstractFileByPath(path))await this.rememberMissingNote(path,link);
    }
    if(this.stopped)return;
    for(const file of lib.markdown('annotations')){
      if(this.stopped)return;
      await this.remember(file,this.plugin.fields(file),true);
    }
    for(const path of new Set(Object.values(this.pending).map(x=>x.pdf))){
      if(this.stopped)return;
      try{await this.retry(path);}catch(e){new Notice('A PDF could not be read; its pending annotation deletion was kept for retry.',7000);}
    }
    if(this.stopped)return;
    await this.save();this.initialized=true;
  }
  linkFor(file,m){
    const lib=discover(this.plugin);
    if(!lib.annotationPath(file.path)||!lib.validSources(m)||!lib.annotationPDF(m?.source_pdf))return null;
    if(!['research-annotation','imported-annotation'].includes(m?.type)||!m.source_pdf||!m.annotation_id||!m.source_sha256||!Number.isInteger(m.source_page)||m.source_page<1)return null;
    return {note:file.path,pdf:m.source_pdf,version:m.source_sha256,page:m.source_page,id:String(m.annotation_id),nm:m.pdf_annotation_nm || m.annotation_external_id || null,rect:m.annotation_rect || null};
  }
  locate(state,link){
    if(!state)return null;
    const matches=state.annotations.filter(a=>link.nm?a.nm===link.nm:
      !a.nm&&a.page===link.page&&a.id===link.id&&(!link.rect||a.rect?.length===4&&a.rect.every((n,i)=>Math.abs(n-link.rect[i])<.1)));
    return matches.length===1?matches[0]:null;
  }
  linkedMark(file){
    const link=this.links[file.path],state=link&&this.states[link.pdf];
    return link?.status==='active'&&state?.version===link.version?this.locate(state,link):null;
  }
  deleteLabel(mark){return mark?.subtype==='/Highlight'?'Delete comment and highlight':mark?'Delete comment and PDF mark':'Delete comment';}
  async remember(file,fields,batch=false){
    const lib=discover(this.plugin),path=file.path;
    if(!lib.scope.contains(path)||!lib.validSources(fields))return;
    if(this.stopped||this.app.vault.getAbstractFileByPath(file.path)!==file)return;
    const link=this.linkFor(file,fields || this.plugin.fields(file));if(!link||!lib.scope.importablePDF(link.pdf))return;
    const previous=this.links[file.path],state=this.states[link.pdf],marker=state?.version===link.version&&this.locate(state,link);
    // A recovered note whose marker is already gone stays recoverable and detached.
    link.status=previous?.status==='active'&&previous.pdf===link.pdf&&previous.version===link.version&&(link.nm?previous.nm===link.nm:previous.id===link.id)?'active':marker?'active':'detached';
    let body;
    try{body=await this.app.vault.read(file);}
    catch(error){
      // A title edit can start a metadata read just before Obsidian moves
      // the note. Ignore only the obsolete name, never a live read failure.
      if(error.code==='ENOENT'&&file.path!==path)return;
      throw error;
    }
    if(!lib.current(file,path))return;
    if(marker){link.id=marker.id;link.page=marker.page;link.nm=marker.nm || link.nm;this.markReturned(link);}
    const changed=!same(previous,link)||this.owner.data.annotationNoteBodies[file.path]!==body;
    this.owner.data.annotationNoteBodies[file.path]=body;
    if(changed){this.links[file.path]=link;if(!batch)await this.save();}
  }
  async inspect(file){
    const lib=discover(this.plugin),path=file.path;
    lib.requirePDF(file,path);
    const io=this.io;
    const before=await sha(await this.app.vault.readBinary(file));
    lib.requirePDF(file,path);
    const state=await io.read(file,async doc=>{
      const pages=[],annotations=[];
      for(let i=0;i<doc.getPageCount();i++){
        const page=doc.getPage(i),ctx=page.node.context,contents=page.node.Contents(),streams=contents?.asArray?.() || (contents?[contents]:[]),hashes=[];
        const decoded=[];
        for(const ref of streams){
          const stream=ctx.lookup(ref);if(!stream?.getContents)throw new Error('Cannot inspect this PDF page; linked notes were kept.');
          decoded.push(contentStream(stream,ctx));
        }
        // pdf-lib surrounds contents with separate q/Q streams whenever it edits
        // page annotations. Ignore only matching outer graphics-state wrappers.
        while(decoded.length>1&&decoded[0].token==='q'&&decoded.at(-1).token==='Q'){decoded.shift();decoded.pop();}
        for(const item of decoded)hashes.push({filter:item.filter,hash:await sha(item.bytes)});
        pages.push({box:page.getMediaBox(),crop:page.getCropBox(),rotation:page.getRotation().angle,streams:hashes});
        for(const ref of page.node.Annots()?.asArray() || []){
          const dict=ctx.lookup(ref);if(!dict?.get)continue;
          const subtype=String((dict.lookup?.(ctx.obj('Subtype'))??dict.get(ctx.obj('Subtype'))) || '');if(!['/Highlight','/Text','/Underline','/FreeText','/StrikeOut','/Squiggly'].includes(subtype))continue;
          const nm=(dict.lookup?.(ctx.obj('NM'))??dict.get(ctx.obj('NM')))?.decodeText?.() || null,rect=(dict.lookup?.(ctx.obj('Rect'))??dict.get(ctx.obj('Rect')))?.asArray?.().map(x=>x.asNumber());
          annotations.push({page:i+1,id:`${ref.objectNumber}R${ref.generationNumber?ref.generationNumber:''}`,nm,rect,subtype,snapshot:Snapshot.capture(page,ref)});
        }
      }
      return {contentHash:await sha(new TextEncoder().encode(JSON.stringify(pages))),annotations,pageCount:pages.length};
    });
    lib.requirePDF(file,path);
    const currentHash=await sha(await this.app.vault.readBinary(file));lib.requirePDF(file,path);if(before!==currentHash)throw new Error('The PDF is still being saved; linked annotations were kept.');
    return {...state,currentHash};
  }
  versionForState(file,state){
    const revision=this.owner.data.pdfRevisions[file.path],previous=this.states[file.path];
    const verified=this.journal?.version(file.path,state.contentHash);
    // A rebuilt cache uses the hash of the marked-up bytes as the edition.
    // Recover the original edition only for an identical page-content digest.
    if(verified&&(!revision||revision.versionId===revision.currentHash||revision.versionId===verified))return verified;
    if(revision?.currentHash===state.currentHash)return revision.versionId;
    if(previous?.contentHash===state.contentHash)return previous.version;
    return this.owner.data.pdfContentVersions[file.path]?.[state.contentHash] || state.currentHash;
  }
  async accept(file,state,version,confirmedPdfDelete){
    const lib=discover(this.plugin),pdfPath=file.path;lib.requirePDF(file);
    const previousState=this.states[file.path];
    const removed=confirmedPdfDelete?.marker;
    let linked=false;
    let linkStatusChanged=false;
    (this.owner.data.pdfContentVersions[file.path] ||= {})[state.contentHash]=version;
    this.states[file.path]={...state,version};this.owner.data.pdfRevisions[file.path]={versionId:version,currentHash:state.currentHash};
    for(const [path,link] of Object.entries({...this.links})){
      lib.requirePDF(file,pdfPath);
      if(link.note!==path||!lib.annotationPath(path)||link.pdf!==file.path||link.version!==version)continue;
      if(removed&&this.locate(confirmedPdfDelete.before,link)===removed)linked=true;
      const marker=this.locate(state,link);
      if(marker){
        const note=this.app.vault.getAbstractFileByPath(path);
        if(note){
          const live=this.linkFor(note,this.plugin.fields(note));
          if(!live||live.pdf!==link.pdf||live.version!==link.version||
             (link.nm?live.nm!==link.nm:live.id!==link.id))continue;
          this.markReturned(link);
        }
        const moved=link.id!==marker.id || link.page!==marker.page;
        linkStatusChanged ||= link.status!=='active';
        link.status='active';link.id=marker.id;link.page=marker.page;link.nm=marker.nm || link.nm;
        if(moved&&note)await this.plugin.update(note,{annotation_id:marker.id,source_page:marker.page,source_link:`${file.path}#page=${marker.page}&annotation=${marker.id}`});
      }else if(link.status==='active'){
        const previous=this.locate(previousState,link);
        const confirmed=confirmedPdfDelete?.marker;
        if(confirmed&&this.locate(confirmedPdfDelete.before,link)===confirmed
          &&(link.nm||(!confirmed.nm&&previousState?.version===version&&same(previous?.snapshot,confirmed.snapshot)))){
          await this.trashLinkedNote(path,confirmed);
        }else{
          link.status='detached';
          linkStatusChanged=true;
          const record=await this.stageDeletion(link,null,previous,'missing-highlight');
          if(record.status==='prepared')record.status='missing-highlight';
        }
      }
    }
    await this.save();
    if(linkStatusChanged)this.owner.emitSyncState?.();
    // An unlinked mark has no note to archive. Keep one session-only snapshot
    // tied to the exact committed bytes, never a synthetic comment or path.
    if(this.standalone?.link.pdf===pdfPath&&(this.standalone.file!==file||this.standalone.hash!==state.currentHash))this.expireStandalone();
    if(!linked&&removed?.subtype==='/Highlight'&&removed.snapshot&&state.currentHash&&
      !this.locate(state,removed)&&!state.annotations.some(a=>removed.nm&&a.nm===removed.nm)){
      this.standaloneExpired=false;
      this.standalone={key:crypto.randomUUID(),status:'deleted',file,hash:state.currentHash,
        link:{pdf:pdfPath,version},marker:removed};
      this.announceUndo(this.standalone);
    }
  }
  async reconcile(file){return this.owner.enqueue(file,async()=>{const state=await this.inspect(file),version=this.versionForState(file,state);await this.accept(file,state,version);return state;});}
  cleanDeletedPopups(doc,before){
    const id=ref=>`${ref.objectNumber}R${ref.generationNumber?ref.generationNumber:''}`,active=new Set(),tracked=new Set(before.annotations.map(a=>a.id));
    for(const page of doc.getPages())for(const ref of page.node.Annots()?.asArray() || [])active.add(id(ref));
    for(const page of doc.getPages())for(const ref of [...(page.node.Annots()?.asArray() || [])]){
      const ctx=page.node.context,dict=ctx.lookup(ref);if(String(dict?.get?.(ctx.obj('Subtype')))!=='/Popup')continue;
      const parent=dict.get(ctx.obj('Parent'));if(parent&&tracked.has(id(parent))&&!active.has(id(parent)))page.node.removeAnnot(ref);
    }
  }
  async flushNote(note){for(const leaf of this.app.workspace.getLeavesOfType('markdown'))if(leaf.view.file===note&&typeof leaf.view.save==='function')await leaf.view.save();}
  async trashLinkedNote(path,marker){
    const note=this.app.vault.getAbstractFileByPath(path),previous=this.links[path];if(note)await this.flushNote(note);
    const record=previous&&await this.stageDeletion(previous,note?await this.app.vault.read(note):null,marker,'confirmed-pdf');
    delete this.links[path];clearTimeout(this.owner.timers.get(path));this.owner.timers.delete(path);
    for(const [key,value] of this.plugin.annotationWorkflow?.created || [])if(value===path)this.plugin.annotationWorkflow.created.delete(key);
    if(!note)return;
    this.suppressed.add(path);
    try{await libraryWrites(this.plugin).trash(note,record?.body,previous);await this.finishDeletion(record);}catch(e){if(previous)this.links[path]=previous;throw new Error(`The PDF highlight was deleted, but its note could not be moved to trash: ${e.message}`);}finally{this.suppressed.delete(path);}
  }
  async noteDeleted(file){
    clearTimeout(this.owner.timers.get(file.path));
    this.owner.timers.delete(file.path);
    if(this.suppressed.has(file.path))return;
    const link=this.links[file.path];
    if(link&&!this.app.vault.getAbstractFileByPath(file.path))await this.rememberMissingNote(file.path,link);
  }
  async rememberMissingNote(path,link){
    if(path!==link.note||!discover(this.plugin).annotationLink(link))return;
    if(!this.links[path])this.links[path]={...link};
    const record=await this.stageDeletion(link,null,null,'missing-note');
    if(record.status==='prepared'){record.status='missing-note';await this.save();}
  }
  markReturned(link){
    for(const record of this.owner.data.annotationDeletionHistory){
      if(!['missing-highlight','missing-note'].includes(record.status))continue;
      if(record.link.note!==link.note||record.link.pdf!==link.pdf||record.link.version!==link.version)continue;
      if(link.nm?record.link.nm!==link.nm:record.link.id!==link.id)continue;
      record.status='restored';
      record.restoredAt=new Date().toISOString();
    }
  }
  confirmedRecord(link){
    return this.owner.data.annotationDeletionHistory.find(record=>record.key===link.confirmedDeletionKey
      &&record.reason==='confirmed-note'&&['prepared','deleted'].includes(record.status)
      &&record.link.note===link.note&&record.link.pdf===link.pdf&&record.link.version===link.version
      &&record.link.page===link.page&&(link.nm?record.link.nm===link.nm:record.link.id===link.id));
  }
  deletionTarget(state,link,record){
    const candidates=state.annotations.filter(a=>link.nm?a.nm===link.nm:a.page===link.page&&a.id===link.id);
    if(!candidates.length)return null;
    const mark=this.locate(state,link);
    if(!mark||mark.page!==link.page||!record.snapshot||!same(record.snapshot,mark.snapshot))
      throw Error('The highlight changed or its identity is ambiguous. It was kept. Review annotation recovery.');
    return mark;
  }
  async retry(path){
    if(!discover(this.plugin).annotationPDF(path))return;
    const file=this.app.vault.getAbstractFileByPath(path);if(file?.extension?.toLowerCase()!=='pdf')return;
    let conflict;
    for(const [key,link] of Object.entries({...this.pending})){
      if(this.undoing||link.pdf!==path||key!==link.note||!discover(this.plugin).annotationPath(key))continue;
      const record=this.confirmedRecord(link);
      if(!record){
        delete this.pending[key];
        await this.save();
        continue;
      }
      // Restoration before the pending PDF edit cancels the queued deletion.
      if(this.app.vault.getAbstractFileByPath(link.note)){delete this.pending[key];await this.save();continue;}
      await this.owner.queues.get(path);
      const current=await this.inspect(file);if(this.versionForState(file,current)!==link.version)continue;
      if(this.undoing||this.pending[key]!==link)continue;
      if(record.keptDeletedAt)continue;
      // A changed mark must not starve unrelated confirmed deletions.
      let target;
      try{target=this.deletionTarget(current,link,record);}catch(error){conflict??=error;continue;}
      if(!target){
        delete this.pending[key];await this.save();continue;
      }
      const beforeCommit=()=>{
        if(this.undoing||this.owner.activeVersions.get(path)!==link.version||this.app.vault.getAbstractFileByPath(link.note)||
           this.pending[key]!==link||this.confirmedRecord(link)!==record||record.keptDeletedAt)
          throw Error('Deletion paused because the note or PDF changed.');
      };
      let applied=false;
      await this.io.process(file,(doc,before)=>{
        beforeCommit();
        const target=this.deletionTarget(before,link,record);
        if(!target)throw Error('The highlight is no longer available.');
        const page=doc.getPage(link.page-1),found=this.owner.find(page,target.id,link.nm);
        if(!found||found.id!==target.id||!this.matchesSnapshot(page,found.ref,record.snapshot))
          throw Error('The PDF highlight changed. The new mark was kept.');
        page.node.removeAnnot(found.ref);
        applied=true;
      },{beforeCommit});
      if(applied&&this.pending[key]===link){delete this.pending[key];await this.save();}
    }
    if(conflict)throw conflict;
  }
  confirmPdfDeletion(file,page){
    return new Promise(resolve=>{
      const modal=new DeleteConfirmation(this.app,file.basename+' · p. '+page,resolve,'Delete PDF mark');
      modal.pdfOnly=true;modal.open();
    });
  }
  async requestDeleteNote(file,keepHighlight=false){
    if(this.confirming||!discover(this.plugin).annotationPath(file?.path))return;
    this.confirming=true;
    try{
      const mark=this.linkedMark(file),action=keepHighlight?'Keep highlight only':this.deleteLabel(mark);
      const confirmed=await new Promise(resolve=>new DeleteConfirmation(this.app,this.plugin.fields(file).annotation_title || file.basename,resolve,action,keepHighlight,!!mark).open());
      if(confirmed)await (keepHighlight?this.removeComment(file):this.deleteNote(file,!!mark));
      return confirmed;
    }finally{this.confirming=false;}
  }
  async removeComment(file){
    await this.ready;
    const path=file.path;
    if(this.app.vault.getAbstractFileByPath(path)!==file)return;
    this.suppressed.add(path);
    try{
      await this.flushNote(file);
      await this.owner.syncingNotes;
      const body=await this.app.vault.read(file);
      const fields=parseYaml(body.match(yamlHeader)?.[1]||'')||{};
      const link=this.linkFor(file,fields),pdf=link&&this.app.vault.getAbstractFileByPath(link.pdf);
      if(!link?.nm||!pdf)throw Error('The linked PDF highlight is unavailable.');
      await this.owner.queues.get(pdf.path);
      const current=await this.inspect(pdf);
      if(this.versionForState(pdf,current)!==link.version)throw Error('The comment belongs to a different saved PDF version.');
      const marker=this.findRecoveryMark(current,link.nm,link.page);
      if(marker?.subtype!=='/Highlight')throw Error('The linked PDF highlight is unavailable.');
      const io=this.owner.install();
      const popup=await io.read(pdf,doc=>{
        const found=this.owner.find(doc.getPage(link.page-1),null,link.nm);
        return found?io.getContentsFromAnnotation(found.dict):null;
      });
      if(typeof popup!=='string')throw Error('The linked PDF highlight is unavailable.');
      const prior=this.owner.data.pendingCommentInputs?.[path]?.popup;
      const mirrored=popup===this.owner.contents(body,fields)||this.owner.popupDigest(popup)===prior;
      const original=mirrored?(fields.annotation_comment||''):popup;
      const checkNote=async()=>{
        await this.flushNote(file);
        if(this.app.vault.getAbstractFileByPath(path)!==file||await this.app.vault.read(file)!==body)
          throw Error('The comment changed. Open it and try again.');
      };
      await checkNote();
      const baseline=mirrored?this.owner.popupDigest(original):prior||null;
      const record=await this.stageDeletion(link,body,marker,'comment-only',baseline);
      if(popup!==original)await io.process(pdf,async(doc,before)=>{
        await checkNote();
        if(this.owner.activeVersions.get(pdf.path)!==link.version||this.findRecoveryMark(before,link.nm,link.page)?.subtype!=='/Highlight'){
          throw Error('The highlight changed before the comment could be removed.');
        }
        const found=this.owner.find(doc.getPage(link.page-1),null,link.nm);
        if(io.getContentsFromAnnotation(found.dict)!==popup)throw Error('The PDF comment changed. Open the comment and try again.');
        io.setContentsToAnnotation(found.dict,original);
      },{preserveHighlights:true,beforeCommit:checkNote});
      try{
        await checkNote();
        await libraryWrites(this.plugin).trash(file,body,link);
      }catch(error){
        if(popup!==original&&this.app.vault.getAbstractFileByPath(path)===file){
          try{await io.process(pdf,doc=>{
            if(this.owner.activeVersions.get(pdf.path)!==link.version)throw Error('PDF changed. Check the saved comment.');
            const found=this.owner.find(doc.getPage(link.page-1),null,link.nm);
            if(found&&io.getContentsFromAnnotation(found.dict)===original)io.setContentsToAnnotation(found.dict,popup);
          },{preserveHighlights:true});}catch(rollback){
            new Notice('The PDF popup could not be restored. Your comment was kept. Check the paper before retrying.',10000);
            if(error instanceof Error&&Object.isExtensible(error))error.rollbackError=rollback;
          }
        }
        throw error;
      }
      delete this.pending[path];
      delete this.links[path];
      delete this.owner.data.pendingCommentSync?.[path];delete this.owner.data.pendingCommentInputs?.[path];
      this.owner.pendingFiles?.delete(path);
      clearTimeout(this.owner.timers.get(path));
      this.owner.timers.delete(path);
      for(const [key,value] of this.plugin.annotationWorkflow?.created||[])if(value===path)this.plugin.annotationWorkflow.created.delete(key);
      await this.finishDeletion(record);
      this.owner.emitSyncState?.();
      return record;
    }finally{this.suppressed.delete(path);}
  }
  async deleteNote(file,removeLinkedMark=true){
    await this.ready;if(this.app.vault.getAbstractFileByPath(file.path)!==file)return;
    await this.flushNote(file);await this.remember(file,this.plugin.fields(file),true);
    const path=file.path,link=this.links[path];
    const body=await this.app.vault.read(file);
    let marker=link&&this.linkedMark(file);
    if(removeLinkedMark&&link?.status==='active'){
      const pdf=this.app.vault.getAbstractFileByPath(link.pdf);
      if(!pdf||!marker?.snapshot)throw Error('No verified Undo snapshot. Reopen the PDF before deleting this comment.');
      await this.owner.queues.get(link.pdf);
      const current=await this.inspect(pdf);
      marker=this.versionForState(pdf,current)===link.version&&this.deletionTarget(current,link,marker);
      if(!marker)throw Error('The linked highlight changed. Reopen the PDF before deleting this comment.');
      await this.flushNote(file);
      if(this.app.vault.getAbstractFileByPath(path)!==file||await this.app.vault.read(file)!==body)
        throw Error('The comment changed. Open it and try again.');
    }
    const record=link&&await this.stageDeletion(link,body,marker,'confirmed-note');
    this.suppressed.add(path);
    try{
      await libraryWrites(this.plugin).trash(file,body,link);
      delete this.links[path];
      delete this.owner.data.pendingCommentSync?.[path];delete this.owner.data.pendingCommentInputs?.[path];
      this.owner.pendingFiles?.delete(path);
      clearTimeout(this.owner.timers.get(path));
      this.owner.timers.delete(path);
      for(const [key,value] of this.plugin.annotationWorkflow?.created||[])if(value===path)this.plugin.annotationWorkflow.created.delete(key);
      if(removeLinkedMark&&link?.status==='active'){
        this.pending[path]={...link,confirmedDeletionKey:record.key};
        await this.save();
        try{await this.retry(link.pdf);}catch(error){
          await this.commitLinkedDeletion(record);
          throw Error('Comment removed. PDF deletion paused. Undo is available. '+error.message,{cause:error});
        }
        await this.finishDeletion(record);
      }else await this.finishDeletion(record);
      await this.idle();
    }finally{this.suppressed.delete(path);}
  }
  expireStandalone(){
    this.standalone=null;
    // A generic Undo must not silently switch to a different paper. Older
    // linked records remain accessible by key through annotation recovery.
    this.standaloneExpired=true;
  }
  invalidateMovedMark(file,oldPath){
    const mark=this.standalone;
    if(mark&&(file===mark.file||oldPath===mark.link.pdf||mark.link.pdf.startsWith(oldPath+'/')))this.expireStandalone();
  }
  latestDeletion(){
    const mark=this.standalone;
    if(mark&&mark.file.path===mark.link.pdf&&discover(this.plugin).manages(mark.file))return mark;
    if(mark)this.expireStandalone();
    if(this.standaloneExpired)return;
    return [...this.owner.data.annotationDeletionHistory].reverse().find(record=>discover(this.plugin).annotationLink(record.link)&&!record.keptDeletedAt&&['deleted','missing-note','missing-highlight','restoring'].includes(record.status)&&record.body&&record.snapshot);}
  async keepDeleted(record){
    // A review decision only. Never invoke a PDF writer or enqueue a delete.
    await this.ready;
    const {link}=record,pdf=this.app.vault.getAbstractFileByPath(link.pdf);
    const unavailable=()=>this.pending[link.note]||this.app.vault.getAbstractFileByPath(link.note)
      ||this.owner.queues.has(link.pdf)||this.app.vault.getAbstractFileByPath(link.pdf)!==pdf;
    const retry=()=>{throw Error('The passage changed. Check Library Health again.');};
    if(!pdf||unavailable())retry();
    const current=await this.inspect(pdf);
    if(unavailable()||this.versionForState(pdf,current)!==link.version||this.locate(current,link)
      ||Recovery.replacement(record,{...current,version:link.version}))retry();
    const records=this.owner.data.annotationDeletionHistory.filter(r=>r.link.note===link.note&&
      Recovery.identity(r.link)===Recovery.identity(link)&&['missing-note','missing-highlight'].includes(r.status));
    if(!records.includes(record)||!records.some(r=>r.status==='missing-note'))retry();
    const at=new Date().toISOString();
    for(const r of records)r.keptDeletedAt=at;
    const tracked=this.links[link.note];
    if(this.owner.data.pendingCommentSync?.[link.note]&&tracked&&Recovery.identity(tracked)===Recovery.identity(link)){
      this.owner.clearPending(link.note);
      this.owner.emitSyncState();
    }
    await this.save();
    this.plugin.maintenance?.scheduleHealth();
  }
  showRecovery(notePaths=null){
    const modal=new Modal(this.app);
    modal.onOpen=()=>{
      modal.modalEl.addClass('research-dialog');
      modal.titleEl.setText('Annotation recovery');
      const records=[];
      for(const record of [...this.owner.data.annotationDeletionHistory].reverse()){
        if(!discover(this.plugin).annotationLink(record.link)||record.status==='restored'||!record.body||!record.snapshot)continue;
        if(notePaths&&(record.keptDeletedAt||!notePaths.has(record.link.note)))continue;
        // Coalesce two observations of the same loss only in the list.
        if(records.some(r=>r.link.note===record.link.note&&Recovery.identity(r.link)===Recovery.identity(record.link)&&
          r.body===record.body&&same(r.snapshot,record.snapshot)))continue;
        records.push(record);
      }
      if(!records.length){
        modal.contentEl.createEl('p',{text:'No recoverable annotations.'});
        return;
      }
      if(notePaths)records.sort((a,b)=>a.link.page-b.link.page);
      const list=modal.contentEl.createDiv();
      list.style.maxHeight='55vh';
      list.style.overflowY='auto';
      const rows=records.map(record=>{
        const {link}=record;
        const title=link.note.split('/').at(-1).replace(/\.md$/i,'');
        const pdf=link.pdf.split('/').at(-1).replace(/\.pdf$/i,'');
        const detail=(record.keptDeletedAt?'Kept deleted · ':'')+pdf+' · PDF page '+link.page+' · '+new Date(record.at).toLocaleString();
        const covered=Recovery.replacement(record,this.states[link.pdf]);
        const row=new Setting(list).setName(title).setDesc(covered?'Already covered by another highlight · '+detail:detail)
          .addButton(button=>button.setButtonText('Preview').onClick(()=>this.preview(record)));
        if(notePaths&&!covered&&record.status.startsWith('missing-')&&!this.app.vault.getAbstractFileByPath(link.note))
          row.addButton(button=>button.setButtonText('Keep deleted').onClick(()=>this.plugin.run(async()=>{
            button.setDisabled(true);
            try{
              await this.keepDeleted(record);
              row.settingEl.remove();
              if(!list.querySelector('.setting-item'))modal.close();
              new Notice('Removed from review. The saved copy is still in Annotation recovery.');
            }finally{button.setDisabled(false);}
          })));
        if(!covered)row.addButton(button=>button.setButtonText(record.reason==='comment-only'?'Restore comment':'Restore').onClick(()=>this.plugin.run(async()=>{
            button.setDisabled(true);
            try{await this.undo(record.key);modal.close();}
            finally{button.setDisabled(false);}
          })));
        return {element:row.settingEl,search:(title+' '+detail).toLocaleLowerCase()};
      });
      if(rows.length>1){
        const field=modal.contentEl.createEl('input',{attr:{
          type:'search','aria-label':'Filter annotation recovery',placeholder:'Paper, annotation or page',
        }});
        modal.contentEl.insertBefore(field,list);
        const empty=list.createEl('p',{text:'No matching annotations.',attr:{role:'status'}});
        empty.hidden=true;
        field.addEventListener('input',()=>{
          const terms=field.value.trim().toLocaleLowerCase().split(/\s+/);
          let matches=0;
          for(const row of rows){
            const visible=row.element.isConnected&&terms.every(term=>row.search.includes(term));
            row.element.style.display=visible?'':'none';
            if(visible)matches++;
          }
          empty.hidden=matches!==0;
          list.scrollTop=0;
        });
      }
    };
    modal.open();
  }
  preview(record){
    const modal=new Modal(this.app),{link,body}=record;
    modal.onOpen=()=>{
      modal.modalEl.addClass('research-dialog');
      modal.titleEl.setText('PDF page '+link.page+' · '+link.note.split('/').pop().replace(/\.md$/i,''));
      const fields=parseYaml(body.match(yamlHeader)?.[1]||'')||{};
      const asset=fields.excerpt_image||body.match(/!\[\[([^\]]+)\]\]/)?.[1];
      const image=discover(this.plugin).scope.under(asset,'assets')&&this.app.vault.getAbstractFileByPath(asset);
      if(image&&['png','jpg','jpeg'].includes(image.extension?.toLowerCase())){
        const img=modal.contentEl.createEl('img',{attr:{src:this.app.vault.getResourcePath(image),alt:'Saved passage'}});
        img.style.maxWidth='100%';
      }else modal.contentEl.createEl('p',{text:'No saved passage image.'});
      const text=body.replace(yamlHeader,'').replace(/```research-library[\s\S]*?```/g,'').replace(/!\[\[[^\]]+\]\]/g,'');
      const writing=text.split(/^## /m).slice(1).map(section=>{
        const [heading,...lines]=section.split('\n');
        const note=lines.join('\n').replace(/^```(?:text)?\s*$/gm,'').trim();
        return note&&note!=='*No typed comment was attached.*'?heading+'\n'+note:'';
      }).filter(Boolean).join('\n\n');
      modal.contentEl.createEl('div',{text:writing||'No written comment.'}).style.whiteSpace='pre-wrap';
      new Setting(modal.contentEl).addButton(b=>b.setButtonText('Back').onClick(()=>modal.close()));
    };
    modal.open();
  }
  async stageDeletion(link,body,marker,reason,commentBaseline){
    let record=reason.startsWith('missing-')&&[...this.owner.data.annotationDeletionHistory].reverse().find(item=>item.status===reason&&item.reason===reason&&
      item.link.note===link.note&&item.link.pdf===link.pdf&&item.link.version===link.version&&
      (link.nm?item.link.nm===link.nm:!item.link.nm&&item.link.id===link.id));
    if(!record){
      record={key:crypto.randomUUID(),at:new Date().toISOString(),link:{...link},status:'prepared',reason};this.owner.data.annotationDeletionHistory.push(record);
    }
    record.body=body ?? record.body ?? this.owner.data.annotationNoteBodies[link.note];
    record.snapshot=marker?.snapshot || record.snapshot || this.locate(this.states[link.pdf],link)?.snapshot;
    const prior=this.owner.data.pendingCommentInputs?.[link.note]?.popup;
    if(reason==='comment-only')record.commentBaseline=commentBaseline;
    else if(prior&&prior!==this.owner.commentInputs(record.body)?.popup)record.commentBaseline=prior;
    await this.save();return record;
  }
  async commitLinkedDeletion(record){
    this.standalone=null;
    this.standaloneExpired=false;
    record.status='deleted';
    await this.save();
  }
  async finishDeletion(record){
    if(!record)return;
    await this.commitLinkedDeletion(record);
    if(this.announced?.has(record.key))return;(this.announced ||= new Set()).add(record.key);
    this.announceUndo(record);
  }
  announceUndo(record){
    const content=document.createDocumentFragment();content.createSpan({text:record.reason==='comment-only'?'Comment removed. PDF highlight kept. ':'Annotation deleted. '});
    const button=content.createEl('button',{text:'Undo'}),notice=new Notice(content,12000);
    button.addEventListener('click',()=>{notice.hide();this.plugin.run(()=>this.undo(record.key));});
  }
  matchesSnapshot(page,ref,snapshot){
    return !!snapshot&&same(Snapshot.capture(page,ref),snapshot);
  }
  findRecoveryMark(state,nm,page){
    const matches=state.annotations.filter(marker=>marker.nm===nm);
    if(matches.length>1)throw new Error('Undo paused: more than one PDF highlight uses this annotation identity.');
    const marker=matches[0];
    if(marker&&marker.page!==page)throw new Error(`Undo paused: this highlight is now on PDF page ${marker.page}.`);
    return marker;
  }
  async restoreStandalone(record){
    const {file,link,marker,hash}=record;
    discover(this.plugin).requirePDF(file,link.pdf);
    await this.io.process(file,(doc,before)=>{
      if(this.standalone!==record||file.path!==link.pdf||before.currentHash!==hash||
        this.owner.activeVersions.get(link.pdf)!==link.version||this.locate(before,marker))
        throw Error('Undo paused: the PDF changed after the highlight was deleted.');
      const page=doc.getPage(marker.page-1),context=page.node.context;
      const dummy=context.obj({});this.io.setContentsToAnnotation(dummy,'');
      Snapshot.restore(page,marker.snapshot,dummy.get(context.obj('Contents')).constructor);
    },{preserveHighlights:true});
    if(this.standalone===record)this.standalone=null;
    new Notice('PDF highlight restored.');
  }
  async refreshResultLinks(note,link,marker,previousNote=link.note){
    const lib=discover(this.plugin),{vault}=lib,guard=libraryWrites(this.plugin);
    const renamed=previousNote!==link.note;
    const prefix=link.pdf+'#page='+link.page+'&annotation=',next=prefix+marker.id;
    const prior=new Set([prefix+link.id]);
    // An earlier interrupted refresh can leave an older object ID. Only
    // follow a previous restore of this same named mark and edition.
    if(link.nm)for(const entry of this.owner.data.annotationDeletionHistory||[]){
      const old=entry.link;
      if(entry.status==='restored'&&old?.note===link.note&&old.pdf===link.pdf&&old.version===link.version&&
         old.page===link.page&&old.nm===link.nm)prior.add(prefix+old.id);
    }
    if(!renamed)prior.delete(next);
    const candidate=m=>m?.type==='research-result'&&m.source_annotation===previousNote&&prior.has(m.source_link)&&
      m.source_pdf===link.pdf&&m.source_sha256===link.version&&Number(m.source_page)===link.page&&lib.validSources(m);
    const results=lib.markdown('results').filter(f=>candidate(this.plugin.fields(f)));
    if(!results.length)return 0;
    const fields=raw=>parseYaml(raw.match(yamlHeader)?.[1]||'')||{};
    guard.checkFile(note,link.note);
    const source=fields(await vault.read(note));
    if(source.source_link!==next||String(source.annotation_id)!==marker.id||!lib.validSources(source))return results.length;
    let skipped=0;
    for(const file of results){
      try{
        const path=file.path;
        await this.flushNote(file);
        guard.checkFile(file,path);
        const raw=await vault.read(file),m=fields(raw);
        if(!candidate(m)||!SourceLinks.matches(m,{m:source}))continue;
        const updated=renamed?ResultLayout.renamedAnnotation(raw,m,link.note):ResultLayout.restoredPassage(raw,m,next,(name,target)=>{
          const resolved=this.app.metadataCache?.getFirstLinkpathDest?.(name,path);
          return !!resolved&&lib.current(resolved,target);
        });
        if(updated===raw)continue;
        await guard.process(file,original=>{
          const live=this.links[link.note];
          guard.checkFile(note,link.note);
          if(original!==raw||file.path!==path||this.stopped||live?.status!=='active'||live.id!==marker.id||
             live.pdf!==link.pdf||live.version!==link.version||live.page!==link.page)throw Error('Source or result changed.');
          return updated;
        });
      }catch{skipped++;}
    }
    return skipped;
  }
  async undo(key){
    if(this.undoing)throw new Error('An annotation is already being restored.');
    this.undoing=true;
    try{
      await this.ready;await this.idle();
      if(this.standalone&&(!key||key===this.standalone.key))return await this.restoreStandalone(this.standalone);
      const record=key?this.owner.data.annotationDeletionHistory.find(item=>item.key===key):this.latestDeletion();
      if(!record||!discover(this.plugin).annotationLink(record.link)||record.status==='restored')throw new Error('There is no annotation deletion to undo.');
      if(!record.body||!record.snapshot)throw new Error('This older deletion has no complete Undo snapshot. Its note may still be in trash.');
      const link=record.link,pdf=this.app.vault.getAbstractFileByPath(link.pdf);
      if(pdf?.extension?.toLowerCase()!=='pdf')throw new Error('Restore the source PDF before undoing this annotation deletion.');
      await this.owner.queues.get(pdf.path);
      const state=await this.inspect(pdf);
      if(this.versionForState(pdf,state)!==link.version)throw new Error('Undo paused: this is a different paper version. Restore the version you read first.');
      if(Recovery.replacement(record,{...state,version:link.version}))throw Error('A newer highlight already covers this passage. Review the existing highlight first.');
      const checkPending=()=>{
        const key=this.pending[link.note]?.confirmedDeletionKey;
        if(key&&key!==record.key)throw Error('A different deletion is pending. Review annotation recovery.');
      };
      checkPending();
      const recoveryNm=link.nm || `research-undo-${record.key}`;
      const live=this.findRecoveryMark(state,recoveryNm,link.page);
      if(record.reason==='comment-only'&&live?.subtype!=='/Highlight')throw Error('Restore the original PDF highlight before reattaching this comment.');
      if(record.reason==='comment-only'&&Object.values(this.links).some(other=>other.note!==link.note&&other.pdf===link.pdf&&
        other.version===link.version&&other.nm===recoveryNm&&this.app.vault.getAbstractFileByPath(other.note))){
        throw Error('A comment already exists for this highlight. The archived comment is kept in recovery.');
      }
      let note=this.app.vault.getAbstractFileByPath(link.note);
      if(note){
        await this.flushNote(note);const fields=this.plugin.fields(note),raw=await this.app.vault.read(note);
        if(record.reason==='comment-only'&&raw!==record.body)throw Error('A comment already exists for this highlight. The archived comment is kept in recovery.');
        if(raw!==record.body&&!(fields.source_pdf===link.pdf&&fields.source_sha256===link.version&&(link.nm?(fields.pdf_annotation_nm || fields.annotation_external_id)===link.nm:String(fields.annotation_id)===link.id)))throw new Error('Undo paused: another note now uses this filename. Rename it before trying again.');
      }
      // Keep the recovery record retryable until both writes have succeeded.
      // The queued write checks identity again; edits between the check above and
      // this callback must not attach a result to a different paper version.
      const marker=live?await this.owner.enqueue(pdf,async()=>{
        const current=await this.inspect(pdf);
        if(this.versionForState(pdf,current)!==link.version)throw new Error('The PDF version changed while Undo was waiting.');
        const found=this.findRecoveryMark(current,recoveryNm,link.page);
        if(!found)throw new Error('The PDF highlight changed while Undo was waiting. Try again.');
        return found;
      }):await this.io.process(pdf,(doc,before)=>{
        if(this.owner.activeVersions.get(pdf.path)!==link.version)throw new Error('The PDF version changed while Undo was waiting.');
        this.findRecoveryMark(before,recoveryNm,link.page);
        const page=doc.getPage(link.page-1),context=page.node.context;
        const recovered=this.owner.find(page,null,recoveryNm);
        if(recovered)return {id:recovered.id,nm:recoveryNm};
        const existing=!link.nm&&this.owner.find(page,link.id);
        // Get the string class from PDF++ without changing the saved author.
        const dummy=context.obj({});this.io.setContentsToAnnotation(dummy,'');
        const Hex=dummy.get(context.obj('Contents')).constructor;
        if(existing){
          if(!this.matchesSnapshot(page,existing.ref,record.snapshot))throw new Error('Undo paused: the old PDF object now belongs to another annotation.');
          // Give the verified legacy mark a stable identity before linking its note.
          existing.dict.set(context.obj('NM'),Hex.fromText(recoveryNm));return {id:existing.id,nm:recoveryNm};
        }
        // Older PDF++ saves may have left the removed annotation's popup in
        // /Annots. Remove only that annotation's orphan popup before restoring.
        for(const ref of [...(page.node.Annots()?.asArray() || [])]){
          const ctx=page.node.context,dict=ctx.lookup(ref);if(String(dict?.get?.(ctx.obj('Subtype')))!=='/Popup')continue;
          const parent=dict.get(ctx.obj('Parent')),parentDict=parent&&ctx.lookup(parent),nm=parentDict?.get?.(ctx.obj('NM'))?.decodeText?.();
          const parentId=parent&&`${parent.objectNumber}R${parent.generationNumber?parent.generationNumber:''}`;
          if(link.nm?nm===link.nm:parentId===link.id)page.node.removeAnnot(ref);
        }
        const restored=Snapshot.restore(page,record.snapshot,Hex);
        if(!link.nm)restored.dict.set(page.node.context.obj('NM'),Hex.fromText(recoveryNm));
        return {id:restored.id,nm:restored.dict.get(page.node.context.obj('NM'))?.decodeText?.() || null};
      },{preserveHighlights:true});
      checkPending();
      if(note&&this.app.vault.getAbstractFileByPath(link.note)!==note)
        throw Error('The original note moved while Undo was running. Review annotation recovery.');
      if(!note){
        const parts=link.note.split('/');parts.pop();let folder='';
        for(const part of parts){folder=folder?folder+'/'+part:part;if(!this.app.vault.getAbstractFileByPath(folder))await libraryWrites(this.plugin).createFolder(folder);}
        note=await libraryWrites(this.plugin).create(link.note,record.body);
      }
      await this.plugin.update(note,{annotation_id:marker.id,...(marker.nm?{pdf_annotation_nm:marker.nm}:{}),source_pdf:link.pdf,source_sha256:link.version,source_page:link.page,source_link:`${link.pdf}#page=${link.page}&annotation=${marker.id}`});
      checkPending();
      delete this.pending[link.note];this.links[link.note]={...link,id:marker.id,nm:marker.nm,status:'active'};
      this.owner.data.annotationNoteBodies[link.note]=await this.app.vault.read(note);
      const queued=this.owner.restoreCommentQueue(note,record,this.owner.data.annotationNoteBodies[link.note]);
      const priorReturns=this.owner.data.annotationDeletionHistory
        .filter(item=>item.link.note===link.note).map(item=>[item,item.status,item.restoredAt]);
      this.markReturned(link);
      record.status='restored';record.restoredAt=new Date().toISOString();
      try{await this.save();}catch(error){
        for(const [item,status,at] of priorReturns){
          item.status=status;if(at===undefined)delete item.restoredAt;else item.restoredAt=at;
        }
        // A restored note must never re-arm a deletion after an interrupted save.
        throw error;
      }
      // The PDF and comment are already safely restored. A busy or edited
      // result must not put that deletion back into the recovery queue.
      if(await this.refreshResultLinks(note,link,marker).catch(()=>1))
        new Notice('Annotation restored. Some result links could not be updated. Use Open original passage to check them.');
      if(queued)await this.owner.syncPending(false,link.note);
      await this.plugin.annotationWorkflow?.organizeNote?.(note);
      new Notice(record.reason==='comment-only'?'Comment restored.':'Annotation and PDF highlight restored.');
      await this.plugin.annotationWorkflow?.openNote(note);return note;
    }finally{this.undoing=false;}
  }
  checkRename(from,to,{folder=false,preflight=false}={}){
    if(from===to)return;
    const data=this.owner.data;
    // A vacant filesystem name can still have recovery data from a different
    // note or edition. Check every affected table before changing any of them.
    for(const group of [data.annotationLinks,data.pendingAnnotationDeletes,data.annotationNoteBodies,
      data.pdfStates,data.pdfRevisions,data.pdfContentVersions,data.annotationPaperFolders,
      preflight&&data.pendingCommentSync,preflight&&data.pendingCommentInputs]){
      if(!group)continue;
      if((preflight||Object.hasOwn(group,from))&&Object.hasOwn(group,to)||
         folder&&Object.keys(group).some(key=>key.startsWith(from+'/')&&Object.hasOwn(group,to+key.slice(from.length))))
        throw Error('The destination already has recovery data. Keep both copies and choose a different name.');
    }
  }
  async refreshPaperPaths(file,oldPath,destination,folder){
    const lib=discover(this.plugin),{scope,vault}=lib;
    const guard=libraryWrites(this.plugin),{rewriteSourceFields}=require('./naming'),checks=[];
    // Native Obsidian moves can update wikilinks before the plain YAML paths.
    // Identify the paper by its full path, including partially updated records.
    const match=(path,base)=>folder?path.startsWith(base+'/'):path===base;
    for(const area of ['references','annotations','results'])for(const note of lib.markdown(area)){
      if(this.stopped||file.path!==destination)return;
      const path=note.path;
      const read=async()=>parseYaml((await vault.read(note)).match(yamlHeader)?.[1]||'')||{};
      const cached=this.plugin.fields(note);
      const m=cached?.source_pdf?cached:await read(),pdf=m?.source_pdf;
      if(!scope.paperPDF(pdf)||!scope.ownsNote(path,m)||!lib.validSources(m))continue;
      const from=match(pdf,oldPath)?pdf:match(pdf,destination)?oldPath+pdf.slice(destination.length):null;
      if(!from||!scope.paperPDF(from))continue;
      const to=destination+from.slice(oldPath.length),target=vault.getAbstractFileByPath(to);
      if(!scope.paperPDF(to)||scope.isPrivatePath(from)!==scope.isPrivatePath(to)||
         !lib.current(target,to)||!folder&&target!==file)continue;
      const version=this.states[to]?.version;
      const eligible=fields=>(fields.source_pdf===from||fields.source_pdf===to)&&
        (!version||!fields.source_sha256||fields.source_sha256===version);
      if(!eligible(m))continue;
      const convert=value=>{
        if(Array.isArray(value))return value.map(convert);
        if(typeof value!=='string')return value;
        const prefix=value.match(/^!?\[\[/)?.[0]||'',rest=value.slice(prefix.length);
        if(!rest.startsWith(from))return value;
        const suffix=rest.slice(from.length);
        return !suffix||suffix.startsWith('#')||prefix&&/^[|\]]/.test(suffix)?prefix+to+suffix:value;
      };
      const current=()=>!this.stopped&&lib.current(note,path)&&lib.current(target,to);
      const needsUpdate=fields=>{
        if(!eligible(fields)||!scope.ownsNote(path,fields)||!lib.validSources(fields))return false;
        const preview={...fields};rewriteSourceFields(preview,convert);
        return !same(preview,fields);
      };
      const update=async()=>{
        if(!current())return;
        await this.flushNote(note);
        if(!current())return;
        await guard.processFrontMatter(note,fields=>{
          if(!current()||!eligible(fields)||!scope.ownsNote(path,fields))
            throw Error('The paper or its note changed during the move. Check source links.');
          rewriteSourceFields(fields,convert);
        });
      };
      if(!needsUpdate(m))continue;
      await update();
      checks.push(async()=>{
        if(!current()||!needsUpdate(await read()))return;
        await update();
        if(current()&&needsUpdate(await read()))throw Error('Paper moved. Check the source links in '+path+'.');
      });
    }
    // The host can finish writing its wikilink changes after our property edit.
    // Re-read the saved header and retry only still-stale fields on the same note.
    if(checks.length){
      await new Promise(resolve=>setTimeout(resolve,250));
      for(const verify of checks)await verify();
    }
  }
  async renamed(file,oldPath,bulk=this.plugin.naming?.applying,destination=file.path){
    this.invalidateMovedMark(file,oldPath);
    // Keep path indexes current during staging. The naming transaction owns note and history edits.
    const lib=discover(this.plugin);
    if(!lib.scope.contains(oldPath)||!lib.scope.contains(destination))return;
    const folder=!file.extension,renames=[];
    this.checkRename(oldPath,destination,{folder});
    const move=path=>path===oldPath?destination:folder&&path.startsWith(oldPath+'/')?destination+path.slice(oldPath.length):path;
    // Finish every in-memory move before an editor write can yield or fail.
    for(const [path,link] of Object.entries({...this.links})){
      const next=move(path);
      if(next!==path){
        delete this.links[path];link.note=next;this.links[next]=link;
        if(!bulk&&link.status==='active'&&lib.annotationPath(path)&&lib.annotationLink(link))renames.push([path,{...link}]);
      }
      const pdf=move(link.pdf);
      link.pdf=pdf;
    }
    for(const group of [this.states,this.owner.data.pdfRevisions,this.owner.data.pdfContentVersions])for(const [path,value] of Object.entries({...group})){const next=move(path);if(next!==path){delete group[path];group[next]=value;}}
    for(const [key,link] of Object.entries(this.pending)){
      link.note=move(link.note);link.pdf=move(link.pdf);
      if(key!==link.note){delete this.pending[key];this.pending[link.note]=link;}
    }
    if(!bulk)for(const record of this.owner.data.annotationDeletionHistory){const {note,pdf}=record.link;
      record.link.note=move(note);record.link.pdf=move(pdf);
      if(record.link.note!==note||record.link.pdf!==pdf)record.pathRevision=(record.pathRevision||0)+1;}
    const folders=this.owner.data.annotationPaperFolders || {};
    for(const [path,entry] of Object.entries({...folders})){
      const next=move(path),pdf=move(entry.pdf);
      entry.pdf=pdf;
      if(path!==next){delete folders[path];folders[next]=entry;}
    }
    for(const [path,body] of Object.entries({...this.owner.data.annotationNoteBodies})){const next=move(path);if(next!==path){delete this.owner.data.annotationNoteBodies[path];this.owner.data.annotationNoteBodies[next]=body;}}
    try{
      if(!bulk&&(folder||lib.scope.paperPDF(oldPath)))
        await this.refreshPaperPaths(file,oldPath,destination,folder);
      // The result stores a plain path in YAML. Obsidian's wikilink updater
      // cannot follow it, and Undo needs the new path to refresh the PDF ID.
      for(const [from,link] of renames){
        if(this.stopped||file.path!==destination)break;
        const note=this.app.vault.getAbstractFileByPath(link.note);
        if(!lib.current(note,link.note)||!folder&&note!==file)continue;
        if(await this.refreshResultLinks(note,link,link,from))
          new Notice('Comment renamed. Some result links could not be updated. Check the source annotation.');
      }
    }finally{await this.save();}
  }
  async idle(){
    // Excludes the current caller; suitable for commands and deterministic tests.
    for(let i=0;i<8;i++){const jobs=[...this.jobs,...this.owner.queues.values()];if(!jobs.length)break;await Promise.allSettled(jobs);}
    await this.owner.saving;
  }
};
