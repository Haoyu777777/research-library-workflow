// Normalize spelling variants without trying to prove mathematical equivalence.
const symbols={ZZ:'ℤ',QQ:'ℚ',RR:'ℝ',CC:'ℂ',NN:'ℕ',FF:'𝔽',alpha:'α',beta:'β',gamma:'γ',delta:'δ',epsilon:'ε',varepsilon:'ε',theta:'θ',lambda:'λ',mu:'μ',nu:'ν',pi:'π',rho:'ρ',sigma:'σ',tau:'τ',phi:'φ',varphi:'φ',omega:'ω',infty:'∞',le:'≤',leq:'≤',ge:'≥',geq:'≥',neq:'≠',times:'×',in:'∈',subseteq:'⊆',to:'→'};
function canonical(text){
 return String(text||'').replace(/\\(?:mathbb|mathrm|mathbf|mathsf|mathcal|operatorname|text|left|right|big|Big)\b\s*/g,'')
  .replace(/\\([a-zA-Z]+)/g,(_,cmd)=>Object.hasOwn(symbols,cmd)?symbols[cmd]:cmd)
  .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g,x=>'^'+x.normalize('NFKC'))
  .normalize('NFKC').toLowerCase().replace(/[−–]/g,'-').replace(/>=/g,'≥').replace(/<=/g,'≤')
  .replace(/\\[,;! ]|[{}$]/g,'').replace(/\s*_\s*/g,'').replace(/\s*([()^=≤≥×∈⊆→])\s*/g,'$1')
  .replace(/\b(sl|gl|psl|pgl|so|sp)\s+(?=\d|[ndm]\b)/g,'$1').replace(/\s+/g,' ').trim();
}
function index(row){
 const titleKey=canonical(row.title);
 return {...row,fields:row.values.filter(([,v])=>v).map(([weight,v])=>({weight,lines:String(v).split(/\r?\n/).map(raw=>({raw,key:canonical(raw)})).filter(l=>l.key&&(l.key.replace(/^#+\s*/,'')!==titleKey||l.raw===row.title))}))};
}
function record(e){
 if(e.dismissed)return null;
 const group=e.kind==='definition'?'Definitions':({result:'Results',annotation:'Comments',note:'Notes'})[e.type]||'Papers';
 const source=[group==='Papers'?e.authors:e.parent?.title,e.m.source_page?'p'+e.m.source_page:'',e.type==='result'&&e.m.selection!=='accepted'?'Draft':''].filter(Boolean).join(' · ');
 return index({group,title:e.title,source,entry:e,link:e.m.source_link,values:[[8,e.title],[7,e.statement],[6,e.proposedStatement],[5,e.originalComment],[5,e.ownText],[4,e.passage],[2,e.authors]]});
}
function find(rows,q){
 const phrase=canonical(q.replace(/"/g,'')),tokens=canonical(q.replace(/"/g,'')).split(' ').filter(Boolean);
 if(!tokens.length)return [];
 const terms=q.includes('"')?Array.from(q.matchAll(/"([^"]+)"|([^"]+)/g),m=>m[1]?[canonical(m[1])]:canonical(m[2]).split(' ')).flat().filter(Boolean):tokens;
 if(!terms.length)return [];
 return rows.flatMap(row=>{
  const found=new Set();let score=0,preview='',best=0;
  for(const {weight,lines} of row.fields)for(const {key,raw} of lines){
   let n=0,at=-1;
   for(const t of terms){const i=/^[a-z]$/.test(t)?key.search(new RegExp('(?<![\\p{L}\\p{N}])'+t+'(?![\\p{L}\\p{N}])','u')):key.indexOf(t);if(i<0)continue;found.add(t);n++;if(at<0)at=i;}
   if(!n)continue;
   const rank=weight*n+(key.includes(phrase)?10:0)+(key===phrase?12:0);
   score=Math.max(rank,score);
   if(rank>best&&raw!==row.title){
    best=rank;const pos=raw.toLowerCase().indexOf(terms[0]),start=Math.max(0,(pos<0?Math.floor(at*raw.length/key.length):pos)-75);
    preview=(start?'…':'')+raw.slice(start,start+230)+(raw.length>start+230?'…':'');
   }
  }
  return terms.every(t=>found.has(t))?[{...row,score,preview}]:[];
 }).sort((a,b)=>b.score-a.score||a.title.localeCompare(b.title));
}
module.exports={canonical,index,record,find};
