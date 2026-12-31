# Research Library Workflow

**An Obsidian plugin for reading papers, building a library of mathematical results and tracking the proofs that use them.**

Suppose you wrote “by Lemma 4” in a proof last month. Which paper was it in? Did the lemma assume the graph was finite? If you change that assumption, which arguments need another look?

Research Library Workflow links a highlighted PDF passage to an editable Markdown result. You can keep the published statement beside your own version, record why you use it and follow those links in either direction through a proof map.

**[Download 0.6.2 for macOS](https://github.com/Haoyu777777/research-library-workflow/releases/download/0.6.2/research-library-workflow-0.6.2-macos-beta.zip)** · [Install](#install) · [Upgrade](#upgrade) · [15-second demo](https://raw.githubusercontent.com/Haoyu777777/research-library-workflow/main/media/walkthrough.gif) · [Release notes](RELEASE_NOTES.md)

**macOS beta** · Obsidian Desktop 1.12.7 or later · [PDF++](https://github.com/RyotaUshio/obsidian-pdf-plus) required · Manual installation · Windows preview

![A highlighted lemma in a PDF beside its linked Markdown note, rendered formula and open question](https://raw.githubusercontent.com/Haoyu777777/research-library-workflow/main/media/reading.png)

*The screenshots use a fictional paper about coloring trees. Run **Explore example** from the command palette to try the workflow without adding files to your vault.*

## What you can do

| When you want to… | Start here |
| --- | --- |
| Collect and organize papers | **Papers** accepts a local PDF, arXiv identifier or DOI. Review metadata and filenames, organize by project and resume at your last reading position. |
| Remember why a passage matters | Use **Quick note** on a PDF selection. Keep a comment, an open question or a proof idea linked to its source. Return to the marked passage from your note. |
| Reuse a theorem or definition | Save a **Result** with its statement, assumptions and source. Compare it with another result or with an adaptation you are developing. |
| Trace an argument | In **Proof map**, follow **Uses** to prerequisites or **Used by** to claims that depend on a result. Record what still needs checking. |
| Find a formula or revisit an idea | Run **Mathematical search** for expressions such as `SL₂(ℤ)` or `SL_2(\ZZ)`. Search local notes and passages, or collect selected items on a project **Review sheet**. |
| Write and cite | Draft a **Linked note** beside a statement. Copy a checked statement with a citation, build a BibTeX list or preview selected results and notes as LaTeX. |

The plugin records the dependencies you choose. It cannot verify a proof or establish that two formulas are equivalent.

## Try a paper in five minutes

### 1. Capture a question at its source

Drop a PDF on **Home** or choose **Papers → Add paper**. Check the proposed details and choose **Save and read**. For private writing, select **My own draft** before importing.

Imagine the paper proves that every tree admits a two-coloring. Highlight the step that colors each vertex by the parity of its distance from a root. Right-click the selection, choose **Quick note → Open question**, and ask *Where does the proof use the absence of cycles?* Press **⌘ Enter** to save. In **Review**, reopen the question and follow the link back to the passage.

### 2. Keep the original and test a generalization

A square has a cycle and still admits a two-coloring. A triangle does not. Could the proof work for any graph with no **odd** cycle?

On the annotation, choose **More → Save result… → Write statement**. Select **Adapt it**, then **Save and write**. Keep the tree theorem under **Statement**. In **My work**, write the proposed claim and identify the step that needs a new argument. Expand the saved result in **Results library** and choose **Compare → Compare with my adaptation**.

![The original tree theorem and a proposed generalization compared by statement, assumptions and proof](https://raw.githubusercontent.com/Haoyu777777/research-library-workflow/main/media/compare.png)

<details>
<summary>Watch the 15-second walkthrough from Home to Compare</summary>

![Opening the results library, expanding a corollary and comparing it with an adaptation](https://raw.githubusercontent.com/Haoyu777777/research-library-workflow/main/media/walkthrough.gif)

</details>

### 3. Record what your proof needs

Open **Dependencies** on the claim and select the lemma it uses. Choose **Use directly**, **Check assumptions** or **Needs adaptation**. For this example, record *Two paths to the same vertex must have the same parity*. Choose **Save links**.

Open **Dependencies → Proof map → Needs review** to revisit unresolved steps. When a saved source changes, you can see which recorded uses need a fresh check.

![A proof map connects a question about cycles to a corollary, a supporting lemma and an assumption to check](https://raw.githubusercontent.com/Haoyu777777/research-library-workflow/main/media/proof-map.png)

### 4. Take the result into a manuscript

- **One statement.** Check its wording against the PDF, then choose **More → Cite → Copy statement with citation…**. Add a printed page or theorem number and copy the matching BibTeX entry.
- **A bibliography.** Run **Export citations** and select papers or saved results. Several results from one paper share a single source entry.
- **A LaTeX draft.** Run **Export LaTeX**, choose items and inspect the preview. Personal sections of saved results are excluded by default. Opt in to include them as labeled drafts. **Selected notebook entries include their text**, so check the selection before sharing.

The export saves `main.tex` and, when there are citations, `references.bib`. Review the source and compile with your own TeX installation. The plugin does not run a compiler.

## What changed in 0.6.2

- **LaTeX.** Exports preserve notation such as `SL₂(𝔽ₚ)`, standalone `align`, `equation`, `gather` and `multline` blocks and their starred forms. Prose after the closing command is escaped. A heading such as **Proof** inside **My work** stays private by default.
- **BibTeX.** Mathematical titles keep their capitalization and subscripts. Ambiguous author names stay intact for review. Conflicting arXiv categories prompt you to check the record.
- **Review and sync.** Search and proof review now include assumptions saved under **Source**. A PDF comment update stays pending if its note is temporarily missing and can retry when the note returns.

[Full changelog](CHANGELOG.md) · [Citation guide](docs/Citations.md) · [Search and proof review](docs/Search%20and%20review.md)

## Install

Start in a new vault or a backed-up copy. Highlights and comments can change the PDF itself. Keep independent copies of important papers and drafts.

1. In Obsidian, open **Settings → Community plugins**. Install and enable **PDF++**. We tested version 0.40.31. Enable native PDF editing in PDF++ to write highlights and comments.
2. Close Obsidian. Extract the [macOS beta ZIP](https://github.com/Haoyu777777/research-library-workflow/releases/download/0.6.2/research-library-workflow-0.6.2-macos-beta.zip) and copy the included `research-library-workflow` folder into your vault’s `.obsidian/plugins/` folder. In Finder, press **⌘⇧.** to show hidden folders.
3. Reopen Obsidian and enable **Research Library Workflow** under **Community plugins**. To reopen setup later, press **⌘P** and run **Set up research library**.
4. Choose a layout. You can have one research library per vault.

| Your vault | Setup steps |
| --- | --- |
| Already contains notes | Choose **Preview folder**, enter a new path such as `Work/Research Library` under an existing parent, then **Check folder → Create library**. Your other notes stay in place. |
| Empty and dedicated to research | Move any default `Welcome.md` outside the vault. Turn on **Set up this empty vault**, then choose **Create my research library**. |

## Upgrade

Coming from 0.6.1 or another public release? Finish syncing and close the vault on every device. Back up the vault and save the previous plugin files.

1. Extract the new installer. Inside `.obsidian/plugins/research-library-workflow/`, replace **only** `main.js`, `manifest.json` and `styles.css`. Keep `data.json` and all recovery files.
2. Open the vault on one Mac and choose **Back up and upgrade**. A verified upgrade backup is required even when regular backups are off.
3. Check a paper, a highlight and its linked note. Use the same plugin version on each device. See the [upgrade and rollback guide](GUIDE.md#upgrading-a-public-installation).

## Local backups

New libraries start with regular backups **off**. Open **Settings → Research Library Workflow → Open setup → Local backups** to choose **Keep all backups** or **Automatic retention**.

With backups enabled, the plugin checks for changes while the library is open. Once a day has passed, it can skip a new ZIP when the previous copy still verifies and matches your saved files. For an immediate backup, choose **Home → More → Back up library**.

Automatic retention keeps up to 7 daily, 4 additional weekly and 3 additional monthly snapshots as ZIPs. Older managed copies move into verified local history. Keep the entire `History` folder together. Manual backups and earlier ZIPs stay separate.

On macOS, look in `~/Documents/Research Library Backups`. Keep each ZIP with its verification manifest. Use **Backup history → Browse history → Recover ZIP** to recover an older snapshot into a new folder. See the [backup and recovery guide](docs/Backups%20and%20synchronization.md#library-backups).

## Privacy

Reading, writing, search and review work offline. The plugin has no telemetry and requires no account. Choose **My own draft** before importing private material to disable this plugin’s online lookup and local AI generation for that source.

- **Citations and downloads.** For reading sources, an identifier lookup can contact arXiv or a DOI resolver. **Find missing details** can send the title and authors to Crossref and arXiv. Download requests contact the source host and may follow redirects.
- **Optional transcription.** **Generate locally** sends the selected image, extracted text and prompt to Ollama on `127.0.0.1:11434`. Install a local vision model and disable cloud features before using it. Manual transcription works without Ollama.
- **Files and recovery.** PDFs and Markdown stay in the vault. The plugin also reads PDFs you select for import. Before editing a PDF it creates a verified local recovery copy, even with regular backups off. After an interrupted save, run **Show PDF recovery copies**. Backups may include private drafts, notes and settings. Check whether another service syncs your Documents folder.

[File access, archive tools and backup locations](GUIDE.md#files-and-network-access) · [Windows recovery](docs/Backups%20and%20synchronization.md#if-windows-skips-a-filename)

## Roadmap

The [macOS beta](https://github.com/Haoyu777777/research-library-workflow/releases/tag/0.6.2) is available by manual installation. Windows remains a preview. Automated tests run on Windows, but hands-on Obsidian and PDF++ validation is pending. See the [Windows checklist](CONTRIBUTING.md#windows-smoke-test), [Community Plugins checklist](BETA_CHECKLIST.md) and [changelog](CHANGELOG.md).

## Feedback and contributions

[Report a problem](https://github.com/Haoyu777777/research-library-workflow/issues/new) with a fictional example, the steps you took and your software versions. Keep private papers, vaults, settings and recovery files out of public issues. See [Contributing](CONTRIBUTING.md) for local builds and tests.

Created by [Haoyu](https://github.com/Haoyu777777) · [MIT license](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md)

Research Library uses Obsidian’s PDF viewer and [PDF++ by Ryota Ushio](https://github.com/RyotaUshio/obsidian-pdf-plus) for annotation editing. PDF++ is installed separately. Related projects include [PaperFlow](https://github.com/quan-meng/paperflow), [Paper Manager](https://github.com/yuhang-dong/obsidian-paper-manager) and [LaTeX-like Theorem & Equation Referencer](https://github.com/RyotaUshio/obsidian-latex-theorem-equation-referencer).
