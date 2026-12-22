# Research Library Workflow

A free, MIT-licensed research workflow for Obsidian by [Haoyu](https://github.com/Haoyu777777). Keep PDF passages, Markdown thoughts, reusable mathematical results, questions and project review sheets connected.

**[Download the 0.2.0 macOS alpha](https://github.com/Haoyu777777/research-library-workflow/releases/download/0.2.0/research-library-workflow-0.2.0-macos-alpha.zip) for a new, dedicated vault.** The main branch includes unreleased 0.2.1 upgrade protection. It is not yet published in the Community directory. Windows, Linux, mobile and migration of existing research collections are not supported by this alpha.

## Install the alpha

1. Use macOS and Obsidian 1.12.7 or later. Create a **new empty vault**. If Obsidian adds a Welcome note, move it elsewhere first. Do not use your only copy of an existing research collection.
2. Install and enable **PDF++** from Obsidian Settings → Community plugins. The tested version is **0.40.31**. Research Library detects its required annotation interface. It never installs or updates dependencies itself.
3. Extract the alpha ZIP. Copy the `research-library-workflow` folder containing `main.js`, `manifest.json` and `styles.css` into your vault's `.obsidian/plugins/` folder. If you use a custom configuration directory, use that directory's `plugins/` folder.
4. Reload Obsidian and enable **Research Library Workflow** under Community plugins. If the welcome does not appear, use Command–P → **Set up research library**.
5. Read the welcome, check **Set up this empty vault**, and choose **Create my research library**. Home, Help, the Research project and templates are created automatically. No example papers are inserted. Drafts, Citation lists and Exports folders appear when needed. You may create Notes or Proofs folders for your own organization; existing folders are kept.

If PDF++ is missing, enable it manually, then use **Check again**. Setup stops if an unrelated vault already has notes. Local backups are optional and off by default.

## Upgrading a public installation (0.2.1 development build)

1. Finish syncing, close the vault everywhere and keep a copy of the previous plugin. Replace only `main.js`, `manifest.json` and `styles.css` in the plugin folder. Keep `data.json`, recovery files and the rest of the folder.
2. Open the vault on one Mac. **Later** leaves the plugin inactive. Run **Set up research library** to return. Choose **Back up and upgrade** to verify a one-time ZIP before recording the version. Allow space for a temporary copy and an archive. Daily backups keep their previous setting.
3. The plugin recognizes public setup format 1, including 0.1.1 and 0.2.0. Those releases did not record their exact version. Unknown formats, mismatched Home and settings, and newer recorded versions pause startup. If interrupted, reopen setup and let it check the saved state. Keep all devices on the same release before resuming sync.

The upgrade ZIP contains private vault data and settings. Keep it local. To **roll back**, see [backup and recovery steps](docs/Backups%20and%20synchronization.md#roll-back-a-plugin-update). Restoring into a separate folder preserves edits in the working vault.

## First reading session

1. On Home, choose **Add paper**, select a PDF, choose **Reading source** for public material or **My own draft** for private writing, and confirm the metadata before saving.
2. Read the PDF, select a passage and choose **Add comment** (or Cmd–Shift–M).
3. Write your thoughts and questions in the linked Markdown note. **Open original passage** returns to the source. Standard PDF annotation writes depend on PDF++'s native editing support/settings; Research Library enables deletion confirmations when the integration starts.
4. Save a useful definition or theorem as a result. Choose a direct use or an adaptation; keep your proposed changes and proof work separate from the source statement.
5. Resolve or reopen questions, connect related work, and select key items for a project's review sheet.
6. Export citations for a chosen subset of public sources. Home → Help explains these workflows and deletion/Undo.

## Advanced workflows

- **Home** has five sections for papers, comments, results, notebooks and review. Search by title, author, words or mathematical notation.
- **Results** compares the original statement and your adaptation. Use **Proof dependencies** for assumptions and **Proof map** for forward and reverse links.
- **Notebook** creates a Markdown research note. Right-click in the editor to insert a research link. **Related research** ranks local matches, with a separate opt-in filter for private material.
- **Review** brings together pinned work, open questions and suggestions. **Library Health** checks missing files, duplicate entries and recoverable annotations.
- **Reading progress** remembers a position on this Mac. The bookmark-plus button saves a position to the paper note for a separately synced vault.

## Optional PDF compilation

**Home → More → Export LaTeX** works without installing a compiler. Save the source, selected BibTeX entries and images together. Open **Edit LaTeX** on a saved export to revise or recompile it.

1. Open **Home → More → PDF setup** on each Mac.
2. If needed, install [Tectonic](https://formulae.brew.sh/formula/tectonic) with `brew install tectonic` in Terminal. The plugin checks the usual Homebrew locations, `~/.local/bin` and `~/.cargo/bin`. It never installs executables.
3. Choose **Check again**. If requested, choose **Prepare packages** with internet access. This runs Tectonic on a built-in example in a temporary folder to download dependencies. No paper, vault data or user-authored LaTeX is used for setup.
4. Once the offline test passes, use **Preview PDF** or **Compile PDF**. Real exports use a temporary directory, macOS sandboxing and Tectonic’s untrusted and cached-only options. Additional packages in a hand-edited preamble may require a separate installation.

Edit **Help → Math commands** for export definitions. Obsidian renders standard LaTeX directly. A separate preamble extension such as Extended MathJax is optional for custom commands in the editor.

## Optional transcription

Manual transcription works offline. The plugin does not access ChatGPT accounts or paid APIs. For local AI, use a trusted [Ollama installation with cloud disabled](https://docs.ollama.com/faq) and a local vision model. Choose **Home → More → AI transcription settings → Find local models**. Model discovery and verification contact `127.0.0.1:11434`. **Generate locally** sends the selected image and extracted text to that service for public reading sources only. The plugin does not download models. Check generated drafts against the source.

## Privacy, files and network access

- Core notes, PDF annotations, search, results and review are local to the vault. There is no analytics or telemetry in this plugin.
- Explicit paper lookup/download can contact arXiv, Crossref, DOI resolvers and publisher/source URLs through the import/metadata functions. Review metadata before saving. Identifier lookup sends an identifier. **Find missing details** may send the title and authors. Online actions require **Reading source**. Draft import stays local. A separate vault sync service can still copy your files.
- PDF annotations modify the PDF. Keep backups and use deletion confirmation/Undo. Managed state is stored in this plugin's `data.json`; it is user data, never a release asset.
- Optional macOS backups write full-vault ZIPs and hash manifests outside the vault in `~/Documents/Research Library Backups`. They can run daily while opted in. These archives may contain private research and settings; keep them private.
- The plugin does not provide synchronization or web hosting. Use your chosen sync service separately and finish syncing before switching devices. Simultaneous edits to shared PDFs are not supported.
- Disabling or uninstalling the plugin keeps your papers and Markdown notes. Dynamic dashboards and plugin-specific controls require the plugin. No uninstall routine deletes research, backup archives or other plugins.

## Credits and related work

Research Library integrates [PDF++ by Ryota Ushio](https://github.com/RyotaUshio/obsidian-pdf-plus), distributed separately under MIT. It uses PDF++'s annotation I/O interface and Obsidian's PDF viewer/editor; it does not claim to implement those engines. Upstream interface changes may require compatibility updates. Imported records export citations directly without BibLib. Dependency provenance and credits are maintained in THIRD_PARTY_NOTICES.md.

Related projects include [PaperFlow](https://github.com/quan-meng/paperflow), [Paper Manager](https://github.com/yuhang-dong/obsidian-paper-manager) and [LaTeX-like Theorem & Equation Referencer](https://github.com/RyotaUshio/obsidian-latex-theorem-equation-referencer). Our focus is a source-version-aware mathematical result, question and project-review workflow. Individual import/annotation features are established ideas; no exclusive novelty is claimed. No source from these related projects is included merely by listing them.

## Build and test

From the extracted source folder, use Node.js 20 or newer. Run `npm test` and `npm run build`. The installable files appear in `dist/`. With Python 3.9 or newer, run `python3 scripts/package.py` to create separate installation and source archives under `packages/`. The packager uses an explicit file list and rebuilds the plugin from that source snapshot.

## Support

This is a macOS alpha. Report the Obsidian and PDF++ versions and steps to reproduce a problem with a fictional example. Keep vaults, PDFs, screenshots of private notes, account details, plugin settings and backups out of public issues.
