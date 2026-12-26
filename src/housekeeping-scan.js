const {dedicated:Scope}=require('./library-scope');
const {createHash}=require('crypto');
const digest=data=>createHash('sha256').update(data).digest('hex');
const ignored=path=>path.split('/').some(s=>s.startsWith('.'))||/^(?:Help|Templates|Exports|Sources|_Naming staging)\//i.test(path);
const basename=path=>path.split('/').pop();
const excerpt=path=>/^Assets\/Excerpts\/.+\.(?:png|webp|jpe?g)$/i.test(path);
function* linkTargets(text){
 const pattern=/\[\[([^|\]#\n]+)|\]\(\s*/g;
 for(const match of text.matchAll(pattern)){
  let ref=match[1]?.replace(/\\$/,'');
  if(!ref){
   const start=match.index+match[0].length;
   if(text[start]==='<'){
    const end=text.indexOf('>',start+1);
    if(end<0)continue;
    ref=text.slice(start+1,end);
   }else{
    let depth=0,end=start;
    for(;end<text.length;end++){
     const c=text[end];
     if(c==='\\'){end++;continue;}
     if(c==='(')depth++;
     else if(c===')'){if(!depth)break;depth--;}
     else if(/\s/.test(c)&&!depth)break;
    }
    ref=text.slice(start,end).replace(/\\([()])/g,'$1');
   }
  }
  ref=ref.split('#')[0].trim();
  try{ref=decodeURIComponent(ref);}catch{}
  if(ref)yield ref;
 }
}
function references(text,images){
 for(const ref of linkTargets(text))if(/\.(png|webp|jpe?g)$/i.test(ref))images.add(basename(ref).toLowerCase());
  for(const m of text.matchAll(/(?:^|[\s"'<>/\[\]()|\\])([^"'<>/\[\]()|\\\n]{1,255}\.(?:png|webp|jpe?g))\b/gi)){
    const name=m[1].trim().toLowerCase();
    images.add(name);
    if(name.includes(' '))images.add(name.split(' ').pop());
  }
}
function inspect({files,notes,links,registered,protectedNames,protectedNotes,hashes,incomplete=false,scope=Scope}){
  const groups=new Map(),items=[],active=new Set(),empty=[],pdfs=[],images=[];
  let protectedCount=0;
  function add(kind,paths,detail){
    paths.sort();
    const key=digest(JSON.stringify([kind,paths.map(p=>[p,hashes.get(p)])]));
    items.push({kind,paths,detail,key});
  }
  for(const raw of notes.values())references(raw,active);
  for(const path of files){
    const relative=scope.relative(path);
    if(!relative||ignored(relative))continue;
    const hash=hashes.get(path);
    if(excerpt(relative)){images.push(path);continue;}
    const pdf=/\.pdf$/i.test(path);
    if(pdf)pdfs.push(path);
    if(notes.has(path)&&!notes.get(path).trim()){
      if(!/^(?:References|Annotations|Results|Drafts|Projects|Inbox)\//i.test(relative)&&
        ![scope.paths.home,scope.paths.review].includes(path)&&!links.has(path)&&!protectedNotes.has(path))empty.push(path);
      continue;
    }
    if(!hash||(!pdf&&!notes.has(path)))continue;
    const k=(pdf?'pdf':'md')+hash;
    if(!groups.has(k))groups.set(k,[]);
    groups.get(k).push(path);
  }
  for(const group of groups.values())if(group.length>1)add('duplicates',group,'Identical file contents. Compare the locations and links before deciding which to keep.');
  if(!incomplete){
    for(const path of empty)add('empty',[path],'Blank note with no detected incoming links.');
    for(const path of pdfs)if(!registered.has(path)&&!scope.under(path,'drafts')&&!/^Drafts\//i.test(scope.relative(path)))
      add('pdf',[path],links.has(path)?'Linked from a note, but has no paper record.':'No paper record found. Check the import inbox.');
    const copies=new Map();
    const live=path=>links.has(path)||active.has(basename(path).toLowerCase());
    for(const path of images){
      const h=hashes.get(path);if(!h)continue;
      if(!copies.has(h))copies.set(h,[]);
      copies.get(h).push(path);
    }
    for(const path of images){
      const name=basename(path).toLowerCase();
      if(links.has(path)||active.has(name))continue;
      if(protectedNames.has(name)){protectedCount++;continue;}
      if(!hashes.has(path))continue;
      const others=copies.get(hashes.get(path)).filter(p=>p!==path);
      const used=others.filter(live);
      const detail=used.length?'Identical to an image used in an active note.':
        others.some(p=>protectedNames.has(basename(p).toLowerCase()))?'Identical to an image in recovery.':
        others.length?'One of '+(others.length+1)+' identical unlinked images.':scope.root?'No reference found in library notes or recovery. Check trash separately.':'No reference found in notes, recovery or vault trash.';
      add('excerpt',[path],detail);
      if(used.length)items.at(-1).used=used;
    }
  }
  return {items,protectedCount,incomplete,notes:notes.size,pdfs:pdfs.length,images:images.length};
}
module.exports={linkTargets,digest,ignored,excerpt,references,inspect};
