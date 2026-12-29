// Conservative local title-page suggestions; filesystem/PDF creation dates are not publication dates.
const clean=v=>String(v||'').replace(/\s+/g,' ').trim();
const printedDate=/^(?:\d{4}|(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+(?:\d{1,2},?\s+)?\d{4}|\d{4}[-/]\d{1,2}[-/]\d{1,2})$/i;
function datedColumns(text){
 if(!text.includes('|'))return null;
 const columns=text.split('|').map(clean);
 const dates=columns.filter(value=>printedDate.test(value));
 if(!dates.length)return null;
 const byline=columns[printedDate.test(columns[0])?1:0];
 return {byline,year:dates.length===1?dates[0].match(/\b\d{4}\b/)[0]:undefined};
}
const nonAuthor=/@|https?:|university|department|institute|college|faculty|laboratory|address|preprint|copyright|©|\b\d{4}\b|\b(?:street|avenue|road)\b/i;
function titlePage(items){
 const lines=[];
 for(let index=0;index<items.length;index++){
  const i=items[index];
  let text=clean(i.str);
  if(!text||!i.transform)continue;
  const y=i.transform[5],x=i.transform[4],size=i.height||Math.hypot(i.transform[2],i.transform[3]);
  // Rejoin a split year only when the glyph runs touch on the same baseline.
  const next=items[index+1];
  if(/^\d{2}$/.test(text)&&i.width>0&&!i.hasEOL&&next?.transform&&/^\d{2}$/.test(next.str)&&
     Math.abs(next.transform[5]-y)<1&&Math.abs(next.transform[4]-x-i.width)<size*.1){
   text+=next.str;index++;
  }
  if(/^[∗*†‡.,;\d\s]+$/.test(text)&&!/^\d{4}$/.test(text))continue;
  let l=lines.find(l=>Math.abs(l.y-y)<2);
  if(!l){l={y,items:[],size:0};lines.push(l);}
  l.items.push({x,text});l.size=Math.max(l.size,size);
 }
 lines.sort((a,b)=>b.y-a.y);for(const l of lines)l.text=clean(l.items.sort((a,b)=>a.x-b.x).map(i=>i.text).join(' '));
 // A short first title line can look like the start of the proof section.
 const [first,next]=lines;
 if(next&&/^proof$/i.test(first.text)&&next.text.length>12&&next.size>=first.size*.95&&
    first.y-next.y<first.size*2.2&&/^\p{Ll}/u.test(next.text)){
  next.text=first.text+' '+next.text;lines.shift();
 }
 const stop=lines.findIndex(l=>/^(?:(?:lemma|theorem|corollary|definition|proposition|proof|question|example|remark)(?=\s+\d|[.:]|$)|abstract\b|(?:\d+[. ]+)?introduction\b|1\s+(?:main|preliminaries|overview))/i.test(l.text));
 const front=lines.slice(0,stop<0?Math.min(12,lines.length):stop).filter(l=>!/^arxiv\s*:|^https?:|^(?:received|accepted|published)\b/i.test(l.text));
 if(!front.length)return {};
 const max=Math.max(...front.map(l=>l.size)),start=front.findIndex(l=>l.size>=max*.95&&l.text.length>12);
 if(start<0)return {};
 const titles=[front[start]];
 let end=start+1;
 while(end<front.length&&!printedDate.test(front[end].text)&&!datedColumns(front[end].text)&&
       front[end].size>=max*.85&&titles.at(-1).y-front[end].y<max*2.2)titles.push(front[end++]);
 const title=clean(titles.map(l=>l.text).join(' ')),rest=front.slice(end);
 // Bare numbers need proximity to the title block. Keep historical dates eligible.
 const dateLine=rest.find((l,i)=>printedDate.test(l.text)&&
  (!/^\d{4}$/.test(l.text)||(rest[i-1]||titles.at(-1)).y-l.y<max*4));
 let year=dateLine?.text.match(/\b\d{4}\b/)[0];
 const authorLines=[];
 for(const l of rest){
  // A standalone date after the authors ends the byline. A date printed
  // above the authors still leaves their names available for review.
  if(dateLine===l){if(authorLines.length)break;continue;}
  // A byline can share one PDF text run with a printed date and affiliation.
  const dated=datedColumns(l.text);
  if(dated){
   const {byline}=dated;
   year??=dated.year;
   // After a separate author line, a dated row is often an affiliation.
   if(!authorLines.length&&byline&&!nonAuthor.test(byline)&&/\p{Lu}/u.test(byline)&&
      !/[\d@=<>:!?]/.test(byline)&&(!byline.endsWith('.')||/\b(?:Jr|Sr)\.$/i.test(byline)))authorLines.push(byline);
   break;
  }
  if(/[!?]$|\b\p{Ll}{2,}\.$/u.test(l.text))break;
  if(nonAuthor.test(l.text))break;const text=l.text.replace(/[∗*†‡\d]+$/g,'').trim();if(text.length>160||/[=<>\\]/.test(text)||!/\p{Lu}/u.test(text))break;const pieces=l.items.map(i=>clean(i.text).replace(/[∗*†‡]+$/g,'').trim()).filter(Boolean),names=pieces.filter(t=>/^\p{Lu}[\p{L}.'’-]*(?:\s+\p{Lu}[\p{L}.'’-]*)+$/u.test(t));if(names.length>1&&names.length===pieces.length)authorLines.push(...names);else authorLines.push(text);if(authorLines.length>=3)break;}
 const names=authorLines.flatMap(l=>l.split(/\s+(?:and|&)\s+|\s*;\s*/i)).filter(Boolean),author=names.map(name=>({literal:name}));
 return {title,author,...(year?{year}:{})};
}
module.exports={titlePage};
