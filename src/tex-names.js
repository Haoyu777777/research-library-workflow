const Desktop=require('./desktop');
const legacy=/^LaTeX-(\d{4}-\d\d-\d\d)-[a-f0-9]{8}$/;
function clean(value){
 const raw=value.normalize('NFC').replace(/[\x00-\x1f\x7f\\/:*?"<>|#^[\]]+/g,' ').replace(/\s+/g,' ').trim().replace(/^\.+/,'').trim();
 let name='',size=0;
 for(const ch of raw){
  size+=Buffer.byteLength(ch);
  if(size>175)break;
  name+=ch;
 }
 return Desktop.portable(name.replace(/[. ]+$/,''));
}
function suggest(titles){
 const items=titles.map(clean).filter(Boolean);
 const head=items.slice(0,2).join(' + ');
 if(clean(head)!==head)return clean(items[0]||'Research notes')+' + '+(items.length-1)+' more';
 return (head||'Research notes')+(items.length>2?' + '+(items.length-2)+' more':'');
}
function day(now){
 const pad=n=>String(n).padStart(2,'0');
 return [now.getFullYear(),pad(now.getMonth()+1),pad(now.getDate())].join('-');
}
function next(title,existing,now=new Date()){
 const name=clean(title);
 if(!name)throw Error('Enter a name for this export.');
 const used=new Set(existing.map(n=>n.normalize('NFC').toLowerCase()));
 const base=name+' - '+day(now);
 let result=base;
 for(let i=2;used.has(result.toLowerCase());i++)result=base+' ('+i+')';
 return result;
}
function describe(name,tex){
 const old=name.match(legacy);
 if(!old&&(!/ - \d{4}-\d\d-\d\d(?: \(\d+\))?$/.test(name)||!tex.includes('\\newcommand{\\RLheading}')))return;
 if(!tex.startsWith('\\documentclass')||!tex.includes('\\begin{document}'))return;
 const titles=[...tex.matchAll(old?/^\\(?:section\*|RLheading)\{(.+)\}\r?$/gm:/^\\RLheading\{(.+)\}\r?$/gm)]
  .map(m=>m[1].replace(/\\([&%_#{}$])/g,'$1').replace(/\$/g,'').trim());
 if(!titles.length)return;
 return {label:old?suggest(titles)+' - '+old[1]:name,titles};
}
// Called only for an existing Exports/<dated folder>/main.tex, even mid-edit.
function edited(name){
 const old=name.match(legacy);
 if(old)return {label:'LaTeX export - '+old[1],titles:[]};
 if(/^.+ - \d{4}-\d\d-\d\d(?: \(\d+\))?$/.test(name))return {label:name,titles:[]};
}
module.exports={clean,suggest,next,describe,legacy,edited};
