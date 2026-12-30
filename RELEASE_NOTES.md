# Research Library Workflow 0.6.0 — macOS beta

**[Download the macOS beta](https://github.com/Haoyu777777/research-library-workflow/releases/download/0.6.0/research-library-workflow-0.6.0-macos-beta.zip)** · [Setup and upgrade guide](https://github.com/Haoyu777777/research-library-workflow/blob/0.6.0/GUIDE.md) · [All changes](https://github.com/Haoyu777777/research-library-workflow/blob/0.6.0/CHANGELOG.md)

Use **Obsidian Desktop 1.12.7 or later on macOS** with **PDF++** installed and enabled. We tested PDF++ 0.40.31. Windows support remains in preview.

**Start in a new vault or a backed-up copy.** Highlights and comments can change the PDF itself. Keep an independent backup of your notes, PDFs and settings.

## Try it with a paper

1. Drop a PDF on Home, confirm the details and choose **Save and read**.
2. Select a passage, right-click **Quick note** and choose **Open question**. Press **⌘ Enter** to save. Return via **Review → Open questions**.
3. On a saved result, choose **Linked note** to write alongside the statement. After checking the original wording, copy the statement with a LaTeX citation and its matching BibTeX entry.

This beta also adds guided folder recovery in an empty vault and improves PDF editing, backup verification and interrupted file moves.

## Install or upgrade

- **New installation.** Close Obsidian and extract the macOS beta ZIP. Copy the included `research-library-workflow` folder into your vault’s `.obsidian/plugins/` folder. Press **⌘⇧.** in Finder to show hidden folders. Reopen Obsidian and enable PDF++ and Research Library Workflow under **Settings → Community plugins**.
- **Upgrading from 0.5.1.** Close the vault on every device and save the previous plugin files. Replace only `main.js`, `manifest.json` and `styles.css` in the existing plugin folder. Keep settings and recovery files. Reopen on one Mac and select **Back up and upgrade** when prompted. Check your PDFs and links before resuming sync.

The source ZIP is for developers. To verify both ZIPs, download them with the checksum file and run `shasum -a 256 -c research-library-workflow-0.6.0-SHA256SUMS.txt` in that folder.

[Report an issue](https://github.com/Haoyu777777/research-library-workflow/issues/new) with fictional examples and your software versions. Keep personal papers, drafts and backups private.
