"""Génération de bulletins scolaires au format Microsoft Word (.docx) via python-docx."""

from __future__ import annotations

import io
from datetime import datetime
from pathlib import Path
from typing import Any

from academia.core.errors import DomainError


def _fmt_avg(value: float | None, suffix: str = "/20") -> str:
    if value is None:
        return "—"
    return f"{value:.2f}{suffix}"


def _set_cell_shading(cell: Any, hex_fill: str) -> None:
    from docx.oxml import parse_xml
    from docx.oxml.ns import nsdecls

    shading = parse_xml(f'<w:shd {nsdecls("w")} w:fill="{hex_fill}"/>')
    cell._tc.get_or_add_tcPr().append(shading)


def _set_cell_margins(cell: Any, top: int = 80, bottom: int = 80, left: int = 120, right: int = 120) -> None:
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn

    tcPr = cell._tc.get_or_add_tcPr()
    tcMar = OxmlElement("w:tcMar")
    for name, val in [("top", top), ("bottom", bottom), ("left", left), ("right", right)]:
        node = OxmlElement(f"w:{name}")
        node.set(qn("w:w"), str(val))
        node.set(qn("w:type"), "dxa")
        tcMar.append(node)
    tcPr.append(tcMar)


def render_report_card_docx_bytes(detail: dict[str, Any]) -> bytes:
    """Génère les octets Word (.docx) A4 d'un bulletin scolaire détaillé."""
    try:
        from docx import Document
        from docx.enum.table import WD_TABLE_ALIGNMENT, WD_ALIGN_VERTICAL
        from docx.enum.text import WD_ALIGN_PARAGRAPH
        from docx.shared import Mm, Pt, RGBColor
    except ImportError as exc:
        raise DomainError(
            "Le module 'python-docx' est requis pour l'export Word (.docx). Installez les dépendances avec : pip install -r requirements.txt"
        ) from exc

    doc = Document()
    section = doc.sections[0]
    section.page_width = Mm(210)
    section.page_height = Mm(297)
    section.top_margin = Mm(12)
    section.bottom_margin = Mm(14)
    section.left_margin = Mm(14)
    section.right_margin = Mm(14)

    normal_style = doc.styles["Normal"]
    normal_style.font.name = "Calibri"
    normal_style.font.size = Pt(10)

    school = detail.get("school", {})
    school_name = school.get("school_name") or "Établissement Académia"
    school_coords = " · ".join(
        part for part in [school.get("address"), school.get("phone"), school.get("email")] if part
    ) or "Bulletin scolaire officiel"

    # 1. En-tête institutionnel
    hdr_tbl = doc.add_table(rows=1, cols=2)
    hdr_tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    hdr_tbl.autofit = False
    c_left, c_right = hdr_tbl.rows[0].cells
    c_left.width = Mm(112)
    c_right.width = Mm(70)
    _set_cell_shading(c_left, "1E293B")
    _set_cell_shading(c_right, "1E293B")
    _set_cell_margins(c_left, top=140, bottom=140, left=160, right=120)
    _set_cell_margins(c_right, top=140, bottom=140, left=120, right=160)
    c_left.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
    c_right.vertical_alignment = WD_ALIGN_VERTICAL.CENTER

    p_l = c_left.paragraphs[0]
    p_l.paragraph_format.space_after = Pt(2)
    r_title = p_l.add_run(school_name)
    r_title.bold = True
    r_title.font.size = Pt(14)
    r_title.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
    p_l2 = c_left.add_paragraph()
    p_l2.paragraph_format.space_after = Pt(0)
    r_sub = p_l2.add_run(school_coords)
    r_sub.font.size = Pt(8.5)
    r_sub.font.color.rgb = RGBColor(0xCB, 0xD5, 0xE1)

    p_r = c_right.paragraphs[0]
    p_r.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    p_r.paragraph_format.space_after = Pt(2)
    r_b = p_r.add_run("BULLETIN SCOLAIRE")
    r_b.bold = True
    r_b.font.size = Pt(12.5)
    r_b.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
    p_r2 = c_right.add_paragraph()
    p_r2.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    p_r2.paragraph_format.space_after = Pt(0)
    r_term = p_r2.add_run(f"{detail['term_name']} — {detail['academic_year_name']}")
    r_term.font.size = Pt(9.5)
    r_term.font.color.rgb = RGBColor(0xE0, 0xE7, 0xFF)

    doc.add_paragraph().paragraph_format.space_after = Pt(4)

    # 2. Bloc Identité élève
    info_tbl = doc.add_table(rows=2, cols=2)
    info_tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    info_tbl.autofit = False
    info_tbl.style = "Table Grid"
    pairs = [
        ("Élève : ", detail["student_full_name"]),
        ("Classe : ", f"{detail['class_name']} ({detail['level_name']})"),
        ("Matricule : ", detail["matricule"]),
        (
            "Assiduité : ",
            f"Effectif {detail['total_students']}  ·  Absences : {detail['absences_count']}  ·  Retards : {detail['lates_count']}",
        ),
    ]
    for idx, (label, val) in enumerate(pairs):
        cell = info_tbl.rows[idx // 2].cells[idx % 2]
        cell.width = Mm(91)
        _set_cell_shading(cell, "F8FAFC")
        _set_cell_margins(cell, top=80, bottom=80, left=120, right=120)
        p = cell.paragraphs[0]
        p.paragraph_format.space_after = Pt(0)
        rl = p.add_run(label)
        rl.bold = True
        rl.font.size = Pt(9.5)
        rv = p.add_run(val)
        rv.font.size = Pt(9.5)

    doc.add_paragraph().paragraph_format.space_after = Pt(4)

    # 3. Tableau des matières
    subjects = detail.get("subjects", [])
    tbl = doc.add_table(rows=len(subjects) + 1, cols=5)
    tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    tbl.autofit = False
    tbl.style = "Table Grid"

    col_widths = [Mm(54), Mm(14), Mm(22), Mm(22), Mm(70)]
    headers = ["Matière & Enseignant", "Coef.", "Moy. Élève", "Moy. Classe", "Appréciation du professeur"]
    for c_idx, title in enumerate(headers):
        cell = tbl.rows[0].cells[c_idx]
        cell.width = col_widths[c_idx]
        _set_cell_shading(cell, "1E293B")
        _set_cell_margins(cell, top=90, bottom=90, left=90, right=90)
        p = cell.paragraphs[0]
        p.paragraph_format.space_after = Pt(0)
        if c_idx in {1, 2, 3}:
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        run = p.add_run(title)
        run.bold = True
        run.font.size = Pt(8.5)
        run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)

    for r_idx, sub in enumerate(subjects, start=1):
        row_cells = tbl.rows[r_idx].cells
        bg = "F8FAFC" if r_idx % 2 == 0 else "FFFFFF"
        for c_idx, w in enumerate(col_widths):
            row_cells[c_idx].width = w
            _set_cell_shading(row_cells[c_idx], bg)
            _set_cell_margins(row_cells[c_idx], top=70, bottom=70, left=90, right=90)
            row_cells[c_idx].vertical_alignment = WD_ALIGN_VERTICAL.CENTER

        # Col 0
        p0 = row_cells[0].paragraphs[0]
        p0.paragraph_format.space_after = Pt(1)
        rs = p0.add_run(sub["subject_name"])
        rs.bold = True
        rs.font.size = Pt(9)
        p0_t = row_cells[0].add_paragraph()
        p0_t.paragraph_format.space_after = Pt(0)
        rt = p0_t.add_run(sub.get("teacher_name") or "Non assigné")
        rt.font.size = Pt(7.5)
        rt.font.color.rgb = RGBColor(0x64, 0x74, 0x8B)

        # Col 1 Coef
        p1 = row_cells[1].paragraphs[0]
        p1.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p1.paragraph_format.space_after = Pt(0)
        rc = p1.add_run(f"{sub['coefficient']:g}")
        rc.font.size = Pt(9)

        # Col 2 Moyenne élève
        p2 = row_cells[2].paragraphs[0]
        p2.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p2.paragraph_format.space_after = Pt(0)
        avg_val = sub.get("subject_average")
        ra = p2.add_run(_fmt_avg(avg_val, ""))
        ra.bold = True
        ra.font.size = Pt(9.5)
        if avg_val is not None and avg_val < 10.0:
            ra.font.color.rgb = RGBColor(0xDC, 0x26, 0x26)

        # Col 3 Moyenne classe
        p3 = row_cells[3].paragraphs[0]
        p3.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p3.paragraph_format.space_after = Pt(0)
        rmc = p3.add_run(_fmt_avg(sub.get("class_subject_average"), ""))
        rmc.font.size = Pt(9)

        # Col 4 Appréciation
        p4 = row_cells[4].paragraphs[0]
        p4.paragraph_format.space_after = Pt(0)
        rrem = p4.add_run(sub.get("teacher_remark") or "—")
        rrem.font.size = Pt(8.5)

    doc.add_paragraph().paragraph_format.space_after = Pt(4)

    # 4. Synthèse générale
    sum_tbl = doc.add_table(rows=1, cols=4)
    sum_tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    sum_tbl.autofit = False
    sum_tbl.style = "Table Grid"
    sum_widths = [Mm(45.5), Mm(45.5), Mm(35), Mm(56)]
    rank_str = f"{detail['rank']}e / {detail['total_students']}" if detail.get("rank") else "—"
    gen_avg = detail.get("general_average")
    items = [
        ("Moyenne Générale", _fmt_avg(gen_avg), True),
        ("Moyenne de Classe", _fmt_avg(detail.get("class_average")), False),
        ("Rang", rank_str, False),
        ("Mention / Décision", detail.get("honor_mention") or "—", False),
    ]
    for idx, (lbl, val, is_gen) in enumerate(items):
        cell = sum_tbl.rows[0].cells[idx]
        cell.width = sum_widths[idx]
        _set_cell_shading(cell, "EEF2FF")
        _set_cell_margins(cell, top=100, bottom=100, left=80, right=80)
        p = cell.paragraphs[0]
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.space_after = Pt(2)
        rl = p.add_run(lbl)
        rl.bold = True
        rl.font.size = Pt(8.5)
        p2 = cell.add_paragraph()
        p2.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p2.paragraph_format.space_after = Pt(0)
        rv = p2.add_run(val)
        rv.bold = True
        rv.font.size = Pt(12 if is_gen else 10.5)
        if is_gen and gen_avg is not None:
            rv.font.color.rgb = (
                RGBColor(0x16, 0xA3, 0x4A) if gen_avg >= 10.0 else RGBColor(0xDC, 0x26, 0x26)
            )
        elif idx == 3:
            rv.font.color.rgb = RGBColor(0x4F, 0x46, 0xE5)

    doc.add_paragraph().paragraph_format.space_after = Pt(4)

    # 5. Appréciation du conseil de classe
    p_sec = doc.add_paragraph()
    p_sec.paragraph_format.space_after = Pt(3)
    rs = p_sec.add_run("Appréciation générale du conseil de classe")
    rs.bold = True
    rs.font.size = Pt(10)
    rs.font.color.rgb = RGBColor(0x1E, 0x29, 0x3B)

    c_tbl = doc.add_table(rows=1, cols=1)
    c_tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    c_tbl.autofit = False
    c_tbl.style = "Table Grid"
    ccell = c_tbl.rows[0].cells[0]
    ccell.width = Mm(182)
    _set_cell_margins(ccell, top=110, bottom=220, left=120, right=120)
    cp = ccell.paragraphs[0]
    cp.add_run(detail.get("council_remark") or "Aucune observation enregistrée.").font.size = Pt(9.5)

    doc.add_paragraph().paragraph_format.space_after = Pt(6)

    # 6. Pied de page
    f_tbl = doc.add_table(rows=1, cols=2)
    f_tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    f_tbl.autofit = False
    fl, fr = f_tbl.rows[0].cells
    fl.width = Mm(102)
    fr.width = Mm(80)
    status_label = "BULLETIN OFFICIEL VALIDÉ" if detail["status"] == "VALIDATED" else "BROUILLON NON VALIDÉ"
    p_fl = fl.paragraphs[0]
    r_st = p_fl.add_run(f"Statut : {status_label}")
    r_st.bold = True
    r_st.font.size = Pt(8.5)
    r_st.font.color.rgb = (
        RGBColor(0x16, 0xA3, 0x4A) if detail["status"] == "VALIDATED" else RGBColor(0xD9, 0x77, 0x06)
    )
    p_fl.add_run(f"\nÉdité le {datetime.now().strftime('%d/%m/%Y')}").font.size = Pt(8)

    p_fr = fr.paragraphs[0]
    p_fr.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    r_sig = p_fr.add_run("Le Chef d’Établissement\n\nSignature & Cachet")
    r_sig.font.size = Pt(8.5)

    out = io.BytesIO()
    doc.save(out)
    return out.getvalue()


def export_report_card_docx_to_path(detail: dict[str, Any], target_path: Path | str) -> Path:
    dest = Path(target_path)
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(render_report_card_docx_bytes(detail))
    return dest
