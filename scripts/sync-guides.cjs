const fs=require('node:fs'),path=require('node:path');
function syncGuides(root){
  const docs=path.join(root,'docs'),assets={};
  for(const file of fs.readdirSync(docs).filter(f=>f.endsWith('.md')).sort()){
    assets['Help/'+file]=fs.readFileSync(path.join(docs,file),'utf8').replace(/\r\n?/g,'\n');
  }
  fs.writeFileSync(path.join(root,'src/guide-assets.js'),
    '// Generated from docs by scripts/sync-guides.cjs.\nmodule.exports='+JSON.stringify(assets,null,2)+';\n');
}
if(require.main===module)syncGuides(path.resolve(__dirname,'..'));
module.exports=syncGuides;
