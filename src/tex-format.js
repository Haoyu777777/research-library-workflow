const esc=s=>s.replace(/[\\{}$&#%_^~]/g,c=>({'\\':'\\textbackslash{}','~':'\\textasciitilde{}','^':'\\textasciicircum{}'}[c]||'\\'+c));
const sub='₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ';
const sup='⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁱⁿ';
const scripts=new RegExp('['+sub+']+|['+sup+']+','gu');
const script=t=>(sub.includes(t[0])?'_':'^')+'{'+t.normalize('NFKC').replaceAll('−','-')+'}';
const blackboard=c=>'\\mathbb{'+({'ℤ':'Z','ℚ':'Q','ℝ':'R','ℂ':'C','ℕ':'N','𝔽':'F'})[c]+'}';
function prose(text){
 const groups=new RegExp('(?<![\\p{L}\\p{N}_])(PSL|PGL|SL|GL|SO|Sp)(['+sub+']+)\\(([ℤℚℝℂℕ𝔽])(['+sub+']*)\\)(?![\\p{L}\\p{N}_])','gu');
 const symbols=new RegExp('([ℤℚℝℂℕ𝔽])(['+sub+sup+']*)|([a-zA-Z]?)(['+sub+sup+']+)','gu');
 const ordinary=t=>esc(t).replace(symbols,(_,symbol,powers,base,t)=>'$'+(symbol?blackboard(symbol):base||'{}')+(powers??t).replace(scripts,script)+'$');
 let out='',start=0;
 for(const m of text.matchAll(groups)){
  out+=ordinary(text.slice(start,m.index))+'$\\mathrm{'+m[1]+'}'+script(m[2])+'('+blackboard(m[3])+(m[4]?script(m[4]):'')+')$';
  start=m.index+m[0].length;
 }
 return out+ordinary(text.slice(start));
}
function inlineText(text){
 return latex(text.replace(/\s+/g,' '),null,null,true);
}
const mathBlocks=new Set(['align','align*','equation','equation*','gather','gather*','multline','multline*']);
const mathNested=new Set(['cases','pmatrix']);
function holdMathEnvironments(text,tokens){
 // Scan once, including unsupported outer blocks, so an inner display cannot
 // make part of a literal example active. Only exact, standalone openers qualify.
 const stack=[];
 let out='',last=0,offset=0,start=0,eligible=false,fence='';
 for(const line of text.split('\n')){
  const lineStart=offset;
  offset+=line.length+1;
  const mark=line.match(/^[ \t]*(\x60{3,}|~{3,})(.*)$/);
  if(fence){
   if(mark&&mark[1][0]===fence[0]&&mark[1].length>=fence.length&&!mark[2].trim())fence='';
   continue;
  }
  if(mark){fence=mark[1];stack.length=0;continue;}
  if(!stack.length&&!/^[ \t]*\\begin\b/.test(line))continue;
  // Skip escaped characters before interpreting comments or delimiters.
  for(const match of line.matchAll(/\\(begin|end)(?![A-Za-z])(?:[ \t]*\{([^{}]*)\})?|\\.|%/g)){
   const [command,kind,name]=match;
   if(command==='%')break;
   if(!kind)continue;
   const exact=command==='\\'+kind+'{'+name+'}';
   if(kind==='begin'){
    if(!stack.length){
     start=lineStart;
     eligible=exact&&mathBlocks.has(name)&&line.trim()===command;
    }else if(!exact||!mathNested.has(name))eligible=false;
    stack.push(name);
   }else if(stack.length){
    if(stack.pop()!==name||!exact)eligible=false;
    if(!stack.length){
     if(eligible){
      const end=lineStart+match.index+command.length;
      const body=text.slice(start,end).replace(/\0(\d+)\0/g,(_,i)=>tokens[Number(i)]);
      out+=text.slice(last,start)+'\0'+(tokens.push(body)-1)+'\0';
      last=end;
     }
     break;
    }
   }
  }
 }
 return out+text.slice(last);
}
function latex(raw,link=()=>null,citation=null,single=false){
 const text=raw.replace(/\r\n?/g,'\n').replace(/^\x60{3}(?:research-library|bibtex)[^\n]*\n[\s\S]*?^\x60{3}[ \t]*$/gm,'')
  .replace(/!\[\[.*?\]\]/g,'').replace(/\u0000/g,'');
 const tokens=[];
 // Hold math, links and citations intact while parsing headings and list markers.
 const held=text.replace(/\\\\|\\\$|\$\$(?:\\[\s\S]|[^\\$]|\$(?!\$))*\$\$|\$(?!\$)(?:\\[^\n]|[^\\\n$])*\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|\[\[[^\]\n]+\]\]|\\cite(?:\[(?:[^\[\]\n]|\[[^\]\n]*\])*\])?\{[a-zA-Z0-9:+_./, -]*\}/g,part=>{
  let value=part;
  if(part.startsWith('\\cite')){
   const keys=part.match(/\{([^{}]*)\}$/)[1];
   if(citation){
    if(keys.split(',').some(k=>!k.trim()))throw Error('Check the empty citation key.');
    for(const key of keys.split(','))citation(key.trim());
   }
   const locator=part.match(/^\\cite\[(.*)\]\{/);
   if(!citation)value=prose(part);
   else if(locator)value='\\cite['+prose(locator[1])+']{'+keys+'}';
  }else if(part.startsWith('[[')){
   const [path,alias]=part.slice(2,-2).split('|'),key=link?.(path.split('#')[0]);
   value=prose(alias||path.split('/').pop().split('#')[0])+(key?'~\\cite{'+key+'}':'');
  }else value=part.replace(new RegExp('_(['+sub+']+)|[\\^](['+sup+']+)','gu'),(_,low,high)=>low||high).replace(/[ℤℚℝℂℕ𝔽]/gu,blackboard).replace(scripts,script);
  if(single&&(value.startsWith('$$')||value.startsWith('\\[')))value='$'+value.slice(2,-2).trim()+'$';
  return '\0'+(tokens.push(value)-1)+'\0';
 });
 const plain=holdMathEnvironments(held,tokens);
 const inline=t=>prose(t).replace(/\*\*([^*\n]+)\*\*/g,'\\textbf{$1}').replace(/\0(\d+)\0/g,(_,i)=>tokens[Number(i)]);
 if(single)return inline(plain).trim();
 const out=[];let list='';
 const end=()=>{if(list)out.push('\\end{'+list+'}');list='';};
 for(const line of plain.split('\n')){
  const heading=line.match(/^#{1,6}[ \t]+(.+)$/);
  const item=line.match(/^\s*([-*+]|\d+[.)])[ \t]+(.+)$/);
  if(item){
   const kind=/^\d/.test(item[1])?'enumerate':'itemize';
   if(list!==kind){end();list=kind;out.push('\\begin{'+list+'}');}
   out.push('  \\item '+inline(item[2]));
  }else{
   if(heading||!line.trim()||!/^\s/.test(line))end();
   out.push(heading?'\\par\\smallskip\\textbf{'+inline(heading[1])+'}\\par\\nopagebreak':inline(line));
  }
 }
 end();return out.join('\n').trim();
}
// Read complete definitions only. Ignore braces in comments and escaped delimiters.
function definitionEnd(text,start){
 let depth=0;
 for(let i=start;i<text.length;i++){
  if(text[i]==='\\'){i++;continue;}
  if(text[i]==='%'){
   i=text.indexOf('\n',i);
   if(i<0)break;
  }else if(text[i]==='{')depth++;
  else if(text[i]==='}'&&!--depth)return i+1;
 }
 return -1;
}
function commands(raw,body){
 const source=raw.replace(/\r\n?/g,'\n'),defs=[];
 const head=/^[ \t]*\\(?:newcommand|renewcommand|providecommand|DeclareMathOperator)\*?\s*(?:\{\s*\\([A-Za-z]+)\s*\}|\\([A-Za-z]+))\s*(?:\[\d\]\s*(?:\[[^\]\n]*\]\s*)?)?\{/gm;
 let match;
 while((match=head.exec(source))){
  const name=match[1]||match[2],end=definitionEnd(source,head.lastIndex-1);
  defs.push({name,text:end<0?null:source.slice(match.index,end)});
  if(end<0)break;
  head.lastIndex=end;
 }
 const needed=new Set();
 function collect(text){
  for(const m of text.matchAll(/\\([a-zA-Z]+)/g))needed.add(m[1]);
 }
 collect(body);
 for(let count=-1;count!==needed.size;){
  count=needed.size;
  for(const def of defs)if(needed.has(def.name)){
   if(!def.text)throw Error('Incomplete definition for \\'+def.name+' in Math commands.');
   collect(def.text);
  }
 }
 return defs.filter(d=>needed.has(d.name)).map(d=>d.text).join('\n');
}
function document(body,defs,bib){
 const preamble=String.raw`\documentclass[11pt]{article}
\usepackage{amsmath,amssymb,amsthm,graphicx}
\renewcommand{\Large}{\normalsize}
\renewcommand{\large}{\normalsize}
\renewcommand{\labelitemi}{$\bullet$}
\setlength{\textwidth}{6.1in}
\setlength{\oddsidemargin}{0.2in}
\setlength{\textheight}{8.55in}
\setlength{\topmargin}{-0.48in}
\setlength{\parindent}{0pt}
\setlength{\parskip}{4pt}
\setlength{\emergencystretch}{2em}
\raggedbottom
\pagestyle{plain}
\newlength{\RLwidth}
\newcommand{\RLheading}[1]{\par\medskip\noindent
  \begingroup\bfseries\settowidth{\RLwidth}{\scalebox{1.4}{#1}}%
  \ifdim\RLwidth>\linewidth #1\else\scalebox{1.4}{#1}\fi\par\endgroup\nopagebreak}`;
 return [preamble,commands(defs,body+bib),'\\begin{document}',body,bib?'\\begin{thebibliography}{99}\n'+bib+'\n\\end{thebibliography}':'','\\end{document}\n'].filter(Boolean).join('\n\n');
}
module.exports={latex,inlineText,commands,document};
