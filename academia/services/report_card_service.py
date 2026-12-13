"""Service de génération, édition, validation, réouverture et export PDF/Word des bulletins."""

from __future__ import annotations

import io
import re
import sqlite3
import tempfile
import zipfile
from pathlib import Path
from typing import Any

from academia.config.rbac import RoleCode
from academia.core.errors import ConflictError, ForbiddenError, NotFoundError, ValidationError
from academia.core.session import ActorContext
from academia.db.connection import db_session, now_ms
from academia.documents.docx_exporter import export_report_card_docx_to_path
from academia.documents.pdf_exporter import export_report_card_pdf_to_path
from academia.services.audit_service import record_audit_event
from academia.services.grade_service import get_class_term_summary
from academia.services.settings_service import get_school_settings


def compute_honor_mention(general_average: float | None) -> str:
    if general_average is None:
        return ""
    if general_average >= 16.0:
        return "Félicitations du conseil"
    if general_average >= 14.0:
        return "Tableau d'honneur"
    if general_average >= 12.0:
        return "Encouragements"
    if general_average >= 10.0:
        return "Passage / Satisfaisant"
    return "Doit redoubler d'efforts"


def _can_manage_report_cards(actor: ActorContext) -> bool:
    return actor.has_permission("report_cards:manage") or bool(
        set(actor.role_codes) & {RoleCode.ADMIN, RoleCode.PRINCIPAL}
    )


