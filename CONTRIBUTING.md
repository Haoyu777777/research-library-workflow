# Contributing to Research Library Workflow

## Report a problem

[Open an issue](https://github.com/Haoyu777777/research-library-workflow/issues/new) with a small, fictional example. Include your macOS, Obsidian, PDF++ and plugin versions, the exact steps, the expected result and what you observed. For example, “I pinned a fictional lemma. After reopening Results, it appeared in Library but was missing from Pinned.”

Keep private notes, PDFs, settings, backups, access tokens and personal paths out of issues and pull requests. Reproduce the problem in an empty test vault before sharing screenshots. For possible data loss, preserve both copies first.

## Build from source

Use Node.js 20 or later and Python 3.9 or later. Run these commands at the root of the plugin repository.

```sh
npm test
npm run build
python3 -B scripts/package.py
```

The build produces `main.js`, `manifest.json` and `styles.css` under `dist/`. Packaging rebuilds from an explicit source list, checks that build against `dist/` and creates separate installation and source archives under `packages/`. GitHub presentation images stay outside both archives.

To test the interface, follow the [installation guide](README.md#install) with the three files from `dist/` in a disposable macOS vault. Install PDF++ separately. Never point a development build at your only research collection.

## Send a change

1. Keep the change focused. For a bug, include a regression test that demonstrates it with invented data.
2. Edit in-vault Help under `docs/` and run `node scripts/sync-guides.cjs` after changes. Keep developer documentation outside that directory. Add any new distributable text files to the explicit list in `scripts/package.py`.
3. Run the checks above. For interface changes, also try the workflow in Obsidian. Record what you tried and any tests still outstanding in the pull request.
4. Inspect the staged diff and filenames. Exclude vaults, downloaded dependencies, local configuration, logs and generated builds. If changing an illustration, use an isolated vault, review every frame and update the reviewed media hashes in the documentation test.

[Roadmap](README.md#roadmap) · [License](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md)
