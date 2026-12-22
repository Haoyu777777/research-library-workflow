# Backups and synchronization

Local backups are off by default. To enable them, open Settings → Research Library Workflow → Open setup and turn on Local backups. The backup command creates a ZIP and hash manifest in Documents/Research Library Backups, outside the vault, and can run daily while enabled. The directory contains your research; keep it private. This command is validated on macOS only.

To restore, close the vault, extract a backup into a separate folder, and open that folder as a vault. Check PDFs and notes before using it as your working copy. Plugin credentials are not included: cloud AI is not connected in this alpha.

Synchronization is supplied by your chosen external service. Research Library does not upload a vault or certify synchronization completion. Keep files locally available, close and finish syncing before switching devices, and avoid simultaneous editing of a shared PDF. Do not put a vault inside a web download ZIP and expect it to synchronize automatically.

## Roll back a plugin update

1. In **Settings → Research Library Workflow → Upgrade backups**, choose **Show in Finder**. On the Mac that upgraded, the folder is `~/Library/Application Support/Research Library Workflow/Upgrade Backups`. Keep the ZIP and its manifest private. The filename shows the version you upgraded to.
2. Close the vault on every device. Copy the ZIP into a new, empty folder outside sync and extract it there. Keep your working vault intact. Changes after the backup stay in the working vault.
3. The snapshot contains the newly installed plugin files and your previous data. Before opening the extracted copy, replace only `main.js`, `manifest.json` and `styles.css` there with the previous release. In Finder, press Command–Shift–Period to see the hidden `.obsidian/plugins/research-library-workflow` folder. Keep the restored settings and recovery files.
4. Open the extracted folder as a separate vault. Check notes, PDF links, highlights, settings and custom commands. Reconcile later edits before choosing which copy to keep. Avoid opening a live upgraded vault with older builds, which may lack downgrade protection.

## Check files and sync setup

Choose **Home → More → Library Health**. A small link appears on Home when the local index finds something to review. It checks saved links, comment folders, possible duplicate papers, conflict copies, interrupted work and backup failures recorded on this Mac.

- **Refresh** checks the local index. **Check PDFs** reads each linked file and checks the saved edition and annotation identities. Close the panel to stop after the current file.
- Open a listed file to compare it with the original. A highlight you left without a comment is normal. If both a note and its mark are missing, choose **Review saved copies** to see recovery records for that paper. Only choose **Restore** for items you want back.
- If a file is unavailable, make it available offline and run **Check PDFs** again. Keep both copies of a possible conflict until you have compared them.

The checks do not edit, merge or delete research. **Backup and sync** shows the vault location and the last backup recorded here. Check your sync app before switching devices.

[[Help/Start here|Help]]
