# -*- coding: utf-8 -*-
"""Build SmartCane_Final_Report.docx (and optionally .pdf via Word COM) from docs/report/final/*.md.

Usage:  py build_report.py [--pdf]
Requires python-docx and Pillow. PDF export needs Microsoft Word (PowerShell COM).
"""
import os
import re
import subprocess
import sys
import tempfile

from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Inches, Pt, RGBColor
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "final")
OUT_DOCX = os.path.join(HERE, "SmartCane_Final_Report.docx")
OUT_PDF = os.path.join(HERE, "SmartCane_Final_Report.pdf")
ORDER = ["01_introduction.md", "02_related_work.md", "03_system_design.md", "04_results.md",
         "05_discussion_conclusion.md", "06_roles_ai.md", "08_references.md", "07_appendix.md"]

FONT = "Angsana New"
MONO = "Consolas"
BODY_PT, H1_PT, H2_PT, H3_PT, TABLE_PT, CAP_PT, CODE_PT = 16, 20, 18, 16, 14, 14, 10
TEXT_W_CM = 21.0 - 3.81 - 2.54  # A4 minus margins (left 1.5 in, right 1 in)
CACHE = tempfile.mkdtemp(prefix="sc_figs_")
CROP_BOTTOM = {"fig_test_fall.png": 600}  # hide video player controls
CROP_BOX = {"fig_cane_photo.png": (430, 60, 832, 335), "fig_dashboard.png": (432, 85, 830, 460),
            # tight crops of the dashboard readings (original 1263x707 video frames)
            "fig_test_distance.png": (515, 246, 685, 293),
            "fig_test_light.png": (590, 316, 800, 396),
            "fig_test_bpm.png": (512, 268, 705, 358),
            "fig_test_fall.png": (432, 218, 765, 350)}
UPSCALE = {"fig_test_distance.png", "fig_test_light.png", "fig_test_bpm.png", "fig_test_fall.png"}
MATH_FONT = "Cambria Math"
SYMS = "≤≥°±"


# ---------------------------------------------------------------- low-level helpers
def set_fonts(rpr, name=FONT, size_pt=None, bold=None):
    rf = rpr.find(qn("w:rFonts"))
    if rf is None:
        rf = OxmlElement("w:rFonts")
        rpr.insert(0, rf)
    for a in list(rf.attrib):
        del rf.attrib[a]
    for a in ("ascii", "hAnsi", "cs", "eastAsia"):
        rf.set(qn("w:" + a), name)
    if size_pt is not None:
        for tag in ("w:sz", "w:szCs"):
            e = rpr.find(qn(tag))
            if e is None:
                e = OxmlElement(tag)
                rpr.append(e)
            e.set(qn("w:val"), str(int(size_pt * 2)))
    if bold is not None:
        for tag in ("w:b", "w:bCs"):
            e = rpr.find(qn(tag))
            if e is None:
                e = OxmlElement(tag)
                rpr.append(e)
            e.set(qn("w:val"), "1" if bold else "0")


def style_font(style, size, bold=None, name=FONT):
    rpr = style.element.get_or_add_rPr()
    set_fonts(rpr, name, size, bold)
    style.font.color.rgb = RGBColor(0, 0, 0)


def run_font(run, name=FONT, size=None, bold=None, italic=None):
    rpr = run._r.get_or_add_rPr()
    set_fonts(rpr, name, size, bold)
    lg = rpr.find(qn("w:lang"))
    if lg is None:
        lg = OxmlElement("w:lang"); rpr.append(lg)
    lg.set(qn("w:val"), "th-TH"); lg.set(qn("w:bidi"), "th-TH"); lg.set(qn("w:eastAsia"), "th-TH")
    if italic is not None:
        run.italic = italic


def shade(el_pr, fill):
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), fill)
    el_pr.append(shd)


def para_border(p, color="CBD5E1"):
    ppr = p._p.get_or_add_pPr()
    b = OxmlElement("w:pBdr")
    for side in ("top", "left", "bottom", "right"):
        e = OxmlElement("w:" + side)
        e.set(qn("w:val"), "single")
        e.set(qn("w:sz"), "4")
        e.set(qn("w:space"), "4")
        e.set(qn("w:color"), color)
        b.append(e)
    ppr.append(b)


