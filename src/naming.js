const libraryWrites=require('./library-writes');
const {readJournal,writeJournal}=require('./protected-data');
const discover=require('./library-discovery');
const Desktop=require('./desktop');
const {Notice,Modal,Setting,parseYaml}=require('obsidian');
const Rules=require('./naming-rules');
const {createHash,randomUUID}=require('crypto');
const folderFs=require('fs').promises,nodePath=require('path');
const fm=m=>'---\n'+Object.entries(m).map(([k,v])=>k+': '+JSON.stringify(v)).join('\n')+'\n---\n\n';
const headerPattern=require('./front-matter');
const wikiTarget=link=>link.split(/[|#]/)[0].replace(/\\$/,'');
function frontmatter(m,raw){
 const eol=raw.match(/\r?\n/)?.[0]||'\n';
 return (raw.startsWith('\uFEFF')?'\uFEFF':'')+fm(m).slice(0,-1).replace(/\n/g,eol);
}
const metadata=raw=>parseYaml(raw.match(headerPattern)?.[1] || '') || {};
const basename=path=>path.split('/').at(-1).replace(/\.[^.]+$/,'');
const parent=path=>path.includes('/')?path.slice(0,path.lastIndexOf('/')):'';
const fold=name=>name.normalize('NFC').toLowerCase();
// Reserve portable names even on case-sensitive disks, including NFC aliases.
function namesInUse(paths=[]){
 const names=new Map();
 const add=name=>names.set(fold(name),(names.get(fold(name))||0)+1);
 for(const name of paths)add(name);
 return {add,has:name=>names.has(fold(name)),delete(name){
  const key=fold(name),count=names.get(key);
  if(count>1)names.set(key,count-1);else names.delete(key);
 }};
}
const digest=bytes=>createHash('sha256').update(typeof bytes==='string'?bytes:Buffer.from(bytes)).digest('hex');
const linkFields=['source_pdf','reference','source_annotation','source_link','capture_source_link','attachment','attachments'];
function rewriteSourceFields(fields,convert){
 const capture=fields.capture_source_link;
 for(const key of linkFields)if(fields[key]!==undefined)fields[key]=convert(fields[key]);
 if(capture!==fields.capture_source_link&&fields.capture_key&&fields.source_sha256){
  fields.capture_key=createHash('sha256').update(fields.source_sha256+':'+fields.capture_source_link).digest('hex');
 }
}
module.exports=class Naming {
 constructor(plugin){this.plugin=plugin;this.app=plugin.app;this.resultQueue=Promise.resolve();}
 onload(){this.plugin.addCommand({id:'preview-library-names',name:'Preview consistent paper and note names',callback:()=>this.plugin.run(()=>this.preview())});}
 async cleanupEmptyAnnotationFolders(completed){
  const removed=[],retained=[];
  if(discover(this.plugin).scope.root)return {removed,retained};
  if(!completed){try{completed=JSON.parse(await readJournal(this.app.vault.adapter,this.journalPath()));}catch{return {removed,retained};}}
  // A completed rename journal proves these were retired generated folders.
  // Never infer that an arbitrary empty research folder is disposable.
  if(completed.phase!=='complete'||!Array.isArray(completed.moves))return {removed,retained};
  const registry=this.plugin.pdfAnnotations.data.annotationPaperFolders||{},candidates=new Set();
  for(const move of completed.moves){if(typeof move.from!=='string'||typeof move.to!=='string')continue;const old=nodePath.posix.dirname(move.from),next=nodePath.posix.dirname(move.to),bits=old.split('/');
   if(bits.length===2&&bits[0]==='Annotations'&&bits[1]&&bits[1]!=='.'&&bits[1]!=='..'&&fold(old)!==fold(next)&&next.startsWith('Annotations/')&&!Object.keys(registry).some(name=>fold(name)===fold(old)))candidates.add(old);
  }
  const root=this.app.vault.adapter.getBasePath?.()||this.app.vault.adapter.basePath;if(!root)return {removed,retained};const realRoot=await folderFs.realpath(root);
  for(const folder of [...candidates].sort()){
   const absolute=nodePath.resolve(root,folder);if(!absolute.startsWith(nodePath.resolve(root)+nodePath.sep))continue;
   try{const stat=await folderFs.lstat(absolute),real=await folderFs.realpath(absolute);if(!stat.isDirectory()||stat.isSymbolicLink()||!real.startsWith(realRoot+nodePath.sep)){retained.push(folder);continue;}
    // Nonrecursive rmdir is atomic: any file/subfolder appearing before this
    // operation makes it fail safely instead of deleting the new contents.
    await folderFs.rmdir(absolute);removed.push(folder);
   }catch(error){if(error.code==='ENOENT')continue;if(['ENOTEMPTY','EEXIST'].includes(error.code)){retained.push(folder);continue;}throw error;}
  }
  return {removed,retained};
 }
 async ensure(folder,created){if(folder)await libraryWrites(this.plugin).ensureFolder(folder,created);}
 async refreshIndex(plan){
  const search=this.plugin.searchReview;
  for(const {from,to} of plan.moves){search.forget?.(from);search.forget?.(to);}
  for(const {file} of plan.records)await search.indexFile(file);
  search.emit();
 }
 async records(){
  const lib=discover(this.plugin),{scope}=lib,guard=libraryWrites(this.plugin);
  const rows=await Promise.all(lib.markdown().map(async file=>{
   const path=file.path;
   if(scope.root)guard.checkFile(file,path);
   const raw=await this.app.vault.read(file),m=metadata(raw);
   if(scope.root){
    guard.checkFile(file,path);
    if(!scope.ownsNote(path,m)||!lib.validSources(m))return null;
   }
   return {file,path,m,raw};
  }));
  return rows.filter(Boolean);
 }
 journalPath(){
  const root=discover(this.plugin).scope.root;
  const suffix=root?'-'+createHash('sha256').update(root).digest('hex'):'';
  const dir=this.plugin.manifest.dir||this.app.vault.configDir+'/plugins/'+this.plugin.manifest.id;
  return dir+'/naming-journal'+suffix+'.json';
 }
 async interrupted(){
  const {scope,vault}=discover(this.plugin),path=this.journalPath();
  if(!scope.root||!await vault.adapter.exists(path))return null;
  const raw=await readJournal(vault.adapter,path);
  let data;
  try{data=JSON.parse(raw);}catch{data=null;}
  if(['complete','rolled back'].includes(data?.phase))return null;
  if(data?.root!==scope.root||!Array.isArray(data.originals)||!data.originals.length||!Array.isArray(data.moves)||
     data.originals.some(row=>!Array.isArray(row)||typeof row[0]!=='string'||typeof row[1]!=='string')||
     data.moves.some(m=>typeof m?.from!=='string'||typeof m.to!=='string'||
       [m.stage,m.current].some(path=>path!=null&&typeof path!=='string')))
   return {data:{damaged:true},raw};
  return {data,raw};
 }
 async verifyOriginals(saved){
  const {scope,vault}=discover(this.plugin),guard=libraryWrites(this.plugin);
  const {data,raw}=saved,path=this.journalPath();
  if(!scope.root||scope.root!==data.root||!scope.active()||this.applying)throw Error('Check the active library first.');
  const verified=new Map(),locations=new Map();
  for(const [name,hash] of data.originals){
   if(!scope.contains(name))throw Error('Unexpected recovery source.');
   const file=Desktop.lookup(vault,name)||Desktop.lookup(vault,name.normalize('NFC'))||Desktop.lookup(vault,name.normalize('NFD'));
   if(!file||file.path.normalize()!==name.normalize()||verified.has(file))throw Error('Restore the original file at '+name);
   guard.checkFile(file,file.path);
   verified.set(file,file.path);
   locations.set(name,file.path);
   let content;
   if(scope.paperPDF(name))content=await vault.readBinary(file);
   else{
    if(!/[.]md$/i.test(name))throw Error('Unknown recovery file.');
    content=await vault.read(file);
    if(!scope.ownsNote(name,metadata(content)))throw Error('Check the original note at '+name);
   }
   if(digest(content)!==hash)throw Error('Original content does not match at '+name+'. Keep both copies and check your backup.');
  }
  for(const {to,stage,current} of data.moves)for(const name of new Set([to,stage,current])){
   if(!name)continue;
   if(!scope.contains(name))throw Error('Unexpected recovery destination.');
   const file=Desktop.lookup(vault,name)||Desktop.lookup(vault,name.normalize('NFC'))||Desktop.lookup(vault,name.normalize('NFD'));
   if(file?!verified.has(file):await vault.adapter.exists(name))throw Error('Check the remaining copy at '+name);
  }
  if(await readJournal(vault.adapter,path)!==raw||!scope.active())throw Error('The move journal changed. Wait for sync and reopen.');
  for(const [file,original] of verified)guard.checkFile(file,original);
  const moves=data.moves.map(move=>{
   if(!locations.has(move.from))throw Error('The move journal is missing an original file.');
   return {...move,current:locations.get(move.from)};
  });
  await writeJournal(vault.adapter,path,JSON.stringify({...data,moves,phase:'rolled back'}),raw);
 }
 reviewInterrupted(saved){
  const modal=new Modal(this.app);
  modal.onOpen=()=>{
   modal.titleEl.setText('Review interrupted rename');
   const el=modal.contentEl;
   if(saved.data.damaged){
    el.createEl('p',{text:'The rename journal is incomplete or unreadable. Library changes are paused. Finish syncing and reopen. If this persists, keep all copies and compare the journal and original files with your backup.'});
    return;
   }
   el.createEl('p',{text:'Research Library is paused. Finish syncing and close the other vault. Check the paths below against your backup. Keep all copies until you have restored the original files and links.'});
   const list=el.createDiv();list.style.maxHeight='42vh';list.style.overflow='auto';
   for(const item of saved.data.moves){
    list.createEl('p',{text:'Original · '+item.from});
    if(item.stage)list.createEl('div',{text:'Temporary · '+item.stage});
    list.createEl('div',{text:'Destination · '+item.to});
    if(item.current&&![item.from,item.stage,item.to].includes(item.current))
     list.createEl('div',{text:'Last known location · '+item.current});
   }
   const moved=new Set(saved.data.moves.map(m=>m.from));
   for(const [name] of saved.data.originals)if(!moved.has(name))list.createEl('p',{text:'Linked note · '+name});
   const status=el.createEl('p',{attr:{role:'status'}});
   new Setting(el).addButton(c=>c.setButtonText('Verify restored files').onClick(async()=>{
    c.setDisabled(true);
    try{await this.verifyOriginals(saved);modal.close();new Notice('Original files verified. Reopen the vault to continue.');}
    catch(e){status.setText(e.message);c.setDisabled(false);}
   })).addButton(c=>c.setButtonText('Close').onClick(()=>modal.close()));
  };
  modal.open();
 }
 async repairHistory(moves){
  const map=new Map(moves.map(move=>[move.from,move.to])),folders=new Map(moves.filter(move=>discover(this.plugin).scope.under(move.from,'annotations')).map(move=>[parent(move.from),parent(move.to)]));
  const convert=value=>{if(Array.isArray(value))return value.map(convert);if(typeof value!=='string')return value;if(map.has(value))return map.get(value);for(const [old,next] of map)if(value.startsWith(old+'#'))return next+value.slice(old.length);return value.replace(/\[\[([^\]]+)\]\]/g,(whole,link)=>{const target=wikiTarget(link);return map.has(target)?'[['+map.get(target)+link.slice(target.length)+']]':whole;});};
  let updated=0;const reserved=namesInUse(discover(this.plugin).files().map(file=>file.path));
  for(const record of this.plugin.pdfAnnotations.data.annotationDeletionHistory || []){
   const scope=discover(this.plugin).scope;
   if(scope.root&&(!scope.under(record.link?.note,'annotations')||!scope.paperPDF(record.link?.pdf)))continue;
   if(!record.body)continue;const before=JSON.stringify(record),m=metadata(record.body),originalFields=JSON.stringify(m);
   rewriteSourceFields(m,convert);
   record.link.pdf=convert(record.link.pdf);const old=record.link.note,next=map.get(old),folder=folders.get(parent(old));
   if(next)record.link.note=next;else if(folder&&record.status!=='restored'){const base=Rules.annotation(m);let n=1,path;do{path=folder+'/'+Rules.withNumber(base,n++,Desktop.room(this.app.vault,folder,'.md'))+'.md';}while(reserved.has(path));record.link.note=path;reserved.add(path);}
   const body=record.body.replace(headerPattern,''),rewritten=proseLinks(body,part=>part.replace(/\[\[([^\]]+)\]\]/g,whole=>convert(whole)));
   if(originalFields!==JSON.stringify(m)||body!==rewritten)record.body=frontmatter(m,record.body)+rewritten;
   if(JSON.stringify(record)!==before){record.pathRevision=(record.pathRevision||0)+1;updated++;}
  }
  if(updated)await this.plugin.pdfAnnotations.deletions.save();return {updated};
 }
 async repairMergeReceipts(moves){
  const map=new Map(moves.map(move=>[move.from,move.to]));let updated=0;
  for(const receipt of Object.values(this.plugin.pdfAnnotations.data.libraryMergeReceipts || {})){
   const before=JSON.stringify(receipt);for(const [source,target]of Object.entries(receipt.mapping || {}))receipt.mapping[source]=map.get(target) || target;
   for(const item of receipt.aliases || [])item.paper=map.get(item.paper) || item.paper;
   for(const item of [...(receipt.pdfEdits || []),...(receipt.records || [])])if(item.target)item.target=map.get(item.target) || item.target;
   if(JSON.stringify(receipt)!==before)updated++;
  }
  return {updated};
 }
 async group(m){const lib=discover(this.plugin);if(lib.scope.root&&!lib.validSources(m))throw Error('Choose a source inside the library.');const pdf=this.app.vault.getAbstractFileByPath(m.source_pdf);if(!pdf)return 'Unlinked notes';if(m.source_sha256){const folder=await this.plugin.annotationWorkflow.paperFolder(pdf,m.source_sha256);return folder.split('/').at(-1);}return pdf.basename;}
 async createResult(m,body,{signal}={}){const cancelled=()=>{if(signal?.aborted)throw Error('Result save cancelled.');};const task=async()=>{cancelled();const records=await this.records(),identity=m.transcription_id || m.id;if(identity){const prior=records.find(r=>r.m.type==='research-result'&&(r.m.transcription_id || r.m.id)===identity);if(prior){if(prior.m.source_pdf!==m.source_pdf||prior.m.source_sha256!==m.source_sha256)throw Error('This result identity belongs to another source.');return prior.file;}}const folder=discover(this.plugin).scope.paths.results+'/'+await this.group(m);await this.ensure(folder);const base=Rules.result(m);let n=1,path;do{path=folder+'/'+Rules.withNumber(base,n++,Desktop.room(this.app.vault,folder,'.md'))+'.md';}while(Desktop.lookup(this.app.vault,path));cancelled();return libraryWrites(this.plugin).create(path,fm(m)+body);};const job=this.resultQueue.catch(()=>{}).then(task);this.resultQueue=job;return job;}
 async planPaperMove(reference,folder){
  folder=folder.normalize('NFC');
  const vault=this.app.vault;
  await this.plugin.pdfAnnotations.deletions.idle();
  const records=await this.records(),source=records.find(record=>record.file===reference);
  if(!discover(this.plugin).scope.isReference(source?.path))throw Error('The paper note is unavailable.');
  const pdf=vault.getAbstractFileByPath(source.m.source_pdf);
  if(pdf?.extension?.toLowerCase()!=='pdf')throw Error('The paper note’s linked PDF is unavailable.');
  if(discover(this.plugin).scope.pdfOwner(pdf.path,records)!==source){
   if(!discover(this.plugin).scope.ownsNote(source.path,source.m)||!['draft','reading'].includes(source.m.record_kind))throw Error('Check the paper note and its PDF folder before moving this paper.');
   throw Error('More than one paper note links to this PDF. Resolve the duplicate before moving it.');
  }
  const kind=this.plugin.paperImport.folderKind(source.m,source.path);
  const {referenceFolder,collection}=this.plugin.paperImport.importFolders({recordKind:kind,paperFolder:folder});
  const moves=[
   {from:pdf.path,to:folder+'/'+pdf.name,kind:'PDF'},
   {from:source.path,to:referenceFolder+'/'+reference.name,kind:'Paper note'},
  ].filter(move=>move.from!==move.to);
  for(const move of moves){
   if(await vault.adapter.exists(move.to))throw Error('A file already uses the destination name. Choose another folder.');
  }
  const targets=new Set(moves.map(move=>move.from)),links={},affected=[];
  // Only the paper and notes that actually point to its old paths need rewriting.
  for(const record of records){
   const resolved={};
   for(const match of record.raw.matchAll(/!?\[\[([^\]]+)\]\]/g)){
    const link=wikiTarget(match[1]),dest=this.app.metadataCache.getFirstLinkpathDest(link,record.path);
    if(dest&&targets.has(dest.path))resolved[link]=dest.path;
   }
   if(discover(this.plugin).scope.root||record===source||Object.keys(resolved).length||[...targets].some(target=>record.raw.includes(target))){
    links[record.path]=resolved;
    affected.push(record);
   }
  }
  return {id:randomUUID(),moves,titles:[],groups:[],records:affected,links,paperMove:{source,pdf,folder,kind,collection}};
 }
 async plan(){const {scope}=discover(this.plugin);await this.plugin.pdfAnnotations.deletions.idle();const records=await this.records(),refs=records.filter(r=>discover(this.plugin).scope.isReference(r.path)&&r.m.source_pdf&&this.app.vault.getAbstractFileByPath(r.m.source_pdf)),moving=new Set([...refs.map(r=>r.path),...refs.map(r=>r.m.source_pdf)]),occupied=namesInUse(discover(this.plugin).files().map(f=>f.path).filter(p=>!moving.has(p))),moves=[],paperNames=new Map(),referenceNames=new Map();
  const allocate=(folder,base,ext)=>{let n=1,next;do{next=folder+'/'+(base==='_Comments'?(n++===1?'_Comments':'_Comments ('+(n-1)+')'):Rules.withNumber(base,n++,Desktop.room(this.app.vault,folder,'.md')))+ext;}while(occupied.has(next));occupied.add(next);return next;};
  for(const r of refs.sort((a,b)=>String(a.m.id || a.m.citekey || a.m.source_sha256 || a.path).localeCompare(String(b.m.id || b.m.citekey || b.m.source_sha256 || b.path)))){const pdf=this.app.vault.getAbstractFileByPath(r.m.source_pdf);if(!pdf)continue;if(paperNames.has(pdf.path))throw Error('Two paper records point to the same PDF. Resolve that duplicate before renaming.');let stem=Rules.paper(r.m),pdfFolder=parent(pdf.path),refFolder=parent(r.path),n=1;while(occupied.has(pdfFolder+'/'+Rules.paperStem(this.app.vault,pdfFolder,refFolder,stem,n,scope.paths.annotations)+'.pdf')||occupied.has(refFolder+'/'+Rules.paperStem(this.app.vault,pdfFolder,refFolder,stem,n,scope.paths.annotations)+'.md'))n++;stem=Rules.paperStem(this.app.vault,pdfFolder,refFolder,stem,n,scope.paths.annotations);const nextPdf=pdfFolder+'/'+stem+'.pdf',nextRef=refFolder+'/'+stem+'.md';occupied.add(nextPdf);occupied.add(nextRef);paperNames.set(pdf.path,stem);referenceNames.set(r.path,nextRef);if(pdf.path!==nextPdf)moves.push({from:pdf.path,to:nextPdf,kind:'PDF'});if(r.path!==nextRef)moves.push({from:r.path,to:nextRef,kind:'Paper note'});}
  const registry=this.plugin.pdfAnnotations.data.annotationPaperFolders || {},groups=new Map(),groupUsed=namesInUse(['Unlinked notes']),groupKey=(pdf,version)=>JSON.stringify([pdf,version]);
  for(const [folder,entry] of Object.entries(registry).filter(([path,e])=>!scope.root||scope.under(path,'annotations')&&scope.paperPDF(e?.pdf)).sort(([,a],[,b])=>a.pdf.localeCompare(b.pdf)||String(a.version).localeCompare(String(b.version)))){const stem=paperNames.get(entry.pdf) || basename(entry.pdf),base=stem;let name=base,n=2;while(groupUsed.has(name))name=Rules.withNumber(base,n++,Desktop.room(this.app.vault,scope.paths.annotations,52));groupUsed.add(name);groups.set(groupKey(entry.pdf,entry.version),{oldFolder:folder,name,pdf:entry.pdf,version:entry.version});}
  const folderName=(base,name)=>{
   const existing=Desktop.lookup(this.app.vault,base+'/'+name);
   return scope.root&&existing?.children&&parent(existing.path)===base?existing.path.split('/').pop():name;
  };
  for(const group of groups.values())group.name=folderName(scope.paths.annotations,group.name);
  const groupFor=m=>{const key=groupKey(m.source_pdf,m.source_sha256);if(!m.source_pdf)return 'Unlinked notes';if(!groups.has(key)){const base=paperNames.get(m.source_pdf) || basename(m.source_pdf);let name=base,n=2;while(groupUsed.has(name))name=Rules.withNumber(base,n++,Desktop.room(this.app.vault,scope.paths.annotations,52));groupUsed.add(name);groups.set(key,{name:folderName(scope.paths.annotations,name),pdf:m.source_pdf,version:m.source_sha256});}return groups.get(key).name;};
  // All note targets are allocated together; visible numeric suffixes resolve collisions.
  const managed=records.filter(r=>['research-annotation','imported-annotation','research-result','paper-annotation-index'].includes(r.m.type));for(const r of managed)occupied.delete(r.path);
  for(const r of managed.sort((a,b)=>String(a.m.source_pdf || '').localeCompare(String(b.m.source_pdf || ''))||(a.m.source_page || 0)-(b.m.source_page || 0)||String(a.m.annotation_external_id || a.m.pdf_annotation_nm || a.m.annotation_id || a.m.transcription_id || a.m.id || a.path).localeCompare(String(b.m.annotation_external_id || b.m.pdf_annotation_nm || b.m.annotation_id || b.m.transcription_id || b.m.id || b.path)))){let folder,base;if(r.m.type==='paper-annotation-index'){folder=scope.paths.annotations+'/'+groupFor(r.m);base='_Comments';}else if(r.m.type==='research-result'){folder=scope.paths.results+'/'+folderName(scope.paths.results,groupFor(r.m));base=Rules.result(r.m);}else{folder=scope.paths.annotations+'/'+groupFor(r.m);base=Rules.annotation(r.m);}const next=allocate(folder,base,'.md');if(next!==r.path)moves.push({from:r.path,to:next,kind:r.m.type==='research-result'?'Result':r.m.type==='paper-annotation-index'?'Comment index':'Annotation'});}
  const titles=managed.filter(r=>['research-annotation','imported-annotation'].includes(r.m.type)).map(r=>({path:r.path,before:r.m.annotation_title,after:Rules.annotationTitle(r.m)})).filter(r=>r.before!==r.after);
  const links={};for(const r of records){const resolved={};for(const match of r.raw.matchAll(/!?\[\[([^\]]+)\]\]/g)){const link=wikiTarget(match[1]),dest=this.app.metadataCache.getFirstLinkpathDest(link,r.path);if(dest)resolved[link]=dest.path;}links[r.path]=resolved;}
  return {id:randomUUID(),moves,titles,groups:[...groups.values()],records,links,summary:{papers:refs.length,moves:moves.length,titleClarifications:titles.length}};
 }
 async preview(){const plan=await this.plan(),modal=new Modal(this.app);modal.onOpen=()=>{modal.modalEl.addClass('research-dialog');modal.titleEl.setText('Consistent library names');modal.contentEl.createEl('p',{text:'Authors - Year - Title - Version. PDFs and paper notes share a name. Annotations/results use matching paper folders and page-first names. Citation keys and source-version IDs remain in metadata.'});modal.contentEl.createEl('p',{text:plan.summary.moves+' filename changes; '+plan.summary.titleClarifications+' short-title clarifications. No AI calls.'});const list=modal.contentEl.createEl('div');list.style.maxHeight='45vh';list.style.overflow='auto';for(const move of plan.moves){const row=list.createEl('p');row.createEl('code',{text:move.from});row.createEl('br');row.createSpan({text:'→ '+move.to});}new Setting(modal.contentEl).addButton(c=>c.setButtonText('Apply these names').setCta().onClick(()=>this.plugin.run(async()=>{c.setDisabled(true);try{await this.plugin.maintenance.backup();await this.apply(plan);modal.close();new Notice('Library names updated. Source contents and citation keys were preserved.');}finally{c.setDisabled(false);}}))).addButton(c=>c.setButtonText('Cancel').onClick(()=>modal.close()));};modal.open();}
 async applyFolder(plan){
  if(this.applying)throw Error('A naming update is already running.');
  const p=this.plugin,lib=discover(p),{scope,vault}=lib,guard=libraryWrites(p),ds=p.pdfAnnotations.deletions;
  const journal=this.journalPath(),map=new Map(plan.moves.map(m=>[m.from,m.to]));
  const records=new Map(plan.records.map(r=>[r.path,r])),files=new Map(),destinations=new Set();
  const origins=new Map(plan.moves.map(m=>[fold(m.from),m.from]));
  if(origins.size!==plan.moves.length)throw Error('Ambiguous source names. Resolve the duplicate first.');
  const stages=new Map(),routes=new Map(),proofs=new Map(),steps=[];
  const checkVacant=async name=>{
   if(Desktop.lookup(vault,name)||await vault.adapter.exists(name))throw Error('Destination unavailable. Choose a different name or folder.');
  };
  let prior,history,receipts;
  const moved=[],edits=[],written=[],createdFolders=[];
  let lastJournal=null;
  const save=async phase=>{
   if(!scope.active()||discover(p)!==lib)throw Error('Library changed during the move.');
   if((await vault.adapter.exists(journal)?await readJournal(vault.adapter,journal):null)!==lastJournal)
    throw Error('The naming journal changed on another device. Stop and check synchronization.');
   const text=JSON.stringify({id:plan.id,phase,root:scope.root,
    moves:plan.moves.map(m=>({...m,stage:stages.get(m.from),current:files.get(m.from)?.path||m.from})),
    originals:[...proofs],titles:plan.titles});
   // Publish only if the reviewed journal still owns this path.
   try{await writeJournal(vault.adapter,journal,text,lastJournal);}
   catch(error){
    if(!started&&phase==='moving'){
     try{
      if(await readJournal(vault.adapter,journal)===text)
       await writeJournal(vault.adapter,journal,JSON.stringify({...JSON.parse(text),phase:'rolled back'}),text);
     }catch{/* Keep the journal for manual review. */}
    }
    throw error;
   }
   lastJournal=text;
  };
  let started=false;
  this.applying=true;
  try{
   if(await vault.adapter.exists(journal)){
    lastJournal=await readJournal(vault.adapter,journal);
    let previous;try{previous=JSON.parse(lastJournal);}catch{}
    if(!['complete','rolled back'].includes(previous?.phase))throw Error('Open Library Health to check the unfinished or damaged rename journal.');
   }
   for(const leaf of lib.editors(this.app.workspace))await leaf.view.save?.();
   await ds.idle();
   prior=structuredClone(p.pdfAnnotations.data.annotationPaperFolders||{});
   receipts=structuredClone(p.pdfAnnotations.data.libraryMergeReceipts||{});
   history=structuredClone(p.pdfAnnotations.data.annotationDeletionHistory||[]);
   // Vault.rename leaves unrelated notes alone. Refuse moves that would strand
   // a known incoming link from outside the managed set.
   for(const [source,targets] of Object.entries(this.app.metadataCache.resolvedLinks||{})){
    if(!records.has(source)&&Object.keys(targets).some(path=>map.has(path)))
     throw Error('An outside note links to a moving file. Update that link first.');
   }
   for(const {from,to} of plan.moves){
    const file=vault.getAbstractFileByPath(from);
    if(!scope.contains(to))throw Error('Destination unavailable. Choose a different name or folder.');
    guard.checkFile(file,from);
    const key=fold(to),occupant=Desktop.lookup(vault,to),vacating=origins.get(key);
    if(from===to||destinations.has(key)||occupant&&occupant.path!==vacating)
     throw Error('Destination unavailable. Choose a different name or folder.');
    if(!vacating)await checkVacant(to);
    else if(!stages.has(vacating)){
     const dir=parent(vacating),ext=nodePath.posix.extname(vacating);
     const temp=dir+'/rl-move-'+randomUUID().replace(/-/g,'').slice(0,16)+ext;
     if(Desktop.room(vault,dir,ext)<basename(temp).length)throw Error('Shorten the folder path before renaming.');
     await checkVacant(temp);stages.set(vacating,temp);
    }
    destinations.add(key);
    if(scope.paperPDF(from)){
     lib.requirePDF(file,from);
     const owner=scope.pdfOwner(from,plan.records);
     if(!owner||!scope.paperPDF(to)||scope.isPrivatePath(from)!==scope.isPrivatePath(to))
      throw Error('Check the paper owner and destination before moving.');
     if(!map.has(to)&&plan.records.some(r=>scope.isReference(r.path)&&r.m.source_pdf===to))
      throw Error('A paper note already refers to this destination.');
     if(owner.m.source_sha256&&await p.pdfAnnotations.versionFor(file)!==owner.m.source_sha256)
      throw Error('The linked PDF changed versions. Review the paper before moving it.');
    }else if(!records.has(from)||!scope.ownsNote(to,records.get(from).m))
     throw Error('Choose a managed library destination.');
    files.set(from,file);
    proofs.set(from,scope.paperPDF(from)?digest(await vault.readBinary(file)):digest(records.get(from).raw));
   }
   for(const r of plan.records){
    guard.checkFile(r.file,r.path);
    if(await vault.read(r.file)!==r.raw)throw Error('A library note changed. Refresh the preview.');
    const m=metadata(r.raw);
    if(!scope.ownsNote(r.path,m)||!lib.validSources(m))throw Error('A note changed ownership.');
    const rewritten=new Set();
    const convert=v=>{
     if(Array.isArray(v))return v.map(convert);
     if(typeof v!=='string')return v;
     const path=v.split('#')[0];
     if(map.has(path))return map.get(path)+v.slice(path.length);
     return v.replace(/\[\[([^\]]+)\]\]/g,(whole,link)=>{
      const target=wikiTarget(link),next=map.get(target)||map.get(plan.links[r.path]?.[target]);
      if(next)rewritten.add(map.has(target)?target:plan.links[r.path]?.[target]);
      return next?'[['+next+link.slice(target.length)+']]':whole;
     });
    };
    const before=JSON.stringify(m);
    const rewriteLinks=text=>text.replace(/(!?\[\[)([^\]]+)(\]\])/g,(whole,open,link,close)=>{
     const target=wikiTarget(link),original=map.has(target)?target:plan.links[r.path]?.[target];
     if(!map.has(original))return whole;
     rewritten.add(original);
     return open+map.get(original)+link.slice(target.length)+close;
    }).replace(/(\]\()(<[^>]+>|(?:[^()\s]|\([^()]*\))+)(\))/g,(whole,open,link,close)=>{
     const url=link.replace(/^<|>$/g,''),path=url.split('#')[0];
     let decoded;
     try{decoded=decodeURIComponent(path);}catch{return whole;}
     const original=map.has(decoded)?decoded:this.app.metadataCache.getFirstLinkpathDest(decoded,r.path)?.path;
     const destination=map.get(original)||original;
     const movedFolder=map.has(r.path)&&parent(r.path)!==parent(map.get(r.path));
     if(!map.has(original)&&!(movedFolder&&original&&!decoded.startsWith('/')&&!/^[a-z]+:/i.test(decoded)))return whole;
     rewritten.add(original);
     const dest=nodePath.posix.relative(parent(map.get(r.path)||r.path),destination);
     return open+dest.split('/').map(s=>encodeURIComponent(s).replace(/\(/g,'%28').replace(/\)/g,'%29')).join('/')+url.slice(path.length)+close;
    });
    rewriteSourceFields(m,convert);
    if(plan.paperMove?.source===r){
     if(plan.paperMove.collection)m.collection=plan.paperMove.collection;
     else delete m.collection;
    }
    const title=plan.titles.find(t=>t.path===r.path);
    if(title){m.annotation_original_title||=m.annotation_title;m.annotation_title=title.after;m.naming_review=title.after.startsWith('Highlight — ');}
    if(!plan.paperMove&&(map.has(r.path)||title||before!==JSON.stringify(m))&&(scope.isReference(r.path)||['research-annotation','imported-annotation','research-result','paper-annotation-index'].includes(m.type)))m.naming_version=1;
    const header=r.raw.match(headerPattern)?.[0]||'';
    // Keep code examples literal, including examples of the old link syntax.
    let body=proseLinks(r.raw.slice(header.length),rewriteLinks);
    for(const target of Object.keys(this.app.metadataCache.resolvedLinks?.[r.path]||{})){
     if(map.has(target)&&!rewritten.has(target))
      throw Error('A link in '+r.path+' cannot be moved automatically. Check the link first.');
    }
    if(title)body=body.replace(/^# .+$/m,()=> '# '+title.after);
    const next=(before===JSON.stringify(m)?header:frontmatter(m,r.raw))+body;
    if(next!==r.raw){edits.push({r,next});proofs.set(r.path,digest(r.raw));}
   }
   if(!scope.active()||discover(p)!==lib)throw Error('Reopen the library before moving files.');
   // Vacate every occupied target first, including a source changing only case.
   for(const {from,to} of plan.moves){
    const temp=stages.get(from);
    if(scope.paperPDF(from))routes.set(from,guard.paperRoute(files.get(from),temp?[from,temp,to]:[from,to]));
    if(temp)steps.push({origin:from,from,to:temp});
   }
   for(const {from,to} of plan.moves)steps.push({origin:from,from:stages.get(from)||from,to});
   if(!steps.length&&!edits.length)return {moves:0,titleClarifications:0,journal};
   await save('moving');started=true;
   for(const step of steps){
    const {origin,from,to}=step,file=files.get(origin);
    await this.ensure(parent(to),createdFolders);
    await checkVacant(to);
    guard.checkFile(file,from);
    if(records.has(origin)?await vault.read(file)!==records.get(origin).raw:
       digest(await vault.readBinary(file))!==proofs.get(origin))
     throw Error('A moving file changed. Refresh the preview.');
    try{
     if(routes.has(origin))await routes.get(origin)(from,to);
     else await guard.renameFile(file,to);
    }finally{
     // A provider can report failure after the rename took effect.
     if(file.path===to)moved.push(step);
    }
    guard.checkFile(file,to);
    await ds.idle();
   }
   await save('updating links');
   for(const edit of edits){
    const {r,next}=edit;
    guard.checkFile(r.file,map.get(r.path)||r.path);
    try{
     await guard.replace(r.file,r.raw,next);
     if(await vault.read(r.file)!==next)throw Error('Could not verify the updated note. Keep the backup.');
    }
    catch(error){
     if(await vault.read(r.file)===next)written.push(edit);
     throw error;
    }
    written.push(edit);
   }
   await this.repairHistory(plan.moves);
   await this.repairMergeReceipts(plan.moves);
   const registry=p.pdfAnnotations.data.annotationPaperFolders=structuredClone(prior);
   for(const entry of Object.values(registry))if(map.has(entry.pdf))entry.pdf=map.get(entry.pdf);
   for(const group of plan.groups){
    if(group.oldFolder)delete registry[group.oldFolder];
   }
   for(const group of plan.groups)registry[scope.paths.annotations+'/'+group.name]={pdf:map.get(group.pdf)||group.pdf,version:group.version};
   await ds.save();await ds.idle();
   for(const r of plan.records)if(map.has(r.path)||edits.some(e=>e.r===r))await p.searchReview.indexFile(r.file);
   p.searchReview.emit();await save('complete');
   return {moves:plan.moves.length,titleClarifications:plan.titles.length,journal};
  }catch(error){
   if(!started)throw error;
   try{
    for(const {r,next} of written.reverse()){
     await guard.replace(r.file,next,r.raw);
     if(await vault.read(r.file)!==r.raw)throw Error('Could not verify the original note.');
    }
    for(const {origin,from,to} of moved.reverse()){
     const file=files.get(origin);guard.checkFile(file,to);
     await checkVacant(from);
     if(routes.has(origin))await routes.get(origin)(to,from);
     else await guard.renameFile(file,from);
     await ds.idle();
    }
    p.pdfAnnotations.data.annotationPaperFolders=prior;
    p.pdfAnnotations.data.libraryMergeReceipts=receipts;
    restoreRevisions(history,p.pdfAnnotations.data.annotationDeletionHistory);
    p.pdfAnnotations.data.annotationDeletionHistory=history;
    await ds.save();await ds.idle();
    await guard.removeCreatedFolders(createdFolders);
    await this.refreshIndex(plan);
    // A provider can change the path and then reject the rename. The list
    // of completed steps alone cannot establish that rollback succeeded.
    for(const [name,hash] of proofs){
     const file=files.get(name)||records.get(name).file;
     guard.checkFile(file,name);
     const content=scope.paperPDF(name)?await vault.readBinary(file):await vault.read(file);
     if(digest(content)!==hash)throw Error('Original contents changed during rollback.');
    }
    for(const name of proofs.keys())guard.checkFile(files.get(name)||records.get(name).file,name);
    await save('rolled back');
   }catch{
    await save('recovery needed').catch(()=>{});
    throw Error('Move interrupted. Keep the naming journal and backup. Reopen the vault to review the paths. '+error.message);
   }
   throw Error('Original paths restored. '+error.message);
  }finally{this.applying=false;}
 }
 async apply(plan){
  // Obsidian registers new paths in NFC. Keep source identities and the
  // caller's preview intact, and journal the spelling we actually request.
  plan={...plan,moves:plan.moves.map(move=>({...move,to:move.to.normalize('NFC')}))};
  if(discover(this.plugin).scope.root)return this.applyFolder(plan);
  if(this.applying)throw Error('A naming update is already running.');
  const {vault}=this.app,guard=libraryWrites(this.plugin),ds=this.plugin.pdfAnnotations.deletions;
  const files=new Map(),originals=new Map(),positions=new Map(),pdfHashes=new Map(),stages=new Map();
  const registryBefore=JSON.parse(JSON.stringify(this.plugin.pdfAnnotations.data.annotationPaperFolders||{}));
  const historyBefore=JSON.parse(JSON.stringify(this.plugin.pdfAnnotations.data.annotationDeletionHistory||[]));
  const receiptsBefore=JSON.parse(JSON.stringify(this.plugin.pdfAnnotations.data.libraryMergeReceipts||{}));
  const journalPath=this.journalPath(),map=new Map(plan.moves.map(m=>[m.from,m.to]));
  const createdFolders=[],touched=new Set();
  const rename=async(file,from,to)=>{
   guard.checkFile(file,from);
   try{await guard.renameFile(file,to);}
   finally{
    // Keep the path actually registered by FileManager, even on a late
    // provider error. Never silently follow a subsequent external move.
    if(file.path===to||parent(file.path)===parent(to))positions.set(file,file.path);
   }
   await ds.idle();
   guard.checkFile(file,to);
  };
  const checkPdfs=async()=>{
   for(const [file,hash] of pdfHashes){
    guard.checkFile(file,positions.get(file));
    if(digest(await vault.readBinary(file))!==hash)throw Error('The PDF changed during the move. Keep both copies.');
    guard.checkFile(file,positions.get(file));
   }
  };
  this.applying=true;
  let phase='staging',changed=false;
  let lastJournal=null;
  const write=async()=>{
   const text=JSON.stringify({id:plan.id,phase,moves:plan.moves.map(m=>({...m,current:files.get(m.from)?.path||m.from})),titles:plan.titles},null,2);
   await writeJournal(this.app.vault.adapter,journalPath,text,lastJournal);
   lastJournal=text;
  };
  try{
   if(await this.app.vault.adapter.exists(journalPath)){
    let journal;
    try{lastJournal=await readJournal(this.app.vault.adapter,journalPath);journal=JSON.parse(lastJournal);}
    catch{throw Error('The naming journal could not be read. Keep it and the _Naming staging folder for recovery before moving papers.');}
    if(!['complete','rolled back'].includes(journal?.phase)){
     throw Error('A previous naming update is unfinished. Keep the naming journal and _Naming staging folder for recovery before moving papers.');
    }
   }
   for(const leaf of discover(this.plugin).editors(this.app.workspace))if(typeof leaf.view.save==='function')await leaf.view.save();await this.plugin.pdfAnnotations.deletions.idle();
   const relocation=plan.paperMove;
   if(relocation){
    const {source,pdf,folder,kind}=relocation,current=metadata(await this.app.vault.read(source.file));
    if(source.file.path!==source.path||current.source_pdf!==source.m.source_pdf||current.source_sha256!==source.m.source_sha256||this.app.vault.getAbstractFileByPath(current.source_pdf)!==pdf||this.plugin.paperImport.folderKind(current)!==kind){
     throw Error('The paper changed while preparing the move. Open Move to folder again.');
    }
    this.plugin.paperImport.importFolders({recordKind:kind,paperFolder:folder});
    if(current.source_sha256&&await this.plugin.pdfAnnotations.versionFor(pdf)!==current.source_sha256){
     throw Error('The linked PDF changed versions. Review the paper before moving it.');
    }
   }
   for(const {from} of plan.moves){
    const file=vault.getAbstractFileByPath(from);
    if(!file||file.extension===undefined)throw Error('A file changed since the naming preview. Refresh the preview.');
    guard.checkFile(file,from);
    files.set(from,file);positions.set(file,from);
    if(file.extension.toLowerCase()==='pdf')pdfHashes.set(file,digest(await vault.readBinary(file)));
   }
   for(const record of plan.records){const raw=await this.app.vault.read(record.file),current=metadata(raw);if(record.file.path!==record.path||this.app.vault.getAbstractFileByPath(record.path)!==record.file||raw!==record.raw||discover(this.plugin).scope.isReference(record.path)&&Rules.paper(current)!==Rules.paper(record.m)||['research-annotation','imported-annotation','research-result'].includes(record.m.type)&&['source_pdf','source_sha256','source_page','annotation_title','title','kind'].some(key=>JSON.stringify(current[key])!==JSON.stringify(record.m[key])))throw Error('Paper or note metadata changed since the preview. Refresh the preview.');originals.set(record.path,raw);}
   const staging='_Naming staging/'+plan.id;
   await this.ensure(staging,createdFolders);await write();
   for(const [from,file] of files){
    const temp=staging+'/'+String(stages.size+1).padStart(4,'0')+'.'+file.extension;
    stages.set(from,temp);changed=true;
    await rename(file,from,temp);
    await write();
   }
   phase='moving';await write();
   for(const {from,to} of plan.moves){
    await this.ensure(parent(to),createdFolders);
    if(vault.getAbstractFileByPath(to))throw Error('A destination appeared after the preview: '+to);
    await rename(files.get(from),stages.get(from),to);
    await write();
   }
   await checkPdfs();
   const transitions=new Map(map);
   for(const [from,temp] of stages)transitions.set(temp,map.get(from));
   const convert=(value,source)=>{if(typeof value==='string'){if(transitions.has(value))return transitions.get(value);for(const [old,next] of transitions)if(value.startsWith(old+'#'))return next+value.slice(old.length);return value.replace(/\[\[([^\]]+)\]\]/g,(whole,link)=>{const target=wikiTarget(link);const resolved=this.app.metadataCache.getFirstLinkpathDest(target,source)?.path,next=transitions.get(target)||([...map.values()].includes(resolved)?resolved:null);return next?'[['+next+link.slice(target.length)+']]':whole;});}if(Array.isArray(value))return value.map(v=>convert(v,source));return value;};
   phase='updating links';await write();changed=true;for(const record of plan.records){const file=this.app.vault.getAbstractFileByPath(map.get(record.path) || record.path);if(!file||file!==record.file)throw Error('A paper note disappeared during naming.');touched.add(record);if(discover(this.plugin).scope.isReference(record.path)||['research-annotation','imported-annotation','research-result','paper-annotation-index'].includes(record.m.type))await libraryWrites(this.plugin).processFrontMatter(file,m=>{rewriteSourceFields(m,value=>convert(value,record.path));
    if(plan.paperMove?.source.path===record.path){
     const collection=plan.paperMove.collection;
     if(collection)m.collection=collection;
     else delete m.collection;
    }
    const title=plan.titles.find(t=>t.path===record.path);if(title){m.annotation_original_title ||= m.annotation_title;m.annotation_title=title.after;m.naming_review=title.after.startsWith('Highlight — ');}if(!plan.paperMove)m.naming_version=1;});
    await libraryWrites(this.plugin).process(file,raw=>{const clarification=plan.titles.find(t=>t.path===record.path);if(clarification)raw=raw.replace(/^# .+$/m,()=>'# '+clarification.after);return proseLinks(raw,part=>part.replace(/(!?\[\[)([^\]]+)(\]\])/g,(whole,open,link,close)=>{const target=wikiTarget(link),resolved=plan.links[record.path]?.[target],next=map.get(target) || map.get(resolved);return next?open+next+link.slice(target.length)+close:whole;}));});}
   await this.repairHistory(plan.moves);await this.repairMergeReceipts(plan.moves);const registry=this.plugin.pdfAnnotations.data.annotationPaperFolders ||= {};for(const group of plan.groups){const next='Annotations/'+group.name,old=group.oldFolder;if(old&&old!==next)delete registry[old];registry[next]={pdf:map.get(group.pdf) || group.pdf,version:group.version};}await this.plugin.pdfAnnotations.deletions.save();await this.plugin.pdfAnnotations.deletions.idle();
   for(const record of plan.records){const file=this.app.vault.getAbstractFileByPath(map.get(record.path) || record.path);if(file)await this.plugin.searchReview.indexFile(file);}
   this.plugin.searchReview.emit();
   for(const [from,file] of files)guard.checkFile(file,map.get(from));
   phase='complete';await write();
   await this.cleanupEmptyAnnotationFolders({phase,moves:plan.moves}).catch(error=>console.warn('Research Library folder cleanup:',error));
   // Remove only now-empty managed directories; never remove user files.
   for(const path of [staging,'_Naming staging']){
    const folder=this.app.vault.getAbstractFileByPath(path);
    if(folder)await libraryWrites(this.plugin).removeStaging(folder).catch(()=>{});
   }
   return {moves:plan.moves.length,titleClarifications:plan.titles.length,journal:journalPath};
  }catch(error){
   if(!changed){await guard.removeCreatedFolders(createdFolders);throw error;}
   let rollbackError;
   try{
    const recovery='_Naming staging/'+plan.id+'/rollback',returning=new Map();
    await ds.idle();
    await checkPdfs();
    await this.ensure(recovery,createdFolders);
    for(const [old,file] of files){
     const current=positions.get(file);
     guard.checkFile(file,current);
     if(current===old)continue;
     const temp=recovery+'/'+(returning.size+1)+'.'+file.extension;
     await rename(file,current,temp);
     returning.set(old,temp);
    }
    for(const [old,temp] of returning){
     await this.ensure(parent(old));
     if(vault.getAbstractFileByPath(old))throw Error('The original name is occupied: '+old);
     await rename(files.get(old),temp,old);
    }
    for(const record of touched){const file=this.app.vault.getAbstractFileByPath(record.path);if(file!==record.file)throw Error('The original note was replaced during rollback.');const original=metadata(originals.get(record.path) || record.raw),clarification=plan.titles.find(t=>t.path===record.path);if(discover(this.plugin).scope.isReference(record.path)||['research-annotation','imported-annotation','research-result','paper-annotation-index'].includes(original.type))await libraryWrites(this.plugin).processFrontMatter(file,m=>{for(const key of [...linkFields,'capture_key','collection','naming_version','annotation_original_title','naming_review']){if(original[key]!==undefined)m[key]=original[key];else delete m[key];}if(clarification&&m.annotation_title===clarification.after)m.annotation_title=clarification.before;});await libraryWrites(this.plugin).process(file,raw=>{if(clarification)raw=raw.replace(/^# [^\r\n]+/m,line=>line==='# '+clarification.after?'# '+clarification.before:line);return proseLinks(raw,part=>part.replace(/(!?\[\[)([^\]]+)(\]\])/g,(whole,open,link,close)=>{const target=wikiTarget(link),old=[...map].find(([,next])=>next===target)?.[0];return old?open+old+link.slice(target.length)+close:whole;}));});}
    this.plugin.pdfAnnotations.data.annotationPaperFolders=registryBefore;restoreRevisions(historyBefore,this.plugin.pdfAnnotations.data.annotationDeletionHistory);this.plugin.pdfAnnotations.data.annotationDeletionHistory=historyBefore;this.plugin.pdfAnnotations.data.libraryMergeReceipts=receiptsBefore;await this.plugin.pdfAnnotations.deletions.save();await this.plugin.pdfAnnotations.deletions.idle();await libraryWrites(this.plugin).removeCreatedFolders(createdFolders);
    // FileManager can shorten a link even when moving a PDF back. Reverse
    // only an equivalent spelling, never a changed destination or prose.
    for(const {path,file} of plan.records){
     guard.checkFile(file,path);
     const original=originals.get(path),raw=await vault.read(file);
     if(raw===original)continue;
     const canonical=text=>proseLinks(text,part=>part.replace(/(!?\[\[)([^\]]+)(\]\])/g,(whole,open,link,close)=>{
      const name=wikiTarget(link),target=files.get(name)||this.app.metadataCache?.getFirstLinkpathDest?.(name,path);
      if(!target||files.get(target.path)!==target||vault.getAbstractFileByPath(target.path)!==target)return whole;
      return open+target.path+link.slice(name.length)+close;
     }));
     if(canonical(raw)!==canonical(original))throw Error('A note changed during rollback. The newer text was kept.');
     guard.checkFile(file,path);
     await guard.replace(file,raw,original);
    }
    await this.refreshIndex(plan);
    await checkPdfs();
    for(const {path,file} of plan.records){
     guard.checkFile(file,path);
     if(await vault.read(file)!==originals.get(path))throw Error('A note changed during rollback.');
    }
    for(const [name,file] of files)guard.checkFile(file,name);
    for(const record of plan.records)guard.checkFile(record.file,record.path);
    phase='rolled back';await write();
   }catch(failure){rollbackError=failure;phase='recovery needed';await write().catch(()=>{});}throw Error('Naming update failed: '+error.message+(rollbackError?' Recovery needs the naming journal and pre-change backup.':' The original paths were restored.'));
  }finally{this.applying=false;}
 }
};
module.exports.Rules=Rules;
module.exports.rewriteSourceFields=rewriteSourceFields;

function restoreRevisions(history,current){
 const revisions=new Map((current||[]).map(r=>[r.key,r.pathRevision||0]));
 for(const r of history)if(revisions.get(r.key)>(r.pathRevision||0))r.pathRevision=revisions.get(r.key)+1;
}
function proseLinks(text,rewrite){
 let fence='',inline=0;
 return text.split('\n').map(line=>{
  const marker=line.match(/^ {0,3}(\x60{3,}|~{3,})(.*)\r?$/);
  if(fence){
   if(marker&&marker[1][0]===fence[0]&&marker[1].length>=fence.length&&!marker[2].trim())fence='';
   return line;
  }
  if(marker){fence=marker[1];inline=0;return line;}
  if(!line.trim())inline=0;
  return line.split(/(\x60+)/).map((part,i)=>{
   if(i%2){if(!inline)inline=part.length;else if(inline===part.length)inline=0;return part;}
   return inline?part:rewrite(part);
  }).join('');
 }).join('\n');
}
