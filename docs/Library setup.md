# Set up your research library

**Existing vault** Use a backed-up copy on macOS. Windows support is in preview. Enable PDF++ and choose **Set up research library → Preview folder**. Enter a new folder path under an existing parent, choose **Check folder**, then **Create library**. Start at Home inside that folder. Other notes stay in place. Keep the folder path and Home properties unchanged.

**Dedicated vault** Follow the steps below for an empty vault.

**Upgrading a library?** Finish syncing and close the vault everywhere. Keep the old plugin files, then replace only `main.js`, `manifest.json` and `styles.css`. Open on one computer and choose **Back up and upgrade**. A verified ZIP is required once per upgrade, even if daily backups are off. Choose **Later** to pause. Return with **Set up research library**. See [[Help/Backups and synchronization|Rollback steps]].

1. Create a new empty vault in Obsidian. Move the default Welcome note outside the vault if present.
2. Install and enable PDF++ through Settings → Community plugins. Version 0.40.31 is the tested integration. Enable native PDF editing through PDF++ if you want standard PDF highlights. Research Library leaves PDF++ preferences unchanged.
3. Install the Research Library Workflow release, enable it and open **Set up research library** in the command palette. Choose **Explore example** to try a fictional paper before setup.
4. Check **Set up this empty vault**, then choose **Create my research library**. Local backups are optional.
5. Open Home and choose **Add paper**. After you choose the document type, **Save PDF in** lets you pick an existing folder under **Papers** or **Drafts/PDFs**. Choose projects separately under **More options**.

Local inspection runs offline. Choose **Reading source** to enable online actions. **Find citation details → Find missing details** can send the title and authors to citation services. For private PDFs, choose **My own draft** and enter details manually.

For online lookup or download, use a public HTTPS site with an IPv4 address on the standard port. Downloads are limited to 30 MB and five redirects. For other sources, attach a local PDF. Choose the document type before starting a lookup. You can change it again after the request finishes.

The importer suggests a title from the PDF and its filename and tidies all-caps headings. Review the metadata and **Proposed filenames** before saving. The PDF and paper note share the **Authors - Year - Title - Version** name. Open **File paths** to see both destinations.

On **Home**, choose a **Project**, then select **New folder**. The folder opens in the **Folder** filter. **Add paper** uses that destination for a new import. For a saved paper, open **More → Organize → Move to folder**, choose the destination, and confirm. This moves the PDF and paper note together and updates links from annotations and saved results. Choose **All folders** to see the full project.

In a shared vault, keep reading papers and drafts in their own areas. A move pauses if another note outside the managed library links to a moving file. Review that link before retrying. To update filenames after a metadata edit, enable local backups and choose **Home → More → Preview naming changes**.

Setup creates the core research folders. **Drafts**, **Citation lists** and **Exports** folders appear when you first use those workflows. You can create **Notes** or **Proofs** folders for your own organization. Existing folders and notes are left in place.

Import/download metadata may contact arXiv, Crossref and other source services when requested. Private drafts stay local. Cloud AI is disabled in this beta.

A PDF placed in the vault waits for metadata confirmation; it does not silently create a paper note. Exact duplicate imports reuse the existing source. New versions must be kept separate when their mathematical content changes.

## An empty project

**Home → Papers** shows the selected project. If other projects have papers, choose **Show all projects** to clear the project, folder and reading filters. This changes the view and leaves every paper in place.

[[Help/Start here|Help]] · [[Home|Library]]

## Open a configured vault

Open this complete research vault in Obsidian and use Home. Enable Research Library Workflow and PDF++. A copy of the plugin alone does not contain papers or a configured library.

## Correct metadata or incomplete BibTeX

Open the paper note → **More → Organize → Edit paper details**. Verify the source and choose **Confirm update**. This saves metadata and keeps filenames unchanged. To rename files, use **Home → More → Preview naming changes** with backups enabled.
