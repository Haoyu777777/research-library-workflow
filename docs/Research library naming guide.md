# Paper and note names

The naming rule is **Authors - Year - Title - Version**. Confirm metadata during import so PDFs, paper notes and their related folders stay consistent.

## Papers and versions

A PDF and its paper note share a basename. Here is a fictional example.

- `Papers/Avery Example - 2025 - Paths in Colored Graphs - Preprint v1.pdf`
- `References/Avery Example - 2025 - Paths in Colored Graphs - Preprint v1.md`

Up to three saved authors are listed. Longer lists usually use the first two followed by et al; very long names may shorten further. Missing authors appear as **Unattributed** and missing years as **Undated**. These labels mean the information remains unknown, not that you should substitute a PDF creation date.

Punctuation and very long names are cleaned while retaining the version. Distinct files with the same proposed name get a numbered suffix. An exact PDF duplicate reuses the existing record. A saved title, citation key and version remain part of the metadata; ordinary renaming does not create a new mathematical version or change a manuscript's citation key.

## Annotations and results

Their paper/version folder uses the same paper name. Inside it, short filenames begin with a physical PDF page:

- `Annotations/<paper name>/p0003 - A useful definition.md`
- `Results/<paper name>/p0003 - Lemma - A reusable bound.md`

The result type is included when needed. Distinct notes with the same title gain numbered suffixes; long internal identifiers stay out of visible filenames. **All paper comments** and the paper's `_Comments.md` index browse annotations in page order.

Use **Edit title → Rename note** on an annotation to keep its displayed name, filename and source association together. A vague or isolated-symbol highlight can need your own descriptive title. Source-context suggestions remain suggestions; the captured source image and your writing are preserved.

## Correct a paper name

Open the paper note → **More → Organize → Edit paper details**. Verify the source and choose **Confirm update**. This saves metadata and keeps filenames unchanged.

To rename files, choose **Home → More → Preview naming changes** and compare the old and new paths. Applying the plan requires **Local backups**, which are off by default. Enable them in **Settings → Research Library Workflow → Open setup**. The plugin creates a backup before moving files. A stable library should propose no further changes on the next preview. Avoid bulk manual renaming of linked library files.

## Rename or reorganize safely in a shared vault

Finish syncing and close the vault on other devices. Use **Preview naming changes** to correct capitalization or exchange paper names. Use **Move to folder** on a paper for organization. The plugin can use temporary filenames during a swap. Do not edit or move files while it works.

A name used by an unrelated file stays protected. If another note outside the library links to a moving file, review that link first. Private drafts stay in the draft area.

## If a move stops

The plugin tries to reverse the changes. If you see **Review interrupted rename** on reopening, keep the backup and all copies. Wait for sync. Compare the listed original, temporary and destination paths. Restore the originals and any linked notes from the pre-move backup if necessary. Do not overwrite later edits or discard files you have not compared.

Choose **Verify restored files** and reopen the vault. Verification checks the paths and contents against the saved fingerprints. It never overwrites a paper. A mismatch keeps the library paused for review.

Keep the metadata evidence you review with each paper. Current importing instructions are in [[Help/Library setup|Adding papers and projects]].

[[Help/Start here|Help]] · [[Home|Library]]
