const {test}=require('node:test'),assert=require('node:assert/strict'),g=require('../src/highlight-geometry');
const overlap=(a,b)=>Math.min(a[2],b[2])>Math.max(a[0],b[0])&&Math.min(a[3],b[3])>Math.max(a[1],b[1]);
test('Nested and bridging math rectangles are painted only once without growing the union',()=>{const input=[[0,0,10,10],[5,-2,8,12],[8,0,20,10],[0,0,10,10]],out=g.union(input);for(let i=0;i<out.length;i++)for(let j=i+1;j<out.length;j++)assert(!overlap(out[i],out[j]));for(let x=-1;x<22;x+=.25)for(let y=-3;y<14;y+=.25){const inside=r=>x>r[0]&&x<r[2]&&y>r[1]&&y<r[3];if(out.some(r=>[r[0],r[2]].includes(x)||[r[1],r[3]].includes(y)))continue;assert.equal(out.some(inside),input.some(inside));}});
test('Separated text lines stay separated and coordinates are normalized',()=>assert.deepEqual(g.union([[10,10,0,0],[0,20,10,30]]),[[0,0,10,10],[0,20,10,30]]));
test('Extension must cover the original passage; bounding box alone is insufficient',()=>{assert(g.covers([[0,0,20,10]],[[5,0,10,10]]));assert(!g.covers([[0,0,5,10],[15,0,20,10]],[[7,0,13,10]],0));});
test('PDF quad parsing rejects rotated and malformed marks',()=>{
  assert.throws(()=>g.fromQuads([0,10,10,10,2,0,12,0]),/rotated or slanted/);
  assert.throws(()=>g.fromQuads([0,10,10,13,2,0,12,3]),/rotated or slanted/);
  assert.throws(()=>g.fromQuads([]));
  assert.throws(()=>g.fromQuads([0,10,10,10,0,NaN,10,0]));
  assert.deepEqual(g.fromQuads([0,10,10,10,0,0,10,0]),[[0,0,10,10]]);
});
test('A vertical-sided superscript trapezoid is reshaped with the adjoining formula',()=>{
  const quads=[371.219,302.562,373.71,300.614,371.219,294.591,373.71,286.832,
    373.71,300.614,393.092,300.614,373.71,286.832,393.092,286.832,
    395.583,300.614,404.957,300.614,395.583,288.659,404.957,288.659];
  const expected=[[371.219,286.832,404.957,302.562]];
  assert.deepEqual(g.fromQuads(quads,{alignLines:true}),expected);
  assert.deepEqual(g.lineRects(g.fromQuads(quads)),expected);
});
test('Ordinary word spacing joins prose to inline math while column gaps and other lines stay clear',()=>{
  const input=[[346.826,588.434,407.953,601.187],[189.063,589.22,342.546,601.187],
    [417,589,440,601],[189,570,330,581]];
  assert.deepEqual(g.lineRects(input),[[189,570,330,581],[189.063,588.434,407.953,601.187],[417,589,440,601]]);
});
test('A selected numerator becomes one rectangle without joining the denominator or a separate column',()=>{
  const numerator=[[257.7,628,288.6,640],[288.6,633.3,299.4,641.3],[302.5,628,346.7,640]];
  const separate=[[281,612,323,624],[387,628,409,640]];
  assert.deepEqual(g.lineRects([...numerator,...separate]),[[281,612,323,624],[257.7,628,346.7,641.3],[387,628,409,640]]);
});
test('A previously split highlight repairs a thin step along the same line',()=>{
  const quad=([x0,y0,x1,y1])=>[x0,y1,x1,y1,x0,y0,x1,y0];
  const stored=[[258,625,346,639],[280,639,346,639.8]].flatMap(quad);
  assert.deepEqual(g.fromQuads(stored,{alignLines:true}),[[258,625,346,639.8]]);
  assert.equal(g.fromQuads(stored).length,2);
});
test('Text selection retains partial glyph positions and ignores selected edge whitespace',()=>{
  const glyphs=(text,x)=>Array.from(text,(u,index)=>({u,r:[x+index*6,12,x+(index+1)*6,22]}));
  const items=[{str:'abc',chars:glyphs(' abc',50)},{str:' ',width:4},{str:'de',chars:glyphs('de',82)}];
  assert.deepEqual(g.selectionTextRects(items,[0,1,0,3]),[[62,12,74,22]]);
  assert.deepEqual(g.selectionTextRects(items,[0,0,1,1]),[[56,12,74,22]]);
  assert.equal(g.selectionTextRects([{str:'a',chars:glyphs('b',50)}],[0,0,0,1]),null);
});
test('A full heading gets a small margin and cropped pages clip its outer bounds',()=>{
  const char=(u,left,right)=>({u,r:[left,180.51,right,191.03]});
  const items=[{str:'L.',chars:[char('L',56.693,65),char('.',65,69)]},
    {str:' ',chars:[]},{str:'I',chars:[char('I',73.1,79)]}];
  const [rect]=g.selectionTextRects(items,[0,0,1,1],[56,179,612,792]);
  assert.equal(rect[0],56);
  assert(rect[1]<180.51&&rect[2]>69&&rect[2]<73.1&&rect[3]>191.03);
});
test('A selection inside one word does not spread into either unselected letter',()=>{
  const items=[{str:'abc',chars:['a','b','c'].map((u,i)=>({u,r:[i*6,12,(i+1)*6,22]}))}];
  const [rect]=g.selectionTextRects(items,[0,1,0,2],[0,0,80,80]);
  assert.equal(rect[0],6);assert.equal(rect[2],12);
  assert(rect[1]<12&&rect[3]>22);
});
test('Margin covers an italic overhang and stops before the adjacent delimiter',()=>{
  const [rect]=g.padTextRects([[374,287,404.957,300]],[0,0,612,792],[[406.2,289,410,301]]);
  assert(rect[2]>405.841&&rect[2]<406.2);
});
test('Padding leaves a visible gap between rows and preserves separate runs on one row',()=>{
  const rects=[[0,10,20,20],[28,10,48,20],[0,21,20,31]];
  const padded=g.padTextRects(rects,[0,0,80,80]),[left,right,upper]=padded;
  assert.equal(padded.length,3);
  assert.equal(left[2],20);
  assert.equal(right[0],28);
  assert(left[3]<upper[1]);
  assert.deepEqual(g.lineRects(padded),padded);
});
