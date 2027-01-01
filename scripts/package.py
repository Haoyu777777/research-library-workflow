"""Verify the desktop candidate locally and optionally build its archives."""
import argparse
from contextlib import ExitStack, contextmanager
from pathlib import Path
import hashlib
import json
import os
import re
import stat
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parent.parent
ID = 'research-library-workflow'
ASSETS = ('main.js', 'manifest.json', 'styles.css')
SOURCES = (
    '.gitattributes',
    'src/backup-archive.js',
    'src/backup-history.js',
    'src/backup-retention.js',
    'tests/backup-retention.test.cjs',
    'src/folder-backup.js',
    'src/desktop.js',
    'tests/accessibility.test.cjs',
    'tests/lifecycle.test.cjs',
    'tests/performance-batch.test.cjs',
    'tests/windows.test.cjs',
    '.github/workflows/test.yml',
    '.gitignore',
    'BETA_CHECKLIST.md',
    'CHANGELOG.md',
    'CONTRIBUTING.md',
    'GUIDE.md',
    'LICENSE',
    'README.md',
    'RELEASE_NOTES.md',
    'THIRD_PARTY_NOTICES.md',
    'docs/AI connection and release checks.md',
    'docs/AI transcription.md',
    'docs/Backups and synchronization.md',
    'docs/Citations.md',
    'docs/Design and navigation.md',
    'docs/Library setup.md',
    'docs/Math commands.md',
    'docs/Pilot guide.md',
    'docs/Project review.md',
    'docs/Questions.md',
    'docs/Research library naming guide.md',
    'docs/Result connections.md',
    'docs/Result reuse.md',
    'docs/Search and review.md',
    'docs/Start here.md',
    'docs/Troubleshooting.md',
    'manifest.json',
    'package.json',
    'scripts/build.cjs',
    'scripts/desktop_lab.py',
    'scripts/public-content.cjs',
    'scripts/package.py',
    'scripts/sync-guides.cjs',
    'src/accessibility.js',
    'src/action-menus.js',
    'src/annotation-snapshot.js',
    'src/annotations.js',
    'src/bibliography.js',
    'src/citation-aliases.js',
    'src/citation-locator.js',
    'src/citations.js',
    'src/comparison.js',
    'src/deletion-sync.js',
    'src/distribution.css',
    'src/entry.js',
    'src/folder-setup.js',
    'src/guide-assets.js',
    'src/highlight-editing.js',
    'src/highlight-geometry.js',
    'src/home.js',
    'src/onboarding.js',
    'src/housekeeping-scan.js',
    'src/housekeeping.js',
    'src/import-review.js',
    'src/library-folders.js',
    'src/library-health.js',
    'src/library-maintenance.js',
    'src/local-vision.js',
    'src/main.js',
    'src/math-browser.js',
    'src/math-library.js',
    'src/math-search.js',
    'src/naming-rules.js',
    'src/naming.js',
    'src/notebook.js',
    'src/page-layout.js',
    'src/paper-import.js',
    'src/paper-layout.js',
    'src/pdf-annotations.js',
    'src/pdf-checkpoint.js',
    'src/pdf-content-stream.js',
    'src/pdf-document.js',
    'src/pdf-metadata.js',
    'src/preview.js',
    'src/project-review.js',
    'src/projects.js',
    'src/proof-graph.js',
    'src/proof-map.js',
    'src/proof-math.js',
    'src/proof-tracker.js',
    'src/protected-data.js',
    'src/question-status.js',
    'src/reading-panes.js',
    'src/reading-progress.js',
    'src/recovery-journal.js',
    'src/related.js',
    'src/research-library.css',
    'src/research-links.js',
    'src/result-connections.js',
    'src/result-layout.js',
    'src/result-status.js',
    'src/result-workflow.js',
    'src/search-review.css',
    'src/search-review.js',
    'src/setup-policy.js',
    'src/library-discovery.js',
    'src/front-matter.js',
    'src/library-scope.js',
    'src/library-writes.js',
    'src/similarity.js',
    'src/source-links.js',
    'src/stable-note-view.js',
    'src/tex-export.js',
    'src/tex-format.js',
    'src/tex-names.js',
    'src/transcription.js',
    'src/ui-style.js',
    'src/upgrade.js',
    'src/workspace-events.js',
    'src/quick-note.js',
    'src/quick-note.css',
    'src/cited-result.js',
    'src/folder-restore.js',
    'tests/folder-restore.test.cjs',
    'tests/quick-note.test.cjs',
    'tests/action-menus.test.cjs',
    'tests/advanced-compare-compare.test.cjs',
    'tests/advanced-compare-result-layout.test.cjs',
    'tests/advanced-housekeeping-scan.test.cjs',
    'tests/advanced-links-links.test.cjs',
    'tests/advanced-math-find-search.test.cjs',
    'tests/advanced-math-library-index.test.cjs',
    'tests/advanced-math-library-metadata.test.cjs',
    'tests/advanced-math-library-work.test.cjs',
    'tests/advanced-notebook-annotation-counts.test.cjs',
    'tests/advanced-notebook-help.test.cjs',
    'tests/advanced-notebook-home.test.cjs',
    'tests/advanced-notebook-navigation.test.cjs',
    'tests/advanced-notebook-notebook.test.cjs',
    'tests/advanced-notebook-page-layout.test.cjs',
    'tests/advanced-notebook-titles.test.cjs',
    'tests/advanced-performance-scale.test.cjs',
    'tests/advanced-performance-workflows.test.cjs',
    'tests/advanced-proof-map-map.test.cjs',
    'tests/advanced-proofs-graph.test.cjs',
    'tests/advanced-proofs-math.test.cjs',
    'tests/advanced-proofs-memo.test.cjs',
    'tests/advanced-reading-reading.test.cjs',
    'tests/advanced-recovery-protected-data.test.cjs',
    'tests/advanced-related-panes.test.cjs',
    'tests/advanced-related-preview.test.cjs',
    'tests/library-discovery.test.cjs',
    'tests/library-scope.test.cjs',
    'tests/library-writes.test.cjs',
    'tests/advanced-related-similarity.test.cjs',
    'tests/advanced-tex-format.test.cjs',
    'tests/comment-sync.test.cjs',
    'tests/pdf-isolation.test.cjs',
    'tests/pdf-checkpoint.test.cjs',
    'tests/deferred-workflows.test.cjs',
    'tests/github-docs.test.cjs',
    'tests/highlight-geometry.test.cjs',
    'tests/highlight-recovery.test.cjs',
    'tests/import-naming.test.cjs',
    'tests/live-fixes.integration.test.cjs',
    'tests/library-health.test.cjs',
    'tests/onboarding.test.cjs',
    'tests/optional-tools.test.cjs',
    'tests/package.test.cjs',
    'tests/release.test.cjs',
    'tests/search-review.test.cjs',
    'tests/setup.test.cjs',
    'tests/folder-setup.test.cjs',
    'tests/folder-workflows.test.cjs',
    'tests/folder-activation.test.cjs',
    'tests/folder-backup.test.cjs',
    'tests/source-links.test.cjs',
    'tests/source-marker-capture.test.cjs',
    'tests/stable-note-view.test.cjs',
    'tests/transcription-status.test.cjs',
    'tests/upgrade.test.cjs',
    'versions.json',
)

