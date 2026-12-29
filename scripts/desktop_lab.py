"""Prepare two isolated desktop fixtures. Verification uses only the standard library."""
import argparse
import hashlib
import io
import json
import os
from pathlib import Path
import stat
import subprocess

ROOT = Path(__file__).resolve().parents[1]
LAB = ROOT / "desktop-lab"
PLUGIN = ".obsidian/plugins/research-library-workflow/"
RUNTIME = ("main.js", "manifest.json", "styles.css")
VAULTS = ("Dedicated", "Shared")
CONTROLS = ("Inputs/Orbit.PDF", "Inputs/Draft.pdf", "Shared/Home.md",
            "Shared/Work/Keep.md", "Shared/Outside/Orbit.PDF")
MARKER = "fictional-orbit-lab-v1"
RECEIPT = "baseline.json"


def paper():
    """Small PDF with named and unnamed marks, an indirect author and a rotated crop."""
    from reportlab.pdfgen.canvas import Canvas
    from reportlab.lib.colors import HexColor
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.cidfonts import UnicodeCIDFont
    from pypdf import PdfReader, PdfWriter
    from pypdf.generic import (ArrayObject, DictionaryObject, FloatObject, NameObject,
                               NumberObject, RectangleObject, TextStringObject)

    pdf = io.BytesIO()
    c = Canvas(pdf, pagesize=(612, 792), invariant=1)
    c.setTitle("Parity on Blue Orbits")
    c.setAuthor("Aster Vale and Nori Elm")
    navy, teal, muted, blue = "#112D45", "#027266", "#425D6C", "#3569B0"
    marks = []

    def text(x, y, label, size=12, font="Helvetica", color=navy):
        c.setFillColor(HexColor(color))
        c.setFont(font, size)
        c.drawString(x, y, label)

    def rule(x, y, end):
        c.setStrokeColor(HexColor("#C5D3DC"))
        c.setLineWidth(0.8)
        c.line(x, y, end, y)

    def frame(page, width=612, height=792):
        text(54, height-54, "ORBIT   /   FICTIONAL RESEARCH", 10, "Helvetica-Bold", teal)
        text(width-109, height-54, f"0{page}   /   03", 10, "Helvetica-Bold", muted)
        rule(54, height-68, width-54)
        rule(54, 62, width-54)
        text(54, 41, "Synthetic example for testing PDF annotations", 10, color=muted)
        text(width-150, 41, "Orbit Lab   /   2025", 10, color=muted)

    def diagram(x, y, radius):
        from math import cos, sin, pi
        c.setStrokeColor(HexColor("#A4B6C6"))
        c.setLineWidth(1.6)
        c.circle(x, y, radius)
        for i in range(6):
            u, v = x+radius*cos(i*pi/3), y+radius*sin(i*pi/3)
            c.setFillColor(HexColor(blue if i % 2 == 0 else "#C77B2C"))
            c.circle(u, v, 7, stroke=0, fill=1)

    def passage(page, y, label, author, key, comment):
        text(54, y, label, 13, "Times-Roman")
        end = 54+pdfmetrics.stringWidth(label, "Times-Roman", 13)
        marks.append((page, [53, y-3, end+1, y+11], author, key, comment))

    frame(1)
    text(54, 649, "Parity on Blue Orbits", 33, "Times-Bold")
    text(55, 613, "Aster Vale and Nori Elm", 15, "Times-Roman")
    text(55, 588, "2025", 12, color=muted)
    diagram(485, 635, 47)
    rule(54, 550, 558)
    text(54, 510, "1    The alternating cycle", 18, "Times-Bold")
    text(54, 478, "Consider six points on a circle. Paint successive points blue and amber.", 13, "Times-Roman")
    text(54, 457, "A turn moves a token to the next point. An orbit ends on its starting point.", 13, "Times-Roman")
    text(54, 391, "Lemma 1", 14, "Helvetica-Bold", teal)
    passage(0, 362, "Every blue orbit returns after an even number of turns.",
            "Aster Vale", "blue-orbit", "Check the parity argument.")
    text(54, 298, "An exception", 14, "Helvetica-Bold", teal)
    passage(0, 269, "A silver edge may connect two vertices of the same color.",
            "Nori Elm", "silver-edge", "Keep the silver edge separate.")
    text(54, 234, "If a turn can follow a silver edge, the conclusion needs another hypothesis.", 13, "Times-Roman")
    text(54, 139, "Question", 12, "Helvetica-Bold", muted)
    text(54, 116, "Which line of the proof fails when a silver edge is allowed?", 13, "Times-Italic")
    c.showPage()

    frame(2)
    text(54, 661, "Proof of Lemma 1", 29, "Times-Bold")
    text(54, 620, "Place the token on a blue vertex. One turn sends it to an amber vertex.", 13, "Times-Roman")
    passage(1, 586, "After two turns, the blue vertex has its original color.",
            "Leif Fern", None, "")
    text(54, 552, "Induction gives blue after every even turn and amber after every odd turn.", 13, "Times-Roman")
    text(54, 531, "Returning to the starting point therefore requires an even number of turns.", 13, "Times-Roman")
    rule(54, 482, 558)
    diagram(168, 354, 77)
    text(302, 404, "The six-turn case", 14, "Helvetica-Bold", teal)
    text(302, 373, "The six points alternate in color.", 13, "Times-Roman")
    text(302, 350, "The third step is amber.", 13, "Times-Roman")
    text(302, 327, "The sixth step is blue.", 13, "Times-Roman")
    text(54, 203, "A second orbit", 17, "Times-Bold")
    text(54, 168, "A spare orbit closes after six turns.", 13, "Times-Roman")
    text(54, 136, "Does the eighth turn end at the same point?", 13, "Times-Italic")
    c.showPage()

    c.translate(594, 18)
    c.rotate(90)
    frame(3, 756, 576)
    text(54, 442, "A rotated view of the same orbit", 28, "Times-Bold")
    text(54, 397, "The blue and amber vertices still alternate after a quarter turn.", 14, "Times-Roman")
    diagram(577, 271, 88)
    text(54, 308, "Four labels", 14, "Helvetica-Bold", teal)
    pdfmetrics.registerFont(UnicodeCIDFont("STSong-Light"))
    text(54, 247, "日月山川", 34, "STSong-Light")
    text(54, 206, "Sun, moon, mountain and river.", 13, "Times-Italic", muted)
    text(54, 129, "The labels change the picture but leave the order of turns intact.", 13, "Times-Roman")
    c.showPage()
    c.save()

    reader = PdfReader(io.BytesIO(pdf.getvalue()))
    writer = PdfWriter()
    writer.append_pages_from_reader(reader)
    writer.add_metadata({"/Title": "Parity on Blue Orbits", "/Author": "Aster Vale and Nori Elm"})
    writer.pages[2].cropbox = RectangleObject([18, 18, 594, 774])
    writer.pages[2].rotate(90)
    for page, rect, author, key, comment in marks:
        x0, y0, x1, y1 = rect
        mark = DictionaryObject({
            NameObject("/Type"): NameObject("/Annot"),
            NameObject("/Subtype"): NameObject("/Highlight"),
            NameObject("/F"): NumberObject(4),
            NameObject("/Rect"): RectangleObject(rect),
            NameObject("/QuadPoints"): ArrayObject([FloatObject(n) for n in
                (x0, y1, x1, y1, x0, y0, x1, y0)]),
            NameObject("/C"): ArrayObject([FloatObject(n) for n in (1, 0.82, 0.24)]),
            NameObject("/CA"): FloatObject(0.45),
            NameObject("/Contents"): TextStringObject(comment),
            NameObject("/T"): TextStringObject(author),
        })
        if key:
            mark[NameObject("/NM")] = TextStringObject(key)
        if author == "Nori Elm":
            mark[NameObject("/T")] = writer._add_object(TextStringObject(author))
        writer.add_annotation(page, mark)
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()


