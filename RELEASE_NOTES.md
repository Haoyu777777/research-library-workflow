# Research Library Workflow 0.6.3 — macOS beta

**[Download the macOS installer ZIP](https://github.com/Haoyu777777/research-library-workflow/releases/download/0.6.3/research-library-workflow-0.6.3-macos-beta.zip)** · [Setup and upgrade guide](https://github.com/Haoyu777777/research-library-workflow/blob/0.6.3/GUIDE.md) · [Walkthrough](https://github.com/Haoyu777777/research-library-workflow/blob/0.6.3/README.md#try-a-paper-in-five-minutes)

For **Obsidian Desktop 1.12.7 or later on macOS** with **PDF++** enabled. Windows remains in preview.

## What changed

- **Comment on a passage.** When a PDF is still loading, you can retry without creating a stray note. Two panes showing the same paper keep their selections separate. A remembered selection expires after 15 seconds.
- **Import a paper.** Generated headings display Markdown embeds and HTML as text while preserving supported inline mathematics. Unsupported commands appear literally. Bibliography edits preserve personal headings, note text and citation keys.
- **Work in a pop-out.** Library styles apply to existing and newly opened windows. Menu shortcuts stay in their own window, and closing a pop-out releases its listeners and observers.

## Install or upgrade

**New users** can try **Explore example** in a test vault. Install PDF++, close Obsidian and extract the installer into the vault’s `.obsidian/plugins/` directory. Reopen Obsidian and enable both plugins.

**Existing users** should finish syncing, close the vault on all devices and back it up. Replace only `main.js`, `manifest.json` and `styles.css` inside `.obsidian/plugins/research-library-workflow/`. Keep settings and recovery files. Reopen on one Mac and choose **Back up and upgrade** if prompted.

We tested PDF comments and paper imports in Obsidian 1.16.2 with PDF++ 0.40.31 on macOS. Automated tests cover pop-out cleanup over 100 open and close cycles.

To verify both ZIPs, download them and the checksum file into the same directory and run `shasum -a 256 -c research-library-workflow-0.6.3-SHA256SUMS.txt` there. The source ZIP is for developers.
