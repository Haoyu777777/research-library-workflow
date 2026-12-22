// Result notes keep a source capture, while native PDF object IDs can change
// during Undo. Resolve against the current annotation and live PDF marker.
function compatible(result,record){const m=record?.m;return !!m&&['research-annotation','imported-annotation'].includes(m.type)&&m.source_pdf===result.source_pdf&&m.source_sha256===result.source_sha256&&Number(m.source_page)===Number(result.source_page);}
const marker=m=>String(m.pdf_annotation_nm||m.annotation_external_id||m.annotation_id||'');
function matches(result,record){return compatible(result,record)&&!!(result.source_annotation_marker?marker(record.m)===String(result.source_annotation_marker):result.excerpt_image&&record.m.excerpt_image===result.excerpt_image);}
function resolve(result,records,state,original){
 if(!result.source_annotation&&!result.excerpt_image&&!result.source_annotation_marker)return {link:original,status:'unchanged'};
 // A filename or recycled PDF object number alone cannot prove identity.
 const page=result.source_pdf+'#page='+result.source_page,eligible=records.filter(record=>matches(result,record)),exact=eligible.find(record=>record.path===result.source_annotation),options=exact?[exact]:eligible;
 if(options.length!==1)return {link:page,status:options.length>1?'ambiguous':'missing'};
 const record=options[0],m=record.m,nm=m.pdf_annotation_nm||m.annotation_external_id,markers=(state.annotations||[]).filter(a=>a.page===Number(result.source_page)&&(nm?a.nm===nm:a.id===String(m.annotation_id)));
 if(markers.length!==1)return {link:page,status:markers.length>1?'ambiguous':'missing'};
 return {link:page+'&annotation='+encodeURIComponent(markers[0].id),status:'linked',annotation:record.path,marker:markers[0].id};
}
// A reused reference path must not override a note's saved PDF identity.
function reference(source,candidates){
 const named=source.reference&&candidates.find(candidate=>candidate.path===source.reference);
 const fields=['source_pdf','source_sha256'].filter(field=>source[field]);
 if(!fields.length)return named||null;
 const exact=candidate=>fields.every(field=>candidate.m?.[field]===source[field]);
 if(named&&exact(named))return named;
 const eligible=candidates.filter(exact);
 if(eligible.length)return eligible.length===1?eligible[0]:null;
 // Legacy sources without a version can still use a named reference with incomplete metadata.
 if(named&&!source.source_sha256&&fields.every(field=>!named.m?.[field]||named.m[field]===source[field]))return named;
 return null;
}
// Snapshot for a single batch. Keep ambiguous editions in the bucket so
// reference() applies exactly the same identity rules as for one note.
function referenceLookup(candidates){
 const paths=new Map(),pdfs=new Map(),versions=new Map();
 function add(map,key,item){
  if(!key)return;
  if(!map.has(key))map.set(key,[]);
  map.get(key).push(item);
 }
 for(const item of candidates){
  if(!paths.has(item.path))paths.set(item.path,item);
  add(pdfs,item.m?.source_pdf,item);
  add(versions,item.m?.source_sha256,item);
 }
 return source=>{
  const named=source.reference&&paths.get(source.reference);
  const bucket=source.source_pdf?pdfs.get(source.source_pdf):versions.get(source.source_sha256);
  if(!bucket)return named?reference(source,[named]):null;
  if(!named||bucket.includes(named))return reference(source,bucket);
  return reference(source,[named,...bucket]);
 };
}
module.exports={matches,resolve,reference,referenceLookup};
