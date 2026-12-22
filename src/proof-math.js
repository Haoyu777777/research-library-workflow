// Only typeset math. A memo is plain text and must not load Markdown embeds.
function parts(text){
 const spans=[],escaped=i=>{
  let n=0;while(i>0&&text[--i]==='\\')n++;
  return n%2===1;
 };
 let start=0;
 for(let i=0;i<text.length;i++){
  if(text[i]!=='$'||escaped(i))continue;
  const display=text[i+1]==='$',length=display?2:1;
  let j=i+length;
  for(;j<text.length;j++){
   if(text[j]!=='$'||escaped(j))continue;
   if((text[j+1]==='$')===display)break;
   if(!display)break;
  }
  if(j===text.length||(!display&&text[j+1]==='$')){i+=length-1;continue;}
  const tex=text.slice(i+length,j);
  if(!tex.trim()){i=j+length-1;continue;}
  if(start<i)spans.push({text:text.slice(start,i)});
  start=j+length;
  spans.push({text:text.slice(i,start),tex,display});i=start-1;
 }
 if(start<text.length)spans.push({text:text.slice(start)});
 return spans;
}
module.exports=parts;
module.exports.typeset=function typeset(el,value){
 const {renderMath,finishRenderMath}=require('obsidian');
 el.empty();el.addClass('rl-proof-text');
 let math=false;
 for(const part of parts(value)){
  if(part.tex){
   try{
    el.appendChild(renderMath(part.tex,part.display));math=true;
    continue;
   }catch{}
  }
  el.appendChild(el.ownerDocument.createTextNode(part.text));
 }
 if(math)finishRenderMath();
};