def control_pdf(draft):
    from reportlab.pdfgen.canvas import Canvas
    from reportlab.lib.colors import HexColor
    out = io.BytesIO()
    c = Canvas(out, pagesize=(612, 792), invariant=1)
    title = "A conjecture about violet orbits" if draft else "Unrelated comet observations"
    c.setTitle(title)
    c.setAuthor("Fictional Orbit Lab")
    c.setFillColor(HexColor("#027266"))
    c.setFont("Helvetica-Bold", 11)
    c.drawString(54, 732, "ORBIT   /   FICTIONAL DRAFT" if draft else "ORBIT   /   UNRELATED CONTROL")
    c.setFillColor(HexColor("#112D45"))
    c.setFont("Times-Bold", 26)
    c.drawString(54, 654, title)
    c.setFont("Times-Roman", 14)
    c.drawString(54, 606, "A violet edge reverses the parity rule." if draft else "This comet follows an unrelated path.")
    c.setFont("Helvetica", 11)
    c.drawString(54, 558, "Fictional draft. Keep local." if draft else "Outside the library. Leave unchanged.")
    c.showPage()
    c.save()
    return out.getvalue()


def fingerprint(data):
    return hashlib.sha256(data).hexdigest()


def assets():
    source = "process.stdout.write(JSON.stringify(require('./scripts/build.cjs').build()))"
    values = json.loads(subprocess.check_output(["node", "-e", source], cwd=ROOT))
    if set(values) != set(RUNTIME):
        raise ValueError("Unexpected build contents")
    return {name: values[name].encode("utf-8") for name in RUNTIME}


