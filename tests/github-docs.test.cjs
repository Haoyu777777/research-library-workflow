const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync,existsSync,lstatSync,readdirSync}=require('node:fs');
const path=require('node:path'),{createHash}=require('node:crypto');
const root=path.resolve(__dirname,'..');
const read=file=>readFileSync(path.join(root,file),'utf8');
const mediaBase='https://raw.githubusercontent.com/Haoyu777777/research-library-workflow/main/media/';
const reviewed={
 'reading.png':'afab9268b57f5641e19ea88574106bbfbb0b11f612cc62c74c169e03cd7b3733',
 'compare.png':'29c8f7ec2e33a4e55f60c891a5968ce97948685ce64c1a9533aaae408c489441',
 'proof-map.png':'9f5e9381e647f70068ff213b16405400301f13559229dd5848e73a4609f8a216',
 'walkthrough.gif':'32ba62f89b3b6e99b3fc0244eed159c61f2d693366b7534194b5cce434688b5f'
};
test('GitHub guides link to existing files and section headings',()=>{
 for(const file of ['README.md','GUIDE.md','CONTRIBUTING.md']){
  const body=read(file);
  assert.equal(body.match(/^# /gm)?.length,1);
  for(const [,href] of body.matchAll(/\]\(([^)]+)\)/g)){
   if(href.startsWith('https://'))continue;
   const [target,anchor]=decodeURIComponent(href).split('#');
   const text=read(target||file);
   if(anchor){
    const headings=[...text.matchAll(/^#+ (.+)$/gm)].map(m=>m[1].toLowerCase().replace(/[^a-z0-9 -]/g,'').replace(/ /g,'-'));
    assert(headings.includes(anchor),file+' has a broken link to '+href);
   }
  }
 }
});
test('Only the reviewed fictional captures are embedded and none ship with the plugin',()=>{
 const images=[...read('README.md').matchAll(/!\[([^\]]*)\]\(([^)]+)\)/g)];
 assert.deepEqual(images.map(([,alt,url])=>{
  assert(alt.trim()&&url.startsWith(mediaBase));
  return url.slice(mediaBase.length);
 }).sort(),Object.keys(reviewed).sort());
 assert(!read('scripts/package.py').includes("'media/"));
 // Source downloads omit binary documentation assets. A checkout includes them.
 const folder=path.join(root,'media');
 if(!existsSync(folder)&&!existsSync(path.join(root,'.git')))return;
 assert.deepEqual(readdirSync(folder).sort(),Object.keys(reviewed).sort());
 for(const [name,digest] of Object.entries(reviewed)){
  const file=path.join(folder,name);
  assert(lstatSync(file).isFile());
  assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'),digest,name);
 }
});
