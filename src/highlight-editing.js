const libraryWrites=require('./library-writes');
const discover=require('./library-discovery');
const {Modal,Setting,Notice,loadPdfJs,parseYaml}=require('obsidian');
const Geometry=require('./highlight-geometry');
function sameShape(a,b){
 const ordered=rects=>Geometry.union(rects).sort((x,y)=>x[1]-y[1]||x[0]-y[0]);
 a=ordered(a);b=ordered(b);
 return a.length===b.length&&a.every((r,i)=>r.every((v,j)=>Math.abs(v-b[i][j])<.02));
}
function readShape({dict}){
 const context=dict.context;
 const quads=(dict.lookup?.(context.obj('QuadPoints'))??dict.get(context.obj('QuadPoints')))?.asArray?.().map(n=>n.asNumber())||[];
 return {quads,rects:Geometry.fromQuads(quads),nm:(dict.lookup?.(context.obj('NM'))??dict.get(context.obj('NM')))?.decodeText?.()||null};
}
const sameQuads=(a,b)=>a.length===b.length&&a.every((value,i)=>Math.abs(value-b[i])<.000001);
class ChooseHighlight extends Modal{
 constructor(service,selection,notes){super(service.app);this.service=service;this.passage=selection;this.notes=notes;}
 onOpen(){
  this.modalEl.addClass('research-dialog');this.titleEl.setText('Adjust highlight');
  this.contentEl.createEl('p',{text:this.notes.length>1?'Choose which highlight to extend.':'Extend the highlight to the full selection?'});
  for(const candidate of this.notes)new Setting(this.contentEl).setName(candidate.label).addButton(button=>button.setButtonText('Extend to selection').onClick(()=>this.service.plugin.run(async()=>{
   if(this.saving)return;
   this.saving=true;button.setDisabled(true);
   try{await this.service.extendCandidate(this.passage,candidate);this.close();}
   finally{this.saving=false;button.setDisabled(false);}
  })));
 }
 onClose(){this.contentEl.empty();}
}
module.exports=class HighlightEditing{
 constructor(flow){this.flow=flow;this.plugin=flow.plugin;this.app=flow.app;}
 validOperation(op){
  const lib=discover(this.plugin);
  return lib.annotationPDF(op.pdf)&&(!op.note||lib.annotationPath(op.note))&&
   [op.oldExcerpt,op.excerpt].every(path=>!path||lib.scope.under(path,'assets'));
 }
 async fields(note,result=false){
  const lib=discover(this.plugin);
  if(result?!lib.scope.under(note?.path,'results')||!note.path.endsWith('.md'):!lib.annotationPath(note?.path))throw Error('Choose a library annotation.');const raw=await this.app.vault.read(note);return parseYaml(raw.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1]||'')||{};}
 async flushReadyNote(note){for(const leaf of this.app.workspace.getLeavesOfType('markdown').filter(l=>l.view.file===note&&l.view.getMode?.()==='source')){const raw=leaf.view.editor?.getValue()||'',m=parseYaml(raw.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1]||'')||{};if(!m.source_pdf)throw Error('The source-note editor is loading or its source metadata was removed. Open the note before retrying.');}await this.plugin.pdfAnnotations.deletions.flushNote(note);}
 onload(){
  this.plugin.pdfAnnotations.data.highlightUpdateOperations ||= {};
  this.plugin.addCommand({id:'finish-highlight-updates',name:'Finish pending highlight updates',callback:()=>this.plugin.run(()=>this.recoverAll(true))});
  this.plugin.registerEvent(this.app.vault.on('rename',(file,old)=>{if(discover(this.plugin).scope.contains(old)&&discover(this.plugin).scope.contains(file.path)&&this.renamePending(file,old))this.plugin.run(()=>this.save());}));
  this.app.workspace.onLayoutReady(()=>{
   if(this.flow.closed||this.plugin.disposed)return;
   this.plugin.run(async()=>{
    await this.plugin.pdfAnnotations.deletions.ready;
    if(this.flow.closed)return;
    await this.flow.organizationReady;
    if(!this.flow.closed&&!this.plugin.disposed)await this.recoverAll(false);
   });
  });
  this.plugin.addCommand({id:'adjust-highlight',name:'Adjust highlight',checkCallback:checking=>{
   const note=this.app.workspace.getActiveFile(),selection=this.activeSelection();
   const linked=this.flow.isAnnotation(note)&&this.canAdjust(note);
   if(!linked&&!selection)return false;
   if(!checking)this.plugin.run(()=>this.adjust({note:linked?note:null,selection}));
   return true;
  }});
 }
 renamePending(file,old){let changed=false;for(const op of Object.values(this.operations)){for(const key of ['pdf','note','oldExcerpt','excerpt'])if(op[key]===old||op[key]?.startsWith(old+'/')){op[key]=file.path+op[key].slice(old.length);changed=true;}const link=op.selection?.sourceLink;if(link&&(link===old||link.startsWith(old+'/')||link.startsWith(old+'#'))){op.selection.sourceLink=file.path+link.slice(old.length);changed=true;}}return changed;}
 get operations(){return this.plugin.pdfAnnotations.data.highlightUpdateOperations ||= {};}
 async save(){await this.plugin.pdfAnnotations.deletions.save();this.app.workspace.trigger('research-library-highlight-update');}
 pendingFor(note){return Object.values(this.operations).find(op=>op.note===note.path)||null;}
 async recoverAll(notify=false){let completed=0,blocked=0;for(const op of Object.values(this.operations)){if(this.flow.closed)break;if(!this.validOperation(op))continue;try{await (this.queue=(this.queue||Promise.resolve()).catch(()=>{}).then(()=>this.finishOperation(op)));completed++;}catch{blocked++;}}if(notify)new Notice(blocked?'Highlight update paused. Restore its source or retry after resolving the problem.':completed?'Highlight updates finished.':'No pending highlight updates.');return {completed,blocked};}
 activeSelection(){
  const selected=this.flow.readSelection();if(selected)return selected;
  const recent=this.flow.lastSelection;
  return recent&&Date.now()-recent.at<15000&&this.flow.activePdf()?.view.file===recent.file?recent:null;
 }
 async choose(selection=this.activeSelection()){
  if(!selection?.rects?.length)throw Error('Select the full passage in the PDF, including the highlight you want to extend.');
  const candidates=await this.extensionCandidates(selection);
  if(!candidates.length)throw Error('Select a larger passage that includes an existing highlight on this page.');
  if(candidates.length===1)return this.extendCandidate(selection,candidates[0]);
  new ChooseHighlight(this,selection,candidates).open();
 }
 canAdjust(note){
  const deletion=this.plugin.pdfAnnotations.deletions,link=deletion.links[note.path];
  return link?.status==='active'&&deletion.locate(deletion.states[link.pdf],link)?.subtype==='/Highlight';
 }
 noteFor(source,version,notes=this.flow.paperNotes(source.file.path,version)){
  return notes.find(note=>{
   const m=this.plugin.fields(note),name=m.pdf_annotation_nm||m.annotation_external_id;
   if(Number(m.source_page)!==source.page)return false;
   return source.annotationNm||name?name===source.annotationNm:!!source.annotationId&&String(m.annotation_id)===String(source.annotationId)&&
    source.rect?.length===4&&m.annotation_rect?.length===4&&source.rect.every((v,i)=>Math.abs(v-m.annotation_rect[i])<.15);
  });
 }
 async extensionCandidates(selection,requireGrowth=false){
  const owner=this.plugin.pdfAnnotations,version=await owner.versionFor(selection.file),candidates=[];
  const state=await owner.deletions.inspect(selection.file);
  if(owner.deletions.versionForState(selection.file,state)!==version)throw Error('The source PDF changed. Select the passage again.');
  const marks=state.annotations.filter(a=>a.page===selection.page&&a.subtype==='/Highlight');
  if(!marks.length)return candidates;
  const path=selection.file.path;
  // Read all candidate geometry from one document. Reshape still rechecks the
  // chosen mark and file revision separately before editing the PDF.
  const shapes=await owner.install().read(selection.file,doc=>{
   const page=doc.getPage(selection.page-1);
   return marks.map(mark=>{
    try{
     const found=owner.find(page,mark.id,mark.nm);
     return found?readShape(found).rects:[];
    }catch{return [];}
   });
  });
  if(selection.file.path!==path)throw Error('The source PDF moved. Select the passage again.');
  let notes;
  for(const [index,mark] of marks.entries()){
   const rs=shapes[index];
   if(!rs.length||!Geometry.covers(selection.rects,rs)||requireGrowth&&Geometry.covers(rs,selection.rects,.05))continue;
   const source={file:selection.file,page:selection.page,annotationId:mark.id,annotationNm:mark.nm,rect:mark.rect,revision:state.currentHash};
   notes??=this.flow.paperNotes(path,version);
   const note=this.noteFor(source,version,notes);
   candidates.push({source,note,label:note?(this.plugin.fields(note).annotation_title||note.basename):'Highlight '+(index+1)+' on page '+selection.page});
  }
  return candidates;
 }
 async adjust({source=null,selection=null,note=null}={}){
  if(note&&selection){
   const m=await this.fields(note);
   if(selection.file.path!==m.source_pdf||selection.page!==Number(m.source_page))selection=null;
  }
  if(selection?.rects?.length){
   const candidates=(await this.extensionCandidates(selection,true)).filter(candidate=>!note||candidate.note===note);
   if(candidates.length){new ChooseHighlight(this,selection,candidates).open();return;}
   if(!note&&!source)throw Error('Select a larger passage that includes the full existing highlight.');
  }
  if(source){
   const owner=this.plugin.pdfAnnotations,state=await owner.deletions.inspect(source.file);
   const mark=state.annotations.find(a=>a.page===source.page&&a.id===source.annotationId&&a.subtype==='/Highlight');
   if(!mark||source.rect&&!source.rect.every((v,i)=>Math.abs(v-mark.rect?.[i])<.15)){
    throw Error('The PDF highlight changed. Reopen the PDF and choose it again.');
   }
   source={...source,annotationNm:mark.nm,rect:mark.rect,revision:state.currentHash};
   note ||= this.noteFor(source,owner.deletions.versionForState(source.file,state));
  }
  if(note){
   return this.savedSelection(await this.fields(note))?this.realign(note):this.uniform(note);
  }
  if(source)return this.reshape(source);
  throw Error('Choose a highlight in the PDF or open its comment.');
 }
 async extendCandidate(selection,candidate){return this.reshape(candidate.source,selection,candidate.note);}
 async readHighlight(source){
  const owner=this.plugin.pdfAnnotations;
  return owner.install().read(source.file,doc=>{
   const page=doc.getPage(source.page-1),found=owner.find(page,source.annotationId,source.annotationNm);
   if(!found)throw Error('The original highlight is missing.');
   return {...readShape(found),pageBounds:Geometry.cropBounds(page)};
  });
 }
 savedSelection(m){
  const prefix=`${m.source_pdf}#page=${m.source_page}&selection=`;
  if(!m.pdf_annotation_nm||typeof m.source_text!=='string'||!m.source_text.trim()||
    typeof m.capture_source_link!=='string'||!m.capture_source_link.startsWith(prefix))return null;
  const page=Number(m.source_page);
  if(!Number.isSafeInteger(page)||page<1)return null;
  const value=m.capture_source_link.slice(prefix.length);
  if(!/^\d+,\d+,\d+,\d+$/.test(value))return null;
  const coordinates=value.split(',').map(Number);
  return coordinates.every(Number.isSafeInteger)?coordinates:null;
 }
 async realign(note){
  await this.flushReadyNote(note);
  const m=await this.fields(note),coordinates=this.savedSelection(m);
  const file=this.app.vault.getAbstractFileByPath(m.source_pdf),page=Number(m.source_page);
  if(!file||!coordinates)throw Error('This comment has no saved text selection to realign.');
  await this.plugin.openPdf(file.path+'#page='+page,note.path);
  const [first,start,last,end]=coordinates;
  let pageView,spans;
  for(let attempt=0;attempt<50;attempt++){
   const leaf=this.app.workspace.getLeavesOfType('pdf').find(l=>l.view.file===file&&l.view.containerEl.getBoundingClientRect().width>0);
   pageView=leaf?.view.viewer?.child?.getPage(page);
   const layer=pageView?.textLayer?.textLayer||pageView?.textLayer;
   spans=layer?.textDivs;
   if(spans?.[first]?.isConnected&&spans?.[last]?.isConnected)break;
   await new Promise(resolve=>setTimeout(resolve,100));
  }
  const doc=spans?.[first]?.ownerDocument;
  if(!doc||!spans?.[first]?.isConnected||!spans?.[last]?.isConnected)throw Error('Wait for the original PDF page to load, then try Adjust highlight again.');
  const position=(span,offset)=>{
   const walker=doc.createTreeWalker(span,doc.defaultView.NodeFilter.SHOW_TEXT);
   for(let node=walker.nextNode();node;node=walker.nextNode()){
    if(offset<=node.length)return [node,offset];
    offset-=node.length;
   }
   return offset===0?[span,0]:null;
  };
  const a=position(spans[first],start),b=position(spans[last],end);
  if(!a||!b)throw Error('The saved selection does not match the text on this PDF page.');
  const range=doc.createRange();range.setStart(...a);range.setEnd(...b);
  const normalize=text=>text.normalize('NFKC').replace(/\s+/g,' ').trim();
  if(normalize(range.toString())!==normalize(m.source_text))throw Error('The saved selection does not match the text on this PDF page.');
  const rects=this.flow.selectionRects(pageView,coordinates,range);
  if(!rects.length)throw Error('The selected text has no highlight geometry on this PDF page.');
  const owner=this.plugin.pdfAnnotations,revision=await owner.loadedPdfRevision(file);
  if((await owner.deletions.inspect(file)).currentHash!==revision)throw Error('The PDF is still refreshing. Reopen the original passage and try again.');
  const alignment={rects,version:m.source_sha256,sourceLink:m.capture_source_link,text:m.source_text};
  return this.reshape({file,page,annotationId:m.annotation_id,annotationNm:m.pdf_annotation_nm,revision},null,note,alignment);
 }
 async uniform(note){const m=await this.fields(note);return this.reshape({file:this.app.vault.getAbstractFileByPath(m.source_pdf),page:m.source_page,annotationId:m.annotation_id,annotationNm:m.pdf_annotation_nm||m.annotation_external_id},null,note);}
 async extend(selection,note){const m=await this.fields(note);if(m.source_pdf!==selection.file.path||Number(m.source_page)!==selection.page)throw Error('The selected passage belongs to another page.');return this.reshape({file:selection.file,page:selection.page,annotationId:m.annotation_id,annotationNm:m.pdf_annotation_nm||m.annotation_external_id},selection,note);}
 reshape(source,selection=null,note=null,aligned=null){return this.queue=(this.queue||Promise.resolve()).catch(()=>{}).then(()=>this.applyShape(source,selection,note,aligned));}
 async bindLegacyResults(note,m){
  const stable=m.pdf_annotation_nm||m.annotation_external_id;if(!stable||!m.excerpt_image)return;
  const eligible=r=>r.type==='research-result'&&!r.source_annotation_marker&&r.source_annotation===note.path&&r.source_pdf===m.source_pdf&&r.source_sha256===m.source_sha256&&Number(r.source_page)===Number(m.source_page)&&r.excerpt_image===m.excerpt_image;
  // Bind only while the original capture still matches. Never infer an older,
  // already-expanded relationship from a filename or PDF object number.
  for(const result of this.plugin.results()){
   if(!eligible(await this.fields(result,true)))continue;
   await this.flushReadyNote(result);if(!eligible(await this.fields(result,true)))continue;
   await libraryWrites(this.plugin).processFrontMatter(result,current=>{if(eligible(current))current.source_annotation_marker=stable;});
  }
 }
 async applyShape(source,selection=null,note=null,aligned=null){
  if(!source.file)throw Error('Source PDF not found.');const owner=this.plugin.pdfAnnotations;await owner.deletions.ready;
  if(source.revision&&(await owner.deletions.inspect(source.file)).currentHash!==source.revision)throw Error('The PDF changed. Select the highlight again.');
  const version=await owner.versionFor(source.file);
  note ||= this.noteFor(source,version);
  if(note)await this.flushReadyNote(note);
  const m=note?await this.fields(note):null;if(m&&m.source_sha256!==version)throw Error('The source version changed. The highlight was kept.');
  if(note&&!m?.excerpt_image)throw Error('The source snapshot is missing. The highlight was kept.');
  const {rects:previous,quads:previousQuads,nm:existingNm,pageBounds}=await this.readHighlight(source);
  if(selection&&!Geometry.covers(selection.rects,previous))throw Error('Include the entire existing highlight in your new selection.');
  const quadPoints=rects=>owner.plus.lib.highlight.geometry.rectsToQuadPoints(rects);
  if(aligned){
   if(m?.source_pdf!==source.file.path||Number(m.source_page)!==source.page||m.pdf_annotation_nm!==source.annotationNm||
    m.source_sha256!==aligned.version||m.capture_source_link!==aligned.sourceLink||m.source_text!==aligned.text){
    throw Error('The saved selection changed. Open the comment and try again.');
   }
   if(sameQuads(previousQuads,quadPoints(aligned.rects))){new Notice('The highlight already lines up with the saved text.');return {rects:previous,rect:Geometry.bounds(previous),note:note.path};}
   if(!m.excerpt_image||!(await this.app.vault.read(note)).includes(`![[${m.excerpt_image}]]`)){
    throw Error('Restore the original source image link in the comment before realigning the highlight.');
   }
  }
  let rects=aligned?.rects||Geometry.lineRects(selection?[...previous,...selection.rects]:previous);
  if(!aligned&&!selection&&!sameShape(previous,rects)){
   rects=Geometry.padTextRects(rects,pageBounds);
  }
  const rect=Geometry.bounds(rects);
  if(Object.values(this.operations).some(op=>op.pdf===source.file.path&&(op.nm&&op.nm===source.annotationNm||op.annotationId&&op.annotationId===source.annotationId)))throw Error('Finish the pending highlight update before changing this mark again.');
  const op={id:crypto.randomUUID(),pdf:source.file.path,version,page:source.page,annotationId:source.annotationId,nm:existingNm,newNm:existingNm||'research-'+crypto.randomUUID(),previous,previousQuads,nextQuads:quadPoints(rects),rects,rect,note:note?.path||null,oldExcerpt:m?.excerpt_image||null,oldCaptureKey:m?.capture_key||null,selection:selection?{text:selection.text,sourceLink:selection.sourceLink}:null,stage:'prepared'};
  this.operations[op.id]=op;await this.save();const result=await this.finishOperation(op);new Notice(aligned?'Highlight realigned.':selection?'Highlight extended. Your comment was kept.':'Highlight made uniform.');return result;
 }
 async finishOperation(op){
  if(!this.validOperation(op))throw Error('This update is outside the library.');
  if(!this.operations[op.id])return {rects:op.rects,rect:op.rect,note:op.note,alreadyCompleted:true};
  try{
   const owner=this.plugin.pdfAnnotations;await owner.deletions.ready;const file=this.app.vault.getAbstractFileByPath(op.pdf);if(!file)throw Error('The source PDF is unavailable.');if(await owner.versionFor(file)!==op.version)throw Error('The source version changed; the pending update was kept.');
   let note=op.note?this.app.vault.getAbstractFileByPath(op.note):null;
   if(op.note&&!note)throw Error('The linked note is unavailable. Restore it before finishing this update.');
   let m=note?await this.fields(note):null;if(note&&(m.source_pdf!==op.pdf||m.source_sha256!==op.version||Number(m.source_page)!==op.page))throw Error('The note now points to a different source.');
   const io=owner.install();
   const target=(doc,before)=>{
    const page=doc.getPage(op.page-1);
    const found=owner.find(page,op.annotationId,op.newNm)||(!op.nm&&owner.find(page,op.annotationId));
    if(!found)throw Error('The highlight is missing. Restore it before retrying.');
    const d=found.dict,c=d.context,shape=readShape(found);
    if(String((d.lookup?.(c.obj('Subtype'))??d.get(c.obj('Subtype'))))!=='/Highlight'||(shape.nm||op.nm)&&shape.nm!==op.newNm)
     throw Error('The highlight identity changed.');
    if(before?.annotations){
     if(!shape.nm&&before.annotations.some(a=>a.nm===op.newNm))throw Error('Ambiguous highlight identity.');
     const matches=before.annotations.filter(a=>shape.nm?a.nm===shape.nm:a.id===op.annotationId&&!a.nm);
     if(matches.length!==1||matches[0].page!==op.page||matches[0].subtype!=='/Highlight')throw Error('Ambiguous highlight identity.');
    }
    return found;
   };
   const isPrevious=shape=>op.previousQuads?sameQuads(shape.quads,op.previousQuads):sameShape(shape.rects,op.previous);
   const isUpdated=shape=>op.nextQuads?sameQuads(shape.quads,op.nextQuads):sameShape(shape.rects,op.rects);
   const verifyShape=(shape,prepared)=>{
    if(!isUpdated(shape)&&!(prepared&&isPrevious(shape)))throw Error('The highlight changed while the update was pending. Its current shape was kept.');
   };
   const current=await io.read(file,doc=>readShape(target(doc)));
   verifyShape(current,op.stage==='prepared');
   if(current.nm&&current.nm!==op.newNm)throw Error('The highlight identity changed.');
   if(op.stage==='prepared'||!current.nm){
    await io.process(file,(doc,before)=>{
     if(owner.activeVersions.get(file.path)!==op.version)throw Error('The source version changed.');
     const found=target(doc,before),shape=readShape(found);
     verifyShape(shape,op.stage==='prepared');
     if(shape.nm!==current.nm)throw Error('The highlight identity changed.');
     const dict=found.dict,c=dict.context;
     if(!shape.nm)owner.setString(dict,'NM',op.newNm);
     if(!isUpdated(shape)){
      dict.set(c.obj('QuadPoints'),c.obj(op.nextQuads||owner.plus.lib.highlight.geometry.rectsToQuadPoints(op.rects)));
      dict.set(c.obj('Rect'),c.obj(op.rect));dict.set(c.obj('CA'),c.obj(.3));dict.delete(c.obj('AP'));
     }
    });
    op.stage='pdf-saved';await this.save();
   }
   op.nm=op.newNm;
   if(note){await this.flushReadyNote(note);m=await this.fields(note);if(m.capture_key!==op.oldCaptureKey&&m.capture_key!==op.captureKey&&op.oldCaptureKey)throw Error('The note capture changed after this update was interrupted.');await this.plugin.update(note,{pdf_annotation_nm:op.nm});m=await this.fields(note);await this.bindLegacyResults(note,m);}
   if(note){
    if(!op.excerpt||!this.app.vault.getAbstractFileByPath(op.excerpt)){op.excerpt=await this.renderExcerpt(file,op);await this.save();}
    const excerpt=op.excerpt;
   // Replace only the generated source image link, preserving all research text.
   const old=`![[${op.oldExcerpt}]]`,next=`![[${excerpt}]]`,leaf=this.app.workspace.getLeavesOfType('markdown').find(l=>l.view.file===note&&l.view.getMode?.()==='source');
   const replace=raw=>{if(raw.includes(next))return raw;if(!raw.includes(old))throw Error('The source image link was edited. Your writing was kept; restore the original image link before retrying.');return raw.replace(old,next);};
   if(leaf?.view.editor){const e=leaf.view.editor,raw=e.getValue();libraryWrites(this.plugin).editorTarget(note,raw);replace(raw);const at=raw.indexOf(old);if(at>=0)e.replaceRange(next,e.offsetToPos(at),e.offsetToPos(at+old.length));await leaf.view.save();}else await libraryWrites(this.plugin).process(note,replace);
   const captureKey=op.selection?Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(`${op.version}:${op.selection.sourceLink}`)))).map(n=>n.toString(16).padStart(2,'0')).join(''):null;op.captureKey=captureKey;await this.save();
   await this.plugin.update(note,{source_quad_rects:op.rects,annotation_rect:op.rect,excerpt_image:excerpt,...(op.selection?{source_text:op.selection.text,capture_source_link:op.selection.sourceLink,capture_key:captureKey}: {})});if(captureKey)this.flow.created.set(captureKey,note.path);
   await owner.deletions.remember(note,await this.fields(note));
   }
   delete this.operations[op.id];await this.save();return {rects:op.rects,rect:op.rect,note:note?.path};
  }catch(error){op.problem=error.message||String(error);await this.save();throw Error('Highlight update pending: '+op.problem+' Use Finish pending highlight updates to retry.');}
 }
 async renderExcerpt(file,op){await loadPdfJs();discover(this.plugin).requirePDF(file,op.pdf);const bytes=await this.app.vault.readBinary(file),pdf=await window.pdfjsLib.getDocument({data:new Uint8Array(bytes),cMapPacked:true,cMapUrl:'/lib/pdfjs/cmaps/',standardFontDataUrl:'/lib/pdfjs/standard_fonts/',isEvalSupported:false}).promise;try{return await this.flow.excerpt(await pdf.getPage(op.page),op.rect,op.id.replace(/-/g,''));}finally{await pdf.destroy();}}
};
