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
test('Every PDF.js loader in the desktop bundle explicitly disables evaluation',()=>{
  const calls=[...build()['main.js'].matchAll(/pdfjsLib\.getDocument\(([^;]+?)\}\)/g)];
  assert(calls.length>0);
  for(const [,options] of calls)assert.match(options,/\bisEvalSupported\s*:\s*false\b/);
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
    const text=fs.readFileSync(path.join(folder,file),'utf8').replace(/\r\n?/g,'\n');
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

test('public build and packaging use the same content checks without exposing matches',()=>{
  const check=require('../scripts/public-content.cjs');
  const {spawnSync}=require('node:child_process');
  const examples=[
    ['','Users','fiction','file'].join('/'),['C:','Users','fiction','file'].join('\\'),
    'reader@'+'example.invalid','github_'+'pat_'+'x'.repeat(30),
    'refresh'+'Token','dynamic'+'_agent_client','api_key: "'+'x'.repeat(16)+'"',
    'Library records'+'/fiction.md','chatgpt-host'+'.json','\0'
  ];
  for(const text of examples)assert.throws(()=>check({'note.md':text}),/private or binary content in note.md/);
  const result=spawnSync(process.execPath,['scripts/public-content.cjs'],{
    cwd:root,input:JSON.stringify({'sample.md':examples[2]}),encoding:'utf8'
  });
  assert.notEqual(result.status,0);assert.match(result.stderr,/sample\.md/);
  assert.ok(!result.stderr.includes(examples[2]));
  check({'note.md':'A fictional library and a local PDF.'});
});

test('guide generation is stable across mixed line endings and preserves the guide source',t=>{
  const sync=require('../scripts/sync-guides.cjs');
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'rl-guides-'));
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
  for(const name of ['src','docs'])fs.mkdirSync(path.join(tmp,name));
  const source=path.join(tmp,'docs','Orbit.md'),file=path.join(tmp,'src','guide-assets.js');
  const mixed='# Orbit\r\n\rExample\n';
  fs.writeFileSync(source,mixed);sync(tmp);
  const first=fs.readFileSync(file,'utf8');
  assert.equal(fs.readFileSync(source,'utf8'),mixed);
  assert.equal(require(file)['Help/Orbit.md'],'# Orbit\n\nExample\n');
  fs.writeFileSync(source,'# Orbit\n\nExample\n');sync(tmp);
  assert.equal(fs.readFileSync(file,'utf8'),first);
});

test('the explicit source archive includes every public build module and regression suite',()=>{
  const script=fs.readFileSync(path.join(root,'scripts/package.py'),'utf8');
  const files=[...script.matchAll(/^    '([^']+)',$/gm)].map(m=>m[1]);
  assert.equal(files.length,new Set(files).size);
  for(const dir of ['src','scripts','tests']){
    for(const name of fs.readdirSync(path.join(root,dir))){
      if(/\.(?:c?js|css|py)$/.test(name))assert.ok(files.includes(dir+'/'+name),name);
    }
  }
});

test('property and title hiding stays scoped, with qualified paths for nested Help links',()=>{
  const css=build()['styles.css'];
  for(const [,selectors,body] of css.matchAll(/([^{}]+)\{([^{}]+)\}/g)){
    if(/display:\s*none/.test(body)&&/\.metadata-container|\.inline-title|\.rl-optional-empty/.test(selectors)){
      for(const line of selectors.trim().split(/,\s*\n/))assert.match(line,/\.rl-library-page/);
    }
  }
  assert.match(css,/\.rl-help .*data-href\$="\/Home".*data-href\*="\/Help\/"/);
  assert.doesNotMatch(css,/font-size:\s*0\s*[;}]/);
  assert.match(css,/\.nav-folder-title.*:not\(:has\(input,\[contenteditable=true\]\)\).*\.rl-export-caption/);
});

test('built search rules are plugin-scoped and the base grid is defined once',()=>{
  const css=build()['styles.css'].replace(/\/\*[\s\S]*?\*\//g,'');
  // Keep comma-separated alternatives inside :is(...) in their parent selector.
  const selectors=[...css.matchAll(/([^{}]+)\{/g)].flatMap(m=>m[1].split(/,(?![^()]*\))/).map(s=>s.trim()));
  const search=selectors.filter(s=>/\.research-search-(?:controls|result)\b|\.rl-search-panel\b/.test(s));
  assert(search.includes('.research-library-ui .research-search-result .research-statement'));
  assert.equal(search.filter(s=>s==='.research-library-ui .research-search-controls').length,1);
  assert.deepEqual(search.filter(s=>!s.startsWith('.research-library-ui ')),[]);
  assert.equal(new Set(search).size,search.length);
});

test('Home reserves vertical room for keyboard focus on wrapped tabs and keeps row outlines inside the pane',()=>{
  const css=build()['styles.css'];
  const gaps=[...css.matchAll(/\.rl-home \.rl-h-tabs\s*\{[^}]*?gap:\s*(\d+)px/g)];
  assert.ok(gaps.length>=2&&gaps.every(m=>Number(m[1])>=5));
  assert.match(css,/\.rl-home \.rl-h-tabs \.research-button\s*\{[^}]*overflow-wrap:anywhere/);
  assert.match(css,/\.rl-home \.research-button\.rl-h-row:focus-visible\s*\{[^}]*outline-offset:\s*-2px/);
});
test('built keyboard focus rules cover notebook, note creation, LaTeX and example dialogs',()=>{
  const css=build()['styles.css'];
  const rules=[...css.matchAll(/\.research-library-ui :is\(([^)]+)\)\s+:is\(([^)]+)\):focus-visible\s*\{([^}]+)\}/g)];
  for(const dialog of ['.rl-book','.rl-book-create','.rl-tex','.rl-example']){
    const rule=rules.find(m=>m[1].split(',').map(v=>v.trim()).includes(dialog));
    assert(rule,dialog);
    for(const control of ['button','input','textarea','select'])assert(rule[2].split(',').includes(control));
    assert.match(rule[3],/outline:\s*2px solid/);
  }
});
