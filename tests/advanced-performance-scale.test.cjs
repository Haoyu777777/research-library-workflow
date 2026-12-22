const test=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module');
const load=Module._load;
Module._load=function(id,...args){return id==='obsidian'?{Modal:class{},MarkdownRenderChild:class{}}:load.call(this,id,...args)};
const Search=require('../src/search-review'),Workflow=require('../src/annotations'),Home=require('../src/home');
Module._load=load;

function fixture(count){
 const files=[],stats={scans:0};
 const plugin={app:{vault:{getMarkdownFiles(){stats.scans++;return files.slice()}}},projects:{ids:m=>[m.project]},fields:f=>f.meta};
 const search=new Search(plugin),flow=new Workflow(plugin);
 function add(path,meta,body){
  const file={path,basename:path.split('/').pop().slice(0,-3),meta};
  files.push(file);search.records.set(path,Search.makeEntry(file,body,meta));
 }
 for(let i=0;i<count;i++){
  const source_pdf='Papers/Graph '+i+'.pdf',source_sha256='edition-'+i,reference='References/Graph '+i+'.md';
  add(reference,{title:'Graph '+i,source_pdf,source_sha256,author:[{given:'A',family:'Author'+i}],project:'p'+i%4,local_processing_only:i%7===0},'## Notes\nFinite graphs');
  for(let j=1;j<=10;j++){
   add('Annotations/'+i+'/p'+j+'.md',{type:'research-annotation',source_pdf,source_sha256,source_page:j,reference:j%2?reference:undefined,annotation_title:'Bound '+i+' page '+j,source_text:'Consider a connected finite graph of degree d.'},
     '## My thoughts\n'+(j===3?'Spectral gap of SL₂(ℤ)':'A random walk on a finite graph')+' and the bound in part '+i+'.\n'+(j===7?'## Questions to check\nIs regularity needed?':''));
  }
 }
 return {search,flow,stats};
}

const bench=!!process.env.RL_SCALE;
test('Search, formula matching and PDF comment lookup at scale',()=>{
 const n=bench?500:20;
 global.gc?.();
 const heap=process.memoryUsage().heapUsed;
 const ms={},timed=(name,fn)=>{const t=performance.now(),v=fn();(ms[name]??=[]).push(performance.now()-t);return v};
 const {search:s,flow,stats}=timed('makeEntries',()=>fixture(n));
 for(let i=0;i<(bench?5:1);i++){
  const entries=timed('home',()=>s.search({q:''}));
  assert.equal(entries.length,n*11);
  assert.equal(entries.filter(e=>e.type==='annotation'&&e.localOnly).length,Math.ceil(n/7)*10);
  const questions=timed('questions',()=>s.search({q:'regularity',view:'questions'}));
  assert.equal(questions.length,n);
  const math=timed('mathIndex',()=>entries.map(Search.math.record));
  const hits=timed('formula',()=>Home.unified(entries,math,'SL_2(ℤ)',Search));
  assert.equal(hits.length,n);
  assert.equal(new Set(hits.map(h=>h.entry.parent.path)).size,n);
  stats.scans=0;
  const total=timed('comments',()=>{
   const lookup=flow.paperNoteLookup();
   return s.references().reduce((total,r)=>total+lookup(r.m.source_pdf,r.m.source_sha256).length,0);
  });
  assert.equal(total,10*n);assert.equal(stats.scans,1);
 }
 global.gc?.();
 const MiB=bytes=>Math.round(bytes/1048576*10)/10;
 if(bench)console.log(JSON.stringify({papers:n,comments:10*n,scans:stats.scans,ms:Object.fromEntries(Object.entries(ms).map(([k,v])=>[k,+v.sort((a,b)=>a-b)[v.length>>1].toFixed(2)])),retainedMiB:MiB(process.memoryUsage().heapUsed-heap),peakRSSMiB:MiB(process.resourceUsage().maxRSS*1024)}));
});