def add_field(paragraph, instr, placeholder="", size=None):
    def r():
        run = paragraph.add_run()
        run_font(run, size=size)
        return run
    a = r(); fc = OxmlElement("w:fldChar"); fc.set(qn("w:fldCharType"), "begin"); a._r.append(fc)
    b = r(); it = OxmlElement("w:instrText"); it.set(qn("xml:space"), "preserve"); it.text = instr; b._r.append(it)
    c = r(); fc = OxmlElement("w:fldChar"); fc.set(qn("w:fldCharType"), "separate"); c._r.append(fc)
    d = r(); d.text = placeholder
    e = r(); fc = OxmlElement("w:fldChar"); fc.set(qn("w:fldCharType"), "end"); e._r.append(fc)


SLIDES_URL = "https://mycourseville-default.s3.ap-southeast-1.amazonaws.com/useruploaded_course_files/2026_1/86806/attachment_slots/TMR_Praao_Final_Project_Presentation_compressed-1521563-17967303496011.pdf"
VIDEO_URL = "https://www.youtube.com/watch?v=nM0TSJD-_94"

LINE_PT = 18  # Angsana New "single" renders ~1.7x the font size; fixed pitch keeps the 10-page limit


def fmt(p, before=0, after=2, indent_first=None, left=None, align=None, keep_next=False, line=LINE_PT):
    pf = p.paragraph_format
    pf.space_before = Pt(before)
    pf.space_after = Pt(after)
    pf.line_spacing = Pt(line) if line else 1.0
    if indent_first is not None:
        pf.first_line_indent = indent_first
    if left is not None:
        pf.left_indent = left
    if align is not None:
        p.alignment = align
    if keep_next:
        pf.keep_with_next = True


def thai_distribute(p):
    """Thai Distributed alignment: justify both edges using Thai word gaps."""
    pPr = p._p.get_or_add_pPr()
    for old in pPr.findall(qn("w:jc")):
        pPr.remove(old)
    jc = OxmlElement("w:jc"); jc.set(qn("w:val"), "thaiDistribute"); pPr.append(jc)


def add_hyperlink(p, url, text, size=13):
    """Clickable link with short visible text (keeps long URLs off the page)."""
    from docx.opc.constants import RELATIONSHIP_TYPE as RT
    rid = p.part.relate_to(url, RT.HYPERLINK, is_external=True)
    h = OxmlElement("w:hyperlink"); h.set(qn("r:id"), rid)
    r = OxmlElement("w:r"); rpr = OxmlElement("w:rPr")
    fonts = OxmlElement("w:rFonts")
    for a in ("w:ascii", "w:hAnsi", "w:cs", "w:eastAsia"):
        fonts.set(qn(a), FONT)
    rpr.append(fonts)
    col = OxmlElement("w:color"); col.set(qn("w:val"), "1F4E99"); rpr.append(col)
    u = OxmlElement("w:u"); u.set(qn("w:val"), "single"); rpr.append(u)
    for tag in ("w:sz", "w:szCs"):
        e = OxmlElement(tag); e.set(qn("w:val"), str(int(size * 2))); rpr.append(e)
    r.append(rpr); tt = OxmlElement("w:t"); tt.text = text; r.append(tt); h.append(r)
    p._p.append(h)


_THAI = re.compile(r"[฀-๿]")


def thai_break(text):
    """Insert zero-width spaces between Thai words so Word can wrap lines (Word's own Thai
    word-breaking is unreliable in this environment)."""
    if not _THAI.search(text):
        return text
    from pythainlp.tokenize import word_tokenize
    toks = word_tokenize(text, engine="newmm", keep_whitespace=True)
    out = []
    for t in toks:
        if out and not t.isspace() and not out[-1].isspace() and (_THAI.search(t) or _THAI.search(out[-1])):
            # no break opportunity before Thai vowel/tone marks or after a leading vowel
            if not re.match(r"[ะ-ฺๅ-๎]", t) and not re.search(r"[เ-ไ]$", out[-1]):
                out.append("​")
        out.append(t)
    return "".join(out)


INLINE = re.compile(r"(\*\*.+?\*\*|`[^`]+`)")
URL_SPLIT = re.compile(r"(https?://[^\s`)]+)")
SYM_SPLIT = re.compile("([" + SYMS + "]+)")


