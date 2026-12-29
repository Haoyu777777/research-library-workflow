// The checklist reads the existing vault index. Only its visibility is stored,
// locally per vault. The worked example never creates files or index records.
const Graph=require('./proof-graph');
const {tabNavigation}=require('./accessibility');
const preference='research-library-getting-started-v1';
function visible(p){
 if(p.showGettingStarted!==undefined)return p.showGettingStarted;
 try{return p.app.loadLocalStorage?.(preference)===true;}catch{return false;}
}
function setVisible(p,value){
 p.showGettingStarted=value;
 try{p.app.saveLocalStorage?.(preference,value);}catch{/* Keep the session choice if storage is unavailable. */}
}
function progress(records,resolved={}){
 let paper=false,comment=false,linked=false;
 const results=new Set(),keys=new Map(),notes=[];
 for(const e of records.values()){
  const m=e.m;
  if(m.selection==='dismissed')continue;
  if(e.type==='paper'||e.type==='draft')paper=true;
  if(e.type==='annotation'&&(e.originalComment?.trim()||e.parts?.['my thoughts']?.trim()||e.questionSection?.trim()))comment=true;
  if(m.type==='research-note'&&!m.notebook_archived)notes.push(e);
  // A passage can be classified automatically when the PDF selection begins with Lemma.
  if(e.type==='result'&&m.selection==='accepted'){
   results.add(e.path);
   const key=Graph.key(m);
   if(key)keys.set(key,(keys.get(key)||0)+1);
  }
 }
 for(const e of notes){
  if(Object.keys(resolved?.[e.path]||{}).some(dest=>results.has(dest))){linked=true;break;}
  try{linked=Graph.edges(e.m).some(edge=>keys.get(edge.target)===1);}catch{continue;}
  if(linked)break;
 }
 return [paper,comment,results.size>0,linked];
}
const tasks=[
 ['Add a paper','Drop one PDF here or choose Add paper. Review its details before saving. Use a copy while learning.'],
 ['Comment on a passage','Open a PDF, select a passage and right-click → Add comment. Write under My thoughts.'],
 ['Save an editable result','In a comment, choose More → Save result… → Write statement. A classified highlight is a shortcut to the passage. Save the statement separately to edit it.'],
 ['Link a result to a notebook note','Open a saved result and choose Linked note. Write an idea or question and save it with the link checked.']
];
function render(p,body,addPaper){
 const done=progress(p.searchReview.records,p.app.metadataCache?.resolvedLinks);
 const next=done.indexOf(false);
 const box=body.createDiv({cls:'rl-start'});
 // Leave the reading list in view once the first paper is in the library.
 const first=next===0;
 const top=first?box.createDiv({cls:'rl-start-line'}):box;
 if(first)top.createEl('strong',{text:'Welcome to Research Library'});
 else box.addClass('rl-start-compact');
 const dismiss=host=>p.button(host,'Dismiss',()=>{
  setVisible(p,false);
  p.app.workspace.trigger('research-home-filter');
 });
 if(first)box.createDiv({text:'Read a paper, save a result and link your proof back to the passage.'});
 const list=box.createEl('details');
 list.open=first;
 const count=done.filter(Boolean).length+' of 4';
 list.createEl('summary',{text:first?count+' steps · All projects':next<0?'First steps complete':'Getting started · '+count+' · '+tasks[next][0]});
 for(const [i,[title]] of tasks.entries()){
  const line=list.createDiv({cls:'rl-start-task'});
  line.createSpan({text:done[i]?'✓':String(i+1),attr:{'aria-label':done[i]?'Complete':'Step '+(i+1)}});
  line.createSpan({text:title});
 }
 const area=first?box:list;
 if(next>=0)area.createDiv({cls:'research-meta',text:tasks[next][1]});
 const actions=area.createDiv({cls:'rl-start-line'});
 if(next===0)p.button(actions,'Add paper',addPaper,true);
 p.button(actions,'Explore example',()=>example(p));
 p.button(actions,'View guide',()=>p.openHelp());
 dismiss(first?top:actions).title='Reopen from More → Getting started';
 return next===0;
}

