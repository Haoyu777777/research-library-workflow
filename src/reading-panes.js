const onDocument=require('./workspace-events');
const discover=require('./library-discovery');
const {dedicated:Scope}=require('./library-scope');
// Only route the library's own navigation. Leave auxiliary windows and sidebars alone.
const pathOf=l=>l.view?.file?.path||l.getViewState?.().state?.file;
const kind=l=>l.getViewState?.().type||l.view.getViewType();
const pinned=l=>l.getViewState?.().pinned||l.getPinned?.();
function groups(w){
 const byParent=new Map();
 w.iterateAllLeaves(leaf=>{
  if(leaf.getRoot()!==w.rootSplit||!leaf.parent)return;
  if(!byParent.has(leaf.parent))byParent.set(leaf.parent,[]);
  byParent.get(leaf.parent).push(leaf);
 });
 return [...byParent.values()].map(leaves=>{
  const rect=l=>l.view.containerEl.getBoundingClientRect();
  const front=leaves.find(l=>rect(l).width>0)||leaves[0];
  const pos=front.parent.containerEl?.getBoundingClientRect()||rect(front);
  return {front,leaves,x:pos.left,width:pos.width};
 }).sort((a,b)=>a.x-b.x);
}
function target(w,file,{fresh=false,beside=false}={}){
 const panes=groups(w),pdf=file.extension?.toLowerCase()==='pdf',type=pdf?'pdf':'markdown';
 if(!panes.length)return w.getLeaf('tab');
 const end=panes.at(-1),left=panes.filter(g=>g.x<end.x-5);
 const existing=g=>g.leaves.find(l=>pathOf(l)===file.path);
 const paired=left.length>0;
 let group=end;
 if(!paired){
  group=panes.find(g=>g.leaves.includes(w.activeLeaf))||end;
  if((pdf&&kind(group.front)!=='pdf'&&kind(group.front)!=='empty')||
     (!pdf&&(kind(group.front)==='pdf'||beside&&kind(group.front)==='markdown'))){
   return w.createLeafBySplit(group.front,'vertical',pdf);
  }
 }else if(pdf){
  group=left.find(existing)||left.find(g=>kind(g.front)==='pdf')||
   left.find(g=>g.leaves.some(l=>kind(l)==='pdf'))||left.at(-1);
 }
 const same=existing(group);
 if(same&&!fresh)return same;
 if(!fresh&&!beside){
  const reusable=[group.front,...group.leaves].find(l=>!pinned(l)&&(kind(l)===type||kind(l)==='empty'));
  if(reusable)return reusable;
 }
 return w.createLeafInParent(group.front.parent,group.front.parent.children.length);
}
function install(p){
 const {workspace:w,vault:v}=p.app;
 p.readingLeaf=(file,opts)=>target(w,file,opts);
 p.openReadingTab=async(file,opts={fresh:true})=>{
  if(!discover(p).scope.contains(file?.path))throw Error('Choose a library file.');
  const leaf=target(w,file,opts);
  await leaf.openFile(file,{active:true});
  await w.revealLeaf(leaf);w.setActiveLeaf(leaf,{focus:true});
  return leaf;
 };
 // Respect explicit alternate destinations, context menus and native file renaming.
 onDocument(p,'click',event=>{
  if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||event.defaultPrevented)return;
  const row=event.target.closest?.('.workspace-leaf-content[data-type="file-explorer"] .nav-file-title[data-path]');
  if(!row||row.querySelector('input,[contenteditable=true]'))return;
  const file=v.getAbstractFileByPath(row.dataset.path);
  if(!file||!['pdf','md'].includes(file.extension?.toLowerCase()))return;
  const relative=discover(p).scope.relative(file.path);
  if(!relative||![Scope.paths.home,Scope.paths.review].includes(relative)&&
     !['papers','drafts','annotations','results','references','notes','proofs','projects','exports','citations','help'].some(area=>Scope.under(relative,area)))return;
  event.preventDefault();event.stopPropagation();
  p.run(()=>file.extension?.toLowerCase()==='pdf'?p.openReadingTab(file,{fresh:false}):p.open(file.path));
 },true);
}
module.exports={target,install};
