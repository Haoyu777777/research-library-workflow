# Search and recall

[[Help/Start here|Help]] · [[Home|Home]] · [[Help/Troubleshooting|Troubleshooting]]

## Search from Home

Select a project or **All projects**. Type an author, title, formula or phrase. Highlight matches appear below the other results. **Private · Local only** identifies private matches, including passages from private drafts. These items remain searchable on your computer. Paper cards count comments and highlights without comments separately. Select either count to open the combined list. Press **Esc** to clear the search and return to the previous section. **Filters** opens detailed search.

## Find a paper

Choose **Papers** to filter by folder or reading status. A typed search covers the whole selected project. In **Filters**, set **Search in** to **Papers and drafts**. Under **Match**, choose **Author** or **Paper title**. Change the project in the expandable project row.

## Find your writing or a saved result

In **Filters**, set **Search in** to **Notes and passages**. Search your wording, a title or a passage. Select a title to preview it. **View PDF** opens the marked passage. **Clear filters** keeps your keywords and project. Clear the search field separately.

Under **Item type**, choose **Saved results** for accepted statements or **Result suggestions** for drafts. Enable **Include dismissed result drafts** to find dismissed suggestions too. **Sort by** applies even with keywords. **Relevance** ranks matches and uses paper and page order when the search is blank.

## Mathematical search

Run **Command palette → Mathematical search** across projects, including private drafts. Try `SL_2(\ZZ)`, `SL₂(ℤ)` or `"product theorem"`. Matching uses local indexed text and common notation. It cannot establish mathematical equivalence or search image-only formulas. Search within the PDF for unmarked text.

In search, paper comments and project results, select a title to expand or collapse it. **Open in new tab** keeps the current page open. Previews show the saved highlight with your writing, or the extracted text if the snapshot is unavailable. Adaptations put the draft first. Choose **Show original** to compare statements.

Library PDFs open on the left or in the middle. Comments and notes open on the right. Opening a PDF next to a single note creates the split automatically.

## Related research

Open **More → Related research** on a paper, comment, result or notebook entry. Select a title to expand or collapse its preview. **Open in new tab** keeps your original note open. Matches show shared text or notation. **Exclude same paper** broadens discovery.

Scroll to load more suggestions. Changing filters keeps the number already loaded. Turn on **Include private** to count private matches across the full filtered list. Choose **Private only** to see just those matches. Both settings stay on when you use **Back to matches**. A fresh search starts with private matches hidden. Matching runs locally.

After **View PDF** or **Open in new tab**, use **← Back to matches** at the top of the opened PDF or note to return to your list. **Viewed** marks previews you expanded. **Last opened** marks the item you left to read. Filters and viewed markers are remembered per source until you restart Obsidian. **Reset** clears them for this source. Paste **Copy link** into a note to save a connection. No links are made automatically.

## Show support files

**Home → Folders** groups each paper’s PDF, notes, comments and results. Projects and exports are vault-wide shortcuts. The eye button in **Files** reveals templates, original archives, excerpt images, records, indexes and detailed Help pages. You can also run **Command palette → Toggle support files in Files**. This choice stays on this computer.

## Reading progress

After changing pages in the active PDF, pause on the new page for about two seconds. The plugin checks every 0.75 seconds and saves your place locally after observing the same page for at least 1.5 seconds. Opening a PDF alone keeps your previous place. **Resume** continues reading. Opening a source passage pauses tracking. Use **More → Mark as read** when finished. To share your place, click the bookmark with a plus beside **Add comment** in the PDF toolbar, or use **Command palette → Save reading place for all devices**. After the saved-page notice appears, let sync finish. On the other computer, choose **Resume**. The newer position wins.

## Insert a research link

Place the cursor or select words on one line. Right-click **Insert research link**. Search by title, author, passage or page, such as `Example p9`. Select the comment for its note or **PDF** for the marked passage. **Ctrl-click or ⌘-click** the link while editing to open it beside your writing. **Ctrl+Z or ⌘Z** undoes insertion.

## Research notebook

Choose **Home → Notebook → New note**, enter a title, category and project, then **Create and write**. Change the category in the note or use **More → Move to project**. Choose **More → Add question**. Write under **Questions to check** and use **Resolve question** when finished. Editing the question reopens it. Your note category stays unchanged.