def checked_files(base, names):
    files = {}
    for name in names:
        path = base / name
        if path.resolve() != path or not path.is_file() or path.stat().st_nlink != 1:
            raise ValueError('Expected a regular file at ' + name)
        files[name] = path.read_bytes()
    text = {name: data.decode('utf-8') for name, data in files.items()}
    scan = subprocess.run(['node', 'scripts/public-content.cjs'], cwd=ROOT,
                          input=json.dumps(text).encode('utf-8'), stderr=subprocess.PIPE)
    if scan.returncode:
        raise ValueError(scan.stderr.decode('utf-8', errors='replace').strip() or 'Public content check failed')
    return files


def read_checked(base, name):
    return checked_files(base, [name])[name]


def archive(files):
    from io import BytesIO
    buffer = BytesIO()
    with zipfile.ZipFile(buffer, 'w') as out:
        for name, data in sorted(files.items()):
            entry = zipfile.ZipInfo(ID + '/' + name)
            entry.create_system = 3
            entry.external_attr = (stat.S_IFREG | 0o644) << 16
            out.writestr(entry, data, compress_type=zipfile.ZIP_DEFLATED)
    return buffer.getvalue()

def verify_archive(target, expected):
    with zipfile.ZipFile(target) as z:
        if sorted(z.namelist()) != sorted(ID + '/' + name for name in expected):
            raise ValueError('Unexpected or duplicate release entry')
        for name, data in expected.items():
            if z.read(ID + '/' + name) != data:
                raise ValueError('Release differs from reviewed file ' + name)


@contextmanager
def stage_output(target, data, expected=None):
    """Keep the staging name until all outputs have been placed."""
    staged = None
    try:
        with tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as f:
            staged = Path(f.name)
            if f.write(data) != len(data):
                raise OSError('Incomplete package write')
        if staged.read_bytes() != data:
            raise ValueError('Package verification failed for ' + target.name)
        if expected is not None:
            verify_archive(staged, expected)
        staged.chmod(0o644)
        yield staged
    finally:
        if staged is not None:
            staged.unlink(missing_ok=True)


