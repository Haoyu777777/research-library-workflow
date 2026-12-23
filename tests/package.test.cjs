const test=require('node:test'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
test('Release excludes stray files, private paths, credentials and symlinks',()=>{
  execFileSync(process.platform==='win32'?'python':'python3',['-B','-c',`
from scripts.package import *
from io import BytesIO
assert len(SOURCES)==len(set(SOURCES))
assert all(not Path(f).is_absolute() and '..' not in Path(f).parts for f in SOURCES)
assert not any(f.endswith(('.pdf','.bib','.zip','data.json')) or '.obsidian/' in f for f in SOURCES)
with tempfile.TemporaryDirectory() as tmp:
    root=Path(tmp).resolve()
    sample=root/'note.md'
    for secret in ['/'.join(['','Users','sample','file']), 'user'+'@'+'example.invalid', 'ghp_'+'A'*25, 'binary'+chr(0)]:
        sample.write_text(secret)
        try: read_checked(root,'note.md')
        except ValueError: pass
        else: raise AssertionError('unexpected private value')
    sample.write_text('safe')
    if __import__('os').name=='nt': (root/'link').hardlink_to(sample)
    else: (root/'link').symlink_to(sample)
    try: read_checked(root,'link')
    except ValueError: pass
    else: raise AssertionError('symlink followed')
    assets={name:b'content' for name in ASSETS}
    verify_archive(BytesIO(archive(assets)),assets)
    for bad in [dict(assets,extra=b'unexpected'),dict(assets,**{'main.js':b'changed'}),{'main.js':b'content'}]:
        try: verify_archive(BytesIO(archive(bad)),assets)
        except ValueError: pass
        else: raise AssertionError('unexpected installer contents')
    assert archive(assets)==archive(assets)
    assert set(zipfile.ZipFile(BytesIO(archive(assets))).namelist())=={ID+'/'+name for name in ASSETS}
`],{cwd:require('node:path').resolve(__dirname,'..')});
});
