# Research Library Workflow 0.6.1 — macOS beta

**[Download the macOS installer ZIP](https://github.com/Haoyu777777/research-library-workflow/releases/download/0.6.1/research-library-workflow-0.6.1-macos-beta.zip)** · [Setup and upgrade guide](https://github.com/Haoyu777777/research-library-workflow/blob/0.6.1/GUIDE.md) · [Backup and recovery guide](https://github.com/Haoyu777777/research-library-workflow/blob/0.6.1/docs/Backups%20and%20synchronization.md#library-backups)

For **Obsidian Desktop 1.12.7 or later on macOS** with **PDF++** enabled. We tested PDF++ 0.40.31. Windows remains in preview.

## What’s new

- **No duplicate backups on idle days.** After at least 24 hours, the plugin checks whether anything changed while the library is open. It skips a new ZIP if the previous copy still verifies and matches the saved content. You can still back up manually.
- **Choose how to keep backups.** In **Settings → Research Library Workflow → Open setup → Local backups**, choose **Off**, **Keep all backups** or **Automatic retention**. New libraries start with backups off. Existing users who enabled backups keep all copies until they opt in.
- **Recover older versions.** Automatic retention keeps 7 daily, 4 additional weekly and 3 additional monthly snapshots as ZIPs when available. Older automatic copies move to verified local history. Use **Settings → Research Library Workflow → Backup history → Browse history → Recover ZIP** to recreate a ZIP and its manifest in a new folder.

Keep the entire `History` folder together. Older copies share data, and unique changes still use space. Manual backups and ZIPs made before opting in stay separate.

## Install or upgrade

**New installation.** Start with a new vault or a backed-up copy. Close Obsidian, extract the installer ZIP and copy `research-library-workflow` into the vault’s `.obsidian/plugins/` folder. Press **⌘⇧.** in Finder to show hidden folders. Reopen Obsidian and enable PDF++ and Research Library Workflow under **Settings → Community plugins**.

**Upgrading from 0.6.0.** Finish syncing and close the vault on every device. Save your previous plugin files. Replace only `main.js`, `manifest.json` and `styles.css`. Keep `data.json` and the recovery files. Reopen on one Mac and select **Back up and upgrade**. Verify a PDF, a highlight and its linked note before resuming work.

The source ZIP is for developers. To check both ZIPs, download them and the checksum file into the same folder and run `shasum -a 256 -c research-library-workflow-0.6.1-SHA256SUMS.txt` there.

[Report an issue](https://github.com/Haoyu777777/research-library-workflow/issues/new) with a fictional example and your software versions. Keep private papers, settings and backups out of public reports.
