const test=require('node:test'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
test('the disposable desktop lab verifies fixed originals and refuses reuse or redirected files',()=>{
 execFileSync(process.platform==='win32'?'python':'python3',['-B','-c',String.raw`
from scripts.desktop_lab import *
import tempfile
runtime = {name: b'fictional' for name in RUNTIME}
runtime['manifest.json'] = (ROOT / 'manifest.json').read_bytes()
samples = (b'orbit', b'draft', b'outside')
with tempfile.TemporaryDirectory() as temp:
    folder = Path(temp) / 'Lab'
    result = prepare(folder, runtime, samples)
    assert verify(folder) == result
    assert len(expected_names()) == 11
    assert (folder / 'Shared/Work/Keep.md').read_bytes().startswith(b'\xef\xbb\xbf')
    assert not (folder / 'Shared/Work/Study').exists()
    control = folder / 'Shared/Home.md'
    control.write_bytes(b'changed')
    try: prepare(folder, runtime, samples)
    except FileExistsError: pass
    else: raise AssertionError('lab reused')
    assert control.read_bytes() == b'changed'
    try: verify(folder)
    except ValueError as e: assert 'Shared/Home.md' in str(e)
    else: raise AssertionError('change missed')
    control.unlink()
    os.link(folder / 'Inputs/Draft.pdf', control)
    try: verify(folder)
    except ValueError as e: assert 'regular fixture' in str(e)
    else: raise AssertionError('linked file accepted')
    (folder / RECEIPT).write_text(json.dumps({'format': MARKER, 'hashes': {'../other': ''}}))
    try: verify(folder)
    except ValueError as e: assert 'receipt' in str(e)
    else: raise AssertionError('foreign name accepted')
`],{cwd:require('node:path').resolve(__dirname,'..')});
});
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

test('Community preflight checks local identity, documentation and exactly three matching install files',()=>{
  execFileSync(process.platform==='win32'?'python':'python3',['-B','-c',`
from scripts import package as pkg
import json, tempfile
from pathlib import Path
read = lambda name: (pkg.ROOT / name).read_bytes()
files = {name: read(name) for name in ('manifest.json','package.json','versions.json','README.md','LICENSE')}
meta = json.loads(files['manifest.json'])
def rejected(action):
    try: action()
    except ValueError: return
    raise AssertionError('incorrect candidate passed')
assert pkg.validate_metadata(files) == meta['version']
for field, value in [('version','v1.0.0'),('id','other'),('minAppVersion','1.2.3'),('isDesktopOnly','false'),
                     ('description','a'*250+'.'),('description','no period'),('author',' ')]:
    bad = {**files,'manifest.json':json.dumps({**meta,field:value})}
    rejected(lambda: pkg.validate_metadata(bad))
for name in ['README.md','LICENSE']:
    rejected(lambda: pkg.validate_metadata({**files,name:b''}))
with tempfile.TemporaryDirectory() as tmp:
    folder = Path(tmp).resolve()
    assets = {name: b'fictional' for name in pkg.ASSETS}
    for name, data in assets.items(): (folder / name).write_bytes(data)
    pkg.verify_distribution(folder,assets)
    (folder / 'data.json').write_text('{}')
    rejected(lambda: pkg.verify_distribution(folder,assets))
    (folder / 'data.json').unlink()
    (folder / 'main.js').write_bytes(b'stale')
    rejected(lambda: pkg.verify_distribution(folder,assets))
    assert (folder / 'main.js').read_bytes() == b'stale'
`],{cwd:require('node:path').resolve(__dirname,'..')});
});
test('one different or linked release file blocks the whole set before any output is written',()=>{
  execFileSync(process.platform==='win32'?'python':'python3',['-B','-c',`
from scripts import package as pkg
import os, tempfile
from pathlib import Path
with tempfile.TemporaryDirectory() as tmp:
    folder = Path(tmp).resolve()
    first, second = folder / 'one', folder / 'two'
    outputs = [(first,b'one',None),(second,b'two',None)]
    second.write_bytes(b'previous')
    try: pkg.publish_outputs(outputs)
    except ValueError: pass
    else: raise AssertionError('overwriting an existing release')
    assert not first.exists() and second.read_bytes() == b'previous'
    second.write_bytes(b'two')
    link = folder / 'linked'
    os.link(second,link)
    try: pkg.publish_outputs(outputs)
    except ValueError: pass
    else: raise AssertionError('hard-linked output')
    assert not first.exists() and second.read_bytes() == b'two'
    link.unlink()
    stamp = second.stat().st_mtime_ns
    pkg.publish_outputs(outputs)
    pkg.publish_outputs(outputs)
    assert first.read_bytes() == b'one' and second.stat().st_mtime_ns == stamp
`],{cwd:require('node:path').resolve(__dirname,'..')});
});
test('a late collision rolls back only new package files that still match this run',()=>{
  execFileSync(process.platform==='win32'?'python':'python3',['-B','-c',`
from scripts import package as pkg
from unittest.mock import patch
from pathlib import Path
import os, tempfile
link = os.link
for change in ('none', 'replacement', 'edit'):
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        keep, new, last = [root / name for name in ('existing', 'new', 'checksum')]
        keep.write_bytes(b'kept')
        def collide(staged, target):
            if target == last:
                if change == 'replacement':
                    new.unlink()
                    new.write_bytes(b'new')
                elif change == 'edit':
                    new.write_bytes(b'orbit')
                last.write_bytes(b'other writer')
            link(staged, target)
        with patch.object(pkg.os, 'link', collide):
            try: pkg.publish_outputs([(keep,b'kept',None),(new,b'new',None),(last,b'hashes',None)])
            except FileExistsError: pass
            else: raise AssertionError('missing collision')
        assert keep.read_bytes() == b'kept' and last.read_bytes() == b'other writer'
        if change == 'none': assert not new.exists()
        else: assert new.read_bytes() == (b'new' if change == 'replacement' else b'orbit')
        assert set(root.iterdir()) <= {keep, new, last}
`],{cwd:require('node:path').resolve(__dirname,'..')});
});
test('failed archive and checksum writes clean staging files and preserve previous outputs',()=>{
  execFileSync(process.platform==='win32'?'python':'python3',['-B','-c',`
from scripts import package as pkg
from unittest.mock import patch
from pathlib import Path
import tempfile

original = tempfile.NamedTemporaryFile
def interrupted(*args, short=False, **kwargs):
    handle = original(*args, **kwargs)
    def fail(data):
        written = handle.file.write(data[:1])
        if short: return written
        raise OSError('simulated full disk')
    handle.write = fail
    return handle

with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp)
    files = {'main.js': b'fictional'}
    for name, data, expected in [('orbit.zip', pkg.archive(files), files), ('checksums.txt', b'orbit', None)]:
        target = root / name
        target.write_bytes(b'previous')
        before = set(root.iterdir())
        for failure in [patch.object(tempfile, 'NamedTemporaryFile', interrupted),
                        patch.object(tempfile, 'NamedTemporaryFile', lambda **kw: interrupted(short=True, **kw)),
                        patch.object(pkg.os, 'link', side_effect=OSError('simulated publish failure'))]:
            with failure:
                try: pkg.write_output(target, data, expected)
                except OSError: pass
                else: raise AssertionError('write should fail')
            assert target.read_bytes() == b'previous'
            assert set(root.iterdir()) == before
        if expected:
            try: pkg.write_output(target, data, {'main.js': b'changed'})
            except ValueError: pass
            else: raise AssertionError('verification should fail')
            assert target.read_bytes() == b'previous'
            assert set(root.iterdir()) == before
        try: pkg.write_output(target, data, expected)
        except FileExistsError: pass
        else: raise AssertionError('late output collision was overwritten')
        assert target.read_bytes() == b'previous'
        target.unlink()
        pkg.write_output(target, data, expected)
        assert target.read_bytes() == data
        assert set(root.iterdir()) == before
`],{cwd:require('node:path').resolve(__dirname,'..')});
});