def expected_names():
    return set(CONTROLS) | {f"{vault}/{PLUGIN}{file}" for vault in VAULTS for file in RUNTIME}


def read_regular(folder, name):
    # The receipt never supplies a filename. Do not follow links or junctions.
    here = folder
    for part in ["", *name.split("/")]:
        here = here / part
        info = here.lstat()
        if stat.S_ISLNK(info.st_mode) or getattr(info, "st_file_attributes", 0) & 0x400:
            raise ValueError(f"Linked fixture path for {name}")
    if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
        raise ValueError(f"Expected one regular fixture file for {name}")
    return here.read_bytes()


def verify(folder):
    baseline = json.loads(read_regular(folder, RECEIPT))
    if baseline.get("format") != MARKER or set(baseline.get("hashes", {})) != expected_names():
        raise ValueError("Unrecognized Orbit Lab receipt")
    for name in sorted(expected_names()):
        if fingerprint(read_regular(folder, name)) != baseline["hashes"][name]:
            raise ValueError(f"Changed fixture file: {name}")
    return baseline["hashes"][f"Dedicated/{PLUGIN}main.js"]


def checklist(version, build):
    return f"""# Orbit Lab

This is an unpublished local build with manifest version {version}. The version alone cannot identify it.
Record the operating system, Obsidian version, PDF++ version and test date below.

**main.js SHA-256** `{build}`

## Before you start

1. Keep this entire folder in an unsynced, disposable local account. Keep the original input files unchanged.
2. Run `python3 verify.py` on macOS or `python verify.py` on Windows from this folder. Stop on an error.
3. Open **Dedicated** and **Shared** separately in Obsidian. Do not open the parent folder as a vault. Keep automatic updates for the test plugins off during the run.
4. Enable Research Library Workflow. Before enabling PDF++, try **Explore example** and **Preview folder**. Verify the preview explains the missing dependency and cannot create a library. Close setup.
5. Install PDF++ separately through Community plugins in each vault. Earlier checks used 0.40.31. Enable PDF++ and native PDF editing. Restart Obsidian and run **Set up research library**.
6. In Dedicated, move only a default Welcome note out of the vault if Obsidian added one. Choose the empty vault option. In Shared, preview and create **Work/Study**. Keep the root Home note and Work/Keep unchanged.

## Checks for each vault

- After setup, use the keyboard to reach each Home section in a narrow pane and at increased zoom.
- Import **Inputs/Orbit.PDF** as a reading source. Confirm the title *Parity on Blue Orbits*, Aster Vale and Nori Elm, and the document year 2025. Inspect rather than accepting suggestions blindly. Skip online lookup.
- Import the three PDF highlights. Expect two on page 1 and one on page 2. Reimport and check for zero duplicates. The two named authors are Aster Vale and Nori Elm. The unnamed page 2 mark is by Leif Fern and has no comment text.
- On page 2, mark “A spare orbit closes after six turns.” Delete just this standalone highlight and use Undo before leaving the session. Confirm one restored mark. Cancel a linked deletion and then test linked delete and Undo.
- Add a thought and a question to a linked note. Include a fenced Markdown example containing a heading. Change to reading mode and reopen the PDF. Verify the popup retained the lines following the example. Check that pinning and renaming a note alone leave an independent PDF comment unchanged.
- On the rotated third page, select **日月山川** and the line about a quarter turn. Inspect the excerpt and follow the link back to page 3.
- Save a result from page 2, adapt the statement, open the proof map, then export LaTeX and BibTeX. Check the saved source after editing and reopening it.
- Import **Inputs/Draft.pdf** as **My own draft**. Check the local-only label and unavailable lookup and transcription actions. Never send the draft anywhere.
- In Shared, search for **amber-satellite-3174**. Expect no results. The same-named PDF under Outside is a different control file, never an input.
- Move the reading paper to a new library subfolder with its note and PDF open. Reopen the vault. Check the page links and annotation authors again. Enable local backups, create one and inspect the ZIP in a separate location. In Shared, confirm the control files are absent.
- Close both vaults and run the verifier again. It checks the three distribution files in each vault, the original inputs and three outside controls. It cannot judge live rendering, annotations, backups or files created during the test.

## Results

Record passed, failed or untested for each step. Include steps to reproduce a failure. Keep all data fictional.

| Environment | Value |
| --- | --- |
| Date and OS build | |
| Obsidian and PDF++ | |
| Display scale and theme | |

| Check | Dedicated | Shared |
| --- | --- | --- |
| First setup and restart | Untested | Untested |
| Preview without PDF++ and keyboard navigation | Untested | Untested |
| Import and reimport | Untested | Untested |
| Delete, cancel and Undo | Untested | Untested |
| Comment, pin and rename | Untested | Untested |
| Rotated page and CJK | Untested | Untested |
| Proof and export | Untested | Untested |
| Draft isolation | Untested | Untested |
| Outside search | N/A | Untested |
| Move, reopen and backup | Untested | Untested |
| Final verifier | Untested | Untested |
"""


