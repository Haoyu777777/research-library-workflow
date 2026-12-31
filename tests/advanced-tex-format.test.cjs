const test=require('node:test'),assert=require('node:assert/strict');
const {latex,commands,document}=require('../src/tex-format');
test('LaTeX math survives text escaping',()=>{
 assert.equal(latex('A & B 50% $a_{i} < b$'), 'A \\& B 50\\% $a_{i} < b$');
 for(const expr of ['$$x^2\n+y^2$$','\\(a_1\\)','\\[a^2\\]'])assert.equal(latex(expr),expr);
});
test('widgets and vault embeds excluded, wiki citations resolved',()=>{
 const raw='\x60\x60\x60research-library\nnotebook\n\x60\x60\x60\n![[Assets/sample.png]]\n[[paper#p=2|A & B]]';
 assert.equal(latex(raw,p=>p==='paper'?'Key':null),'A \\& B~\\cite{Key}');
});
test('explicit citation keys include locator and multiple sources',()=>{
 const keys=[],raw='\\cite[Thm. 3]{One,Two}';
 assert.equal(latex(raw,null,k=>keys.push(k)),raw);assert.deepEqual(keys,['One','Two']);
});
test('macros retain dependent definitions, not prefix collisions',()=>{
 const defs='\\newcommand{\\ZZ}{\\mathbb{Z}}\n\\newcommand{\\Zn}{\\ZZ^n}\n\\newcommand{\\Z}{z}';
 assert.equal(commands(defs,'$\\Zn$'),defs.split('\n').slice(0,2).join('\n'));
 assert(!document('A',defs,'').includes('bibliography'));
});
test('headings and lists are structured without changing display math or inventing list items in it',()=>{
 const s=latex('## Main idea\n- **Bound** $x_1$\n- A & B\n\n1. Check\n2. Refine\n\n$$\na\n- b\n$$');
 for(const t of ['\\textbf{Main idea}','\\begin{itemize}','\\item \\textbf{Bound} $x_1$','A \\& B','\\end{itemize}','\\begin{enumerate}','\\end{enumerate}','$$\na\n- b\n$$'])assert(s.includes(t),t);
 assert.equal(s.match(/\\item /g).length,4);
});
test('Unicode scripts survive text, wikilink labels, math and combined powers',()=>{
 assert.equal(latex('See [[A|Cᵢ]] and $a₂₁+b⁻¹$ or x₀².',()=> 'Paper'),'See $C_{i}$~\\cite{Paper} and $a_{21}+b^{-1}$ or $x_{0}^{2}$.');
});
const names=require('../src/tex-names');
test('Readable export titles use local date, reserve existing labels and preserve duplicate copies',()=>{
 const now=new Date(2026,11,21,23,55);
 assert.equal(names.suggest(['Definition','Main lemma','Proof']),'Definition + Main lemma + 1 more');
 assert.equal(names.next('Lemma',[],now),'Lemma - 2026-12-21');
 assert.equal(names.next('Lemma',['lemma - 2026-12-21','Lemma - 2026-12-21 (2)'],now),'Lemma - 2026-12-21 (3)');
 assert.throws(()=>names.next('../',[],now));
 assert.equal(names.clean('../G:H / Review'),'G H Review');
 assert(Buffer.byteLength(names.next('α'.repeat(250),[],now))<220);
});
test('Old and current LaTeX folders get titles without claiming unrelated directories',()=>{
 const old='LaTeX-2026-12-21-62c23dd8';
 const tex=document('\\RLheading{A \\& B}\n\\RLheading{C}', '', '');
 assert.equal(names.describe(old,tex.replaceAll('\\RLheading{','\\section*{')).label,'A & B + C - 2026-12-21');
 assert.equal(names.describe('My title - 2026-12-21 (2)',tex).label,'My title - 2026-12-21 (2)');
 assert.equal(names.describe(old,'arbitrary'),undefined);
 assert.equal(names.describe('Personal files',tex),undefined);
 assert.equal(names.describe('Personal - 2026-12-21',tex.replaceAll('RLheading','another')),undefined);
});