// Render only fictional content. Opening the example before setup is safe.
function example(p){
 const {Modal}=require('obsidian');
 p.exampleModal?.close();
 class Example extends Modal{
  onOpen(){
   this.modalEl.addClass('rl-example');
   this.titleEl.setText('Two colors on a tree');
   const el=this.contentEl;
   el.createDiv({cls:'research-meta',text:'Fictional example · Nothing is saved to your vault.'});
   const nav=el.createDiv({cls:'rl-start-line',attr:{role:'group','aria-label':'Example views'}});
   const panel=el.createDiv({cls:'rl-example-page',attr:{'aria-live':'polite'}});
   const footer=el.createDiv({cls:'rl-start-line'});
   let solved=false,selected=1;
   const passages=[
    ['Definition 1','The depth of a vertex is its distance from the root.'],
    ['Lemma 2','The endpoints of every edge of a rooted tree differ in depth by one.'],
    ['Theorem 3','Every tree can be colored with two colors so that adjacent vertices have different colors.']
   ];
   const comments=[
    'The root has depth zero. Changing the root can swap the two colors.',
    'Deleting an edge splits the tree. The path from the root to the farther endpoint must cross that edge.',
    'Color even depths blue and odd depths orange. Lemma 2 ensures that neighbors have opposite colors.'
   ];
   const action=(host,name,fn,primary=false)=>{
    const b=host.createEl('button',{text:name,cls:primary?'mod-cta':'',attr:{type:'button'}});
    b.onclick=fn;return b;
   };
   const caption=text=>panel.createDiv({cls:'research-meta',text});
   const heading=text=>panel.createEl('strong',{text});
   const paragraph=text=>panel.createEl('p',{text});
   const jump=(name,i)=>action(panel,name,()=>show(i));
   const pages=[
    ['Paper',()=>{
     caption('M. Linden · p. 2 · Choose a passage to read its comment.');
     for(const [i,[name,text]] of passages.entries()){
      const b=action(panel,'',()=>{selected=i;show(1);});
      b.addClass('rl-excerpt');
      b.createEl('strong',{text:name+' '});
      b.createEl(i===selected?'mark':'span',{text});
     }
    }],
    ['Comment',()=>{
     heading(passages[selected][0]+' · My thoughts');
     paragraph(comments[selected]);
     jump('Open original passage',0);
     caption('In a PDF, right-click selected text and choose Add comment. Use More → Save result… to keep a statement.');
    }],
    ['Result',()=>{
     heading('Theorem 3 · Saved statement');
     paragraph(passages[2][1]);
     heading('Adaptation · Allow cycles');
     paragraph('Can we replace “tree” with “graph with no odd cycles”? A square works. A triangle does not.');
     caption('Choose Adapt it to keep your proposed assumptions separate from the original.');
    }],
    ['Proof map',()=>{
     heading('Theorem 3 · Two-coloring');
     paragraph('Use the parity of the depth as the color.');
     action(panel,'Depends on Lemma 2',()=>{selected=1;show(1);});
     paragraph('Check the assumption that the graph is a tree before using the lemma.');
     caption('Use Dependencies in a note to record a result and the assumptions it needs.');
    }],
    ['Notebook',()=>{
     heading('Proof attempt · Beyond trees');
     paragraph('Choose a root in each component and color by distance parity. What if two neighbors have the same depth?');
     jump('See the proposed adaptation',2);
     paragraph(solved?'Resolved · Two shortest paths to those neighbors plus their edge form an odd closed walk, which contains an odd cycle.':'Open question · Can an edge join vertices at equal depth if there are no odd cycles?');
     action(panel,solved?'Reopen question':'Reveal answer and resolve',()=>{solved=!solved;show(4);});
    }]
   ];
   const buttons=pages.map(([title],i)=>action(nav,title,()=>show(i)));
   tabNavigation(buttons);
   function show(i){
    el.scrollTop=0;
    buttons.forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)));
    panel.empty();footer.empty();pages[i][1]();
    if(i)action(footer,'Back',()=>show(i-1));
    if(i<pages.length-1)action(footer,'Next · '+pages[i+1][0],()=>show(i+1),true);
    else action(footer,'Finish example',()=>p.exampleModal?.close(),true);
    buttons[i].focus({preventScroll:true});
   }
   show(0);
  }
  onClose(){this.contentEl.empty();if(p.exampleModal===this)p.exampleModal=null;}
 }
 p.exampleModal=new Example(p.app);p.exampleModal.open();
}
module.exports={visible,setVisible,progress,render,example};
