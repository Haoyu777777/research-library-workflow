# Changelog

## 0.5.1 — PDF recovery and search · macOS alpha

### PDF editing and recovery

- Undo the latest standalone highlight deletion in the same session, before the PDF changes or moves. Restoring a standalone highlight creates no comment.
- Keep linked comment recovery available when PDF deletion pauses. Prevent Undo from selecting an older record after a standalone mark expires.
- Check the source PDF before writing, preserve annotation identities and keep recovery copies when a write cannot be verified. Recognize uppercase PDF extensions in recovery and previews.

### Imports, shared libraries and search

- Improve author and date suggestions, respect cleared citation identifiers during lookup and clear stale filenames when a replacement PDF fails to load.
- Preserve links during shared-library renames, correct privacy labels and export names, and clear Home when its note moves outside the library.
- Check each paper edition in mathematical search. Offer a retry after indexing failures and keep search styles inside the plugin.
- Improve keyboard focus visibility in the notebook, new note, LaTeX export and example dialogs.

### Export and packaging

- Remove built-in PDF compilation on macOS. Save LaTeX and BibTeX as before, then use **Show in Finder** to open the source folder and compile with an external TeX tool.
- Clean up temporary archive and checksum files if packaging fails.

## 0.5.0 — Shared vaults · desktop alpha

### Shared vaults

- Add one research library to a new folder in an existing vault. Preview the destination first. Existing dedicated libraries keep their current layout.
- Keep search, PDF++ actions, imports, exports and housekeeping inside the library. Use project folders and preview filename changes. Known links from outside the library stop a move.
- Verify the folder and Home identity on reopening. Before upgrading, verify a separate recovery vault containing supported research files and passive history. Retain your previous plugin files separately.

### Installation and privacy

- Use the desktop alpha ZIP for installation. The source ZIP is for development. Packaging verifies both archives and generates SHA-256 checksums.
- Shared backups include private drafts. Keep archives private and back up unimported files separately. Leave PDF++ preferences and unrelated notes in place.
- Test with copies. Hands-on Windows validation remains pending. Integrated PDF compilation is available on macOS only.

## 0.4.0 — Windows and macOS alpha

- Keep search order consistent with the selected sort, separate saved statements from suggestions and preserve transcription checks on statements with diagrams.
- Preserve keyboard focus on paper filters and confine research typography to library pages.
- Explain unavailable PDF marking and distinguish classified comments from editable results in the first steps checklist.

- Explore a fictional paper, comments, an adaptation, a proof dependency and a notebook question without creating example files.
- Follow four first steps on Home in new vaults. Dismiss the panel or bring it back through More → Getting started.
- Clarify empty library views.

## 0.3.0 — Windows and macOS alpha

- Add a Windows desktop preview with File Explorer actions, keyboard hints, portable filenames and verified ZIP backups using the system tar utility.
- Keep LaTeX export and source editing available on Windows. Integrated compilation and preview still require the macOS sandbox.
- Run checks on Windows, macOS and Linux. Linux is a build and test host only.

### Earlier development changes in 0.2.1

- Recognize existing public vaults and verify a separate local backup before recording the installed version. Block incompatible versions and preserve previous settings.

- Keep edited, moved or replaced PDFs when a paper import fails. Recheck the selected file before linking it.
- Stop pending writes when the PDF moves or the editor reloads. Check PDF++ annotation support before setup.
- Limit simultaneous metadata reads during import and inbox scans.
- Stream backup checksums and reject overlapping vault and backup locations.

## 0.2.0 — advanced workflows for macOS

- Add unified Home, math search, the result library, comparison, research links, a notebook, proof dependencies and maps.
- Add reading progress, local related research, housekeeping, protected saves and verified optional backups.
- Add editable LaTeX exports, offline PDF preview and compilation, with guided per-Mac setup.
- Add optional local vision transcription. Drafts stay manual and generated work remains unchecked.

## 0.1.7 — macOS alpha candidate

- Require an explicit reading-source selection before online lookup or download.
- Clarify the offline workflow, private drafts and first import.
- Use fictional examples and separate install and source archives with explicit file lists.

## 0.1.6 — deferred workflow improvements (local candidate)

- Journal highlight changes before writing; resume interrupted previews and note updates after restart or through Finish pending highlight updates. Preserve newer PDF marks and research writing, and pause if the source, mark or edited image link no longer matches.
- Show adaptation proposals as drafts in search, project results and review sheets; keep published statements available separately.
- Add Copy citation with locator for a user-entered printed theorem, lemma or page identifier. Ordinary Copy citation stays unchanged.
- Create optional folders only when used in newly set-up libraries; keep existing folders and notes.

## 0.1.5 — user and researcher review candidate

- Explain setup blockers, including the default Welcome note; hide technical Properties only on managed Live Preview pages.
- Show quiet pending/paused PDF status with a per-note sync action. Keep blocked updates queued, flush immediate manual edits, retry returned PDFs and recheck source versions inside the write queue.
- Preserve precise result-source links through verified highlight extension using stable markers, retaining original result captures and conservative legacy recovery.
- Bind transcription checks to source-statement text and request rechecking after statement changes; personal proof notes do not invalidate the check.
- Use consistent manual-transcription labels in the public alpha and clarify the section-wide question control.


## 0.1.4 — uniform and extendable highlights

- Remove overlapping rectangles within new highlights, including native PDF++ marks.
- Make an existing highlight uniform without replacing its identity.
- Extend a same-page highlight to a larger selection while retaining its linked note, writing, review state and source link; update the captured passage and preview.


## 0.1.3 — stable annotation editing

- Keep annotation/result toolbars and question controls in place on ordinary typing/autosave updates.
- Refresh only changed control content or action metadata; discard stale asynchronous renders.


## 0.1.2 — stable PDF while editing comments

- Defer PDF comment writes while the annotation is open in editing mode; Markdown autosave continues.
- Sync when the editing session ends, or explicitly with Sync comments to PDFs.
- Keep pending sync across restarts and note/folder renames.


## 0.1.1 — menu toggle fix

- Clicking an open More button or its arrow closes the menu across library, annotation, result and review pages.
- Escape and outside clicks dismiss menus; switching controls keeps only one menu open.
- Closing a view or disabling the plugin releases menu listeners.

## 0.1.0 — macOS alpha candidate

- Separate source-only distribution from the personal research vault.
- Standard plugin assets, embedded Help, first-run setup and a compact Home.
- Setup is explicit and requires an empty vault plus a compatible enabled PDF++.
- Existing collections are not migrated. Project metadata migration is limited to managed research records.
- Mac backups are opt-in; cloud AI and credentials are excluded. Manual transcription remains available.
- Preserves the reviewed source-linked result/question/review workflows, including source focus after annotation restoration.

This candidate has not been submitted to Obsidian's Community directory.
