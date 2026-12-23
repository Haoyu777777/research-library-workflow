const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const {build,writeBuild} = require('../scripts/build.cjs');
const root = path.resolve(__dirname, '..');

test('Package, plugin and minimum app versions agree', () => {
  const manifest = require('../manifest.json');
  assert.equal(manifest.id, 'research-library-workflow');
  assert.equal(manifest.version, require('../package.json').version);
  assert.equal(require('../versions.json')[manifest.version], manifest.minAppVersion);
  assert.equal(manifest.isDesktopOnly,true);
});
test('Fresh build is reproducible and never packages private modules or unexpected files', t => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'research-release-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const assets=build();
  assert.deepEqual(writeBuild(dir).sort(),['main.js','manifest.json','styles.css']);
  for(const name of fs.readdirSync(dir))assert.equal(fs.readFileSync(path.join(dir,name),'utf8'),assets[name]);
  for(const file of ['credential-store.js','chatgpt-plan.js'])assert(!fs.existsSync(path.join(root,'src',file)));
  const data=path.join(dir,'data.json');
  fs.writeFileSync(data,'private');
  assert.throws(()=>writeBuild(dir),/Unexpected release entry/);
  assert.equal(fs.readFileSync(data,'utf8'),'private');
});
test('A release build refuses linked destinations before overwriting any existing asset',t=>{
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'rl-build-'));
  t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
  const out=path.join(base,'dist'),other=path.join(base,'fictional.txt');
  fs.mkdirSync(out);
  fs.writeFileSync(other,'fictional writing');
  fs.linkSync(other,path.join(out,'main.js'));
  assert.throws(()=>writeBuild(out),/Unexpected release entry/);
  assert.equal(fs.readFileSync(other,'utf8'),'fictional writing');
  const linked=path.join(base,'linked');
  fs.symlinkSync(out,linked,process.platform==='win32'?'junction':'dir');
  assert.throws(()=>writeBuild(linked),/directory link/);
});
test('Installed Help matches the distribution guides, with single titles and escaped table links', () => {
  const folder=path.join(root,'docs');
  const expected={};
  for(const file of fs.readdirSync(folder).filter(name=>name.endsWith('.md'))){
    const text=fs.readFileSync(path.join(folder,file),'utf8');
    assert.equal(text.match(/^# .+$/gm)?.length,1,file);
    for(const line of text.split('\n').filter(line=>line.startsWith('|')))
      assert.doesNotMatch(line,/\[\[[^\]]*?(?<!\\)\|/,file+' '+line);
    expected['Help/'+file]=text;
  }
  const installed=require('../src/guide-assets');
  assert.deepEqual(Object.keys(installed).sort(),Object.keys(expected).sort());
  for(const [file,text] of Object.entries(expected))assert(installed[file]===text,file+' differs. Run node scripts/sync-guides.cjs');
});
test('Fresh installations contain exactly the reviewed set of public Help pages',()=>{
  const expected=['AI connection and release checks','AI transcription','Backups and synchronization','Citations',
    'Design and navigation','Library setup','Math commands','Pilot guide','Project review','Questions',
    'Research library naming guide','Result connections','Result reuse','Search and review','Start here','Troubleshooting'];
  assert.deepEqual(Object.keys(require('../src/guide-assets')).sort(),expected.map(f=>'Help/'+f+'.md').sort());
});
