# Public beta and Community Plugins checklist

The public download is the **0.6.2 macOS beta**. Windows support remains in preview. A local build can have the same manifest version and different code. Identify each candidate by its three SHA-256 digests. Keep the published archives unchanged.

## What can be checked locally

Run `npm test`, `npm run build` and `python3 -B scripts/package.py --check` from the repository root. The final command scans the public source list, rebuilds it in a temporary directory, compares all three install files and prints their hashes. It leaves release archives untouched. Use `python` on Windows.

Automated coverage includes upgrade and rollback, comment conflicts, PDF recovery copies, interrupted writes, backup verification, shared folder boundaries, mixed-case names, simulated Windows errors and simulated service replies. Local macOS checks cover the fictional vaults. Independent desktop and service checks remain open.

On one Mac with Obsidian 1.12.7 and PDF++ 0.40.31, scripted checks covered fresh setup and restart in both layouts, restoration into isolated profiles, a ZIP64 member larger than 4 GiB, UTF-8 properties with Windows line endings and an existing PDF pop-out across plugin reload. The new setup flow restored a folder library and its journal into an empty vault. All 55 files still matched the backup after restart. The script supplied the file selections, PDF drops and clipboard. Native pickers and an independent first-time walkthrough remain unverified. The service checks used simulated replies and local loopback only.

## 1. Verify library data on additional desktops

Use the [fictional desktop lab](CONTRIBUTING.md#local-desktop-test-kit) in a disposable profile on a second Mac and on Windows 11. Record the OS build, Obsidian and PDF++ versions, plugin hashes, test date and outcome. Run both dedicated and shared setups. Start with Obsidian 1.12.7 and PDF++ 0.40.31, then check the latest compatible versions.

- [ ] **PDF++ compatibility** — Confirm fresh setup and reopening an existing library with each supported PDF++ version. With PDF++ disabled or missing a required method, check that setup stops before writing. Restore the compatible version and retry without reinitializing the library.
- [ ] **PDF edits and recovery** — Import twice, clear a popup, edit both sides of a comment, adjust a highlight and restart. Change tags after editing the PDF separately. Resume typing during a save and check that only the final text syncs. Check author, identity, note text and search. Cancel and confirm linked and standalone deletion with warnings on and off. Check the backlink-only warning, Undo and recovery after reopening. Verify the saved result link, image hash and personal writing after Undo.
- [ ] **Interruption** — On copies, interrupt a PDF save and a rename. Confirm the verified original remains available, a later edit survives and a retry cannot update a replacement file. Inspect **Show PDF recovery copies** and **Review annotation recovery**.
- [ ] **Moves and scope** — With tabs open, exercise a case-only rename, two-paper swap, three-paper cycle and rollback. Verify links after restart. Check all outside controls before and after. Stop on any unexpected change outside the library.
- [ ] **Filesystems** — Exercise composed and decomposed Unicode names on APFS. Interrupt the second rename and verify the recovery paths. Restore a ZIP with accented and CJK filenames using a second reader and compare every path and hash. Test long paths, file locks, redirected application data, denied writes and ZIP64 restoration on Windows. Transfer a closed fictional library between platforms and check CRLF notes and links.
- [ ] **Privacy and cancellation** — Reclassify a fictional paper as a draft during transcription or bibliography preparation. Confirm the model receives no new request after reclassification and the bibliography omits the draft or stops. Close the draft dialog during validation and check that no late save opens a tab.
- [ ] **Upgrade and rollback** — Use separate copies with the old and proposed plugin files. Restore a verified backup into a fresh location and reopen it. Confirm notes, PDF bytes, recovery records and settings. Repeat after assigning a new version.

Treat a lost edit, unexpected disclosure, unreadable backup or ambiguous recovery as a blocker. Keep the reproducer fictional and add a regression test for each failure.

For a comment conflict, leave the note open in edit mode, change its text, then change or clear the popup in PDF++. Switch the note to reading mode. Restart, run bulk sync and cancel the individual comparison. Verify both versions survive. Confirm a replacement only after comparing the texts. Repeat deletion and Undo with a different, independently edited popup. Check the recovered author and the exact popup text.

On macOS with PDF++ 0.40.31, watch for a page-following error during a rapid PDF reload. A delayed callback can read a missing file while the viewer reloads. This also occurred with Research Library Workflow disabled. Check again with a compatible PDF++ build and record the page-following setting.

## 2. Finish the desktop experience

- [ ] On the second machine, pin and unpin a note with a UTF-8 byte order mark and Windows line endings. Compare body bytes, links and properties. Try an empty properties block followed by body text and a horizontal rule. The body must stay visible. In a shared library an unrelated note must stay untouched.
- [ ] Leave a PDF in a separate window, reload the plugin, select text and follow a linked highlight. Confirm one editor opens on the intended comment. Close the extra window, save and reopen. Verify no comment or recovery work remains pending.

- [ ] Disable and re-enable PDF++ with a paper open. Check that cancelling a highlight deletion keeps its note and PDF intact. Switch back to the editor while opening a passage and verify focus stays there.
- [ ] Try a pending comment from 0.5.1 with an independently changed PDF popup. Check that a bulk sync keeps both versions and that the individual comparison can be cancelled.
- [ ] Test a damaged PDF and a large image-heavy paper. Close a search while it reads highlights, then repeat it. Check worker cleanup, memory use and keyboard focus after results arrive.
- [ ] Check CJK text, rotated and cropped selections, large and damaged PDFs, keyboard focus in a narrow pane, light and dark themes, zoom and a separate window.
- [ ] Have a new user install PDF++, try the example, set up a folder, locate papers across projects, reuse a result, open the proof map, export LaTeX and locate recovery without prompts. Record where help was needed.
- [ ] Separately test live citation queries and redirects with public test identifiers. Check timeouts, compressed responses, proxies and IPv6-only connections. With cloud features disabled, test Ollama discovery, cancellation, model changes and manual fallback. Use no personal material.
- [ ] Review remaining workspace focus handling, PDF++ integration points and Obsidian API compatibility against the minimum and current desktop versions. Repeat [release checks in Obsidian](CONTRIBUTING.md#release-checks-in-obsidian) on the exact candidate.

## 3. Release and Community Plugins submission

- [ ] Review the diff and public source list. Assign a new version in the manifest, package and version map. Update release notes, the changelog, download links and checksums. Run clean tests, build and preflight again.
- [ ] Build the install and source archives in a clean copy. Rebuild from the source ZIP, compare all three files and repeat desktop smoke tests. Verify hosted CI on the reviewed commit.
- [ ] Confirm the default branch contains matching source, manifest, README, license, build instructions and accurate network and filesystem disclosures. Follow the [submission requirements](https://docs.obsidian.md/community-directory/submission-requirements-for-plugins) and [developer policies](https://docs.obsidian.md/community-directory/developer-policies).
- [ ] When authorized, tag the approved version exactly as written in the manifest. Attach **main.js**, **manifest.json** and **styles.css** individually to that GitHub release, alongside any optional ZIPs. Compare downloaded bytes with the approved hashes.
- [ ] Follow [Submit your plugin](https://docs.obsidian.md/plugins/releasing/submit-plugin) using the maintainer’s linked account. Track validation and review feedback separately from local checks.