def write_output(target, data, expected=None):
    with stage_output(target, data, expected) as staged:
        os.link(staged, target)


def publish_outputs(outputs):
    pending = []
    for target, data, expected in outputs:
        try:
            info = target.lstat()
        except FileNotFoundError:
            pending.append((target, data, expected))
            continue
        if (not stat.S_ISREG(info.st_mode) or info.st_nlink != 1
                or info.st_size != len(data) or target.read_bytes() != data):
            raise ValueError('Refusing to replace existing release file ' + target.name)
    # A late collision must not leave a partial set or remove a replacement.
    # The staging link pins each file identity until rollback has finished.
    with ExitStack() as stack:
        staged = [(stack.enter_context(stage_output(*item)), item[0], item[1]) for item in pending]
        created = []
        try:
            for source, target, data in staged:
                os.link(source, target)
                created.append((source, target, data))
        except OSError:
            for source, target, data in reversed(created):
                try:
                    info = target.lstat()
                    if (stat.S_ISREG(info.st_mode) and info.st_nlink == 2
                            and os.path.samestat(info, source.lstat()) and target.read_bytes() == data
                            and os.path.samestat(info, target.lstat())):
                        target.unlink()
                except OSError:
                    # Leave files with unverifiable identity for manual inspection.
                    continue
            raise


def validate_metadata(source):
    meta = json.loads(source['manifest.json'])
    version = meta.get('version')
    semver = re.compile(r'(?:0|[1-9][0-9]*)(?:\.(?:0|[1-9][0-9]*)){2}')
    if meta.get('id') != ID or not all(isinstance(v, str) and semver.fullmatch(v)
                                       for v in (version, meta.get('minAppVersion'))):
        raise ValueError('Invalid release identity')
    for field in ('name', 'author', 'description'):
        if not isinstance(meta.get(field), str) or not meta[field].strip():
            raise ValueError('Missing manifest field ' + field)
    if len(meta['description']) > 250 or not meta['description'].endswith('.'):
        raise ValueError('Use a description of at most 250 characters ending with a period.')
    for name in ('README.md', 'LICENSE'):
        if not source.get(name, b'').strip():
            raise ValueError('Missing ' + name)
    if (json.loads(source['package.json']).get('version') != version or
            json.loads(source['versions.json']).get(version) != meta['minAppVersion'] or
            meta.get('isDesktopOnly') is not True):
        raise ValueError('Inconsistent desktop release metadata')
    return version


def verify_distribution(folder, assets):
    if (folder.resolve() != folder or not folder.is_dir()
            or {f.name for f in folder.iterdir()} != set(ASSETS)):
        raise ValueError('Expected only main.js, manifest.json and styles.css in dist.')
    if assets != checked_files(folder, ASSETS):
        raise ValueError('Release build differs from dist. Check inputs and rebuild.')


def check():
    source = checked_files(ROOT, SOURCES)
    version = validate_metadata(source)
    with tempfile.TemporaryDirectory() as tmp:
        clean = Path(tmp).resolve()
        for name, data in source.items():
            path = clean / name
            path.parent.mkdir(exist_ok=True, parents=True)
            path.write_bytes(data)
        subprocess.run(['node', 'scripts/build.cjs'], cwd=clean, check=True)
        assets = checked_files(clean/'dist', ASSETS)
        verify_distribution(ROOT/'dist', assets)
    return version, source, assets


def prepare():
    version, source, assets = check()
    dest = ROOT/'packages'
    if dest.is_symlink() or dest.resolve() != dest:
        raise ValueError('Unexpected output link')
    dest.mkdir(exist_ok=True)
    checksums, outputs = [], []
    for suffix, files in [('macos-beta', assets), ('source', source)]:
        target = dest / f'{ID}-{version}-{suffix}.zip'
        data = archive(files)
        outputs.append((target, data, files))
        checksum = hashlib.sha256(data).hexdigest()
        checksums.append(checksum + '  ' + target.name)
    data = ('\n'.join(checksums) + '\n').encode('ascii')
    outputs.append((dest / f'{ID}-{version}-SHA256SUMS.txt', data, None))
    publish_outputs(outputs)
    print(*checksums, sep='\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true',
                        help='check local inputs and list install files without creating packages')
    if parser.parse_args().check:
        version, source, assets = check()
        print(f'Local checks passed for manifest {version} and {len(source)} source files.')
        for name in ASSETS:
            print(hashlib.sha256(assets[name]).hexdigest(), name)
        print('No packages written. Remote tags and submission status were not checked.')
    else:
        prepare()
