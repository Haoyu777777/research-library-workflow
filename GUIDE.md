# Setup and privacy guide

[Install the macOS beta](README.md#install) · [Troubleshooting](#troubleshooting) · [Files and network access](#files-and-network-access) · [Upgrade](#upgrading-a-public-installation)

## Create a folder in an existing vault

Use a test copy on macOS. Hands-on Windows validation is pending. The [0.6.0 macOS beta ZIP](https://github.com/Haoyu777777/research-library-workflow/releases/download/0.6.0/research-library-workflow-0.6.0-macos-beta.zip) supports one library folder per vault.

1. Enable PDF++. Extract the desktop ZIP and copy the included `research-library-workflow` folder into the vault’s `.obsidian/plugins/` directory. Restart Obsidian and enable Research Library Workflow. Open **Set up research library → Preview folder**.
2. Enter a new folder name or a path such as `Work/Research Library` under an existing parent. Choose **Check folder** and review the proposed files. **Back** leaves everything unchanged.
3. Choose **Create library**. Start at the new folder’s **Home → Add paper**. Your other notes stay in place. First launch adds the Research project and a paper template.

Use one library per vault. Keep its path, Home properties and plugin settings together. If setup stops, check for leftover folders and edits before retrying with a fresh name. If reopening fails, check sync and restore the original folder and Home. A replacement folder at the same path needs the matching Home ID. Keep the same plugin version on both computers. For updates, follow [the upgrade steps](#upgrading-a-public-installation). Use **Home → New folder** to group papers. **Move to folder** moves a paper and its PDF together. Editing details keeps filenames unchanged until you choose **Home → More → Preview naming changes**. Enable local backups before applying the preview. **Library Health → Housekeeping** reviews only the library folder.

## Set up an empty vault

Enable PDF++ and Research Library Workflow as above. Move any default Welcome note outside the vault. In **Set up research library**, turn on **Set up this empty vault**, then choose **Create my research library**. If you want to keep existing notes in the vault, use **Preview folder** instead.

## From reading to writing

1. **Open a paper.** Drop one PDF onto Home or use **Papers → Add paper**. Check the proposed details and choose **Save and read**.
2. **Capture the question in context.** Select a passage, right-click **Quick note** and type a question such as “Where does the proof use the even length assumption?” Choose **Open question**, check the source link and project, then press **⌘ Enter** or **Ctrl Enter**. You can also right-click a page without selecting text.
3. **Pick up where you stopped.** Open **Home → Review → Open questions**. Follow the source link to check the argument. Pin a question to see it first. For faster capture, assign **Quick note** in **Settings → Hotkeys**.
4. **Write from a result.** Choose **Linked note** on a saved result to see the statement as you write. For a quotation, check the published wording against the original, then use **More → Cite → Copy statement with citation…**. Enter the printed page or theorem number if needed and copy the matching BibTeX entry separately.

Save before closing Obsidian. Closing Quick note keeps one unfinished note in memory until the plugin unloads. Reopen it to resume or choose **Discard** to clear it.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| I cannot find the plugin in Browse. | Download the [0.6.0 macOS beta ZIP](https://github.com/Haoyu777777/research-library-workflow/releases/download/0.6.0/research-library-workflow-0.6.0-macos-beta.zip). The source ZIP is for developers. |
| The plugin does not appear after I copy it. | Check that `.obsidian/plugins/research-library-workflow/main.js` exists beside `manifest.json` and `styles.css`. Remove an extra level of nesting if needed. If you changed the vault configuration folder, use its `plugins` directory. Reload Obsidian. |
| Setup does not offer a new library. | Enable PDF++ and choose **Check again**. In an existing vault, choose **Preview folder**. Keep unrelated notes in place. |
| I cannot highlight selected text. | Check that PDF++ is enabled and allows native PDF editing. Open an editable local copy of the PDF. Right-click the selected passage and choose **Why can’t I mark this PDF?** for details. |
| How do I write on an earlier highlight? | Open **Home → Comments**, choose the paper and select **Add comment**. In a comment, **More → Keep highlight only** removes the comment while retaining the mark. |
| A highlight or link is missing. | Check that the same PDF version is available locally. Open **Home → More → Library Health → Check PDFs**. Compare any saved copies before restoring them. |
| I removed an item from review. | Search for the original note on Home. Removing an item from the review sheet keeps the note. After a confirmed annotation deletion, try **Undo annotation deletion** in the command palette. |
| I deleted a standalone PDF highlight. | Use **Undo** immediately. Only the latest deletion is available in this session, before changing or moving the PDF or reloading the plugin. Other unlinked PDF marks have no Undo. |
| My references are incomplete. | Use **More → Organize → Edit paper details** on the paper. Verify the version before re-exporting your citation list. |
| Can I use the library without a compiler or model? | Yes. Save LaTeX source and BibTeX without a compiler, and type your own statements without AI. |

## Files and network access

- **Local work.** The plugin keeps PDFs, Markdown notes and generated files in the vault. Standard highlights and linked comments can modify PDFs through PDF++. Research Library asks before deleting a library mark if PDF++ warnings are off. Keep the original version and a backup. Search and related research run locally. The plugin has no analytics or telemetry.
- **Interrupted edits.** Before each PDF write, a temporary copy (including any private draft) is verified in local application data outside the vault. A successful save removes it. After a failure, run **Show PDF recovery copies** on the same computer. Compare versions before deleting any leftover copies. These files can remain after uninstalling the plugin.
- **Public lookup.** Choosing **Reading source** allows you to request lookups and downloads from arXiv, Crossref, DOI resolvers and publisher or source URLs. Identifier lookup sends the identifier. **Find missing details** may send a title and author names. Review matches before saving.
- **Private writing.** Choose **My own draft** before importing unpublished work. This blocks the plugin’s online paper lookup and local AI transcription for that draft. Sync services, other plugins and the rest of your computer have their own settings.
- **Removing the plugin.** Papers and Markdown remain. Dashboards and interactive controls need the plugin. Save a full backup before removing the plugin folder. Its `data.json` and recovery files contain user data.

## Backups and sync

In **Settings → Research Library Workflow → Open setup → Local backups**, choose **Off**, **Keep all backups** or **Automatic retention**. New libraries start off. Existing enabled libraries keep all backups until you opt in. With backups enabled, you can always back up manually. The automatic check runs only while the library is open, waits at least 24 hours since the last backup and skips unchanged content when the previous copy verifies.

Automatic retention leaves seven daily, four weekly and three monthly snapshots as ZIPs when available. It stores older automatic snapshots in compact local history. Keep the entire `History` folder together. Use **Settings → Research Library Workflow → Backup history → Browse history** to recover a ZIP and manifest. Manual, earlier and upgrade backups stay separate. [Backup and restore details](docs/Backups%20and%20synchronization.md#library-backups).

Dedicated-vault backups include the vault and plugin settings. ZIP archives and hash manifests go to `~/Documents/Research Library Backups` on macOS or `%LOCALAPPDATA%\Research Library Workflow\Backups` on Windows. Treat them as private. Check whether another service syncs your Documents folder.

**Folder backups since 0.5.0.** The folder backup format stores research in `files/`, a folder descriptor in `library.json` and a separate recovery journal. It includes private draft PDFs, Markdown in the designated research folders, supported excerpts, templates, Help, protected originals and recognized exports. Keep unrelated material outside those folders. Inbox files, unrelated vault settings and pending operations are excluded. Back up unimported files separately.

For a recovery check, keep the ZIP and its hash manifest. Extract a copy into a new empty location outside sync. Compare the paths and file hashes with the manifest before opening any files. A dedicated backup contains the vault, including its settings. Review the plugin settings and backup schedule before enabling plugins in the copy.

**Windows preview.** For backups with non-ASCII paths, the plugin uses Windows PowerShell and the built-in .NET ZIP library. This also applies to the backup before an upgrade. The commands are fixed, the paths are passed separately and your PowerShell profile is skipped. If the tool is unavailable or blocked, the backup stops. Keep your system restrictions in place.

If Windows reports an unreadable filename or skips a file, leave the partial copy alone. Follow [If Windows skips a filename](docs/Backups%20and%20synchronization.md#if-windows-skips-a-filename) to extract a fresh copy and check it against the manifest.

For a **folder backup**, keep the entire extracted directory together. The folder ZIP leaves out the rest of the vault and its plugin settings. Keep a separate protected copy of your vault configuration. Copying just the notes loses the connection to the recovery history.

**Guided restore.** In a new empty vault, enable the same plugin version that made the backup. Before creating a library, choose **Restore folder backup…** in setup. Select the matching `.zip.manifest.json` beside the ZIP and the extracted folder containing `library.json`. Choose **Check backup**, review the path and count, then **Restore into empty vault**. This restores the original library ID, folder path and recovery journal. Run **Library Health** and check links and recovery history before resuming work. Local backups start off in the copy.

Research Library does not provide synchronization. Keep files available offline on both computers, use the same plugin release and finish syncing before switching. Avoid editing a shared PDF on both devices at once. To share a reading position, focus the PDF and run **Save reading place for all devices** (called **Save reading place for both Macs** in 0.2.0).

## LaTeX export

Choose **Home → More → Export LaTeX**. Select your notes and results, preview the LaTeX or BibTeX and choose **Save export**. Keep **main.tex**, **references.bib** when present and the excerpt images together. Open **main.tex** in your TeX editor or upload the files to Overleaf after checking for private material. The plugin uploads nothing.

**Save export** closes the preview and displays the saved path. In Obsidian’s file explorer, right-click the saved folder under **Exports** and choose **Edit LaTeX**. Use **Save changes** after editing. Choose **Show in Finder** or **Show in File Explorer** to locate the source for external compilation.

Edit **Help → Math commands** for export definitions. Obsidian renders standard math directly. Custom commands in the editor may need a separate preamble extension such as Extended MathJax.

## Optional transcription

Manual transcription works offline. The plugin does not use ChatGPT accounts or paid APIs. To try local transcription, install [Ollama with cloud features disabled](https://docs.ollama.com/faq) and a local vision model separately. The plugin does not download models.

Open **Home → More → AI transcription settings → Find local models**. Discovery and verification contact `127.0.0.1:11434`. **Generate locally** sends a selected image and extracted text to that service for public reading sources only. Check every transcription against the original. Accuracy with a live model still needs independent testing.

## Upgrading a public installation

**Upgrading an existing library.** This procedure applies to an existing public Research Library installation, including the setup format used by 0.1.1 and 0.2.0.

1. Finish syncing, close the vault on every device and keep a copy of your previous plugin files. Replace only `main.js`, `manifest.json` and `styles.css`. Preserve the plugin folder and all user data in it.
2. Open the vault on one computer. **Later** leaves the plugin inactive. Run **Set up research library** to return. **Back up and upgrade** creates and verifies a one-time local ZIP before recording the version. Allow space for a temporary copy and the archive. The daily backup preference stays unchanged.
3. Earlier builds did not record the exact plugin version. If setup reports mismatched Home and settings, an unknown format or a newer recorded version, pause and check your files. After an interruption, reopen setup. Keep all devices on the same version before resuming work.

**Folder upgrade recovery.** The one-time upgrade ZIP contains a standalone recovery vault with the original folder path, supported library files, a minimal setup record for the previous version and passive recovery history. It excludes unrelated vault files, unimported PDFs, executable plugins, credentials and pending operations. Local backups are off in the recovery copy. Keep your previous plugin files separately. Follow the [rollback steps](docs/Backups%20and%20synchronization.md#roll-back-a-plugin-update) outside sync. Regular folder backups use a different layout.

**Dedicated vault rollback.** Open **Settings → Research Library Workflow → Upgrade backups → Show in Finder** or **Show in File Explorer** on the computer that performed the upgrade. Extract the ZIP to a separate folder outside sync. Reinstall the previous three plugin files in that copy before opening it. Later edits remain in the working vault. See [full rollback instructions](docs/Backups%20and%20synchronization.md#roll-back-a-plugin-update).

[Back to the walkthrough](README.md#try-a-paper-in-five-minutes)
