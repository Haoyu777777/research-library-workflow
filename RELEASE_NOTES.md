# Research Library Workflow 0.6.2 — macOS beta

**[Download the macOS installer ZIP](https://github.com/Haoyu777777/research-library-workflow/releases/download/0.6.2/research-library-workflow-0.6.2-macos-beta.zip)** · [Setup and upgrade guide](https://github.com/Haoyu777777/research-library-workflow/blob/0.6.2/GUIDE.md) · [Walkthrough](https://github.com/Haoyu777777/research-library-workflow/blob/0.6.2/README.md#try-a-paper-in-five-minutes)

For **Obsidian Desktop 1.12.7 or later on macOS** with **PDF++** enabled. Windows remains in preview.

## What changed

- **LaTeX export.** Keep hypotheses, avoid repeated proofs and exclude nested sections of **My work** by default. Included drafts get explicit labels. Selected notebook entries still include their text.
- **Mathematical notation.** Export group notation such as `SL₂(𝔽ₚ)` in one math span. Standalone `align`, `equation`, `gather` and `multline` environments and their starred forms preserve line breaks, including nested `cases` and `pmatrix`. Text after the closing delimiter is escaped.
- **BibTeX.** Preserve case and subscripts in mathematical titles, keep ambiguous names intact for review and protect institutional names during edits. Export legacy arXiv categories and flag conflicting values.
- **Proof review.** Changes to assumptions under **Source** now affect search and dependency review. Some existing links may need a one-time recheck.
- **PDF comments.** Pending updates survive a temporarily unavailable annotation note and can retry when it returns.

## Install or upgrade

**New users** can try **Explore example** in a test vault. Install PDF++, close Obsidian and extract the installer into the vault’s `.obsidian/plugins/` directory. Reopen Obsidian and enable both plugins.

**Existing users** should finish syncing, close the vault on all devices and back it up. Replace only `main.js`, `manifest.json` and `styles.css` inside `.obsidian/plugins/research-library-workflow/`. Keep settings and recovery files. Reopen on one Mac and choose **Back up and upgrade** if prompted.

We tested exports in Obsidian 1.16.2 with PDF++ 0.40.31 and compiled the generated LaTeX with Tectonic. Review generated source before compiling or sharing it.

To verify both ZIPs, download them and the checksum file into the same directory and run `shasum -a 256 -c research-library-workflow-0.6.2-SHA256SUMS.txt` there. The source ZIP is for developers.