def add_text_runs(p, text, size=None, bold=None):
    """Plain text run(s); symbols missing from Angsana New get an explicit math font."""
    for seg in SYM_SPLIT.split(text):
        if not seg:
            continue
        run = p.add_run(seg if SYM_SPLIT.fullmatch(seg) else thai_break(seg))
        if SYM_SPLIT.fullmatch(seg):
            run_font(run, name=MATH_FONT, size=(size or BODY_PT) - 5, bold=bold)
        else:
            run_font(run, size=size, bold=bold)


def has_long_code(text):
    return any(len(m) > 15 for m in re.findall(r"`([^`]+)`", text))


LEFT_PREFIX = ("ค่าที่ได้สอดคล้อง",)


def english_ratio(text):
    t = re.sub(r"[`*\s]", "", text)
    return sum(c.isascii() and c.isalnum() for c in t) / max(len(t), 1)


def align_text(p, text):
    """Thai Distributed stretches lines next to long Latin tokens; use left alignment there."""
    # Thai Distributed everywhere; only a line that is almost all code (e.g. a label list) stays left.
    if english_ratio(text) >= 0.8:
        p.alignment = WD_ALIGN_PARAGRAPH.LEFT
    else:
        thai_distribute(p)


def add_inline(p, text, size=None, bold=False, links=False):
    for part in INLINE.split(text):
        if not part:
            continue
        if part.startswith("**") and part.endswith("**") and len(part) > 4:
            add_text_runs(p, part[2:-2], size=size, bold=True)
        elif part.startswith("`") and part.endswith("`"):
            code = part[1:-1]
            if len(code) > 20:  # only long identifiers/paths may break at / _ .
                code = re.sub(r"([/_.])", lambda m: m.group(1) + "​", code)
            run = p.add_run(code)
            run_font(run, name=MONO, size=CODE_PT if size is None else 9.5, bold=bold or None)
        elif links and URL_SPLIT.search(part):
            for seg in URL_SPLIT.split(part):
                if not seg:
                    continue
                if URL_SPLIT.fullmatch(seg):
                    add_hyperlink(p, seg, seg, size or BODY_PT)
                else:
                    add_text_runs(p, seg, size=size, bold=True if bold else None)
        else:
            add_text_runs(p, part, size=size, bold=True if bold else None)


# ---------------------------------------------------------------- markdown parsing
def strip_comments(text):
    text = re.sub(r"<!--\s*mermaid.*?\n-->", "", text, flags=re.S)
    text = re.sub(r"<!--.*?-->", "", text, flags=re.S)
    return text


def parse_blocks(text):
    text = strip_comments(text)
    lines = text.split("\n")
    i, blocks = 0, []
    while i < len(lines):
        ln = lines[i]
        s = ln.strip()
        if not s:
            i += 1
        elif s.startswith("```"):
            i += 1
            code = []
            while i < len(lines) and not lines[i].strip().startswith("```"):
                code.append(lines[i]); i += 1
            i += 1
            blocks.append(("code", code))
        elif re.match(r"^#{1,3} ", s):
            lvl = len(s) - len(s.lstrip("#"))
            blocks.append(("h", lvl, s[lvl:].strip())); i += 1
        elif s.startswith("|"):
            rows = []
            while i < len(lines) and lines[i].strip().startswith("|"):
                rows.append(lines[i].strip()); i += 1
            blocks.append(("table", rows))
        elif re.match(r"^!\[[^\]]*\]\([^)]+\)(\s*!\[[^\]]*\]\([^)]+\))*$", s):
            imgs = re.findall(r"!\[([^\]]*)\]\(([^)]+)\)", s)
            i += 1
            blocks.append(("images", imgs))
        elif re.match(r"^[-*] ", s):
            items = []
            while i < len(lines) and re.match(r"^[-*] ", lines[i].strip()):
                items.append(lines[i].strip()[2:]); i += 1
            blocks.append(("ul", items))
        elif re.match(r"^\d+\. ", s):
            items = []
            while i < len(lines) and re.match(r"^\d+\. ", lines[i].strip()):
                items.append(re.sub(r"^\d+\. ", "", lines[i].strip())); i += 1
            blocks.append(("ol", items))
        elif re.match(r"^\[\d+\] ", s):
            blocks.append(("ref", s)); i += 1
        else:
            para = [s]; i += 1
            while i < len(lines) and lines[i].strip() and not re.match(r"^(#{1,3} |\||[-*] |\d+\. |!\[|```)", lines[i].strip()):
                para.append(lines[i].strip()); i += 1
            blocks.append(("p", " ".join(para)))
    return blocks


