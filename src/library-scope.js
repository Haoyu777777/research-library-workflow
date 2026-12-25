// Logical Obsidian paths only. Containment alone never authorizes a filesystem write.
const {MARKER}=require('./setup-policy');
const {portable}=require('./desktop');
const locations=Object.freeze({
 home:'Home.md',review:'Search and review.md',help:'Help',papers:'Papers',
 drafts:'Drafts/PDFs',references:'References',draftReferences:'References/Drafts',
 annotations:'Annotations',results:'Results',notes:'Notes',proofs:'Proofs',projects:'Projects',
 citations:'Citation lists',sheets:'Projects/Review sheets',assets:'Assets',sources:'Sources',exports:'Exports',templates:'Templates',inbox:'Inbox',
});
const noteTypes=new Map([
 ['research-annotation','annotations'],['imported-annotation','annotations'],
 ['annotation-catalog','annotations'],['paper-annotation-index','annotations'],
 ['research-note','notes'],['research-result','results'],['research-project','projects'],
 ['project-review-sheet','sheets'],['research-citation-list','citations'],
]);
const initial=['papers','references','annotations','results','assets','projects'];
const below=(path,folder)=>path.startsWith(folder+'/');
function valid(path){
 return typeof path==='string'&&path.split('/').every(part=>part&&part.trim()===part&&
  !part.startsWith('.')&&portable(part)===part&&!/[\x7f\u200b\u202a-\u202e\u2066-\u2069]/.test(part));
}
function linkPath(value){
 if(typeof value!=='string')return null;
 if(/^(?:!?\[\[)/.test(value)&&!value.endsWith(']]'))return null;
 const match=value.match(/^!?\[\[([^|\]]+)(?:\|[^\]]*)?\]\]$/);
 const target=match?match[1]:value;
 if(/(?:^|\/)drafts\//i.test(target))return null;
 return target.split('#')[0];
}
function create(root,configDir,active=()=>true){
 if(root!==''&&(!valid(root)||/[#\[\]]/.test(root)))throw Error('Invalid library folder.');
 if(typeof configDir!=='string'||!configDir||configDir.includes('\\')||configDir.split('/').some(s=>!s||s==='.'||s==='..'))throw Error('Invalid configuration folder.');
 const config=configDir.normalize('NFC').toLowerCase();
 function safe(path){
  if(!valid(path))return false;
  const key=path.normalize('NFC').toLowerCase();
  return key!==config&&!below(key,config);
 }
 function path(relative){
  if(typeof relative!=='string')throw Error('Invalid library path.');
  const full=root?root+'/'+relative:relative;
  if(!safe(full))throw Error('Invalid library path.');
  return full;
 }
 function relative(full){
  if(!safe(full)||root&&(!below(full,root)||!active()))return null;
  return root?full.slice(root.length+1):full;
 }
 const paths=Object.freeze(Object.fromEntries(Object.entries(locations).map(([k,v])=>[k,path(v)])));
 const contains=full=>relative(full)!==null;
 function under(full,key){
  return Object.hasOwn(locations,key)&&contains(full)&&below(full,paths[key]);
 }
 const isReference=full=>under(full,'references')&&/\.md$/i.test(full);
 function ownsNote(full,m){
  if(!contains(full)||!/[.]md$/i.test(full))return false;
  if(full===paths.home)return m?.type==='research-home'&&m.research_library_distribution===MARKER;
  if(full===paths.review)return m?.type==='research-search';
  if(isReference(full))return importablePDF(m?.source_pdf)&&under(m.source_pdf,under(full,'draftReferences')?'drafts':'papers');
  const key=noteTypes.get(m?.type);
  return !!key&&under(full,key);
 }
 function isPrivatePath(full){
  return !contains(full)||/(?:^|\/)drafts\//i.test(full);
 }
 function isPrivate(item){
  if(!item)return false;
  for(const row of [item,item.parent]){
   if(!row)continue;
   const m=row.m||row;
   if(row.localOnly||row.type==='draft'||m.localOnly||m.local_processing_only||m.type==='research-draft'||m.type==='research-note'||
      m.source_kind==='draft'||m.record_kind==='draft'||m.recordKind==='draft')return true;
   for(const file of [row.path,row.file?.path,row.pdfPath]){
    if(file!=null&&isPrivatePath(file))return true;
   }
   for(const field of [m.source_pdf,m.source_link,m.reference,m.source_annotation,m.existingReference,m.attachment,m.attachments]){
    if(field==null||field==='')continue;
    for(const value of Array.isArray(field)?field:[field]){
     if(isPrivatePath(linkPath(value)))return true;
    }
   }
  }
  return false;
 }
 function importablePDF(full){
  const name=relative(full);
  return name!==null&&/\.pdf$/i.test(name)&&!/^(Sources|Assets|Exports|Templates|_Naming staging)\//i.test(name);
 }
 function exportKind(full){
  if(!under(full,'exports'))return null;
  const parts=full.slice(paths.exports.length+1).split('/');
  if(parts.length===1&&/^.+\.bib$/.test(parts[0]))return 'bib';
  if(parts.length!==2||root&&!(/^(?:LaTeX-\d{4}-\d\d-\d\d-[a-f0-9]{8}|.+ - \d{4}-\d\d-\d\d(?: \(\d+\))?)$/.test(parts[0])))return null;
  const name=parts[1];
  if(/^(main|print)\.tex$/.test(name)||name==='references.bib')return 'source';
  if(/^(main|print)\.pdf$/.test(name))return 'pdf';
  if(/^excerpt-\d+\.(png|jpg|jpeg)$/.test(name))return 'image';
  return null;
 }
 const paperPDF=name=>importablePDF(name)&&(under(name,'papers')||under(name,'drafts'));
 // A folder name or a matching basename is insufficient evidence of ownership.
 function pdfOwner(full,records){
  if(!importablePDF(full)||!(under(full,'papers')||under(full,'drafts')))return null;
  let owner=null;
  for(const record of records){
   if(!isReference(record.path)||record.m?.source_pdf!==full)continue;
   if(owner||record.file&&record.file.path!==record.path)return null;
   owner=record;
  }
  return owner&&['draft','reading'].includes(owner.m.record_kind)?owner:null;
 }
 // Legacy inventory entries without a classification use the reading layout.
 function draftLayout(kind='reading'){
  if(kind!=='reading'&&kind!=='draft')throw Error('Choose a document type.');
  return kind==='draft';
 }
 const paperRoot=kind=>draftLayout(kind)?paths.drafts:paths.papers;
 const referenceRoot=kind=>draftLayout(kind)?paths.draftReferences:paths.references;
 return Object.freeze({root,paths,active,initialFolders:Object.freeze(initial.map(k=>paths[k])),
  path,relative,contains,under,exportKind,paperPDF,isReference,ownsNote,isPrivatePath,isPrivate,importablePDF,pdfOwner,paperRoot,referenceRoot});
}
// Never fall back to the vault root when a folder disappears.
function inFolder(root,configDir='.obsidian',active){
 if(!root)throw Error('A library folder is required.');
 return create(root,configDir,active);
}
module.exports={dedicated:create('','.obsidian'),inFolder,forConfig:dir=>create('',dir)};
