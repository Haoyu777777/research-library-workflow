# Research Library Workflow

Read a PDF in Obsidian, write mathematics beside a highlight, and trace a proof back to the exact passage you used.

**[Download 0.6.0 for macOS (beta)](https://github.com/Haoyu777777/research-library-workflow/releases/download/0.6.0/research-library-workflow-0.6.0-macos-beta.zip)** · [Install](#install) · [15-second demo](https://raw.githubusercontent.com/Haoyu777777/research-library-workflow/main/media/walkthrough.gif) · [Troubleshooting](GUIDE.md#troubleshooting) · [Roadmap](#roadmap)

![A highlighted lemma about tree distances beside its linked Markdown note, a rendered parity formula and an open question](https://raw.githubusercontent.com/Haoyu777777/research-library-workflow/main/media/reading.png)

*Can a tree-coloring argument survive the addition of cycles? The screenshots and demo use a fictional paper, author and research notes in an isolated Obsidian vault.*

## Install

Use **Obsidian Desktop 1.12.7 or later** on macOS. Hands-on Windows validation is pending. Choose a new vault or a test copy of an existing vault. Work with copies while testing. Highlights and comments can modify the PDF. Already using a public version? Follow the [upgrade guide](GUIDE.md#upgrading-a-public-installation) instead.

1. Open your test vault. In **Settings → Community plugins**, install and enable [PDF++](https://github.com/RyotaUshio/obsidian-pdf-plus). We tested version 0.40.31. For highlights and comments, enable native PDF editing in PDF++ and open an editable local copy.
2. Extract the [macOS beta ZIP](https://github.com/Haoyu777777/research-library-workflow/releases/download/0.6.0/research-library-workflow-0.6.0-macos-beta.zip). Copy the included `research-library-workflow` folder into `.obsidian/plugins/` inside the vault. In Finder, press **⌘⇧.** to see hidden folders.
3. Restart Obsidian. Enable **Research Library Workflow** under Community plugins. To reopen setup, press **Ctrl+P** or **⌘P** and run **Set up research library**.
4. Choose how to organize your library.
   - **Existing vault** — Choose [Preview folder](GUIDE.md#create-a-folder-in-an-existing-vault), check a new folder path and select **Create library**. Keep your existing notes, including `Welcome.md`.
   - **Dedicated vault** — Move any default `Welcome.md` outside the empty vault, select **Set up this empty vault**, then **Create my research library**.
5. Drop a PDF on **Home** or choose **Papers → Add paper**. Check the details and choose **Save and read**. Select a passage and right-click **Quick note** to record an idea or question. [Follow the workflow](GUIDE.md#from-reading-to-writing).

**Windows preview.** Automated Windows tests passed. Hands-on Obsidian testing is pending. After **Save export**, right-click the saved folder under **Exports** and choose **Edit LaTeX → Show in File Explorer**. Compile the source in your own TeX editor. See the [Windows checklist](CONTRIBUTING.md#windows-smoke-test).

### Try the example without adding files

Choose **Explore example** during setup or from the command palette. Follow a fictional paper from a highlighted lemma to a proof and an open question. Close the example to discard it.

## Try a paper in five minutes

### 1. Keep a question beside its source

Choose **Add paper → Local PDF** and select a copy of a paper. Use **Reading source** for public material or **My own draft** for private writing. Check the title, authors and version, then save.

Choose **Read PDF**. Select a sentence, right-click and choose **Add comment**. Write under **My thoughts**. Try typing `$c(v) = d(r,v) \bmod 2$` and switch to Reading view. **Open original passage** takes you back to the highlighted sentence.

Just marking a passage? Choose **Highlight**. Later, open **Comments**, select the paper and choose **Add comment** beside the mark.

### 2. Compare the original with your adaptation

The paper proves that every tree admits a two-coloring. A square also admits one, but a triangle does not. What happens if we allow cycles of even length?

From a comment on the result, choose **More → Save result… → Write statement**. Choose **Adapt it**, then **Save and write**. Record the original statement and describe the assumptions and proof steps you would change.

Open **Home → Results → Results library**, expand the result and choose **Compare → Compare with my adaptation**.

![The original tree theorem and a draft for graphs without odd cycles, compared by statement, assumptions and proof](https://raw.githubusercontent.com/Haoyu777777/research-library-workflow/main/media/compare.png)

<details>
<summary>Watch the 15-second walkthrough from Home to Compare</summary>

![Six steps showing Results, the results library, the expanded corollary, Compare and the side-by-side adaptation](https://raw.githubusercontent.com/Haoyu777777/research-library-workflow/main/media/walkthrough.gif)

</details>

### 3. Find the step that needs a new argument

A tree has a unique path between two vertices. Adding a cycle breaks that assumption. In **Home → Notebook → New note**, start a proof attempt. Choose **Dependencies**, select a saved result, record why it applies and choose **Save links**.

Open **Dependencies → Proof map**. The map below shows the lemma used directly in the tree proof, the corollary that needs adaptation and the question still to check. You assign these labels. The plugin does not verify proofs.

![A proof map connects the cycle question to a corollary, its supporting lemma and an annotation needing an assumption check](https://raw.githubusercontent.com/Haoyu777777/research-library-workflow/main/media/proof-map.png)

## Find your way around

| When you want to… | Start here |
| --- | --- |
| Find a paper, author, formula or note | Search on **Home**. Use **Filters** to narrow the results. |
| Return to a passage or resume reading | **Papers** for reading progress or **Comments** for a paper’s highlights and notes |
| Keep a theorem or definition for later | **Results** for statements, topics, comparisons and proof links |
| Connect an idea to its sources | **Notebook** and right-click **Insert research link** in the editor |
| Revisit unfinished work | **Review** for pins, questions and suggestions |
| Prepare a manuscript | **Home → More → Export LaTeX** or export a selected set of citations |
| Check missing files and recovery options | **Home → More → Library Health** |

**Home → Help** has the full in-vault guide. The [setup and privacy guide](GUIDE.md) covers backups, sync, optional local transcription and LaTeX export.

## Privacy

Reading, writing, search and review work offline. The plugin has no telemetry and requires no account. Install PDF++ separately. Choose **My own draft** before importing private writing to disable this plugin’s online lookup and local AI generation for that source.

- **Citation lookup and downloads** run on request for reading sources. A lookup sends an identifier to arXiv or a DOI resolver. **Find missing details** can send the title and authors to Crossref and arXiv. A source page or PDF request contacts its host and may follow redirects to a publisher.
- **Local transcription** is optional. Install Ollama and a vision model yourself and disable cloud features. Discovery and verification contact `127.0.0.1:11434`. **Generate locally** sends the selected image and extracted text with a transcription prompt. Manual transcription needs no service.
- **Files outside the vault** include local PDFs you select for import and a verified pre-edit copy of each library PDF that the plugin changes. PDF++ editing can change the vault copy. Recovery copies use `Research Library Workflow/PDF recovery` under macOS Application Support or Windows `%LOCALAPPDATA%`, even with backups off. After an interrupted save, run **Show PDF recovery copies**.
- **Backups** can contain drafts, notes and configuration. Regular backups start off. When enabled, automatic backups skip unchanged content. Keep all ZIPs or choose [automatic retention](docs/Backups%20and%20synchronization.md#library-backups) with local recovery of older copies. Upgrades create a separate backup. On macOS, `tar` creates the ZIP and `ditto` extracts a temporary copy for verification. The Windows preview uses `tar.exe` for ASCII paths. Paths with non-ASCII characters use Windows PowerShell and the built-in .NET ZIP library for both steps. See [Windows recovery](docs/Backups%20and%20synchronization.md#if-windows-skips-a-filename). You can reveal files in Finder or File Explorer. A separately configured sync service can copy vault or backup folders.

See [file access and backup locations](GUIDE.md#files-and-network-access) and [how to restore a copy](GUIDE.md#upgrading-a-public-installation).

## Roadmap

| Stage | Focus |
| --- | --- |
| [0.6.0 macOS beta](https://github.com/Haoyu777777/research-library-workflow/releases/tag/0.6.0) | Quick notes linked to passages, open questions, checked citations and guided folder recovery. |
| [0.5.1 macOS alpha](https://github.com/Haoyu777777/research-library-workflow/releases/tag/0.5.1) | Standalone highlight Undo, PDF recovery, import fixes and search improvements. |
| [0.5.0 desktop alpha](https://github.com/Haoyu777777/research-library-workflow/releases/tag/0.5.0) | Shared vaults, folder organization, verified upgrades and isolated recovery. [See changes](CHANGELOG.md) |
| Next validation | Automated upgrade and rollback checks passed. Test the candidate in Windows Obsidian and on a second Mac, including recovery, a local vision model and first use. |
| Next steps | [Public beta and Community Plugins checklist](BETA_CHECKLIST.md) |

## Feedback and contributions

[Report a problem](https://github.com/Haoyu777777/research-library-workflow/issues/new) with a fictional example, the steps you took and your software versions. Keep private papers, vaults, settings and recovery files out of public issues. See [Contributing](CONTRIBUTING.md) for local builds and tests.

Created by [Haoyu](https://github.com/Haoyu777777) · [MIT license](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md)

Research Library uses Obsidian’s PDF viewer and [PDF++ by Ryota Ushio](https://github.com/RyotaUshio/obsidian-pdf-plus) for annotation editing. PDF++ is installed separately. Related projects include [PaperFlow](https://github.com/quan-meng/paperflow), [Paper Manager](https://github.com/yuhang-dong/obsidian-paper-manager) and [LaTeX-like Theorem & Equation Referencer](https://github.com/RyotaUshio/obsidian-latex-theorem-equation-referencer).