# ---------------------------------------------------------------- image handling
def prepare_image(path):
    """Crop black side bars of portrait video frames; return (file, aspect=w/h)."""
    base = os.path.basename(path)
    im = Image.open(path).convert("RGB")
    w, h = im.size
    import numpy as np
    cols = np.asarray(im.convert("L").crop((0, 0, w, min(h, 600))), dtype=float).mean(axis=0).tolist()
    nonblack = [x for x, v in enumerate(cols) if v > 14]
    if nonblack and (nonblack[-1] - nonblack[0]) < 0.8 * w and base != "fig3_1_overview.png":
        box = (nonblack[0], 0, nonblack[-1] + 1, CROP_BOTTOM.get(base, h))
        im = im.crop(box)
    elif base in CROP_BOTTOM:
        im = im.crop((0, 0, w, CROP_BOTTOM[base]))
    if base in CROP_BOX:
        im = Image.open(path).convert("RGB").crop(CROP_BOX[base])
        if base in UPSCALE:
            im = im.resize((im.size[0] * 3, im.size[1] * 3), Image.LANCZOS)
    if base == "fig3_1_overview.png":
        im = im.resize((2400, 1350), Image.LANCZOS)
    out = os.path.join(CACHE, os.path.splitext(base)[0] + ".png")
    im.save(out, optimize=True)
    return out, im.size[0] / im.size[1]


def image_size(aspect, n, base):
    if base == "fig3_1_overview.png":
        return Cm(10.5)
    if base == "fig_cane_photo.png":
        return Cm(7.0)
    if base in ("fig_dash_overview.png", "fig_dash_ai_gps.png"):
        return Cm(13.0)
    maxw = Cm(3.4) if n >= 4 else Cm(6.0 if n >= 2 else 7.0)
    maxh = Cm(4.6) if n >= 2 else Cm(3.6)
    w = min(maxw, int(maxh * aspect))
    return w


