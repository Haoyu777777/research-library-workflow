# Reading and annotations

Use an annotation for thoughts tied to a source passage. Use a [[Help/Result reuse|saved result]] for an editable mathematical statement you plan to reuse.

## Open a paper

1. Find it on [[Home|Library]] by title, author or filename.
2. Choose **Read PDF** to read it, its title to open the paper note, or **Comments** to browse its annotations.
3. In the paper note, keep general writing under **Notes**. **Annotations** lists passage notes; **Reference details** holds the collapsed bibliography separately.

Use the PDF reader's find command to search text anywhere in that PDF. Library search covers saved metadata, notes and captured passages; see [[Help/Search and review|Search and recall]].

## Highlight and write a comment

1. Select the passage in the PDF.
2. Right-click and choose **Add comment**, click the PDF toolbar's comment icon, or run **Comment on selected PDF passage** from the command palette.
3. A standard Markdown annotation opens beside the PDF. Write under **My thoughts**; choose **More → Add question** for open questions. Save a result to develop an adaptation.

The note has a source image and link. The highlight/comment is also stored in the vault PDF. With no selected passage, the PDF toolbar's comment icon creates a page note.

On selected text, **Highlight** adds a yellow mark without opening a note. **Copy → Text** copies the passage, and **Copy → Passage link** copies a link to the selection. **PDF tools** contains the PDF++ controls for colors, link formats, and search. **Adjust highlight** appears when the selection overlaps an existing mark.

### Keep highlights without a note

Choose **Highlight** to mark a passage for later. From the paper's **Comments** button, find **Highlights** below the comments. It lists highlights without a linked comment in PDF page order. Choose **Add comment** in the list or from the highlight’s right-click menu. Right-click a highlight that already has a note and choose **Open comment** to resume writing.

If you opened a comment by mistake, choose **More → Keep highlight only** in its note. The confirmation tells you the highlight will stay. Confirm removal, then use **Undo** or **Home → More → Recover annotations → Restore comment** to recover the note.


Use **Write my thoughts** to focus the editor, or **More → Add question** for a question. Markdown and LaTeX work in your writing; see [[Help/Design and navigation|Editing and navigation]].

## Adjust a highlight

Right-click an existing highlight and choose **Adjust highlight**, or open its comment and choose **More → PDF highlight → Adjust highlight**. With no text selected, this realigns the highlight to its saved text selection when available and otherwise evens out its shape and shading.

To extend a highlight, select a larger passage on the same page, including all of the original highlight. Right-click, choose **Adjust highlight**, then confirm **Extend to selection** beside the highlight you want to extend. The same PDF mark, comment, thoughts, questions, pins and links stay attached. The comment's captured passage and image update, while saved results keep their own excerpts.

You can also find **Adjust highlight** in the command palette with a PDF selection or a linked comment open. To mark text on a different page, create a separate highlight there.

If a highlight change is interrupted, **Highlight update pending** or **Highlight update paused** appears on its annotation. The operation is saved locally and retried on restart. Use **More → PDF highlight → Finish highlight update** or Command–P → **Finish pending highlight updates** to retry. The library completes only that change, preserving newer PDF marks and your writing. If the PDF version, linked mark or source-image link changed, recovery pauses instead of overwriting it. Restore the original source/link if appropriate, then retry; do not replace the whole PDF with an older copy.

## Return to the source and browse comments

Click a linked highlight in the library's PDF reader to open its annotation. From the annotation, **Open original passage** returns to that mark or page. **Previous comment**, **Next comment**, and **All paper comments** browse the same paper/version in PDF page order.

Use **Edit title → Rename note** for a description you will recognize. This changes the note's displayed title and managed filename while keeping its source association. The p0003 prefix means physical PDF page 3, which can differ from the printed page number.

For existing highlights/comments in an imported PDF, choose **Home → More → Import PDF annotations**, select the PDF, and **Import annotations**.

## What is saved in the PDF

Your **My thoughts**, **Questions to check**, and **Possible changes / proof ideas** are mirrored to the linked PDF comment. While an annotation is open in editing mode, its Markdown saves normally and PDF comment updates wait, so the neighbouring PDF stays stable. Switch the annotation to reading mode, close it, or navigate that pane to another note to sync. To sync immediately while continuing to edit, use Command–P → **Sync comments to PDFs**. **PDF update pending** means your Markdown note is saved separately from the PDF; choose **More → PDF highlight → Sync PDF comment** to update that note immediately. **PDF update paused** means the source or highlight needs attention; hover over the label for the reason. Unavailable sources keep their queued updates and are retried when the PDF returns or changes, or when you sync manually. Pending changes are retained across restarts; after an unexpected shutdown, reopen the vault and finish the editing session or run that command before opening the PDF externally. Ordinary PDF readers can show the native highlight/comment. Obsidian renders the math; ordinary PDF popups display the LaTeX text.

**Your original comment**, when present, preserves the imported comment. Put new writing in the editable sections above. Edits made to PDF comment text in an external reader are not automatically merged back into an existing Markdown annotation. Use the library note as the main editor for your research writing.

If you edit a linked note and its PDF popup separately, sync can pause to keep both versions. Open the note and choose **More → PDF highlight → Sync PDF comment**. Compare the two texts. Choose **Cancel** to keep them separate while you copy any missing text into the note. Choose **Replace PDF comment** only when the note contains everything you want in the PDF. The command that syncs all comments cannot approve a conflict for you.

## Delete or undo

To remove an annotation and its linked highlight, use **More → Delete comment and highlight** and review the confirmation. Confirming deletion in the PDF++ highlight popup can also remove the linked note. If a file or highlight goes missing during sync, the library keeps its counterpart and saves available recovery information.

To reverse a deletion, click **Undo** in the notice, use the command palette's **Undo annotation deletion**, or press **Ctrl+Z or ⌘Z** while the PDF pane is active. This restores the linked pair when its recovery snapshot and original source version are available. Ordinary text-edit Undo works inside the editor. Saved results and separate proof notes are retained.

For a **standalone highlight** (one without a linked comment), use Undo immediately. Only the latest deletion is available in this session. Changing or moving the PDF, reloading the plugin, or restarting Obsidian ends that opportunity. Undo restores the highlight without creating a note. Other unlinked PDF marks have no Undo.

To recover a specific linked highlight or note, open the command palette and choose **Review annotation recovery**. The same list opens from **Home → More → Recover annotations**. Check the PDF and page before choosing **Restore** or **Restore comment**.

Removing a review-sheet item or connection keeps the annotation and PDF mark. For a missing note or refused recovery, see [[Help/Troubleshooting|Troubleshooting]] and [[Help/Backups and synchronization|Backups]].

[[Help/Start here|Help]] · [[Home|Library]]