def _safe_filename(text: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", text.strip())
    return cleaned.strip("_") or "bulletin"


def list_class_report_cards(
    class_id: int,
    term_id: int,
    db_path: Path | str | None = None,
) -> list[dict[str, Any]]:
    with db_session(db_path) as conn:
        rows = conn.execute(
            """
            SELECT rc.*,
                   s.matricule, s.first_name AS student_first_name, s.last_name AS student_last_name,
                   c.name AS class_name, tm.name AS term_name
            FROM report_cards rc
            INNER JOIN students s ON s.id = rc.student_id
            INNER JOIN classes c ON c.id = rc.class_id
            INNER JOIN terms tm ON tm.id = rc.term_id
            WHERE rc.class_id = ? AND rc.term_id = ?
            ORDER BY COALESCE(rc.rank, 9999) ASC, s.last_name ASC, s.first_name ASC
            """,
            (class_id, term_id),
        ).fetchall()
        out = []
        for r in rows:
            d = dict(r)
            d["general_average"] = float(d["general_average"]) if d["general_average"] is not None else None
            d["class_average"] = float(d["class_average"]) if d["class_average"] is not None else None
            d["student_full_name"] = f"{d['student_last_name']} {d['student_first_name']}".strip()
            out.append(d)
        return out


def generate_class_report_cards(
    class_id: int,
    term_id: int,
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    actor.require_permission("report_cards:manage")
    summary = get_class_term_summary(class_id, term_id, db_path)
    term = summary["term"]
    cls = summary["class_info"]

    with db_session(db_path) as conn:
        ay = conn.execute(
            "SELECT status FROM academic_years WHERE id = ?", (cls["academic_year_id"],)
        ).fetchone()
        if ay and ay["status"] == "CLOSED":
            raise ForbiddenError("Année scolaire clôturée : génération de bulletins impossible.")

        subject_meta = {s["class_subject_id"]: s for s in summary["subjects"]}
        ts = now_ms()
        generated = 0
        skipped_validated = 0

        for row in summary["rows"]:
            sid = row["student_id"]
            existing = conn.execute(
                "SELECT * FROM report_cards WHERE student_id = ? AND term_id = ?",
                (sid, term_id),
            ).fetchone()
            if existing and existing["status"] == "VALIDATED":
                skipped_validated += 1
                continue

            att_rows = conn.execute(
                """
                SELECT status FROM student_attendances
                WHERE student_id = ? AND attendance_date BETWEEN ? AND ?
                """,
                (sid, term["start_date"], term["end_date"]),
            ).fetchall()
            absences_cnt = sum(1 for a in att_rows if a["status"] == "ABSENT")
            lates_cnt = sum(1 for a in att_rows if a["status"] == "LATE")

            gen_avg_str = f"{row['general_average']:.2f}" if row["general_average"] is not None else None
            cls_avg_str = (
                f"{summary['class_general_average']:.2f}"
                if summary["class_general_average"] is not None
                else None
            )
            default_mention = compute_honor_mention(row["general_average"])

            if existing:
                rc_id = existing["id"]
                honor = existing["honor_mention"] or default_mention
                conn.execute(
                    """
                    UPDATE report_cards
                    SET class_id = ?, general_average = ?, class_average = ?, rank = ?,
                        total_students = ?, absences_count = ?, lates_count = ?,
                        honor_mention = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (
                        class_id,
                        gen_avg_str,
                        cls_avg_str,
                        row["rank"],
                        len(summary["rows"]),
                        absences_cnt,
                        lates_cnt,
                        honor,
                        ts,
                        rc_id,
                    ),
                )
            else:
                cur = conn.execute(
                    """
                    INSERT INTO report_cards
                    (student_id, class_id, term_id, general_average, class_average, rank, total_students,
                     absences_count, lates_count, honor_mention, council_remark, status, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', 'DRAFT', ?, ?)
                    """,
                    (
                        sid,
                        class_id,
                        term_id,
                        gen_avg_str,
                        cls_avg_str,
                        row["rank"],
                        len(summary["rows"]),
                        absences_cnt,
                        lates_cnt,
                        default_mention,
                        ts,
                        ts,
                    ),
                )
                rc_id = cur.lastrowid

            for cs_id, sub_avg in row["subject_averages"].items():
                meta = subject_meta[cs_id]
                s_avg_str = f"{sub_avg:.2f}" if sub_avg is not None else None
                cs_avg_str = (
                    f"{meta['class_average']:.2f}" if meta["class_average"] is not None else None
                )
                ex_rem = conn.execute(
                    "SELECT id FROM report_card_subject_remarks WHERE report_card_id = ? AND class_subject_id = ?",
                    (rc_id, cs_id),
                ).fetchone()
                if ex_rem:
                    conn.execute(
                        """
                        UPDATE report_card_subject_remarks
                        SET subject_average = ?, class_subject_average = ?, coefficient = ?, updated_at = ?
                        WHERE id = ?
                        """,
                        (s_avg_str, cs_avg_str, f"{meta['coefficient']:.1f}", ts, ex_rem["id"]),
                    )
                else:
                    conn.execute(
                        """
                        INSERT INTO report_card_subject_remarks
                        (report_card_id, class_subject_id, subject_average, class_subject_average, coefficient, teacher_remark, updated_at)
                        VALUES (?, ?, ?, ?, ?, '', ?)
                        """,
                        (rc_id, cs_id, s_avg_str, cs_avg_str, f"{meta['coefficient']:.1f}", ts),
                    )
            generated += 1

        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="REPORT_CARDS_GENERATED",
            entity_type="CLASS",
            entity_id=class_id,
            details={"term": term["name"], "generated": generated, "skipped_validated": skipped_validated},
        )
        return {"generated_count": generated, "skipped_validated": skipped_validated}


def get_report_card_detail(report_card_id: int, db_path: Path | str | None = None) -> dict[str, Any]:
    school = get_school_settings(db_path)
    with db_session(db_path) as conn:
        row = conn.execute(
            """
            SELECT rc.*,
                   s.matricule, s.first_name AS student_first_name, s.last_name AS student_last_name,
                   s.date_of_birth,
                   c.name AS class_name, l.name AS level_name,
                   tm.name AS term_name, ay.name AS academic_year_name, ay.status AS academic_year_status
            FROM report_cards rc
            INNER JOIN students s ON s.id = rc.student_id
            INNER JOIN classes c ON c.id = rc.class_id
            INNER JOIN levels l ON l.id = c.level_id
            INNER JOIN terms tm ON tm.id = rc.term_id
            INNER JOIN academic_years ay ON ay.id = tm.academic_year_id
            WHERE rc.id = ?
            """,
            (report_card_id,),
        ).fetchone()
        if not row:
            raise NotFoundError("Bulletin introuvable.")

        sub_rows = conn.execute(
            """
            SELECT rcsr.*, cs.teacher_id,
                   sub.code AS subject_code, sub.name AS subject_name,
                   t.first_name AS teacher_first_name, t.last_name AS teacher_last_name
            FROM report_card_subject_remarks rcsr
            INNER JOIN class_subjects cs ON cs.id = rcsr.class_subject_id
            INNER JOIN subjects sub ON sub.id = cs.subject_id
            LEFT JOIN teachers t ON t.id = cs.teacher_id
            WHERE rcsr.report_card_id = ?
            ORDER BY cs.is_optional ASC, sub.name ASC
            """,
            (report_card_id,),
        ).fetchall()

        subjects = []
        for sr in sub_rows:
            subjects.append(
                {
                    "id": sr["id"],
                    "class_subject_id": sr["class_subject_id"],
                    "subject_code": sr["subject_code"],
                    "subject_name": sr["subject_name"],
                    "teacher_id": sr["teacher_id"],
                    "teacher_name": (
                        f"{sr['teacher_last_name']} {sr['teacher_first_name']}".strip()
                        if sr["teacher_id"]
                        else None
                    ),
                    "coefficient": float(sr["coefficient"]),
                    "subject_average": float(sr["subject_average"]) if sr["subject_average"] is not None else None,
                    "class_subject_average": (
                        float(sr["class_subject_average"]) if sr["class_subject_average"] is not None else None
                    ),
                    "teacher_remark": sr["teacher_remark"],
                }
            )

        d = dict(row)
        d["general_average"] = float(d["general_average"]) if d["general_average"] is not None else None
        d["class_average"] = float(d["class_average"]) if d["class_average"] is not None else None
        d["student_full_name"] = f"{d['student_last_name']} {d['student_first_name']}".strip()
        d["subjects"] = subjects
        d["school"] = school
        return d


def update_report_card_remarks(
    report_card_id: int,
    data: dict[str, Any],
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    if not (_can_manage_report_cards(actor) or RoleCode.TEACHER in actor.role_codes):
        raise ForbiddenError("Vous n'êtes pas autorisé à modifier les appréciations de ce bulletin.")

    with db_session(db_path) as conn:
        rc = conn.execute(
            """
            SELECT rc.*, ay.status AS academic_year_status
            FROM report_cards rc
            INNER JOIN terms tm ON tm.id = rc.term_id
            INNER JOIN academic_years ay ON ay.id = tm.academic_year_id
            WHERE rc.id = ?
            """,
            (report_card_id,),
        ).fetchone()
        if not rc:
            raise NotFoundError("Bulletin introuvable.")
        if rc["academic_year_status"] == "CLOSED":
            raise ForbiddenError("Année scolaire clôturée : modification impossible.")
        if rc["status"] == "VALIDATED":
            raise ForbiddenError("Un bulletin validé ne peut plus être modifié. Réouvrez-le d'abord.")

        is_manager = _can_manage_report_cards(actor)
        teacher_row = conn.execute(
            "SELECT id FROM teachers WHERE user_id = ? OR LOWER(email) = ? LIMIT 1",
            (actor.id, actor.email.lower()),
        ).fetchone()
        actor_teacher_id = teacher_row["id"] if teacher_row else None

        ts = now_ms()
        if is_manager:
            honor = str(data.get("honor_mention", rc["honor_mention"])).strip()
            council = str(data.get("council_remark", rc["council_remark"])).strip()
            conn.execute(
                "UPDATE report_cards SET honor_mention = ?, council_remark = ?, updated_at = ? WHERE id = ?",
                (honor, council, ts, report_card_id),
            )

        for rem_item in data.get("subject_remarks", []):
            cs_id = int(rem_item["class_subject_id"])
            remark_text = str(rem_item.get("teacher_remark", "")).strip()
            if not is_manager:
                cs = conn.execute(
                    "SELECT teacher_id FROM class_subjects WHERE id = ?", (cs_id,)
                ).fetchone()
                if not cs or actor_teacher_id is None or cs["teacher_id"] != actor_teacher_id:
                    raise ForbiddenError("Vous ne pouvez modifier que les appréciations de vos propres matières.")
            conn.execute(
                """
                UPDATE report_card_subject_remarks
                SET teacher_remark = ?, updated_at = ?
                WHERE report_card_id = ? AND class_subject_id = ?
                """,
                (remark_text, ts, report_card_id, cs_id),
            )

        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="REPORT_CARD_REMARKS_UPDATED",
            entity_type="REPORT_CARD",
            entity_id=report_card_id,
            details={"is_manager": is_manager},
        )
    return get_report_card_detail(report_card_id, db_path)


def validate_report_card(
    report_card_id: int,
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    actor.require_permission("report_cards:manage")
    with db_session(db_path) as conn:
        rc = conn.execute("SELECT * FROM report_cards WHERE id = ?", (report_card_id,)).fetchone()
        if not rc:
            raise NotFoundError("Bulletin introuvable.")
        ts = now_ms()
        conn.execute(
            "UPDATE report_cards SET status = 'VALIDATED', validated_by_user_id = ?, validated_at = ?, updated_at = ? WHERE id = ?",
            (actor.id, ts, ts, report_card_id),
        )
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="REPORT_CARD_VALIDATED",
            entity_type="REPORT_CARD",
            entity_id=report_card_id,
        )
    return get_report_card_detail(report_card_id, db_path)


def reopen_report_card(
    report_card_id: int,
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    actor.require_permission("report_cards:manage")
    with db_session(db_path) as conn:
        rc = conn.execute(
            """
            SELECT rc.*, ay.status AS academic_year_status
            FROM report_cards rc
            INNER JOIN terms tm ON tm.id = rc.term_id
            INNER JOIN academic_years ay ON ay.id = tm.academic_year_id
            WHERE rc.id = ?
            """,
            (report_card_id,),
        ).fetchone()
        if not rc:
            raise NotFoundError("Bulletin introuvable.")
        if rc["academic_year_status"] == "CLOSED":
            raise ForbiddenError("Année scolaire clôturée : réouverture du bulletin impossible.")
        conn.execute(
            "UPDATE report_cards SET status = 'DRAFT', validated_by_user_id = NULL, validated_at = NULL, updated_at = ? WHERE id = ?",
            (now_ms(), report_card_id),
        )
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="REPORT_CARD_REOPENED",
            entity_type="REPORT_CARD",
            entity_id=report_card_id,
        )
    return get_report_card_detail(report_card_id, db_path)


def validate_all_class_report_cards(
    class_id: int,
    term_id: int,
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> int:
    actor.require_permission("report_cards:manage")
    with db_session(db_path) as conn:
        ts = now_ms()
        cur = conn.execute(
            """
            UPDATE report_cards
            SET status = 'VALIDATED', validated_by_user_id = ?, validated_at = ?, updated_at = ?
            WHERE class_id = ? AND term_id = ? AND status = 'DRAFT'
            """,
            (actor.id, ts, ts, class_id, term_id),
        )
        count = cur.rowcount
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="REPORT_CARDS_VALIDATED_ALL",
            entity_type="CLASS",
            entity_id=class_id,
            details={"term_id": term_id, "validated_count": count},
        )
        return count


def delete_report_card(
    report_card_id: int,
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> None:
    actor.require_permission("report_cards:manage")
    with db_session(db_path) as conn:
        rc = conn.execute("SELECT * FROM report_cards WHERE id = ?", (report_card_id,)).fetchone()
        if not rc:
            raise NotFoundError("Bulletin introuvable.")
        if rc["status"] == "VALIDATED":
            raise ConflictError("Impossible de supprimer un bulletin validé. Réouvrez-le d'abord en brouillon.")
        conn.execute("DELETE FROM report_cards WHERE id = ?", (report_card_id,))
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="REPORT_CARD_DELETED",
            entity_type="REPORT_CARD",
            entity_id=report_card_id,
        )


def list_my_validated_report_cards(
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> list[dict[str, Any]]:
    with db_session(db_path) as conn:
        student_ids: list[int] = []
        if RoleCode.STUDENT in actor.role_codes:
            st = conn.execute(
                "SELECT id FROM students WHERE user_id = ? OR LOWER(email) = ? LIMIT 1",
                (actor.id, actor.email.lower()),
            ).fetchone()
            if st:
                student_ids.append(st["id"])
        if RoleCode.PARENT in actor.role_codes:
            grd = conn.execute(
                "SELECT id FROM guardians WHERE user_id = ? OR LOWER(email) = ? LIMIT 1",
                (actor.id, actor.email.lower()),
            ).fetchone()
            if grd:
                student_ids.extend(
                    r["student_id"]
                    for r in conn.execute(
                        "SELECT student_id FROM student_guardians WHERE guardian_id = ?", (grd["id"],)
                    ).fetchall()
                )
        if not student_ids:
            return []
        ph = ",".join("?" for _ in student_ids)
        rows = conn.execute(
            f"""
            SELECT rc.*, s.matricule, s.first_name AS student_first_name, s.last_name AS student_last_name,
                   c.name AS class_name, tm.name AS term_name, ay.name AS academic_year_name
            FROM report_cards rc
            INNER JOIN students s ON s.id = rc.student_id
            INNER JOIN classes c ON c.id = rc.class_id
            INNER JOIN terms tm ON tm.id = rc.term_id
            INNER JOIN academic_years ay ON ay.id = tm.academic_year_id
            WHERE rc.student_id IN ({ph}) AND rc.status = 'VALIDATED'
            ORDER BY ay.start_date DESC, tm.order_index DESC
            """,
            tuple(student_ids),
        ).fetchall()
        out = []
        for r in rows:
            d = dict(r)
            d["general_average"] = float(d["general_average"]) if d["general_average"] is not None else None
            d["student_full_name"] = f"{d['student_last_name']} {d['student_first_name']}".strip()
            out.append(d)
        return out


def export_single_report_card(
    report_card_id: int,
    target_path: Path | str,
    fmt: str,
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> Path:
    actor.require_permission("report_cards:read")
    detail = get_report_card_detail(report_card_id, db_path)
    fmt_clean = fmt.lower().strip()
    if fmt_clean == "pdf":
        out = export_report_card_pdf_to_path(detail, target_path)
    elif fmt_clean in {"docx", "word"}:
        out = export_report_card_docx_to_path(detail, target_path)
    else:
        raise ValidationError(f"Format d'export non supporté : {fmt}")

    with db_session(db_path) as conn:
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="REPORT_CARD_EXPORTED",
            entity_type="REPORT_CARD",
            entity_id=report_card_id,
            details={"format": fmt_clean, "path": str(out)},
        )
    return out


def export_class_report_cards_batch(
    class_id: int,
    term_id: int,
    output_dir: Path | str,
    fmt: str,
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> list[Path]:
    actor.require_permission("report_cards:read")
    cards = list_class_report_cards(class_id, term_id, db_path)
    if not cards:
        raise ValidationError("Aucun bulletin généré pour cette classe et cette période.")

    fmt_clean = fmt.lower().strip()
    if fmt_clean not in {"pdf", "docx", "word"}:
        raise ValidationError("Format d'export invalide (pdf ou docx).")
    ext = "pdf" if fmt_clean == "pdf" else "docx"

    folder = Path(output_dir)
    folder.mkdir(parents=True, exist_ok=True)
    exported_paths: list[Path] = []
    for c in cards:
        detail = get_report_card_detail(c["id"], db_path)
        fname = f"Bulletin_{_safe_filename(detail['class_name'])}_{_safe_filename(detail['matricule'])}_{_safe_filename(detail['student_last_name'])}.{ext}"
        dest = folder / fname
        if ext == "pdf":
            export_report_card_pdf_to_path(detail, dest)
        else:
            export_report_card_docx_to_path(detail, dest)
        exported_paths.append(dest)

    with db_session(db_path) as conn:
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="REPORT_CARDS_BATCH_EXPORTED",
            entity_type="CLASS",
            entity_id=class_id,
            details={"format": ext, "count": len(exported_paths), "dir": str(folder)},
        )
    return exported_paths


def export_class_report_cards_zip(
    class_id: int,
    term_id: int,
    fmt: str,
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> tuple[bytes, str, int]:
    fmt_clean = fmt.lower().strip()
    ext = "pdf" if fmt_clean == "pdf" else "docx"
    with tempfile.TemporaryDirectory() as tmpdir:
        paths = export_class_report_cards_batch(
            class_id=class_id,
            term_id=term_id,
            output_dir=tmpdir,
            fmt=ext,
            actor=actor,
            db_path=db_path,
        )
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            for p in paths:
                zf.write(p, arcname=p.name)
        archive_name = f"bulletins_classe_{class_id}_periode_{term_id}_{ext}.zip"
        return buf.getvalue(), archive_name, len(paths)
