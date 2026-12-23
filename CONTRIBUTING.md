# Contributing to Research Library Workflow

## Report a problem

[Open an issue](https://github.com/Haoyu777777/research-library-workflow/issues/new) with a small, fictional example. Include your operating system, Obsidian, PDF++ and plugin versions, the exact steps, the expected result and what you observed. For example, “I pinned a fictional lemma. After reopening Results, it appeared in Library but was missing from Pinned.”

Keep private notes, PDFs, settings, backups, access tokens and personal paths out of issues and pull requests. Reproduce the problem in an empty test vault before sharing screenshots. For possible data loss, preserve both copies first.

## Build from source

Use Node.js 20 or later and Python 3.10 or later. On Windows, use Node.js 22 or later and run the packaging command with `python` in place of `python3`. Run these commands at the root of the plugin repository.

```sh
npm test
npm run build
python3 -B scripts/package.py
```

The build produces `main.js`, `manifest.json` and `styles.css` under `dist/`. Packaging rebuilds from an explicit source list, checks that build against `dist/` and creates separate installation and source archives under `packages/`. GitHub presentation images stay outside both archives.

### Check the candidate packages

Use the version from `manifest.json`. Packaging writes a matching `SHA256SUMS.txt` file beside the two ZIPs under `packages/`. On macOS, run `shasum -a 256 -c research-library-workflow-0.5.0-SHA256SUMS.txt` in that directory. On Windows, compare the output of `Get-FileHash -Algorithm SHA256 -Path .\research-library-workflow-0.5.0-*.zip` with the two entries. Stop if either digest differs.

Install the desktop ZIP in a disposable vault. For an upgrade, preserve the plugin directory and replace only its three distribution files. Keep development vaults, recovery archives and local settings out of release assets.

To test the interface, follow the [installation guide](README.md#install) with the three files from `dist/` in a disposable desktop vault. Install PDF++ separately. Never point a development build at your only research collection.

## Shared vault smoke test

Use a disposable vault with fictional root files such as `Home.md`, `Projects/Research.md` and `Papers/Outside.pdf`. Record the paths and hashes of all ordinary files outside the proposed library. Exclude Obsidian’s configuration directory.

1. Create the parent folder `Work`. Choose **Preview folder**, check `Work/Study` and create it. Confirm the nested Home opens.
2. Import a fictional PDF, save a result and add a comment to a passage. Create a notebook entry. Verify library search excludes the unrelated files and links resolve inside the library.
3. Disable and enable the plugin, then restart Obsidian. Follow the comment back to the original PDF highlight. Check for duplicate projects, marks and notes.
4. Run **Library Health → Check PDFs**. Create a local backup and inspect its entries with a ZIP reader. Confirm the unrelated files are absent and their original paths and hashes still match.

## Windows smoke test

Use an empty local vault and a fictional paper. The Windows CI job exercises filesystem and backup operations. Check Obsidian and PDF++ by hand before relying on the preview.

1. Follow the [installation steps](README.md#install). Reopen the vault and confirm Home and Help load.
2. Import two copies with similar names. Check that the second copy cannot overwrite the first. Select a passage, press **Ctrl+Shift+M**, write a comment and follow its link back to the PDF. Reopen the vault to check persistence.
3. Save a LaTeX export, edit the source, press **Ctrl+S** and choose **Show in File Explorer**. Confirm the saved text changed. The built-in compiler controls should be absent.
4. Enable local backups, run **Back up library** and extract the ZIP into a separate directory. Check the comment, original PDF and plugin settings. Follow the [upgrade and rollback checks](GUIDE.md#upgrading-a-public-installation) on a disposable copy.

## Send a change

1. Keep the change focused. For a bug, include a regression test that demonstrates it with invented data.
2. Edit in-vault Help under `docs/` and run `node scripts/sync-guides.cjs` after changes. Keep developer documentation outside that directory. Add any new distributable text files to the explicit list in `scripts/package.py`.
3. Run the checks above. For interface changes, also try the workflow in Obsidian. Record what you tried and any tests still outstanding in the pull request.
4. Inspect the staged diff and filenames. Exclude vaults, downloaded dependencies, local configuration, logs and generated builds. If changing an illustration, use an isolated vault, review every frame and update the reviewed media hashes in the documentation test.

[Roadmap](README.md#roadmap) · [License](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md)
