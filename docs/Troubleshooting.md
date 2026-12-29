# Troubleshooting

Start with the matching symptom below. Preserve your writing and existing files while checking; do not delete a note just to remove a view or connection.

## I cannot find a paper or note

On **Home → Papers**, try **All projects**, **All items** and **All folders**. Open **Filters** and choose **Clear filters** to reset the search options. This keeps your project and keywords. Set **Search in** to **Papers and drafts** or **Notes and passages**. Under **Match**, choose **Any words** for note titles, **Author** or **Paper title** for source metadata. Try the note’s filename or sort by **Recently edited**.

An item removed from a review sheet remains searchable. The removal notice's **Open note** returns directly to it. See [[Help/Search and review|Search and recall]].

## The library index could not load

Make sure your library files are available locally. Choose **Retry indexing** on Home, in **Mathematical search** or in **Review settings**. Mathematical search keeps your query. If a single note stays unavailable, check that it opens in Obsidian and that its properties are valid.

## I do not see Resolve question

Use **More → Add question**, and type in **Questions to check** or an existing **Open questions** section. The control is hidden when that section is empty. Move the editing caret outside the managed block, or use **Ctrl+E or ⌘E** to read the note. Confirm that you opened the annotation/result, rather than its source PDF or paper note.

If text is present but the control is still missing, reopen the note and check that **Research Library Workflow** is enabled. See [[Help/Questions|Questions]].

## A question is missing from a review sheet or connection picker

A review sheet is curated: choose the note through **Choose items → Save selection**, and check the project's membership. Resolved questions leave the open-question part of the sheet.

For a connection, open a saved result → **More → Link results and questions…**. **Uses** offers accepted saved results. **Related questions** offers annotation question sections with text, including resolved ones. A question inside a saved result is not a separate annotation entry. Clear the popup search if it is too restrictive. See [[Help/Result connections|Connections]].

## The note disappeared after I removed an item

**Remove from review sheet**, unpinning and unchecking a connection keep the original notes. In Search and review, choose **Search in → Notes and passages**, or follow the removal notice's **Open note** link. If you used **Delete comment and highlight**, use **Undo** or the command palette's **Undo annotation deletion** to recover the linked pair when available.

## The PDF link or highlight does not open correctly

If the comment says **PDF highlight missing**, use **More → PDF highlight → Restore PDF highlight** when that action is available. It recreates the mark from the saved selection on the same PDF version and keeps your comment.

Check that the saved PDF is present locally, and use **Home → More → Library Health** for missing attachments. If you sync the vault, make the folder available offline. A physical PDF page number can differ from the printed page number.

If the page is reloading, let it finish and retry **Open original passage**. A missing/deleted mark can leave a page link, and a changed PDF version can pause linked operations. Preserve the version you read rather than replacing it in place with another edition. For recovery, see [[Help/Backups and synchronization|Backups]].

## PDF editing stopped after a plugin change

Enable PDF++ in **Settings → Community plugins**. Run **Set up research library**, choose **Check again**, then **Open library**. If the editor still reports a change, finish saving your notes and reopen the vault before retrying.

## The PDF comment differs from my note

The PDF popup may have been edited separately. In **Replace the PDF comment?**, compare both texts. Choose **Cancel** to keep both while you decide. Copy any text you need into your note before choosing **Replace PDF comment**. See [[Help/Backups and synchronization]] for recovery options.

## The name or BibTeX is wrong or incomplete

Use the paper's **More → Organize → Edit paper details**. Compare its title and authors with the PDF and an exact public source, review the version, and inspect additional citation fields. Confirm and save, then re-export the relevant citation list. Unknown fields and an unavailable DOI do not justify invented metadata. See [[Help/Citations|Citations]].

## Export, save, or recovery is refused

For citations, check the list name, selections and **Selected** tab for unavailable items. A separately edited .bib file is protected from overwrite; preserve it and use a new citation list for another export.

If a popup reports a concurrent change, cancel and reopen it to preserve current data. Duplicate identities or mismatched PDF versions need review. Do not remove internal IDs or delete research to bypass the message. Undo may require the original PDF/version and an intact recovery snapshot; restore/check a backup separately if necessary.

## I see code instead of controls, or math does not render

Use reading mode or Live Preview, and move the caret outside the code block. Enable **Research Library Workflow** and **PDF++** in this vault. Obsidian renders standard math directly. Custom commands may need a preamble extension. Keep the managed research-library blocks intact. Use [[Help/Design and navigation|Editing and navigation]] for LaTeX syntax and shared commands.

Use standard LaTeX commands. For custom macros, check the settings of your separate math extension. See [[Help/Math commands|Math commands]].

## AI is unavailable, or another computer looks out of date

For local generation, start Ollama and choose an installed vision model. You can always use [[Help/AI transcription|manual transcription]]. Compare a typed statement with the PDF before using it.

When using a sync service, close the first vault and wait for synchronization to finish on both computers. Library Health checks only the local copy. See [[Help/Backups and synchronization|Backups and synchronization]].

## If you still need help

Record the note type, the button/menu path you used, what you expected, and the exact message or behavior you saw. Keep the original files and current writing while the issue is checked. A precise example is more useful than resetting the vault or removing internal identifiers.

[[Help/Start here|Help]] · [[Home|Library]]

## Interrupted paper move

Stop moving files and keep all copies, including the rename journal in the plugin directory.

- In a dedicated vault, keep `naming-journal.json` and the `_Naming staging` folder.
- In a shared vault, keep `naming-journal-<hash>.json` and any temporary files named `rl-move-` followed by 16 hexadecimal characters and the original extension. These can be beside the files being renamed.

Finish syncing, then reopen the vault and follow [[Help/Research library naming guide#If a move stops|the recovery steps]]. If the recovery dialog shows a **Last known location**, check that path as well as the original and destination paths. Keep both copies until you have compared them with the backup.

## Interrupted highlight update

For a stepped, uneven or shifted highlight, right-click the mark in the PDF and choose **Adjust highlight**, or open its comment and choose **More → PDF highlight → Adjust highlight**.

**Highlight update pending/paused** means a highlight adjustment has not finished its PDF, source preview and note updates. Your research writing stays saved. Reopen the vault or use **More → PDF highlight → Finish highlight update** / Command–P → **Finish pending highlight updates**. Hover over the status for its reason. A missing or different source, changed mark or edited source-image link pauses recovery; restore the expected item only if appropriate. Recovery never replaces the whole PDF with an older snapshot.

## Find a missing annotation

Open **Home → More → Recover annotations** or run **Review annotation recovery** from the command palette. Filter by paper title, annotation title or PDF page, then choose **Restore** or **Restore comment** beside the matching annotation. The list only shows entries with enough saved information to attempt recovery.