def prepare(folder, runtime, samples):
    distribution = json.loads(runtime["manifest.json"])
    if distribution["id"] != "research-library-workflow" or set(runtime) != set(RUNTIME):
        raise ValueError("Unexpected plugin")
    files = {f"{vault}/{PLUGIN}{name}": data for vault in VAULTS for name, data in runtime.items()}
    files.update({
        "Inputs/Orbit.PDF": samples[0],
        "Inputs/Draft.pdf": samples[1],
        "Shared/Outside/Orbit.PDF": samples[2],
        "Shared/Home.md": b"# Fictional control\n\namber-satellite-3174\n",
        "Shared/Work/Keep.md": "\ufeff# Orbit control\r\n\r\nCafé and 日月. Do not edit.\r\n".encode("utf-8"),
    })
    hashes = {name: fingerprint(value) for name, value in files.items()}
    files["START HERE.md"] = checklist(distribution["version"], fingerprint(runtime["main.js"])).encode("utf-8")
    files["verify.py"] = Path(__file__).read_bytes()
    files[RECEIPT] = json.dumps({"format": MARKER, "hashes": hashes}, indent=2).encode("utf-8")
    # Refuse to reuse a lab once the tester has made changes.
    folder.mkdir(mode=0o700)
    for name, raw in files.items():
        target = folder / name
        target.parent.mkdir(parents=True, exist_ok=True)
        with target.open("xb") as stream:
            stream.write(raw)
    return verify(folder)


def main():
    if Path(__file__).name == "verify.py":
        print(f"Verified {len(expected_names())} original files. Build", verify(Path(__file__).absolute().parent))
        return
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("create", "verify"))
    args = parser.parse_args()
    if args.command == "verify":
        print(f"Verified {len(expected_names())} original files. Build", verify(LAB))
        return
    if os.path.lexists(LAB):
        raise SystemExit("desktop-lab already exists. Preserve it and use a fresh checkout or move it first.")
    try:
        samples = paper(), control_pdf(True), control_pdf(False)
    except ModuleNotFoundError as error:
        raise SystemExit("Creating samples requires reportlab and pypdf. See CONTRIBUTING.md.") from error
    print(f"Created desktop-lab with {len(expected_names())} verified originals. Build", prepare(LAB, assets(), samples))


if __name__ == "__main__":
    main()
