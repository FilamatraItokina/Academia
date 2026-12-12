"""Génération de bulletins scolaires au format PDF A4 via ReportLab."""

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


def render_report_card_pdf_bytes(detail: dict[str, Any]) -> bytes:
    """Génère les octets PDF A4 d'un bulletin scolaire détaillé."""
    try:
        from reportlab.lib import colors
        from reportlab.lib.enums import TA_CENTER, TA_LEFT, TA_RIGHT
        from reportlab.lib.pagesizes import A4
        from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
        from reportlab.lib.units import mm
        from reportlab.platypus import (
            Paragraph,
            SimpleDocTemplate,
            Spacer,
            Table,
            TableStyle,
        )
    except ImportError as exc:
        raise DomainError(
            "Le module 'reportlab' est requis pour l'export PDF. Installez les dépendances avec : pip install -r requirements.txt"
        ) from exc

    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=14 * mm,
        rightMargin=14 * mm,
        topMargin=12 * mm,
        bottomMargin=14 * mm,
        title=f"Bulletin - {detail['student_full_name']} - {detail['term_name']}",
        author=detail.get("school", {}).get("school_name", "Académia"),
    )

    styles = getSampleStyleSheet()
    navy = colors.HexColor("#1E293B")
    indigo = colors.HexColor("#4F46E5")
    slate_bg = colors.HexColor("#F8FAFC")
    border_col = colors.HexColor("#CBD5E1")
    red_col = colors.HexColor("#DC2626")
    green_col = colors.HexColor("#16A34A")
    muted_col = colors.HexColor("#475569")

    s_title = ParagraphStyle(
        "AcadHeaderTitle",
        parent=styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=15,
        textColor=colors.white,
        leading=18,
    )
    s_sub = ParagraphStyle(
        "AcadHeaderSub",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=9,
        textColor=colors.HexColor("#CBD5E1"),
        leading=12,
    )
    s_badge = ParagraphStyle(
        "AcadHeaderRight",
        parent=styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=13,
        textColor=colors.white,
        alignment=TA_RIGHT,
        leading=16,
    )
    s_badge_sub = ParagraphStyle(
        "AcadHeaderRightSub",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=9.5,
        textColor=colors.HexColor("#E0E7FF"),
        alignment=TA_RIGHT,
        leading=13,
    )
    s_cell = ParagraphStyle(
        "AcadCell",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=9,
        textColor=colors.HexColor("#0F172A"),
        leading=11.5,
    )
    s_cell_bold = ParagraphStyle(
        "AcadCellBold",
        parent=s_cell,
        fontName="Helvetica-Bold",
    )
    s_cell_center = ParagraphStyle("AcadCellCenter", parent=s_cell, alignment=TA_CENTER)
    s_cell_red = ParagraphStyle(
        "AcadCellRed",
        parent=s_cell_bold,
        alignment=TA_CENTER,
        textColor=red_col,
    )
    s_cell_th = ParagraphStyle(
        "AcadTH",
        parent=styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=8.5,
        textColor=colors.white,
        leading=11,
    )
    s_cell_th_center = ParagraphStyle("AcadTHCenter", parent=s_cell_th, alignment=TA_CENTER)
    s_section = ParagraphStyle(
        "AcadSection",
        parent=styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=10,
        textColor=navy,
        spaceBefore=4,
        spaceAfter=4,
    )
    s_footer = ParagraphStyle(
        "AcadFooter",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=8,
        textColor=muted_col,
        leading=11,
    )

    school = detail.get("school", {})
    school_name = school.get("school_name") or "Établissement Académia"
    school_coords = " · ".join(
        part for part in [school.get("address"), school.get("phone"), school.get("email")] if part
    ) or "Bulletin scolaire officiel"

    story: list[Any] = []

    # 1. En-tête institutionnel
    header_table = Table(
        [
            [
                [
                    Paragraph(school_name, s_title),
                    Paragraph(school_coords, s_sub),
                ],
                [
                    Paragraph("BULLETIN SCOLAIRE", s_badge),
                    Paragraph(f"{detail['term_name']} — {detail['academic_year_name']}", s_badge_sub),
                ],
            ]
        ],
        colWidths=[112 * mm, 70 * mm],
    )
    header_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), navy),
                ("LINEBELOW", (0, 0), (-1, -1), 2.5, indigo),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("LEFTPADDING", (0, 0), (-1, -1), 10),
                ("RIGHTPADDING", (0, 0), (-1, -1), 10),
                ("TOPPADDING", (0, 0), (-1, -1), 9),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 9),
            ]
        )
    )
    story.append(header_table)
    story.append(Spacer(1, 5 * mm))

    # 2. Bloc identité élève & assiduité
    info_rows = [
        [
            Paragraph(f"<b>Élève :</b> {detail['student_full_name']}", s_cell),
            Paragraph(f"<b>Classe :</b> {detail['class_name']} ({detail['level_name']})", s_cell),
        ],
        [
            Paragraph(f"<b>Matricule :</b> {detail['matricule']}", s_cell),
            Paragraph(
                f"<b>Effectif :</b> {detail['total_students']} élève(s)  ·  "
                f"<b>Absences :</b> {detail['absences_count']}  ·  <b>Retards :</b> {detail['lates_count']}",
                s_cell,
            ),
        ],
    ]
    info_table = Table(info_rows, colWidths=[91 * mm, 91 * mm])
    info_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), slate_bg),
                ("BOX", (0, 0), (-1, -1), 0.75, border_col),
                ("LEFTPADDING", (0, 0), (-1, -1), 8),
                ("RIGHTPADDING", (0, 0), (-1, -1), 8),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    story.append(info_table)
    story.append(Spacer(1, 4.5 * mm))

    # 3. Tableau des matières
    table_data: list[list[Any]] = [
        [
            Paragraph("Matière & Enseignant", s_cell_th),
            Paragraph("Coef.", s_cell_th_center),
            Paragraph("Moy. Élève", s_cell_th_center),
            Paragraph("Moy. Classe", s_cell_th_center),
            Paragraph("Appréciation du professeur", s_cell_th),
        ]
    ]
    for sub in detail.get("subjects", []):
        teacher_label = sub.get("teacher_name") or "Non assigné"
        subj_cell = Paragraph(
            f"<b>{sub['subject_name']}</b><br/><font size='7.5' color='#64748B'>{teacher_label}</font>",
            s_cell,
        )
        avg_val = sub.get("subject_average")
        avg_style = s_cell_red if (avg_val is not None and avg_val < 10.0) else (
            ParagraphStyle("AcadCellBoldCenter", parent=s_cell_bold, alignment=TA_CENTER)
        )
        table_data.append(
            [
                subj_cell,
                Paragraph(f"{sub['coefficient']:g}", s_cell_center),
                Paragraph(_fmt_avg(avg_val, ""), avg_style),
                Paragraph(_fmt_avg(sub.get("class_subject_average"), ""), s_cell_center),
                Paragraph(sub.get("teacher_remark") or "—", s_cell),
            ]
        )

    grades_table = Table(
        table_data,
        colWidths=[54 * mm, 14 * mm, 22 * mm, 22 * mm, 70 * mm],
        repeatRows=1,
    )
    ts_cmds: list[Any] = [
        ("BACKGROUND", (0, 0), (-1, 0), navy),
        ("GRID", (0, 0), (-1, -1), 0.5, border_col),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("LEFTPADDING", (0, 0), (-1, -1), 6),
        ("RIGHTPADDING", (0, 0), (-1, -1), 6),
        ("TOPPADDING", (0, 0), (-1, -1), 4.5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4.5),
    ]
    for row_idx in range(1, len(table_data)):
        if row_idx % 2 == 0:
            ts_cmds.append(("BACKGROUND", (0, row_idx), (-1, row_idx), slate_bg))
    grades_table.setStyle(TableStyle(ts_cmds))
    story.append(grades_table)
    story.append(Spacer(1, 5 * mm))

    # 4. Synthèse & Rang
    gen_avg = detail.get("general_average")
    gen_col = "#16A34A" if (gen_avg is not None and gen_avg >= 10.0) else ("#DC2626" if gen_avg is not None else "#1E293B")
    rank_str = f"{detail['rank']}e / {detail['total_students']}" if detail.get("rank") else "—"
    mention_str = detail.get("honor_mention") or "—"

    summary_table = Table(
        [
            [
                Paragraph(
                    f"<b>Moyenne Générale</b><br/><font size='13' color='{gen_col}'><b>{_fmt_avg(gen_avg)}</b></font>",
                    ParagraphStyle("Sum1", parent=s_cell, alignment=TA_CENTER, leading=15),
                ),
                Paragraph(
                    f"<b>Moyenne de Classe</b><br/><font size='11'><b>{_fmt_avg(detail.get('class_average'))}</b></font>",
                    ParagraphStyle("Sum2", parent=s_cell, alignment=TA_CENTER, leading=15),
                ),
                Paragraph(
                    f"<b>Rang</b><br/><font size='11'><b>{rank_str}</b></font>",
                    ParagraphStyle("Sum3", parent=s_cell, alignment=TA_CENTER, leading=15),
                ),
                Paragraph(
                    f"<b>Mention / Décision</b><br/><font size='10' color='#4F46E5'><b>{mention_str}</b></font>",
                    ParagraphStyle("Sum4", parent=s_cell, alignment=TA_CENTER, leading=15),
                ),
            ]
        ],
        colWidths=[45.5 * mm, 45.5 * mm, 35 * mm, 56 * mm],
    )
    summary_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#EEF2FF")),
                ("BOX", (0, 0), (-1, -1), 1.0, indigo),
                ("INNERGRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#C7D2FE")),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("TOPPADDING", (0, 0), (-1, -1), 6),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
            ]
        )
    )
    story.append(summary_table)
    story.append(Spacer(1, 4.5 * mm))

    # 5. Appréciation du conseil de classe
    story.append(Paragraph("Appréciation générale du conseil de classe", s_section))
    council_box = Table(
        [[Paragraph(detail.get("council_remark") or "Aucune observation enregistrée.", s_cell)]],
        colWidths=[182 * mm],
    )
    council_box.setStyle(
        TableStyle(
            [
                ("BOX", (0, 0), (-1, -1), 0.75, border_col),
                ("BACKGROUND", (0, 0), (-1, -1), colors.white),
                ("LEFTPADDING", (0, 0), (-1, -1), 8),
                ("RIGHTPADDING", (0, 0), (-1, -1), 8),
                ("TOPPADDING", (0, 0), (-1, -1), 7),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 14),
            ]
        )
    )
    story.append(council_box)
    story.append(Spacer(1, 6 * mm))

    # 6. Pied de page & signature
    status_label = "BULLETIN OFFICIEL VALIDÉ" if detail["status"] == "VALIDATED" else "BROUILLON NON VALIDÉ"
    status_hex = "#16A34A" if detail["status"] == "VALIDATED" else "#D97706"
    today_fr = datetime.now().strftime("%d/%m/%Y")
    footer_table = Table(
        [
            [
                Paragraph(
                    f"Statut : <font color='{status_hex}'><b>{status_label}</b></font><br/>Édité le {today_fr}",
                    s_footer,
                ),
                Paragraph(
                    "<b>Le Chef d’Établissement</b><br/><br/><i>Signature & Cachet</i>",
                    ParagraphStyle("Sig", parent=s_footer, alignment=TA_RIGHT),
                ),
            ]
        ],
        colWidths=[102 * mm, 80 * mm],
    )
    story.append(footer_table)

    doc.build(story)
    return buf.getvalue()


def export_report_card_pdf_to_path(detail: dict[str, Any], target_path: Path | str) -> Path:
    dest = Path(target_path)
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(render_report_card_pdf_bytes(detail))
    return dest
