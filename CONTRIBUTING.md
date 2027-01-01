# Contributing to Research Library Workflow

## Report a problem

[Open an issue](https://github.com/Haoyu777777/research-library-workflow/issues/new) with a small, fictional example. Include your operating system, Obsidian, PDF++ and plugin versions, the exact steps, the expected result and what you observed. For example, “I pinned a fictional lemma. After reopening Results, it appeared in Library but was missing from Pinned.”

Keep private notes, PDFs, settings, backups, access tokens and personal paths out of issues and pull requests. Reproduce the problem in an empty test vault before sharing screenshots. For possible data loss, preserve both copies first.

## Build from source

Use Node.js 20 or later and Python 3.10 or later. On Windows, use Node.js 22 or later and run the packaging command with `python` in place of `python3`. Run these commands at the root of the plugin repository.

```sh
npm test
npm run build
python3 -B scripts/package.py --check
```

The build produces `main.js`, `manifest.json` and `styles.css` under `dist/`. The check rebuilds from the explicit source list in a temporary directory, verifies the three files byte for byte and prints their SHA-256 digests. See the [beta checklist](BETA_CHECKLIST.md) for live checks and submission steps.

### Check the candidate packages

For a release candidate, run `python3 -B scripts/package.py` in a clean copy on a filesystem that supports hard links. This creates separate installation and source archives under `packages/`. Identical files are reused. A differing file with the same name stops packaging. Preserve earlier archives. GitHub presentation images and local test vaults stay outside both archives.

Use the version from `manifest.json`. Packaging writes a matching `SHA256SUMS.txt` file beside the two ZIPs under `packages/`. On macOS, run `shasum -a 256 -c research-library-workflow-0.6.3-SHA256SUMS.txt` in that directory. On Windows, compare the output of `Get-FileHash -Algorithm SHA256 -Path .\research-library-workflow-0.6.3-*.zip` with the two entries. Stop if either digest differs.

Install the desktop ZIP in a disposable vault. For an upgrade, preserve the plugin directory and replace only its three distribution files. Keep development vaults, recovery archives and local settings out of release assets.

To test the interface, follow the [installation guide](README.md#install) with the three files from `dist/` in a disposable desktop vault. Install PDF++ separately. Never point a development build at your only research collection.

## Local desktop test kit

From the repository root, run `python3 -B scripts/desktop_lab.py create` with Node.js available. Creating the PDFs needs Python 3.10 or later with ReportLab 4 and pypdf 6. These are optional development dependencies. On Windows use `python` instead of `python3`. The script builds the current source in memory, creates a new ignored `desktop-lab/` directory and refuses to reuse an existing one. It leaves release archives alone.

In an isolated local account, follow `desktop-lab/START HERE.md`. The two disposable vaults contain the candidate files. Install PDF++ separately. No plugin is enabled by the script. Verify the original inputs, both plugin copies and the three shared-vault controls with `python3 desktop-lab/verify.py` before and after testing. Verification requires only the Python standard library. Record manual outcomes and the exact build hash in the checklist. Keep the lab out of sync and out of release assets.

## Shared vault smoke test

Use a disposable vault with fictional root files such as `Home.md`, `Projects/Research.md` and `Papers/Outside.pdf`. Record the paths and hashes of all ordinary files outside the proposed library. Exclude Obsidian’s configuration directory.

1. Create the parent folder `Work`. Choose **Preview folder**, check `Work/Study` and create it. Confirm the nested Home opens.
2. Import a fictional PDF, save a result and add a comment to a passage. Create a notebook entry. Verify library search excludes the unrelated files and links resolve inside the library.
3. Disable and enable the plugin, then restart Obsidian. Follow the comment back to the original PDF highlight. Check for duplicate projects, marks and notes.
4. Run **Library Health → Check PDFs**. Create a local backup and inspect its entries with a ZIP reader. Confirm the unrelated files are absent and their original paths and hashes still match.

## Windows smoke test

Use an empty local vault and a fictional paper. The Windows CI job exercises filesystem and backup operations. Check Obsidian and PDF++ by hand before relying on the preview.

1. Follow the [installation steps](README.md#install). Reopen the vault and confirm Home and Help load.
2. Import two copies with similar names. Check that the second copy cannot overwrite the first. Select a passage, choose **Add comment** in the PDF toolbar, write a comment and follow its link back to the PDF. Reopen the vault to check persistence.
3. Save a LaTeX export. Right-click its folder under **Exports**, choose **Edit LaTeX**, edit the source, press **Ctrl+S** and choose **Show in File Explorer**. Confirm the saved text changed. The built-in compiler controls should be absent.
4. Enable local backups, run **Create a local library backup** from the command palette and extract the ZIP into a separate directory. Check the comment, original PDF and plugin settings. Follow the [upgrade and rollback checks](GUIDE.md#upgrading-a-public-installation) on a disposable copy.

## Release checks in Obsidian

Package in a temporary copy to preserve existing archives. Extract the source ZIP into a second empty directory, rebuild there and compare the three runtime files and both ZIPs byte for byte. Record the candidate checksum, OS, Obsidian and PDF++ versions with each manual result. Mark each check passed, failed or untested. Keep automated results separate.

Use disposable local vaults with fictional papers on macOS and Windows 11. Keep an untouched copy of each fixture. Run the shared vault and Windows checks above where applicable.

1. **PDF++ integration.** Test with PDF++ 0.40.31. With its deletion warning off, cancel deletion of a linked highlight. Check the mark, popup, comment and PDF bytes immediately and after reopening. Repeat with the warning on. Confirm a completed deletion and Undo restore one linked pair. Check that repeated PDF I/O lookups use the hooked instance, empty comments read correctly and editing one author leaves other annotations intact.
2. **PDF rendering.** Check selection, excerpt alignment and text extraction on rotated pages, offset crop boxes and CJK text. Include a large synthetic PDF, appearance streams and indirect annotation fields. Check that a damaged stream produces a recoverable failure. Compare unrelated marks before and after editing.
3. **Moves and recovery.** With paper and note tabs open, try a case change, a two-paper swap and a three-paper cycle. On APFS try composed and decomposed accents. Check PDF hashes, backlinks, references and temporary files after success and rollback. In an isolated test instance, interrupt a PDF edit after checkpoint creation. Reopen, run **Show PDF recovery copies** and compare the copy with the original.
4. **Windows files.** Try paths near 240 characters, locked destinations, redirected local application data and restricted permissions. Verify Unicode and large ZIP64 backups with the system archive tool. Transfer the fictional vault between systems and check CRLF notes, links and question status.
5. **Optional integrations.** Track live metadata lookups separately from HTTP fixtures. Check redirects, compressed replies, proxies and IPv6-only connections. With a local-only Ollama model, check discovery, model verification and cancellation. Confirm private sources cannot start generation.
6. **First use.** Have a new tester install the candidate, explore the example, import a fictional paper, adapt a theorem, open the proof map, export LaTeX and BibTeX and locate recovery without coaching. Record where they get stuck.

## Send a change

1. Keep the change focused. For a bug, include a regression test that demonstrates it with invented data.
2. Edit in-vault Help under `docs/` and run `node scripts/sync-guides.cjs` after changes. Keep developer documentation outside that directory. Add any new distributable text files to the explicit list in `scripts/package.py`.
3. Run the checks above. For interface changes, also try the workflow in Obsidian. Record what you tried and any tests still outstanding in the pull request.
4. Inspect the staged diff and filenames. Exclude vaults, downloaded dependencies, local configuration, logs and generated builds. If changing an illustration, use an isolated vault, review every frame and update the reviewed media hashes in the documentation test.

[Roadmap](README.md#roadmap) · [License](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md)