# ---------------------------------------------------------------- document building
class Builder:
    def __init__(self):
        self.doc = Document()
        self.setup()

    def setup(self):
        d = self.doc
        sec = d.sections[0]
        sec.page_width, sec.page_height = Cm(21.0), Cm(29.7)
        sec.left_margin, sec.right_margin = Inches(1.5), Inches(1.0)
        sec.top_margin = sec.bottom_margin = Inches(1.0)
        sec.header_distance = sec.footer_distance = Cm(1.25)
        # defaults
        rpr_def = d.styles.element.find(qn("w:docDefaults")).find(qn("w:rPrDefault")).find(qn("w:rPr"))
        set_fonts(rpr_def, FONT, BODY_PT)
        lang = rpr_def.find(qn("w:lang"))
        if lang is None:
            lang = OxmlElement("w:lang"); rpr_def.append(lang)
        lang.set(qn("w:val"), "en-US"); lang.set(qn("w:bidi"), "th-TH"); lang.set(qn("w:eastAsia"), "th-TH")
        settings = d.settings.element
        tfl = settings.find(qn("w:themeFontLang"))
        if tfl is not None:
            tfl.set(qn("w:bidi"), "th-TH")
        compat = settings.find(qn("w:compat"))
        if compat is None:
            compat = OxmlElement("w:compat"); settings.append(compat)
        for cs in compat.findall(qn("w:compatSetting")):
            if cs.get(qn("w:name")) == "compatibilityMode":
                compat.remove(cs)
        cs = OxmlElement("w:compatSetting")
        cs.set(qn("w:name"), "compatibilityMode"); cs.set(qn("w:uri"), "http://schemas.microsoft.com/office/word"); cs.set(qn("w:val"), "15")
        compat.append(cs)
        st = d.styles
        style_font(st["Normal"], BODY_PT)
        st["Normal"].paragraph_format.space_after = Pt(3)
        st["Normal"].paragraph_format.line_spacing = Pt(LINE_PT)
        for name, pt in (("Heading 1", H1_PT), ("Heading 2", H2_PT), ("Heading 3", H3_PT)):
            s = st[name]
            style_font(s, pt, True)
            rpr = s.element.get_or_add_rPr()
            for tag in ("w:i", "w:iCs"):
                e = rpr.find(qn(tag))
                if e is not None:
                    rpr.remove(e)
            s.paragraph_format.space_before = Pt({1: 8, 2: 4, 3: 3}[int(name[-1])])
            s.paragraph_format.space_after = Pt(3)
            s.paragraph_format.line_spacing = Pt({1: 26, 2: 24, 3: 22}[int(name[-1])])
            s.paragraph_format.keep_with_next = True
        for name in ("Title", "Caption"):
            if name in [s.name for s in st]:
                style_font(st[name], BODY_PT)

    # ---- cover
    def cover(self):
        d = self.doc

        def line(text, size, bold=False, after=6, before=0):
            p = d.add_paragraph()
            fmt(p, before=before, after=after, align=WD_ALIGN_PARAGRAPH.CENTER, line=None)
            r = p.add_run(text)
            run_font(r, size=size, bold=bold)
            return p

        logo = os.path.join(os.path.dirname(os.path.abspath(__file__)), "final", "figures", "chula_emblem.png")
        if os.path.exists(logo):
            lp = d.add_paragraph()
            fmt(lp, before=0, after=12, align=WD_ALIGN_PARAGRAPH.CENTER, line=None)
            lp.add_run().add_picture(logo, height=Cm(3.4))
        line("Final Project Report", 32, True, after=18, before=6)
        line("Smart Cane: ไม้เท้าอัจฉริยะสำหรับผู้สูงอายุ", 28, True, after=24)
        line("Present to 2110356 Embedded System", 18, after=6)
        line("กลุ่ม TMR Praao", 20, True, after=18)
        members = [
            ("ฐปนกร จิตต์วิบูลย์โสภณ", "6833057221"),
            ("ฐิติ หวังอนุตตร", "6833061721"),
            ("พงศิณาชัย ตรีพล", "6833174021"),
            ("ชนันท์ภัสส์ ตาเจริญเมือง", "6833038321"),
            ("อุดมโชค ชัยคำรงค์กุล", "6833294621"),
        ]
        t = d.add_table(rows=len(members), cols=2)
        t.alignment = WD_TABLE_ALIGNMENT.CENTER
        for i, (n, sid) in enumerate(members):
            for j, txt in enumerate((n, sid)):
                c = t.cell(i, j)
                c.width = Cm(7.5 if j == 0 else 4.0)
                p = c.paragraphs[0]
                fmt(p, after=2, align=WD_ALIGN_PARAGRAPH.LEFT if j == 0 else WD_ALIGN_PARAGRAPH.RIGHT, line=None)
                run_font(p.add_run(txt), size=18)
        line("", 12, after=14)
        line("ภาคการศึกษาที่ 1 ปีการศึกษา 2569", 18, after=4, before=20)
        line("ภาควิชาวิศวกรรมคอมพิวเตอร์และเทคโนโลยีดิจิทัล", 18, after=2)
        line("คณะวิศวกรรมศาสตร์ จุฬาลงกรณ์มหาวิทยาลัย", 18, after=24)
        gp = line("Git repository: ", 13, after=0)
        add_hyperlink(gp, "https://github.com/august-wish/Embedded", "https://github.com/august-wish/Embedded", 13)
        dp = line("Dashboard: ", 13, after=0)
        add_hyperlink(dp, "https://smart-cane-care.vercel.app", "https://smart-cane-care.vercel.app", 13)
        sp = line("Slides (PDF): ", 13, after=0)
        if SLIDES_URL:
            add_hyperlink(sp, SLIDES_URL, "TMR_Praao_Final_Project_Presentation.pdf", 13)
        vp = line("Video: ", 13, after=0)
        if VIDEO_URL:
            add_hyperlink(vp, VIDEO_URL, VIDEO_URL, 13)

    def new_section(self, fmt_type=None, start=1):
        sec = self.doc.add_section(WD_SECTION.NEW_PAGE)
        sec.footer.is_linked_to_previous = False
        sec.left_margin, sec.right_margin = Inches(1.5), Inches(1.0)
        sec.top_margin = sec.bottom_margin = Inches(1.0)
        sect = sec._sectPr
        for e in sect.findall(qn("w:pgNumType")):
            sect.remove(e)
        pg = OxmlElement("w:pgNumType")
        if fmt_type:
            pg.set(qn("w:fmt"), fmt_type)
        pg.set(qn("w:start"), str(start))
        sect.append(pg)
        # page number in footer
        fp = sec.footer.paragraphs[0]
        for r in list(fp.runs):
            r._r.getparent().remove(r._r)
        fmt(fp, align=WD_ALIGN_PARAGRAPH.CENTER, after=0, line=None)
        add_field(fp, "PAGE", "1", size=14)
        return sec

    def toc(self):
        d = self.doc
        p = d.add_paragraph()
        fmt(p, after=10, align=WD_ALIGN_PARAGRAPH.CENTER, line=None)
        run_font(p.add_run("สารบัญ"), size=H1_PT, bold=True)
        p = d.add_paragraph()
        fmt(p, after=0)
        add_field(p, 'TOC \\o "1-2" \\h \\z \\u', "(อัปเดตสารบัญด้วยการกด F9 ใน Word)")

    # ---- body
    def heading(self, lvl, text, page_break=False):
        p = self.doc.add_heading(level=lvl)
        if page_break:
            p.paragraph_format.page_break_before = True
        r = p.add_run(thai_break(text))
        run_font(r, size={1: H1_PT, 2: H2_PT, 3: H3_PT}[lvl], bold=True)

    def paragraph(self, text, indent=True, size=None):
        p = self.doc.add_paragraph()
        fmt(p, indent_first=Inches(0.5) if indent else Inches(0), line=19 if size else LINE_PT)
        add_inline(p, text, size=size, links=True)
        align_text(p, text)
        return p

    def caption(self, text, kind):
        p = self.doc.add_paragraph()
        if kind == "table":
            fmt(p, before=4, after=3, indent_first=Inches(0), keep_next=True, line=19)
        else:
            fmt(p, before=3, after=6, indent_first=Inches(0), align=WD_ALIGN_PARAGRAPH.CENTER, line=19)
        add_inline(p, text, size=CAP_PT)

    def list_items(self, items, ordered):
        for k, it in enumerate(items, 1):
            p = self.doc.add_paragraph()
            fmt(p, left=Cm(1.0), indent_first=Cm(-0.5), after=2)
            p.paragraph_format.tab_stops.add_tab_stop(Cm(1.0))
            run_font(p.add_run((f"{k}." if ordered else "•") + "\t"))
            add_inline(p, it)
            align_text(p, it)

    def reference(self, text):
        p = self.doc.add_paragraph()
        fmt(p, left=Cm(1.0), indent_first=Cm(-1.0), after=3)
        p.paragraph_format.tab_stops.add_tab_stop(Cm(1.0))
        m = re.match(r"^(\[\d+\]) (.*)$", text)
        run_font(p.add_run(m.group(1) + "\t"), size=14)
        add_inline(p, m.group(2).replace("`", ""), size=14)

    def code_block(self, code):
        for k, ln in enumerate(code):
            p = self.doc.add_paragraph()
            fmt(p, after=0, indent_first=Inches(0))
            ppr = p._p.get_or_add_pPr()
            shade(ppr, "F4F7FA")
            para_border(p)
            r = p.add_run(ln if ln else " ")
            run_font(r, name=MONO, size=CODE_PT)

    def table(self, rows, compact=False):
        tpt, tline = (13, 14.5) if compact else (TABLE_PT, 17)
        def cells(r):
            return [c.strip() for c in r.strip().strip("|").split("|")]
        head = cells(rows[0])
        aligns = []
        for c in cells(rows[1]):
            aligns.append("r" if c.endswith(":") and not c.startswith(":") else ("c" if c.startswith(":") and c.endswith(":") else "l"))
        body = [cells(r) for r in rows[2:]]
        n = len(head)
        t = self.doc.add_table(rows=1 + len(body), cols=n)
        t.alignment = WD_TABLE_ALIGNMENT.CENTER
        t.style = "Table Grid"
        t.autofit = False
        # column widths: short columns get a fixed width, long columns share the rest
        def clen(x):
            return len(re.sub(r"[`*]", "", x))
        fixed, flex = {}, {}
        for j in range(n):
            lens = [clen(head[j])] + [clen(r[j]) for r in body if j < len(r)]
            mx, avg = max(lens), sum(lens) / len(lens)
            if mx <= 14:
                fixed[j] = Cm(min(3.0, max(1.2, 0.22 * mx + 0.3)))
            else:
                flex[j] = max(avg, 16) ** 0.8
        rest = Cm(TEXT_W_CM) - sum(fixed.values())
        ft = sum(flex.values()) or 1
        widths = [fixed[j] if j in fixed else int(rest * flex[j] / ft) for j in range(n)]
        # keep unbreakable ASCII tokens (code identifiers) from being split mid-token
        for j in flex:
            toks = [len(t) for r in [head] + body if j < len(r) for t in re.sub(r"\*", "", r[j]).replace("`", " ").split()
                    if t.isascii() and len(t) > 8]
            need = Cm(0.19 * max(toks) + 0.5) if toks else 0
            if widths[j] < need:
                donor = max((k for k in flex if k != j), key=lambda k: widths[k])
                widths[donor] -= need - widths[j]
                widths[j] = need
        for j in range(n):
            t.columns[j].width = widths[j]
        tblPr = t._tbl.tblPr
        lay = OxmlElement("w:tblLayout"); lay.set(qn("w:type"), "fixed"); tblPr.append(lay)
        mar = OxmlElement("w:tblCellMar")
        for side, v in (("top", 15), ("left", 70), ("bottom", 15), ("right", 70)):
            e = OxmlElement("w:" + side); e.set(qn("w:w"), str(v)); e.set(qn("w:type"), "dxa"); mar.append(e)
        tblPr.append(mar)
        for i, row in enumerate([head] + body):
            tr = t.rows[i]
            if i == 0:
                trpr = tr._tr.get_or_add_trPr()
                h = OxmlElement("w:tblHeader"); trpr.append(h)
            cs = OxmlElement("w:cantSplit"); tr._tr.get_or_add_trPr().append(cs)
            for j in range(n):
                c = tr.cells[j]
                c.width = widths[j]
                p = c.paragraphs[0]
                fmt(p, after=0, indent_first=Inches(0), line=tline,
                    align={"l": WD_ALIGN_PARAGRAPH.LEFT, "r": WD_ALIGN_PARAGRAPH.RIGHT, "c": WD_ALIGN_PARAGRAPH.CENTER}[aligns[j]] if i else WD_ALIGN_PARAGRAPH.CENTER if aligns[j] == "c" else WD_ALIGN_PARAGRAPH.LEFT)
                txt = row[j] if j < len(row) else ""
                add_inline(p, txt, size=tpt, bold=(i == 0))
                if i < 2 or i == len(body) - 1:
                    p.paragraph_format.keep_with_next = True
                if i == 0:
                    shade(c._tc.get_or_add_tcPr(), "E7E7E7")
        sp = self.doc.add_paragraph()
        fmt(sp, after=2)
        sp.paragraph_format.line_spacing = Pt(4)

    def images(self, imgs, caption=None):
        d = self.doc
        n = len(imgs)
        prepared = []
        for alt, rel in imgs:
            path = os.path.normpath(os.path.join(SRC, rel))
            f, asp = prepare_image(path)
            prepared.append((alt, f, asp, os.path.basename(rel)))
        if n == 1:
            alt, f, asp, base = prepared[0]
            p = d.add_paragraph()
            fmt(p, before=2, after=2, align=WD_ALIGN_PARAGRAPH.CENTER, indent_first=Inches(0), keep_next=bool(caption), line=None)
            p.add_run().add_picture(f, width=image_size(asp, 1, base))
            return
        if n == 4 and caption:
            cw = Cm(TEXT_W_CM / 2)
            t = d.add_table(rows=2, cols=2)
            t.alignment = WD_TABLE_ALIGNMENT.CENTER
            for k, (alt, f, asp, base) in enumerate(prepared):
                c = t.cell(k // 2, k % 2)
                c.width = cw
                p = c.paragraphs[0]
                fmt(p, before=2, after=0, align=WD_ALIGN_PARAGRAPH.CENTER, indent_first=Inches(0), keep_next=True, line=None)
                p.add_run().add_picture(f, width=Cm(7.2))
                p2 = c.add_paragraph()
                fmt(p2, after=3, align=WD_ALIGN_PARAGRAPH.CENTER, indent_first=Inches(0), keep_next=True, line=19)
                run_font(p2.add_run("(" + alt + ")"), size=CAP_PT)
            for r in t.rows:
                trpr = r._tr.get_or_add_trPr(); trpr.append(OxmlElement("w:cantSplit"))
            return
        t = d.add_table(rows=2 if not caption else 1, cols=n)
        t.alignment = WD_TABLE_ALIGNMENT.CENTER
        for j in range(n):
            t.columns[j].width = Cm(TEXT_W_CM / n)
        for j, (alt, f, asp, base) in enumerate(prepared):
            c = t.cell(0, j)
            c.width = Cm(TEXT_W_CM / n)
            p = c.paragraphs[0]
            fmt(p, after=2, align=WD_ALIGN_PARAGRAPH.CENTER, indent_first=Inches(0), keep_next=True, line=None)
            p.add_run().add_picture(f, width=image_size(asp, n, base))
            if not caption:
                c2 = t.cell(1, j)
                c2.width = Cm(TEXT_W_CM / n)
                p2 = c2.paragraphs[0]
                fmt(p2, after=6, align=WD_ALIGN_PARAGRAPH.CENTER, indent_first=Inches(0), line=19)
                add_inline(p2, alt, size=CAP_PT)
                # label bold
                for r in p2.runs:
                    pass

    def render(self, blocks, first_h1_break=False):
        k = 0
        n = len(blocks)
        while k < n:
            b = blocks[k]
            kind = b[0]
            if kind == "h":
                self.heading(b[1], b[2], page_break=((first_h1_break and b[1] == 1 and k == 0) or b[2] == "เอกสารอ้างอิง"))
            elif kind == "p":
                txt = b[1]
                if txt.startswith("**ตารางที่"):
                    self.compact_next = txt.startswith(("**ตารางที่ 1.1", "**ตารางที่ 2.1"))
                    self.caption(txt, "table")
                elif txt.startswith("**รูปที่"):
                    self.caption(txt, "figure")
                elif txt.startswith("หมายเหตุ"):
                    p = self.paragraph(txt, indent=False, size=14)
                else:
                    # bold lead-in paragraph right after a bullet list: flush with the margin
                    self.paragraph(txt, indent=not (k > 0 and blocks[k - 1][0] == "ul" and txt.startswith("**")))
            elif kind == "images":
                nxt = blocks[k + 1] if k + 1 < n else None
                has_cap = bool(nxt and nxt[0] == "p" and nxt[1].startswith("**รูปที่"))
                self.images(b[1], caption=has_cap)
            elif kind == "table":
                self.table(b[1], compact=True)
                self.compact_next = False
            elif kind == "ul":
                self.list_items(b[1], False)
            elif kind == "ol":
                self.list_items(b[1], True)
            elif kind == "ref":
                self.reference(b[1])
            elif kind == "code":
                self.code_block(b[1])
            k += 1


def read(name):
    with open(os.path.join(SRC, name), encoding="utf-8") as f:
        return f.read()


def build():
    B = Builder()
    B.cover()
    B.new_section("lowerRoman", 1)
    B.toc()
    B.new_section("decimal", 1)
    for idx, name in enumerate(ORDER):
        blocks = parse_blocks(read(name))
        B.render(blocks, first_h1_break=(name == "07_appendix.md"))
    B.doc.core_properties.title = "Smart Cane Final Report"
    B.doc.core_properties.author = "TMR Praao"
    B.doc.save(OUT_DOCX)
    print("saved", OUT_DOCX)


PS = r'''
$ErrorActionPreference = "Stop"
$word = New-Object -ComObject Word.Application
$word.Visible = $false
$word.DisplayAlerts = 0
try {
  $doc = $word.Documents.Open("%DOCX%")
  $doc.Fields.Update() | Out-Null
  foreach ($toc in $doc.TablesOfContents) { $toc.Update() }
  $doc.Fields.Update() | Out-Null
  $doc.Save()
  $doc.ExportAsFixedFormat("%PDF%", 17)
  $doc.Close(0)
} finally {
  $word.Quit()
  [System.Runtime.Interopservices.Marshal]::ReleaseComObject($word) | Out-Null
}
'''


def export_pdf():
    ps = PS.replace("%DOCX%", OUT_DOCX).replace("%PDF%", OUT_PDF)
    f = os.path.join(tempfile.mkdtemp(prefix="sc_ps_"), "export.ps1")
    with open(f, "w", encoding="utf-8-sig") as fh:
        fh.write(ps)
    subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", f], check=True)
    print("saved", OUT_PDF)


if __name__ == "__main__":
    build()
    if "--pdf" in sys.argv:
        export_pdf()
