function clean(rects){return rects.map(r=>{if(!Array.isArray(r)||r.length!==4||!r.every(Number.isFinite))throw Error('Invalid highlight geometry.');return [Math.min(r[0],r[2]),Math.min(r[1],r[3]),Math.max(r[0],r[2]),Math.max(r[1],r[3])];}).filter(r=>r[2]>r[0]&&r[3]>r[1]);}
// Exact rectangular union: no point is painted twice, even when PDF text spans
// have nested or bridging bounding boxes (common around mathematical symbols).
function union(input){const rs=clean(input),ys=[...new Set(rs.flatMap(r=>[r[1],r[3]]))].sort((a,b)=>a-b),out=[];for(let i=1;i<ys.length;i++){const y0=ys[i-1],y1=ys[i],spans=rs.filter(r=>r[1]<y1&&r[3]>y0).map(r=>[r[0],r[2]]).sort((a,b)=>a[0]-b[0]),merged=[];for(const x of spans){const prev=merged.at(-1);if(prev&&x[0]<=prev[1])prev[1]=Math.max(prev[1],x[1]);else merged.push([...x]);}for(const [x0,x1]of merged){const prior=out.find(r=>r[0]===x0&&r[2]===x1&&r[3]===y0);if(prior)prior[3]=y1;else out.push([x0,y0,x1,y1]);}}return out;}
function bounds(rs){rs=clean(rs);if(!rs.length)throw Error('Select a text passage first.');return [Math.min(...rs.map(r=>r[0])),Math.min(...rs.map(r=>r[1])),Math.max(...rs.map(r=>r[2])),Math.max(...rs.map(r=>r[3]))];}
function lineRects(input){
  const height=r=>r[3]-r[1];
  const verticalOverlap=(a,b)=>Math.min(a[3],b[3])-Math.max(a[1],b[1]);
  const rows=[];
  for(const rect of clean(input).sort((a,b)=>height(b)-height(a)||a[0]-b[0])){
    const matches=rows.filter(({anchor,box})=>{
      const gap=Math.max(box[0]-rect[2],rect[0]-box[2],0);
      const overlap=verticalOverlap(anchor,rect);
      const touches=gap<=Math.min(4,height(anchor)*.5)&&overlap>=height(rect)*.2;
      // Justified spaces can be wider than the gaps beside scripts. Bridge
      // those spaces only when both rectangles are clearly on the same row.
      const words=gap<=Math.min(7,height(anchor)*.65)&&overlap>=height(rect)*.65;
      // Previously normalized quads may encode a little step as a thin strip.
      const edge=height(rect)<=height(anchor)*.25&&overlap>=-.02&&
        rect[0]>=box[0]-.02&&rect[2]<=box[2]+.02;
      return touches||words||edge;
    });
    // Keep each row anchored to its original height. A small symbol between
    // two rows must not join them or expand the acceptance band for later rows.
    const row=matches[0];
    if(!row||matches.some(other=>verticalOverlap(row.anchor,other.anchor)<Math.min(height(row.anchor),height(other.anchor))*.65)){
      rows.push({anchor:rect,box:rect});
      continue;
    }
    row.box=bounds([rect,...matches.map(other=>other.box)]);
    for(const other of matches.slice(1))rows.splice(rows.indexOf(other),1);
  }
  return union(rows.map(row=>row.box));
}
function padTextRects(rects,pageBounds,neighbors=[]){
  const nearby=[...rects,...neighbors];
  const selected=new Set(rects);
  const padded=rects.map(rect=>{
    const [left,bottom,right,top]=rect,height=top-bottom;
    const side=Math.min(1.3,height*.12),vertical=Math.min(.9,height*.08);
    let x0=left-side,x1=right+side,y0=bottom-vertical,y1=top+vertical;
    for(const other of nearby){
      if(other===rect)continue;
      const [a,b,c,d]=other;
      const sameRow=Math.min(top,d)-Math.max(bottom,b)>=Math.min(height,d-b)*.5;
      if(sameRow&&a<left&&c<=left+.25){
        if(selected.has(other)&&left-c<10)x0=left;
        else x0=Math.max(x0,Math.min(left,c+.12));
      }
      if(sameRow&&c>right&&a>=right-.25){
        if(selected.has(other)&&a-right<10)x1=right;
        else x1=Math.min(x1,Math.max(right,a-.12));
      }
      if(Math.min(right,c)<=Math.max(left,a))continue;
      if(d<=bottom)y0=Math.max(y0,bottom-(bottom-d)*.35);
      if(b>=top)y1=Math.min(y1,top+(b-top)*.35);
    }
    if(pageBounds){
      const [a,b,c,d]=pageBounds;
      x0=Math.max(x0,a);x1=Math.min(x1,c);y0=Math.max(y0,b);y1=Math.min(y1,d);
    }
    return [x0,y0,x1,y1];
  }).filter(([x0,y0,x1,y1])=>x1>x0&&y1>y0);
  return union(padded);
}
function cropBounds(page){
  const {x,y,width,height}=page.getCropBox();
  return [x,y,x+width,y+height];
}
function selectionTextRects(items,[first,start,last,end],pageBounds){
  if(!items||first<0||last<first||last>=items.length||start<0||end<0)return null;
  const rects=[],neighbors=[];
  const glyphRect=character=>{
    const rect=character?.r;
    return Array.isArray(rect)&&rect.length===4&&rect.every(Number.isFinite)?rect:null;
  };
  let horizontal=true;
  for(let index=first;index<=last;index++){
    const item=items[index],text=item?.str||'',from=index===first?start:0,to=index===last?end:text.length;
    if(from>to||to>text.length)return null;
    if(!text.slice(from,to).trim())continue;
    const characters=item.chars;
    if(!characters?.length)return null;
    const expected=text.replace(/^\s+/,'').normalize('NFKC'),skip=text.length-text.trimStart().length;
    const content=characters.map(char=>(char.u||char.c||'').normalize('NFKC'));
    const mapped=content.join(''),offset=mapped.length-mapped.trimStart().length;
    if(mapped.slice(offset).trimEnd()!==expected.trimEnd())return null;
    const left=offset+text.slice(skip,Math.max(skip,from)).normalize('NFKC').length;
    const right=offset+text.slice(skip,to).normalize('NFKC').length;
    let at=0;
    for(let i=0;i<characters.length;i++){
      const next=at+content[i].length;
      if(next>left&&at<right&&content[i].trim()){
        const rect=glyphRect(characters[i]);
        if(!rect)return null;
        rects.push(rect);
      }else if(pageBounds&&(index===first||index===last)&&content[i].trim()){
        const rect=glyphRect(characters[i]);
        if(rect)neighbors.push(rect);
      }
      at=next;
    }
    horizontal&&=!(item.transform?.[1]||item.transform?.[2]);
  }
  if(!rects.length)return null;
  if(pageBounds){
    for(const [edge,step] of [[first,-1],[last,1]]){
      for(let index=edge+step;Math.abs(index-edge)<=4&&index>=0&&index<items.length;index+=step){
        if(!items[index]?.str?.trim())continue;
        const chars=items[index].chars||[];
        const char=(step<0?chars.findLast:chars.find).call(chars,c=>(c.u||c.c||'').trim());
        const rect=glyphRect(char);
        if(rect)neighbors.push(rect);
        break;
      }
    }
  }
  let result=horizontal?lineRects(rects):union(rects);
  if(horizontal&&pageBounds)result=padTextRects(result,pageBounds,neighbors);
  return result.length?result:null;
}
function fromQuads(values,{alignLines=false}={}){
  if(!values.length||values.length%8||!values.every(Number.isFinite))throw Error('This annotation has no editable text highlight.');
  const rects=[];
  for(let i=0;i<values.length;i+=8){
    // PDF writers use different vertex orders. Horizontal highlights have
    // two vertical sides, even when they step from a superscript to the text.
    const points=[];
    for(let j=i;j<i+8;j+=2)points.push([values[j],values[j+1]]);
    points.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
    const [a,b,c,d]=points;
    const left=[Math.min(a[1],b[1]),Math.max(a[1],b[1])];
    const right=[Math.min(c[1],d[1]),Math.max(c[1],d[1])];
    if(b[0]-a[0]>.02||d[0]-c[0]>.02||Math.min(left[1],right[1])<=Math.max(left[0],right[0])){
      throw Error('Highlights on rotated or slanted text cannot be reshaped.');
    }
    if(c[0]<=b[0])throw Error('This annotation has no editable text highlight.');
    rects.push([a[0],Math.min(left[0],right[0]),d[0],Math.max(left[1],right[1])]);
  }
  return alignLines?lineRects(rects):union(rects);
}
function covers(outer,inner,tolerance=2){const expanded=outer.map(r=>[r[0]-tolerance,r[1]-tolerance,r[2]+tolerance,r[3]+tolerance]);return clean(inner).every(r=>{const area=(r[2]-r[0])*(r[3]-r[1]),inside=union(expanded.map(s=>[Math.max(r[0],s[0]),Math.max(r[1],s[1]),Math.min(r[2],s[2]),Math.min(r[3],s[3])]).filter(s=>s[2]>s[0]&&s[3]>s[1])).reduce((a,s)=>a+(s[2]-s[0])*(s[3]-s[1]),0);return inside>=area-.01;});}
module.exports={union,bounds,fromQuads,covers,lineRects,selectionTextRects,padTextRects,cropBounds};