test('Dated folders with a main.tex stay editable after replacing generated headings',()=>{
 assert.equal(names.edited('My chapter - 2026-12-21 (2)').label,'My chapter - 2026-12-21 (2)');
 assert.equal(names.edited('LaTeX-2026-12-21-62c23dd8').label,'LaTeX export - 2026-12-21');
 assert.equal(names.edited('Unrelated'),undefined);
});

test('blackboard scripts use one math span and redundant script markers are normalized',()=>{
 assert.equal(latex('ℝⁿ and $x_₁$'),'$\\mathbb{R}^{n}$ and $x_{1}$');
});
test('multiline definitions preserve dependencies, stars and unbraced names',()=>{
 const definitions=String.raw`\providecommand\Base{\mathbb{R}}
\newcommand*{\Orbit}[1]{
  \Base^{#1} % } ignored
}
\renewcommand\Size[1]{\Orbit{#1}}
\DeclareMathOperator*{\rank}{rank}`;
 assert.equal(commands(definitions+'\n\\newcommand{\\Unused}{x}',String.raw`\rank \Size{2}`),definitions);
 assert.throws(()=>commands('\\newcommand{\\Broken}{x','\\Broken'),/Incomplete definition/);
});
test('single-line export fields keep display math inline and omit block formatting',()=>{
 const {inlineText}=require('../src/tex-format');
 assert.equal(inlineText('\\[SL_2(Z)\\]'),'$SL_2(Z)$');
 assert.equal(inlineText('- a\n$$b_2$$'),'- a $b_2$');
 assert.equal(latex('SL₂(ℤ)'),'$\\mathrm{SL}_{2}(\\mathbb{Z})$');
});
test('multiline math, literal dollars and citation locators stay intact',()=>{
 const math='\\(a_1\n+b_2\\)';
 assert.equal(latex(math),math);
 assert.equal(latex('cost \\$5 and $a_1$'),'cost \\$5 and $a_1$');
 const cite='\\cite[Thm. [A]]{First,Next}',seen=[];
 assert.equal(latex(cite,null,k=>seen.push(k)),cite);
 assert.deepEqual(seen,['First','Next']);
 assert.throws(()=>latex('\\cite{k,}',null,()=>{}),/empty citation/);
});
test('Unicode mathematical groups preserve the full identifier and every subscript',()=>{
 const input='SL₂(𝔽ₚ); GL₁₂(𝔽₁₃); PSL₂(𝔽ₚ); PGL₂(𝔽ₚ); SLₙ(ℤ)';
 const expected=[
  '$\\mathrm{SL}_{2}(\\mathbb{F}_{p})$',
  '$\\mathrm{GL}_{12}(\\mathbb{F}_{13})$',
  '$\\mathrm{PSL}_{2}(\\mathbb{F}_{p})$',
  '$\\mathrm{PGL}_{2}(\\mathbb{F}_{p})$',
  '$\\mathrm{SL}_{n}(\\mathbb{Z})$'
 ].join('; ');
 assert.equal(latex(input),expected);
 assert.equal(latex('SL₂(ℤ) and $SL₂(ℤ)$'),'$\\mathrm{SL}_{2}(\\mathbb{Z})$ and $SL_{2}(\\mathbb{Z})$');
 for(const unknown of ['SL₂(A)','XSL₂(ℤ)','SL₂(ℤ)x'])assert(!latex(unknown).includes('\\mathrm{SL}'),unknown);
 assert.equal(latex('ℤ, x₁² and prose'),'$\\mathbb{Z}$, $x_{1}^{2}$ and prose');
});
test('complete allowlisted math environments survive Markdown conversion',()=>{
 const forms=['align','align*','equation','equation*','gather','gather*','multline','multline*'];
 for(const env of forms){
  const body=[
   '\\begin{'+env+'}',
   'a_{12} &= \\frac{x^2}{y_1} \\\\',
   'b_n &= \\begin{cases}u_1 & v^2 \\\\ w_3 & z^4\\end{cases}',
   '\\label{eq:result}',
   '\\begin{pmatrix}1 & 2 \\\\ 3 & 4\\end{pmatrix}',
   '\\end{'+env+'}'
  ].join('\n');
  for(const eol of ['\n','\r\n']){
   const output=latex(body.replace(/\n/g,eol));
   assert.equal(output,body,env+' with '+(eol==='\n'?'LF':'CRLF'));
  }
 }
});
test('prose after nested math environments is escaped for LF and CRLF input',()=>{
 const math=String.raw`\begin{align}
a_1 &= \begin{cases}x & y\\ z & w\end{cases} \\
\begin{pmatrix}1 & 2\\3 & 4\end{pmatrix} &= b_2
\end{align}`;
 const prose=String.raw` Ordinary prose: 50% & #field_name \plainword`;
 const expected=math+String.raw` Ordinary prose: 50\% \& \#field\_name \textbackslash{}plainword`;
 const outputs=['\n','\r\n'].map(eol=>latex((math+prose).replace(/\n/g,eol)));
 assert.deepEqual(outputs,[expected,expected],'LF and CRLF input');
});
test('math environments require balanced allowlisted delimiters and prose remains escaped',()=>{
 const malformed=[
  '\\begin{align}\na_1 &= b_2\n\\end{equation}\nKeep & this prose.',
  '\\begin{align}\na_1 &= b_2\nKeep & this prose.',
  '\\begin{verbatim}\nraw & TeX\n\\end{verbatim}\nKeep & this prose.'
 ];
 for(const input of malformed){
  const output=latex(input);
  assert(output.includes('Keep \\& this prose.'),output);
  assert(!output.includes('\\begin{align}')&&!output.includes('\\begin{verbatim}'),output);
 }
 assert.equal(latex('Heading\n\n- item & text\n\n[[Page|A & B]]'),
  'Heading\n\n\\begin{itemize}\n  \\item item \\& text\n\\end{itemize}\n\nA \\& B');
 assert.equal(latex('A & B 50% #tag field_name \\cmd {x}'),
  'A \\& B 50\\% \\#tag field\\_name \\textbackslash{}cmd \\{x\\}');
});
test('noncanonical delimiters cannot hide the end of math and expose following prose',()=>{
 const prose='50% & #tag a_b \\plain';
 const input='\\begin{align}\nx &= 1\n\\end {align}'+prose+'\n\\end{align}';
 const out=latex(input);
 assert(out.includes(latex(prose)),out);
 assert(!out.includes('\\begin{align}'),out);
});
test('unsupported nested environments and nested displays stay literal',()=>{
 for(const [outer,inner] of [['align','custom-grid'],['align','equation'],['example','align'],['align','cases']]){
  const gap=inner==='cases'?' ':'';
  const input=['\\begin{'+outer+'}','\\begin'+gap+'{'+inner+'}','a_1 & b',
   '\\end'+gap+'{'+inner+'}','\\end{'+outer+'}'].join('\n');
  const out=latex(input);
  assert(!out.includes('\\begin{')&&!out.includes('\\end{'),out);
  assert(out.includes('a\\_1 \\& b'),out);
 }
});
test('fenced examples stay literal while the next standalone display renders once',()=>{
 const math='\\begin{align}\na_i &= b\n\\end{align}';
 for(const fence of ['\x60\x60\x60','~~~~']){
  const out=latex([fence+'latex',math,fence,'',math+' and A&B'].join('\n'));
  assert.equal(out.split(math).length-1,1,out);
  assert(out.includes('a\\_i \\&= b')&&out.endsWith(math+' and A\\&B'),out);
 }
});
test('comments, escaped percent signs and immediately adjacent text respect math boundaries',()=>{
 const math='\\begin{align*}\nx &= 10\\% \\\\ % \\end{align*}\ny &= z\n\\end{align*}';
 assert.equal(latex(math+'a_b & c'),math+'a\\_b \\& c');
});
