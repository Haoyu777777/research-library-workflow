# Changelog

## 0.6.3 — PDF comments, paper titles and pop-outs · macOS beta

- Reject unavailable PDF pages and unresolved passages before writing a comment. Allow retry and keep recent selections local to their pane.
- Reuse an existing comment for a repeated capture. Prevent simultaneous captures in different panes from returning the wrong note.
- Escape imported Markdown and HTML in paper headings and template text. Preserve supported inline math and keep original metadata separate from its Markdown representation.
- Recognize legacy and escaped generated titles during bibliography updates while leaving handwritten headings and notes intact.
- Apply library styling to existing and new pop-outs. Release window-specific listeners, observers and menu state on close or unload. Follow buttons moved between windows.

## 0.6.2 — Mathematical exports and proof review · macOS beta

- Preserve Unicode group notation and supported standalone LaTeX displays. Escape surrounding prose and leave unsupported nested environments and fenced examples as text.
- Protect mathematical capitalization, subscripts and literal characters in BibTeX. Preserve institutional authors and flag ambiguous personal names for review.
- Restore legacy arXiv categories on export, detect conflicts and avoid carrying a previous record’s category into a new lookup.
- Keep nested personal sections out of LaTeX unless explicitly included. Label included drafts, preserve hypotheses and avoid repeated proof text.
- Include assumptions stored under Source in search and dependency review. Existing reviews of these results may need a one-time recheck.
- Preserve pending PDF comment updates when a note is temporarily unavailable and retry when it returns.

## 0.6.1 — Local backup history · macOS beta

- Skip automatic backups when the saved files still match a verified copy, including after a restart. Replace a missing or damaged copy at the next eligible check.
- Choose **Off**, **Keep all backups** or **Automatic retention** in setup. Previously enabled libraries keep all backups until you opt in.
- Keep seven daily, four additional weekly and three additional monthly ZIPs when available. Store older automatic pairs in compact local history after verifying that both the ZIP and manifest can be recovered byte for byte.
- Recover a selected date into a new folder from **Settings → Research Library Workflow → Backup history**. Manual saves, earlier ZIPs and upgrade backups stay separate.
- Preserve a manual request that arrives during an automatic check. Keep original files when a history write or verification fails.

## 0.6.0 — Reading and writing · macOS beta

### Reading, writing and restoring a library

- Capture an idea or open question with Quick note. Link it to a PDF passage, page or result, choose a project and resume an unfinished note during the session.
- Open an imported PDF directly with Save and read. Keep a result visible while writing a linked note and copy its checked source statement with a LaTeX citation.
- Check an extracted folder backup against its manifest and restore its files and recovery history into an empty vault from setup.
- Create and check Windows backups with non-ASCII paths using the built-in .NET ZIP library through Windows PowerShell. The guide also covers extracting an existing ZIP when `tar.exe` skips a filename.

### Comments, recovery and backups

- Keep text after an empty properties block in the note body, even when another divider follows. Preserve a UTF-8 byte order mark and Windows line endings when changing properties such as a review pin.
- Use the PDF selection in the window where you made it. Follow linked marks in a separate window and let saves finish when the window closes.
- Protect pending comments saved by 0.5.1 when the PDF popup changed independently. Leave uncertain edits for individual review.
- Preserve an existing PDF recovery copy if two saves select the same filename.
- Reconnect the PDF++ deletion confirmation and recovery safeguards after PDF++ reloads. Stop saves that still refer to a previous editor.
- Pause instead of overwriting a PDF popup edited separately while its note was open. Compare the two texts before choosing whether to replace the PDF comment.
- Preserve independent popup edits and clears through deletion and Undo. Check pending writing against the restored popup before syncing it.
- Refuse to overwrite a backup or manifest claimed by another writer. Shorten long backup filenames while preserving the vault name inside the archive.

- Verify original paths, file identities and contents after interrupted moves. Show unexpected filenames during shared library recovery and check for remaining copies. Preserve code examples in notes with Windows line endings.
- Save Unicode filenames in portable macOS ZIPs and verify each backup with a separate system reader.
- Respect PDF++ warnings for backlinked marks. When Undo changes a highlight’s PDF identifier, refresh matching generated result links and preserve the saved image and writing.
- Keep a newer note or PDF edit when comment synchronization runs late. Distinguish an empty comment from a failed read and preserve text inside fenced code blocks.
- Keep pending updates through staged renames. Stop when a move would merge two recovery records. Check that a PDF recovery copy is still the original before removing it.
- Recheck recovery records during folder backup verification. Preserve saved editions for uppercase Markdown paths and reject linked journals and linked files in dedicated backups.
- Preserve a naming journal changed on another device. Process rapid moves in order and keep recovery paths together if an editor refuses a link update.
- Leave independent PDF comments alone during metadata edits. Defer sync when editing resumes and cancel stale retries if a note is replaced.
- Verify recovery copies at their final location. Reject redirected settings and backup folders, preserve replaced staging files and give simultaneous backups distinct names.

### Desktop and first use

- Wait briefly for an enabled PDF++ to finish starting before showing the compatibility warning on launch.
- Check that a citation reply matches the requested DOI or arXiv identifier and version. Keep manual edits when a reply is invalid.
- Reject a transcription reply that names a different local model from the one you selected.
- Keep the editor focused if you return to it while a PDF link is opening.
- Use the Home keyboard shortcuts in the fictional example. Keep search text during input composition and restore keyboard focus when rechecking setup.
- Retry a failed index in Mathematical search or Review settings. Keep the search query, focus and expanded notes when PDF matches arrive.
- Match highlights to comments by page and identity in a single pass. Stop scanning subsequent pages when a search closes and release PDF.js workers after failed loads.
- Navigate Home sections with the arrow keys, Home and End. Ignore repeated, modified and composition Enter events when creating a notebook note.

- Keep folders selected after creating them with combining accents. Use Obsidian’s spelling when moving papers and updating links.
- Crop excerpts along the displayed text on rotated pages. Bring clipped highlights into view at the current zoom.
- Suggest separate author names when the printed byline or XMP creator list supports the split. Keep the embedded byline available for review.
- Handle mixed-case PDF and Markdown paths in reading, citations, results, export and recovery. Check Windows backup and recovery paths before use.
- Improve title-page author suggestions, explain how to finish folder setup with PDF++ and offer **Show all projects** when the current project has no papers.
- Keep keyboard focus visible on narrow Home tabs. Skip the Related research shortcut if the destination has closed or left the library.
- Check the source and local model again before generation. Ask before replacing transcription edits and ignore late replies after cancellation or closure.
- Stop result saves if the PDF edition changes. Check for moved sources during export, use saved paper details when the metadata cache is behind and exclude newly private papers from bibliography exports.
- Check PDF++ editing and deletion support before setup. Reject incomplete model replies and recheck the source before saving a transcription.

### Release checks

- Stage and verify all new package files before publishing them. If another writer creates a conflicting file, roll back only the files still identified as ours.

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