**Research notebook → Archived → Restore** returns an archived entry to the active list. Notebook Markdown files live in **Notes**. Your sync service can still copy local-only notes to other devices.

## Mathematical results library

Open **Home → Results → Results library**. Expand a row to read the source and your work. **Organize** changes its mathematical type or topics. Filter **All activity → My work** to see your drafts, notes and proof links. Project pages include classified passages under **Saved results → From comments and notes**.

**Suggestions** matches **Home → Review → Suggestions**. For a title match, choose **Classify** or **Keep as comment**. For a draft, compare the text to its source before **Accept for reference**. Acceptance, checking the transcription and verifying mathematics are separate decisions. **Dismiss** keeps the note. To recover it, include dismissed drafts in search and open the note.

## Compare results

Expand an item and select **Compare**. Choose another result across projects or **Compare with my adaptation**. The original appears on the left. Missing comparison fields may still be present in the statement. See [[Help/Result reuse|Saving and adapting results]].

## Proof dependencies

Expand the claim in the results library and choose **Dependencies**. Select a result it uses. Choose **Check assumptions**, **Use directly** or **Needs adaptation**. Write hypotheses in **Assumptions**. Use dollar signs for inline math and double dollar signs for display math. The preview updates as you type. **Save links** shows the reasoning under **Proof assumptions** on the note and in the proof map. Click **Proof assumptions** to edit it. **Unlink** takes effect on save and keeps both notes. If you close with unsaved edits, choose **Save links**, **Keep editing** or **Discard changes**.

## Proof map

Open **Dependencies → Proof map**. Follow **Uses** down to prerequisites or **Used by** to dependent claims. **Shared** jumps to the first occurrence. **Needs review** isolates paths with unresolved issues. The map previews unsaved links. Press **Esc** to return to the dependency editor, then choose **Save links** to keep your changes. It shows recorded dependencies only.

## Choose a review view

Use **Home → Review** for open questions, pins, suggestions and project sheets. In **Home → Filters**, choose **Review view → Source checks** for unchecked metadata or saved transcriptions needing attention. For resolved questions, select **Questions**, expand **Filters** and set **Question state → Resolved**.

## Pin or classify an item

Choose **More → Review → Pin for review** on the note. To classify an annotation, open **Review settings** in that menu, choose its mathematical type and save. Accept a suggested result before pinning it.

## Three ways to revisit material

Use **Pinned** for reminders, a [[Help/Project review|review sheet]] for project essentials and [[Help/Result connections|connections]] for relationships. Removing any of these keeps the original note.

## LaTeX export

Choose **Home → More → Export LaTeX**. Select your notes and results, preview the LaTeX or BibTeX and choose **Save export**. Keep **main.tex**, **references.bib** when present and the excerpt images together. Open **main.tex** in your TeX editor or upload the files to Overleaf after checking for private material. The plugin uploads nothing.
In **Exports**, right-click an export and choose **Edit LaTeX**. Save with Cmd+S or Ctrl+S. Use **Show in Finder** or **Show in File Explorer** to locate the source. Existing PDFs are preserved.

Edit the suggested export name in the preview if needed. The date and a number for repeated exports are added automatically. Under **Home → Folders → Exports**, select a title to open the saved LaTeX source for editing. If the export already has a PDF, the title opens that PDF. Choose **Edit** beside it to edit the source.

Exports in a synced vault sync with the vault. To keep a draft on this computer, export from a local vault. If your external TeX editor reports an undefined command, check the exported preamble and your [[Help/Math commands|custom commands]].

## Library housekeeping

Choose **Home → More → Library Health → Housekeeping** while the vault is available offline. Inspect flagged copies, blank notes, unregistered PDFs or excerpts. **Keep** hides a finding on this computer. **Kept → Return to review** reverses that choice. Scanning never deletes files. In a shared vault, the scan stays inside the library and skips vault trash. Check trash separately before discarding an excerpt. Check [[Help/Backups and synchronization|backups]] before removing anything.

[[Help/Start here|Help]] · [[Home|Home]]
