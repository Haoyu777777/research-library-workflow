# Research Library Workflow

Read papers in Obsidian, save a question beside the passage that prompted it, and follow a claim in your notes back to the original PDF. The plugin connects PDF++ annotations, Markdown notes and LaTeX citations in one research library.

**[Download 0.6.1 for macOS](https://github.com/Haoyu777777/research-library-workflow/releases/download/0.6.1/research-library-workflow-0.6.1-macos-beta.zip)** · [Install](#install) · [Upgrade](#upgrade) · [Backup options](#local-backups) · [15-second demo](https://raw.githubusercontent.com/Haoyu777777/research-library-workflow/main/media/walkthrough.gif)

**macOS beta** · Obsidian Desktop 1.12.7 or later · [PDF++](https://github.com/RyotaUshio/obsidian-pdf-plus) required · Manual installation

![A highlighted lemma about tree distances beside a linked Markdown note, a rendered formula and an open question](https://raw.githubusercontent.com/Haoyu777777/research-library-workflow/main/media/reading.png)

*The screenshots and demo follow a fictional paper about coloring trees. Choose **Explore example** during setup to try the example without adding files to your vault.*

## What changed in 0.6.1

Leave Obsidian open with an unchanged library and the plugin will skip the next automatic ZIP if the last backup still verifies. You can also [keep recent ZIPs and recover older versions from compact local history](#local-backups). Existing backups stay in place.

## Install

Start in a new vault or a backed-up copy. Highlights and comments can change the PDF itself. Keep independent copies of important papers and drafts.

1. In Obsidian, open **Settings → Community plugins**. Install and enable **PDF++**. We tested version 0.40.31. Enable native PDF editing in PDF++ to write highlights and comments.
2. Close Obsidian. Extract the [macOS beta ZIP](https://github.com/Haoyu777777/research-library-workflow/releases/download/0.6.1/research-library-workflow-0.6.1-macos-beta.zip) and copy the included `research-library-workflow` folder into your vault’s `.obsidian/plugins/` folder. In Finder, press **⌘⇧.** to show hidden folders.
3. Reopen Obsidian and enable **Research Library Workflow** under **Community plugins**. To reopen setup later, press **⌘P** and run **Set up research library**.
4. Choose a layout. You can have one research library per vault.

| Your vault | Setup steps |
| --- | --- |
| Already contains notes | Choose **Preview folder**, enter a new path such as `Work/Research Library` under an existing parent, then **Check folder → Create library**. Your other notes stay in place. |
| Empty and dedicated to research | Move any default `Welcome.md` outside the vault. Turn on **Set up this empty vault**, then choose **Create my research library**. |

## Upgrade

Coming from 0.6.0 or another public release? Finish syncing and close the vault on every device. Back up the vault and save the previous plugin files.

1. Extract the new installer. Inside `.obsidian/plugins/research-library-workflow/`, replace **only** `main.js`, `manifest.json` and `styles.css`. Keep `data.json` and all recovery files.
2. Open the vault on one Mac and choose **Back up and upgrade**. A verified upgrade backup is required even when regular backups are off.
3. Check a paper, a highlight and its linked note. Use the same plugin version on each device. See the [upgrade and rollback guide](GUIDE.md#upgrading-a-public-installation).

## Try a paper in five minutes

### 1. Ask a question while reading

Drop a PDF on **Home** or choose **Papers → Add paper**. For private writing, select **My own draft** before importing. Check the details and choose **Save and read**.

Select a sentence, right-click **Quick note** and choose **Open question**. Try “Where does this proof use the fact that a tree has no cycles?” Press **⌘ Enter** to save. Find it again under **Home → Review → Open questions** and follow the source link.

### 2. Compare a result with your own version

A tree admits a two-coloring. So does a square, but a triangle does not. Can the argument extend to graphs without odd cycles?

From a comment on the result, choose **More → Save result… → Write statement**. Choose **Adapt it**, then **Save and write**. Record the original statement and which assumptions you would change. Under **Home → Results → Results library**, expand the result and choose **Compare → Compare with my adaptation**.

![A tree theorem and an adaptation for graphs without odd cycles, compared by statement, assumptions and proof](https://raw.githubusercontent.com/Haoyu777777/research-library-workflow/main/media/compare.png)

<details>
<summary>Watch the 15-second walkthrough from Home to Compare</summary>

![Opening the results library, expanding a corollary and comparing it with an adaptation](https://raw.githubusercontent.com/Haoyu777777/research-library-workflow/main/media/walkthrough.gif)

</details>

### 3. Write a proof and check its sources

Choose **Linked note** on a saved result to write with the statement in view. Use **Dependencies** to record the steps you rely on. Open **Proof map** to see where an assumption still needs checking. You assign these labels. The plugin does not verify proofs.

![A proof map links a question about cycles to a corollary, a supporting lemma and an assumption to check](https://raw.githubusercontent.com/Haoyu777777/research-library-workflow/main/media/proof-map.png)

After checking the wording against the paper, choose **More → Cite → Copy statement with citation…**. Add a page or theorem number and copy the matching BibTeX entry. For a manuscript, use **Home → More → Export LaTeX**.

## Local backups

Choose **Settings → Research Library Workflow → Open setup → Local backups**.

| Choice | What happens |
| --- | --- |
| **Off** | New libraries start here. Regular automatic and manual backups are disabled. Existing backups stay in place. |
| **Keep all backups** | Every new backup stays available as a ZIP with its verification manifest. This is the default if you already had backups enabled. |
| **Automatic retention** | Keep 7 daily, 4 additional weekly and 3 additional monthly snapshots as ZIPs when available. Older automatic copies move into compact local history after verification. Manual backups and ZIPs made before opting in stay separate. |

**When does it run?** While the library is open, the plugin checks at startup and hourly. After at least 24 hours since a successful regular backup, it compares saved content with the previous copy. A change to an included file, a deletion or a missing or damaged backup can trigger a new ZIP. With backups enabled, use **Home → More → Back up library** at any time.

**Where are my copies?** On macOS, look in `~/Documents/Research Library Backups`. Keep each ZIP with its `.zip.manifest.json` file. To recover an older automatic copy, open **Settings → Research Library Workflow → Backup history → Browse history**, choose a date and select **Recover ZIP**. This creates a verified pair in a new folder without overwriting your vault.

Keep the entire `History` folder together. Older versions share identical data, so removing individual blocks can damage several backups. Unique changes still take space. A folder library backup covers supported research files and recovery history. Back up unrelated notes and unimported files separately. [Backup scope, sync and restore instructions](docs/Backups%20and%20synchronization.md#library-backups)

## Find your way around

| Task | Where to start |
| --- | --- |
| Find a paper, author, formula or note | **Home → Search**. Switch to **All projects** to broaden the search. |
| Resume reading or revisit a highlight | **Papers** for reading progress, **Comments** for highlights and linked notes |
| Connect an idea to its sources | **Notebook → New note**, then right-click **Insert research link** in the editor |
| Check missing files or recovery options | **Home → More → Library Health** |

See **Home → Help**, the [setup guide](GUIDE.md) or [troubleshooting](GUIDE.md#troubleshooting).

## Privacy

Reading, writing, search and review work offline. The plugin has no telemetry and requires no account. Choose **My own draft** before importing private material to disable this plugin’s online lookup and local AI generation for that source.

- **Citations and downloads.** For reading sources, an identifier lookup can contact arXiv or a DOI resolver. **Find missing details** can send the title and authors to Crossref and arXiv. Download requests contact the source host and may follow redirects.
- **Optional transcription.** **Generate locally** sends the selected image, extracted text and prompt to Ollama on `127.0.0.1:11434`. Install a local vision model and disable cloud features before using it. Manual transcription works without Ollama.
- **Files and recovery.** PDFs and Markdown stay in the vault. The plugin also reads PDFs you select for import. Before editing a PDF it creates a verified local recovery copy, even with regular backups off. After an interrupted save, run **Show PDF recovery copies**. Backups may include private drafts, notes and settings. Check whether another service syncs your Documents folder.

[File access, archive tools and backup locations](GUIDE.md#files-and-network-access) · [Windows recovery](docs/Backups%20and%20synchronization.md#if-windows-skips-a-filename)

## Roadmap

The [macOS beta](https://github.com/Haoyu777777/research-library-workflow/releases/tag/0.6.1) is available by manual installation. Windows remains a preview. Automated tests run on Windows, but hands-on Obsidian and PDF++ validation is pending. See the [Windows checklist](CONTRIBUTING.md#windows-smoke-test), [Community Plugins checklist](BETA_CHECKLIST.md) and [changelog](CHANGELOG.md).

## Feedback and contributions

[Report a problem](https://github.com/Haoyu777777/research-library-workflow/issues/new) with a fictional example, the steps you took and your software versions. Keep private papers, vaults, settings and recovery files out of public issues. See [Contributing](CONTRIBUTING.md) for local builds and tests.

Created by [Haoyu](https://github.com/Haoyu777777) · [MIT license](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md)

Research Library uses Obsidian’s PDF viewer and [PDF++ by Ryota Ushio](https://github.com/RyotaUshio/obsidian-pdf-plus) for annotation editing. PDF++ is installed separately. Related projects include [PaperFlow](https://github.com/quan-meng/paperflow), [Paper Manager](https://github.com/yuhang-dong/obsidian-paper-manager) and [LaTeX-like Theorem & Equation Referencer](https://github.com/RyotaUshio/obsidian-latex-theorem-equation-referencer).
