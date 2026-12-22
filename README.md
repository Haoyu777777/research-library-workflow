# Research Library Workflow

Read a PDF in Obsidian, write mathematics beside a highlight, and trace a proof back to the exact passage you used.

**[Download the macOS alpha](https://github.com/Haoyu777777/research-library-workflow/releases/download/0.2.0/research-library-workflow-0.2.0-macos-alpha.zip)** · [Install](#install) · [15-second demo](https://raw.githubusercontent.com/Haoyu777777/research-library-workflow/main/media/walkthrough.gif) · [Troubleshooting](GUIDE.md#troubleshooting) · [Roadmap](#roadmap)

![A highlighted lemma about tree distances beside its linked Markdown note, a rendered parity formula and an open question](https://raw.githubusercontent.com/Haoyu777777/research-library-workflow/main/media/reading.png)

*Can a tree-coloring argument survive the addition of cycles? The screenshots and demo use a fictional paper, author and research notes in an isolated Obsidian vault.*

## Install

The published **0.2.0 alpha** requires macOS, Obsidian 1.12.7 or later, [PDF++](https://github.com/RyotaUshio/obsidian-pdf-plus) and a **new, empty vault**. Use copies of your papers while testing. Highlights and comments can change the PDF itself.

1. Create a vault and move any default Welcome note outside it. In **Settings → Community plugins**, install and enable **PDF++**. The tested version is 0.40.31.
2. Extract the [macOS plugin ZIP](https://github.com/Haoyu777777/research-library-workflow/releases/download/0.2.0/research-library-workflow-0.2.0-macos-alpha.zip). Copy the entire `research-library-workflow` folder into the vault’s `.obsidian/plugins/` folder. In Finder, press **⌘⇧.** to show hidden folders.
3. Restart Obsidian and enable **Research Library Workflow** under Community plugins. If the welcome screen stays closed, press **⌘P** and run **Set up research library**.
4. Check **Set up this empty vault** and choose **Create my research library**. Start on **Home → Papers**.

### Windows preview from source

The **0.3.0 development build** adds Windows desktop support and [upgrade protection](GUIDE.md#upgrading-a-public-installation). The 0.2.0 download above is macOS only. Linux and mobile remain unsupported.

1. [Build from source](CONTRIBUTING.md#build-from-source) or use the installer ZIP from a trusted local build. Create an empty test vault with a short path such as `C:\ResearchTest`. Install and enable PDF++ in Obsidian 1.12.7 or later.
2. Copy the three files in `dist` into `.obsidian\plugins\research-library-workflow` inside the vault. If using the desktop ZIP, extract the included folder into `.obsidian\plugins` instead.
3. Restart Obsidian, enable the plugin and use **Ctrl+P → Set up research library**. Move any default Welcome note outside the test vault first.

Use **Ctrl+Shift+M** to comment on selected PDF text. **Save export** and **Edit LaTeX** work on Windows. For PDF output, use **Show in File Explorer** and compile in your own editor. See the [Windows smoke test](CONTRIBUTING.md#windows-smoke-test) before using real papers.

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

**Home → Help** has the full in-vault guide. The [setup and privacy guide](GUIDE.md) covers backups, sync, optional local transcription and PDF compilation.

## Privacy

Reading, writing, search and review work offline. No account or AI service is required. Online citation lookup and downloads are explicit actions for reading sources. **My own draft** keeps those actions off. A sync service you configure separately can still copy the vault. [See what stays local and what can leave your computer](GUIDE.md#files-and-network-access).

## Roadmap

| Stage | Focus |
| --- | --- |
| [Available in 0.2.0](https://github.com/Haoyu777777/research-library-workflow/releases/tag/0.2.0) | macOS alpha for new vaults, including results, notebooks, proof maps and LaTeX export |
| [On main](CHANGELOG.md) | Windows desktop preview, verified backups before upgrades, version checks and safer PDF writes |
| Next validation | Hands-on testing in Windows Obsidian and on a second Mac, upgrade and rollback checks, local model testing |
| Planned | Preparation for Obsidian Community Plugins review |

## Feedback and contributions

[Report a problem](https://github.com/Haoyu777777/research-library-workflow/issues/new) with a fictional example, the steps you took and your software versions. Keep private papers, vaults, settings and recovery files out of public issues. See [Contributing](CONTRIBUTING.md) for local builds and tests.

Created by [Haoyu](https://github.com/Haoyu777777) · [MIT license](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md)

Research Library uses Obsidian’s PDF viewer and [PDF++ by Ryota Ushio](https://github.com/RyotaUshio/obsidian-pdf-plus) for annotation editing. PDF++ is installed separately. Related projects include [PaperFlow](https://github.com/quan-meng/paperflow), [Paper Manager](https://github.com/yuhang-dong/obsidian-paper-manager) and [LaTeX-like Theorem & Equation Referencer](https://github.com/RyotaUshio/obsidian-latex-theorem-equation-referencer).
