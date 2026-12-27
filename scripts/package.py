"""Build two deterministic archives from an explicit source list. No Git or network access."""
from pathlib import Path
import hashlib
import json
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
    'src/folder-backup.js',
    'src/desktop.js',
    'tests/accessibility.test.cjs',
    'tests/lifecycle.test.cjs',
    'tests/performance-batch.test.cjs',
    'tests/windows.test.cjs',
    '.github/workflows/test.yml',
    '.gitignore',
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
    'src/library-scope.js',
    'src/library-writes.js',
    'src/similarity.js',
    'src/source-links.js',
    'src/stable-note-view.js',
    'src/tex-export.js',
    'src/tex-format.js',
    'src/tex-names.js',
    'src/transcription.js',
    'src/upgrade.js',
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


def write_output(target, data, expected=None):
    """Stage beside the target so failed writes leave the previous file intact."""
    staged = None
    try:
        with tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as f:
            staged = Path(f.name)
            if f.write(data) != len(data):
                raise OSError('Incomplete package write')
        if expected is not None:
            verify_archive(staged, expected)
        staged.chmod(0o644)
        staged.replace(target)
    finally:
        if staged is not None:
            staged.unlink(missing_ok=True)


def prepare():
    source = checked_files(ROOT, SOURCES)
    meta = json.loads(source['manifest.json'])
    version = meta['version']
    if meta['id'] != ID or not re.fullmatch(r'\d+\.\d+\.\d+', version):
        raise ValueError('Invalid release identity')
    if (json.loads(source['package.json'])['version'] != version or
            json.loads(source['versions.json']).get(version) != meta['minAppVersion'] or
            not meta.get('isDesktopOnly')):
        raise ValueError('Inconsistent desktop release metadata')
    with tempfile.TemporaryDirectory() as tmp:
        clean = Path(tmp).resolve()
        for name, data in source.items():
            path = clean / name
            path.parent.mkdir(exist_ok=True, parents=True)
            path.write_bytes(data)
        subprocess.run(['node', 'scripts/build.cjs'], cwd=clean, check=True)
        assets = checked_files(clean/'dist', ASSETS)
        if assets != checked_files(ROOT/'dist', ASSETS):
            raise ValueError('Release build differs from dist. Check inputs and rebuild.')
    dest = ROOT/'packages'
    if dest.is_symlink():
        raise ValueError('Unexpected output link')
    dest.mkdir(exist_ok=True)
    checksums = []
    for suffix, files in [('desktop-alpha', assets), ('source', source)]:
        target = dest / f'{ID}-{version}-{suffix}.zip'
        write_output(target, archive(files), files)
        checksum = hashlib.sha256(target.read_bytes()).hexdigest()
        checksums.append(checksum + '  ' + target.name)
        print(checksum, target.name)
    data = ('\n'.join(checksums) + '\n').encode('ascii')
    write_output(dest / f'{ID}-{version}-SHA256SUMS.txt', data)


if __name__ == '__main__':
    prepare()
