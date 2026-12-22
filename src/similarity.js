const {canonical}=require('./math-search');
const stop=new Set(('not arxiv edition reading draft source imported version snapshot local pdf comment typed attached page about above after again all also and any are assume assumptions authors because before between both can check comment comments theorem corollary could definition details does each equation every example exists for from given has have here highlight highlighted idea ideas implies into its just lemma let math may more must need notes only original other page paper passage possible proof proposition question questions result results saved see should show since some source statement such suppose text than that the their then there these they this those thoughts thus use used using want what when where which will with would your begin end left right frac mathrm mathbb mathcal mathbf operatorname cdot dots ldots sqrt langle rangle leq geq').split(' '));
function usable(e){
 return !!e&&!e.dismissed&&!e.m.notebook_archived&&
  (['paper','draft','annotation'].includes(e.type)||e.type==='result'&&e.m.selection==='accepted'||e.m.type==='research-note');
}
// A synced comment can arrive before the private paper that owns it.
const privateItem=e=>!!(e.localOnly||e.m.local_processing_only||e.type==='draft'||e.m.record_kind==='draft'||
 e.parent?.m?.record_kind==='draft'||e.parent?.m?.local_processing_only||
 e.m.source_pdf?.startsWith?.('Drafts/')||e.m.reference?.startsWith?.('References/Drafts/'));
// Match these spelling variants only inside recognizable notation. A free τ,
// a different group index or a prime power must not become the same feature.
function words(line){
 const key=canonical(line)
  .replace(/\bproperty(?:\((t|tau|τ)\)|\s+(t|tau|τ)(?![\p{L}\p{N}]))/gu,
   (_,a,b)=>(a||b)==='t'?' property(t) ':' property(τ) ')
  .replace(/\b(psl|pgl|sl|gl|sp|so)\((\d+|[ndm]),\s*([a-z0-9]+|z\s*\/\s*p\s*z)\)/g,'$1$2($3)')
  .replace(/\b((?:psl|pgl|sl|gl|sp|so)(?:\d+|[ndm]))\(z\s*\/\s*p\s*z\)/g,'$1(fp)');
 return key.match(/property\([tτ]\)|(?:psl|pgl|sl|gl|sp|so)[a-z0-9]*\([a-z0-9]+\)|[\p{L}\p{N}]+/gu)||[];
}
function displayReason(term){
 return term.replace(/property\(t\)/g,'property (T)').replace(/property\(τ\)/g,'property (τ)')
  .replace(/\b(psl|pgl|sl|gl|sp|so)(\d+)\((fp|z)\)/g,(_,group,n,field)=>{
   const sub=n.replace(/\d/g,d=>'₀₁₂₃₄₅₆₇₈₉'[d]);
   return group.toUpperCase()+sub+(field==='fp'?'(𝔽ₚ)':'(ℤ)');
  });
}
function features(e){
 const terms=new Map();
 function put(k,w){terms.set(k,Math.max(terms.get(k)||0,w));}
 function add(text,weight){
  if(!text)return;
  const clean=String(text).replace(/^.*(?:No typed comment was attached|Add your own project-specific reason|Write freely here|Comments are listed in PDF page order).*$/gmi,'').replace(/!?\[\[[^\]]*\]\]|https?:\/\/\S+|^#+ .*$/gm,' ');
  for(const line of clean.split(/[\n;.!?]+/)){
   let last='';
   for(const word of words(line)){
    if(word.length<3||word.length>55||stop.has(word)||!/\p{L}/u.test(word)){last='';continue;}
    const t=word.replace(/(expander|group|graph|constant|representation|bound|operator|gap|diameter|lattice|walk|generator|measure|eigenvalue)s$/,'$1');
    // An exact notation match carries phrase weight, even in a short excerpt.
    put(t,t.includes('(')?Math.max(weight*1.3,1.6):weight);
    if(last&&last!==t)put(last+' '+t,weight*1.3);
    last=t;
   }
  }
 }
 for(const v of [e.m.math_topics,e.m.tags]){
  for(const tag of Array.isArray(v)?v:typeof v==='string'?v.split(','):[]){
   if(typeof tag!=='string')continue;
   const name=canonical(tag.replace(/^#/,''));
   if(name&&name!=='literaturenote'&&!stop.has(name)){put('#'+name,6);add(name,3);}
  }
 }
 add(e.title,3);add(e.statement,2.4);add(e.proposedStatement,2.2);add(e.parts?Object.entries(e.parts).filter(([k])=>!['source','source passage','bibliography','reference details','annotations','your annotations','your original comment','statement','published statement'].includes(k)&&(k||e.type==='note')).map(([,text])=>text).join('\n'):e.ownText,1.6);add(e.originalComment,2);add(e.passage,1);
 return terms;
}
function related(source,entries,includePrivate=false){
 const docs=[source,...entries.filter(e=>usable(e)&&e.path!==source.path&&(includePrivate||!privateItem(e)))];
 const freq=new Map();
 const vectors=docs.map(e=>{
  const v=features(e);for(const t of v.keys())freq.set(t,(freq.get(t)||0)+1);return v;
 });
 const norms=vectors.map(v=>{
  let sum=0;
  for(const [t,w] of v){
   const value=w*(1+Math.log((docs.length+1)/(1+freq.get(t))));
   v.set(t,value);sum+=value*value;
  }
  return Math.sqrt(sum);
 });
 const hits=[];
 for(let i=1;i<docs.length;i++){
  const e=docs[i];
  if(source.m.source_annotation===e.path||e.m.source_annotation===source.path)continue;
  const overlap=[];let dot=0;
  for(const [t,w] of vectors[0]){
   if(!vectors[i].has(t))continue;
   const value=w*vectors[i].get(t);dot+=value;overlap.push({t,value});
  }
  const strong=overlap.some(({t})=>t.startsWith('#')||t.includes('(')||t.includes(' '));
  const score=dot/(norms[0]*norms[i]||1);
  if(!strong&&(overlap.length<2||score<0.045))continue;
  const reasons=[];
  for(const {t} of overlap.sort((a,b)=>b.value-a.value)){
   if(!t.includes(' ')&&overlap.some(o=>o.t.includes(' ')&&o.t.split(' ').includes(t)))continue;
   if(reasons.some(k=>k.replace(/^#/,'').split(' ').includes(t)||k.replace(/^#/,'')===t))continue;
   reasons.push(t);if(reasons.length===3)break;
  }
  const same=!!source.m.source_pdf&&source.m.source_pdf===e.m.source_pdf;
  hits.push({e,reasons:reasons.map(displayReason),same,score:score*(same?0.8:1),private:privateItem(e)});
 }
 return hits.sort((a,b)=>b.score-a.score||a.e.title.localeCompare(b.e.title)||a.e.path.localeCompare(b.e.path));
}
// Apply privacy to the whole ranked list before pagination, without reranking it.
function scope(hits,{includePrivate=false,privateOnly=false}={}){
 if(!includePrivate)return {matches:hits.filter(h=>!h.private),privateCount:null};
 const restricted=hits.filter(h=>h.private);
 return {matches:privateOnly?restricted:hits,privateCount:restricted.length};
}
module.exports={related,usable,scope};
