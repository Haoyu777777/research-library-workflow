# Backups and synchronization

## After an interrupted PDF edit

Before changing a library PDF, the plugin saves and verifies a temporary copy of the original in local application data outside the vault. This protection runs even when daily backups are off. Allow enough free space for one extra copy per PDF being edited. Successful verified saves remove the temporary copy.

If you see a recovery notice, run **Show PDF recovery copies** in the command palette on the same computer. Open the saved PDF and compare it with the current paper. Keep both versions until you know which edits survived. The plugin never replaces a synced PDF at startup. Keep these copies private, especially for drafts, and delete them from the recovery folder after checking. A file ending in .partial is incomplete.

For a missing comment or highlight, run **Review annotation recovery** first. A queued deletion pauses if the highlight changed or its identity is ambiguous.

## Library backups

**Regular folder backups** These ZIPs include supported library files, private drafts and a recovery journal. In **References**, **Annotations**, **Results**, **Notes**, **Proofs**, **Projects** and **Citation lists**, the folder backup includes only Markdown files. Back up custom attachments in those folders separately, along with unrelated notes, unimported files and vault settings. The plugin includes library PDFs, supported excerpt images and recognized export files from their designated folders. Inspect the ZIP in an empty location outside sync. Keep `library.json` and `files/` together. For a plugin upgrade, use the separate upgrade ZIP described below.

Choose **Settings → Research Library Workflow → Open setup → Local backups**.

- **Off** is the default for new libraries. It stops regular automatic and manual backups. Existing copies stay in place. Upgrade backups and PDF editing safeguards are separate.
- **Keep all backups** keeps every verified ZIP and matching hash manifest. This preserves the previous behavior for people who already enabled backups.
- **Automatic retention** keeps seven daily, four additional weekly and three additional monthly snapshots as ordinary ZIPs when enough history exists. It groups by calendar date, Monday-based week and month on this computer. It only manages new automatic backups made with this option. Earlier ZIPs, manual backups and upgrade backups stay separate.

**When a backup runs.** The plugin checks when the library opens and hourly while open. After at least 24 hours since the last successful regular backup, it compares the saved library contents with that backup. If the same files and contents are already safely backed up, it skips the ZIP. A missing or damaged ZIP triggers a replacement when due. A closed vault runs no tasks and missed days are never filled in. A saved note, PDF edit, deletion or included setting change can count as a change.

**Back up now.** With backups enabled, choose **Home → More → Back up library** or run **Create a local library backup**. This works even when nothing changed and resets the 24-hour interval. The plugin extracts each new ZIP and verifies its contents before publishing the backup. Keep the ZIP and its matching `.zip.manifest.json` together and private.

**Recover older automatic copies.** Automatic retention stores older versions in the local `History` folder. It shares identical blocks across backups and checks that both original files can be rebuilt before removing a pair of loose files. It retains unique versions, so disk use can still grow. Keep the entire folder together, including `Blocks`. Deleting a block can affect several dates. If you move backups, copy the whole backup directory.

In **Settings → Research Library Workflow → Backup history**, choose **Browse history**, select a library and date, then choose **Recover ZIP**. This recreates a verified ZIP and manifest in a new local folder. You can do this with regular backups off or from a new vault on the same computer. Follow the restore instructions below. If verification fails, keep the history intact and check available space. Files ending in `.partial` are incomplete.

- Windows saves to `%LOCALAPPDATA%\Research Library Workflow\Backups`. Paste the path into File Explorer. The plugin uses the system `tar.exe` for ASCII paths. For paths with characters such as é or 日, it runs built-in Windows PowerShell without a profile and uses the .NET ZIP library to create and verify the backup. If the required tool is blocked or verification fails, the backup or upgrade stops. Keep your system restrictions in place.
- macOS creates ZIPs with the built-in `tar` and verifies them with `ditto`. It saves them to `~/Documents/Research Library Backups`. Backups preserve file contents and names. Keep separate copies if you need Finder tags or other macOS metadata.

To restore a dedicated vault, close the vault, extract a backup into a separate folder, and open that folder as a vault. Check PDFs and notes before using it as your working copy. The backup excludes plugin credentials. Cloud AI is disabled in this beta.

Synchronization is supplied by your chosen external service. Research Library does not upload a vault or certify synchronization completion. Keep files locally available, close and finish syncing before switching devices, and avoid simultaneous editing of a shared PDF. Do not put a vault inside a web download ZIP and expect it to synchronize automatically.

