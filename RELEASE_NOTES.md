# Research Library Workflow 0.5.1 — macOS alpha

This update adds Undo for standalone PDF highlights and improves recovery when a linked comment is removed. It also fixes stale import previews and improves mathematical search across paper editions.

**Use a disposable vault or a backed-up copy.** Highlights and comments can change the PDF itself. Finish syncing before editing on another device. Keep backups private because they can include drafts.

## What changed

- **Standalone highlights.** Click **Undo** in the deletion notice or run **Undo annotation deletion** from the command palette. Only the latest standalone highlight deletion can be undone in the same session, before the PDF changes or moves. Reloading the plugin or restarting Obsidian clears this option. Other unlinked marks have no Undo.
- **Linked comments.** If PDF deletion pauses, use **Review annotation recovery** to inspect the paper and page before restoring. Recovery and previews now recognize uppercase PDF extensions.
- **Imports and search.** Replacing a valid PDF with an invalid file clears the old destination. Mathematical search checks distinct editions of the same paper. Shared libraries show more consistent privacy labels.
- **LaTeX.** Built-in PDF compilation on macOS has been removed. Export LaTeX, choose **Show in Finder** and compile the source in your own TeX editor. BibTeX export remains available.

## Install or upgrade

Use **Obsidian Desktop 1.12.7 or later** on macOS. Install PDF++ separately and enable PDF editing for annotation workflows. Earlier live checks used PDF++ 0.40.31. Hands-on Windows validation is pending.

1. Use `research-library-workflow-0.5.1-desktop-alpha.zip` for installation. The source ZIP is for developers. To verify both ZIPs, put them beside the checksum file and run `shasum -a 256 -c research-library-workflow-0.5.1-SHA256SUMS.txt` in that folder. Stop if either check fails.
2. Close Obsidian. For a new installation, extract the `research-library-workflow` folder into the test vault’s `.obsidian/plugins/` directory. On macOS, press **⌘⇧.** in Finder to show hidden folders.
3. For an upgrade, keep a copy of the previous plugin files and replace only `main.js`, `manifest.json` and `styles.css` in the existing plugin folder. Preserve settings and library data.
4. Reopen Obsidian on one Mac and enable Research Library Workflow. If prompted, choose **Back up and upgrade**. Keep the previous plugin files and the verified recovery ZIP until you have checked the library.

When reporting a problem, include versions and steps using fictional data. Keep personal notes, PDFs, settings and backups out of public issues.
