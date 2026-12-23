const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const src = path.join(root, 'src');
const read = file => fs.readFileSync(file, 'utf8');

function build() {
  const modules = new Map();
  function visit(id) {
    if (modules.has(id)) return;
    if (!/^[a-z0-9-]+$/.test(id) || ['credential-store', 'chatgpt-plan'].includes(id))
      throw Error('Invalid public module ' + id);
    const raw = read(path.join(src, id + '.js'));
    modules.set(id, raw);
    for (const m of raw.matchAll(/require\(['"]\.\/([^'"]+)['"]\)/g))
      visit(m[1].replace(/\.js$/, ''));
  }
  visit('entry');
  const code = '// Research Library Workflow. Source available under MIT.\nconst nativeRequire=require;\nconst modules={\n' +
    [...modules].map(([id, raw]) => JSON.stringify(id) + ':function(module,exports,require){\n' + raw + '\n}').join(',\n') +
    '\n};\nconst cache={};function load(id){if(!modules[id])return nativeRequire(id);if(cache[id])return cache[id].exports;const m=cache[id]={exports:{}};modules[id](m,m.exports,p=>load(p.startsWith("./")?p.slice(2).replace(/\\.js$/,""):p));return m.exports;}\nmodule.exports=load("entry");\n';
  new vm.Script(code);
  const css = fs.readdirSync(src).filter(f => f.endsWith('.css')).sort().map(f => read(path.join(src, f))).join('\n');
  const assets = {'main.js': code, 'manifest.json': read(path.join(root, 'manifest.json')), 'styles.css': css};
  for (const [file, content] of Object.entries(assets)) {
    if (/\/Users\/[^/\s]+\/|\/home\/[^/\s]+\/|dynamic_agent_client|chatgpt-host\.json|refreshToken|Library records\/|research-library-[a-z-]+\/naming-journal\.json|-----BEGIN [A-Z ]*PRIVATE KEY|GoogleDrive-[^/\s]+@/i.test(content))
      throw Error('Private content found in ' + file);
  }
  return assets;
}
function writeBuild(out) {
  const assets = build();
  fs.mkdirSync(out, {recursive:true});
  if (fs.lstatSync(out).isSymbolicLink()) throw Error('Unexpected release directory link.');
  for (const item of fs.readdirSync(out, {withFileTypes:true})) {
    if (!item.isFile() || !Object.hasOwn(assets, item.name) || fs.lstatSync(path.join(out,item.name)).nlink !== 1)
      throw Error('Unexpected release entry. Check ' + item.name + ' before rebuilding.');
  }
  for (const [file, bytes] of Object.entries(assets)) fs.writeFileSync(path.join(out,file),bytes);
  return Object.keys(assets);
}
if (require.main === module) console.log(JSON.stringify({built:true, assets:writeBuild(path.join(root,'dist'))}));
module.exports = {build, writeBuild};