## If Windows skips a filename

Some versions of Windows `tar.exe` can skip a ZIP entry with an accented or Chinese filename. If you see an unreadable filename error or a file is missing, stop. Keep the original ZIP and matching manifest together. Leave any partial copy separate.

Copy your own ZIP to a new empty folder outside sync. Name only that copy `Library.zip`. In File Explorer, open that folder, type `powershell` in the address bar and press Enter. Paste these lines together to use the Windows .NET ZIP reader.

```powershell
Add-Type -AssemblyName System.IO.Compression.FileSystem -ErrorAction Stop
if (Test-Path -LiteralPath '.\Restored') { throw 'Use a new empty folder.' }
[IO.Compression.ZipFile]::ExtractToDirectory((Join-Path $PWD 'Library.zip'), (Join-Path $PWD 'Restored'))
```

Check the names and file hashes in `Restored` against the original manifest before using the copy. For a regular folder backup, use **Check backup** below. If extraction fails or PowerShell is restricted, use a reader that supports UTF-8 filenames and large ZIP64 files in another empty folder. Never continue with a mismatched hash.

## Restore a regular folder backup

1. Keep your working vault intact. Extract a copy of your own folder backup ZIP outside sync. Keep the matching `.zip.manifest.json` file beside the ZIP.
2. Create a separate empty vault and enable the same plugin version that made the backup. In setup, choose **Restore folder backup…** before creating a library.
3. Select the manifest, then the extracted folder containing `library.json`. Choose **Check backup**. Review the library path and file count before choosing **Restore into empty vault**.
4. Run **Library Health** and check a PDF, a linked note and your recovery history. Reconcile any edits made since the backup. Local backups start off in the restored copy.

This restores the library at its original path and reconnects its recovery history. The rest of the original vault and its settings stay separate. For an upgrade snapshot, follow the rollback steps below.

## Roll back a plugin update

1. In **Settings → Research Library Workflow → Upgrade backups**, choose **Show in File Explorer** or **Show in Finder** on the computer that upgraded. The Windows folder is `%LOCALAPPDATA%\Research Library Workflow\Upgrade Backups`. The macOS folder is `~/Library/Application Support/Research Library Workflow/Upgrade Backups`. Keep the ZIP and its manifest private. The filename shows the version you upgraded to.
2. Close the vault on every device. Copy the ZIP into a new, empty folder outside sync and extract it there. Keep your working vault intact. Changes after the backup stay in the working vault.
3. For a **folder library**, use the extracted folder containing your library path and your Obsidian configuration folder (normally `.obsidian`). Use the same configuration folder name when restoring. Its minimal setup retains the previous version and library identity. The archive includes supported research files and passive recovery history. Unrelated notes, unimported files, pending operations, preferences and plugin code stay out. Local backups start off in the copy. For a **dedicated vault**, the snapshot includes the newly installed plugin files and previous data. In either case, install only `main.js`, `manifest.json` and `styles.css` there with the previous release. In Finder, press Command–Shift–Period to see the hidden `.obsidian/plugins/research-library-workflow` folder. Keep the restored settings and recovery files.
4. Open the extracted folder as a separate vault. Install PDF++ if needed and enable it before Research Library. Check notes, PDF links, highlights, settings and custom commands. Reconcile later edits before choosing which copy to keep. Avoid opening a live upgraded vault with older builds, which may lack downgrade protection.

## Check files and sync setup

Choose **Home → More → Library Health**. A small link appears on Home when the local index finds something to review. It checks saved links, comment folders, possible duplicate papers, conflict copies, interrupted work and backup failures recorded on this computer.

- **Refresh** checks the local index. **Check PDFs** reads each linked file and checks the saved edition and annotation identities. Close the panel to stop after the current file.
- Open a listed file to compare it with the original. A highlight you left without a comment is normal. If both a note and its mark are missing, choose **Review saved copies** to see recovery records for that paper. Only choose **Restore** for items you want back.
- If a file is unavailable, make it available offline and run **Check PDFs** again. Keep both copies of a possible conflict until you have compared them.

The checks do not edit, merge or delete research. **Backup and sync** shows the vault location and the last backup recorded here. Check your sync app before switching devices.

[[Help/Start here|Help]]
