const G=require('./proof-graph');

// Keep a separate row for each use. Different proofs may rely on different assumptions.
function build(owner,graph,links){
 const root={entry:owner,depth:0,children:[],number:1},seen=new Map(),path=new Set(),rows=[root];
 if(!links){
  const parsed=G.inspect(owner.m);
  links=parsed.links;
  if(parsed.problem){root.state='Check source links';root.issue=true;root.problem=parsed.problem;}
 }
 const stack=[{node:root,id:G.key(owner.m),links}];
 while(stack.length){
  const frame=stack.pop(),{node,id}=frame;
  if(frame.enter){
   const start=frame.enter,child=start.node;
   child.number=rows.length+1;rows.push(child);
   if(seen.has(start.id)){child.shared=seen.get(start.id);child.show=child.issue||child.shared.children.some(c=>c.show);}
   else if(graph.eligible(child.entry))stack.push(start);
   continue;
  }
  if(frame.leave){node.show=!!node.issue||node.children.some(c=>c.show);path.delete(id);continue;}
  if(id){seen.set(id,node);path.add(id);}
  stack.push({leave:true,id,node});
  const next=[];
  for(const d of frame.links){
   const e=graph.get(d.target);
   const child={entry:e,label:e?.title||d.label||'Unavailable result',memo:d.assumptions,depth:node.depth+1,children:[],parent:node};
   let nested=[];
   if(!graph.eligible(e))child.state=graph.groups.get(d.target)?.length>1?'Ambiguous source':e?'No longer classified':'Missing source';
   else if(path.has(d.target))child.state='Circular link';
   else {
    const parsed=G.inspect(e.m);
    nested=parsed.links;
    if(parsed.problem){child.state='Check source links';child.problem=parsed.problem;}
    else if(d.status==='check')child.state='Check assumptions';
    else if(d.stamp!==G.stamp(e))child.state=d.status==='adapt'?'Source changed · Needs adaptation':'Source changed';
    else child.state=d.status==='adapt'?'Needs adaptation':'Use directly';
   }
   child.show=child.issue=child.state!=='Use directly';
   node.children.push(child);
   next.push({id:d.target,node:child,links:nested});
  }
  for(const child of next.reverse())stack.push({enter:child});

 }
 return {rows,root,issues:rows.filter(r=>r.issue).length};
}
module.exports=build;
