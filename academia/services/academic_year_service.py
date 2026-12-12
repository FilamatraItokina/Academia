"""Service de gestion des années scolaires (activation, clôture, réouverture, suppression, duplication) et des périodes."""

from __future__ import annotations

import calendar
import re
import sqlite3
from datetime import date, timedelta
from pathlib import Path
from typing import Any

from academia.core.errors import ConflictError, ForbiddenError, NotFoundError, ValidationError
from academia.core.security import is_valid_iso_date
from academia.core.session import ActorContext
from academia.db.connection import db_session, now_ms
from academia.services.audit_service import record_audit_event


def _shift_iso_date_by_years(iso_date: str, years_delta: int = 1) -> str:
    try:
        y, m, d = (int(p) for p in iso_date.split("-"))
    except ValueError:
        return iso_date
    target_year = y + years_delta
    max_day = calendar.monthrange(target_year, m)[1]
    return f"{target_year:04d}-{m:02d}-{min(d, max_day):02d}"


def suggest_next_academic_year_name(current_name: str) -> str:
    m = re.search(r"(\d{4})\s*[-/]\s*(\d{4})", current_name)
    if m:
        return f"{int(m.group(1)) + 1}-{int(m.group(2)) + 1}"
    return f"{current_name} (suite)"


def generate_periods_for_year(
    start_date: str,
    end_date: str,
    mode: str,
) -> list[dict[str, Any]]:
    if mode == "NONE":
        return []
    count = 3 if mode == "TRIMESTER" else 2
    label = "Trimestre" if mode == "TRIMESTER" else "Semestre"
    start_d = date.fromisoformat(start_date)
    end_d = date.fromisoformat(end_date)
    total_days = max(count, (end_d - start_d).days)
    slice_days = total_days // count

    periods = []
    for i in range(count):
        p_start = start_d + timedelta(days=i * slice_days)
        p_end = end_d if i == count - 1 else start_d + timedelta(days=(i + 1) * slice_days - 1)
        if p_end <= p_start:
            p_end = p_start + timedelta(days=1)
        periods.append(
            {
                "name": f"{label} {i + 1}",
                "term_type": mode,
                "order_index": i + 1,
                "start_date": p_start.isoformat(),
                "end_date": p_end.isoformat(),
                "is_current": i == 0,
            }
        )
    return periods


def _validate_term_dates(
    year: dict[str, Any],
    start_date: str,
    end_date: str,
    existing_terms: list[dict[str, Any]],
    exclude_term_id: int | None = None,
) -> None:
    if start_date >= end_date:
        raise ValidationError("La date de fin doit être postérieure à la date de début.")
    if start_date < year["start_date"] or end_date > year["end_date"]:
        raise ValidationError(
            f"Les dates de la période doivent être comprises entre le {year['start_date']} et le {year['end_date']}."
        )
    for other in existing_terms:
        if exclude_term_id is not None and other["id"] == exclude_term_id:
            continue
        if start_date <= other["end_date"] and end_date >= other["start_date"]:
            raise ConflictError(
                f"Les dates chevauchent la période existante « {other['name']} » ({other['start_date']} au {other['end_date']})."
            )


def _hydrate_academic_year(conn: sqlite3.Connection, row: sqlite3.Row) -> dict[str, Any]:
    year_id = row["id"]
    term_rows = conn.execute(
        "SELECT * FROM terms WHERE academic_year_id = ? ORDER BY order_index ASC",
        (year_id,),
    ).fetchall()
    classes_count = conn.execute(
        "SELECT COUNT(*) FROM classes WHERE academic_year_id = ?", (year_id,)
    ).fetchone()[0]
    enrollments_count = conn.execute(
        "SELECT COUNT(*) FROM enrollments WHERE academic_year_id = ?", (year_id,)
    ).fetchone()[0]
    attendance_count = conn.execute(
        "SELECT COUNT(*) FROM student_attendances WHERE academic_year_id = ?", (year_id,)
    ).fetchone()[0]
    term_ids = [t["id"] for t in term_rows]
    assessments_count = 0
    report_cards_count = 0
    if term_ids:
        ph = ",".join("?" for _ in term_ids)
        assessments_count = conn.execute(
            f"SELECT COUNT(*) FROM assessments WHERE term_id IN ({ph})", tuple(term_ids)
        ).fetchone()[0]
        report_cards_count = conn.execute(
            f"SELECT COUNT(*) FROM report_cards WHERE term_id IN ({ph})", tuple(term_ids)
        ).fetchone()[0]

    return {
        "id": row["id"],
        "name": row["name"],
        "start_date": row["start_date"],
        "end_date": row["end_date"],
        "status": row["status"],
        "closed_at": row["closed_at"],
        "terms": [
            {
                "id": t["id"],
                "academic_year_id": t["academic_year_id"],
                "name": t["name"],
                "term_type": t["term_type"],
                "order_index": t["order_index"],
                "start_date": t["start_date"],
                "end_date": t["end_date"],
                "is_current": bool(t["is_current"]),
            }
            for t in term_rows
        ],
        "stats": {
            "classes_count": classes_count,
            "enrollments_count": enrollments_count,
            "assessments_count": assessments_count,
            "report_cards_count": report_cards_count,
            "attendance_count": attendance_count,
        },
    }


def list_academic_years(db_path: Path | str | None = None) -> list[dict[str, Any]]:
    with db_session(db_path) as conn:
        rows = conn.execute(
            "SELECT * FROM academic_years ORDER BY start_date DESC, id DESC"
        ).fetchall()
        return [_hydrate_academic_year(conn, r) for r in rows]


def get_active_year_and_term(db_path: Path | str | None = None) -> tuple[dict[str, Any] | None, dict[str, Any] | None]:
    years = list_academic_years(db_path)
    active = next((y for y in years if y["status"] == "ACTIVE"), None)
    if not active:
        return None, None
    current_term = next((t for t in active["terms"] if t["is_current"]), None)
    return active, current_term


def create_academic_year(
    data: dict[str, Any],
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    actor.require_permission("academic_years:manage")
    name = str(data.get("name", "")).strip()
    start_date = str(data.get("start_date", "")).strip()
    end_date = str(data.get("end_date", "")).strip()
    auto_mode = str(data.get("auto_generate_periods", "TRIMESTER")).strip()
    if len(name) < 4:
        raise ValidationError("Le libellé de l'année scolaire doit contenir au moins 4 caractères.")
    if not is_valid_iso_date(start_date) or not is_valid_iso_date(end_date):
        raise ValidationError("Format de date attendu : AAAA-MM-JJ.")
    if start_date >= end_date:
        raise ValidationError("La date de fin doit être postérieure à la date de début.")
    if auto_mode not in {"TRIMESTER", "SEMESTER", "NONE"}:
        raise ValidationError("Mode de génération des périodes invalide.")

    initial_terms = generate_periods_for_year(start_date, end_date, auto_mode)

    with db_session(db_path) as conn:
        dup = conn.execute("SELECT id FROM academic_years WHERE name = ?", (name,)).fetchone()
        if dup:
            raise ConflictError(f"L’année scolaire « {name} » existe déjà.")
        ts = now_ms()
        cur = conn.execute(
            """
            INSERT INTO academic_years (name, start_date, end_date, status, created_at, updated_at)
            VALUES (?, ?, ?, 'DRAFT', ?, ?)
            """,
            (name, start_date, end_date, ts, ts),
        )
        year_id = cur.lastrowid
        for t in initial_terms:
            conn.execute(
                """
                INSERT INTO terms
                (academic_year_id, name, term_type, order_index, start_date, end_date, is_current, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    year_id,
                    t["name"],
                    t["term_type"],
                    t["order_index"],
                    t["start_date"],
                    t["end_date"],
                    1 if t["is_current"] else 0,
                    ts,
                    ts,
                ),
            )
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="ACADEMIC_YEAR_CREATED",
            entity_type="academic_year",
            entity_id=year_id,
            details={"name": name, "terms_count": len(initial_terms)},
        )
        row = conn.execute("SELECT * FROM academic_years WHERE id = ?", (year_id,)).fetchone()
        return _hydrate_academic_year(conn, row)


def update_academic_year(
    year_id: int,
    data: dict[str, Any],
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    actor.require_permission("academic_years:manage")
    with db_session(db_path) as conn:
        row = conn.execute("SELECT * FROM academic_years WHERE id = ?", (year_id,)).fetchone()
        if not row:
            raise NotFoundError("Année scolaire introuvable.")
        year = _hydrate_academic_year(conn, row)
        if year["status"] == "CLOSED":
            raise ForbiddenError(
                "Une année scolaire clôturée ne peut pas être modifiée directement. Réouvrez-la d’abord."
            )

        name = str(data.get("name", year["name"])).strip()
        start_date = str(data.get("start_date", year["start_date"])).strip()
        end_date = str(data.get("end_date", year["end_date"])).strip()
        if not is_valid_iso_date(start_date) or not is_valid_iso_date(end_date) or start_date >= end_date:
            raise ValidationError("Les dates de l'année scolaire sont invalides.")
        for t in year["terms"]:
            if t["start_date"] < start_date or t["end_date"] > end_date:
                raise ConflictError(
                    f"La période « {t['name']} » ({t['start_date']} – {t['end_date']}) sortirait des nouvelles bornes."
                )
        if name != year["name"]:
            dup = conn.execute("SELECT id FROM academic_years WHERE name = ?", (name,)).fetchone()
            if dup:
                raise ConflictError(f"L’année scolaire « {name} » existe déjà.")

        conn.execute(
            "UPDATE academic_years SET name = ?, start_date = ?, end_date = ?, updated_at = ? WHERE id = ?",
            (name, start_date, end_date, now_ms(), year_id),
        )
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="ACADEMIC_YEAR_UPDATED",
            entity_type="academic_year",
            entity_id=year_id,
            details={"name": name, "start_date": start_date, "end_date": end_date},
        )
        updated = conn.execute("SELECT * FROM academic_years WHERE id = ?", (year_id,)).fetchone()
        return _hydrate_academic_year(conn, updated)


def activate_academic_year(
    year_id: int,
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    actor.require_permission("academic_years:manage")
    with db_session(db_path) as conn:
        row = conn.execute("SELECT * FROM academic_years WHERE id = ?", (year_id,)).fetchone()
        if not row:
            raise NotFoundError("Année scolaire introuvable.")
        if row["status"] == "CLOSED":
            raise ForbiddenError(
                "Cette année scolaire est clôturée. Utilisez la réouverture pour la remettre en service."
            )
        ts = now_ms()
        conn.execute(
            "UPDATE academic_years SET status = 'DRAFT', updated_at = ? WHERE status = 'ACTIVE' AND id != ?",
            (ts, year_id),
        )
        conn.execute(
            "UPDATE academic_years SET status = 'ACTIVE', closed_at = NULL, updated_at = ? WHERE id = ?",
            (ts, year_id),
        )
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="ACADEMIC_YEAR_ACTIVATED",
            entity_type="academic_year",
            entity_id=year_id,
            details={"name": row["name"]},
        )
        updated = conn.execute("SELECT * FROM academic_years WHERE id = ?", (year_id,)).fetchone()
        return _hydrate_academic_year(conn, updated)


def close_academic_year(
    year_id: int,
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    actor.require_permission("academic_years:manage")
    with db_session(db_path) as conn:
        row = conn.execute("SELECT * FROM academic_years WHERE id = ?", (year_id,)).fetchone()
        if not row:
            raise NotFoundError("Année scolaire introuvable.")
        ts = now_ms()
        conn.execute(
            "UPDATE academic_years SET status = 'CLOSED', closed_at = ?, updated_at = ? WHERE id = ?",
            (ts, ts, year_id),
        )
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="ACADEMIC_YEAR_CLOSED",
            entity_type="academic_year",
            entity_id=year_id,
            details={"name": row["name"]},
        )
        updated = conn.execute("SELECT * FROM academic_years WHERE id = ?", (year_id,)).fetchone()
        return _hydrate_academic_year(conn, updated)


def reopen_academic_year(
    year_id: int,
    target_status: str,
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    actor.require_permission("academic_years:manage")
    if target_status not in {"DRAFT", "ACTIVE"}:
        raise ValidationError("Statut cible invalide (DRAFT ou ACTIVE).")
    with db_session(db_path) as conn:
        row = conn.execute("SELECT * FROM academic_years WHERE id = ?", (year_id,)).fetchone()
        if not row:
            raise NotFoundError("Année scolaire introuvable.")
        if row["status"] != "CLOSED":
            raise ValidationError("Seule une année scolaire clôturée peut être réouverte.")
        ts = now_ms()
        if target_status == "ACTIVE":
            conn.execute(
                "UPDATE academic_years SET status = 'DRAFT', updated_at = ? WHERE status = 'ACTIVE' AND id != ?",
                (ts, year_id),
            )
        conn.execute(
            "UPDATE academic_years SET status = ?, closed_at = NULL, updated_at = ? WHERE id = ?",
            (target_status, ts, year_id),
        )
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="ACADEMIC_YEAR_REOPENED",
            entity_type="academic_year",
            entity_id=year_id,
            details={"name": row["name"], "target_status": target_status},
        )
        updated = conn.execute("SELECT * FROM academic_years WHERE id = ?", (year_id,)).fetchone()
        return _hydrate_academic_year(conn, updated)


def delete_academic_year(
    year_id: int,
    force: bool,
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> None:
    actor.require_permission("academic_years:manage")
    with db_session(db_path) as conn:
        row = conn.execute("SELECT * FROM academic_years WHERE id = ?", (year_id,)).fetchone()
        if not row:
            raise NotFoundError("Année scolaire introuvable.")
        year = _hydrate_academic_year(conn, row)
        if year["status"] == "ACTIVE":
            raise ConflictError(
                "Impossible de supprimer l’année scolaire active en cours. Clôturez-la ou activez une autre année d’abord."
            )
        stats = year["stats"]
        total_linked = (
            stats["classes_count"]
            + stats["enrollments_count"]
            + stats["assessments_count"]
            + stats["report_cards_count"]
            + stats["attendance_count"]
        )
        if total_linked > 0 and not force:
            raise ConflictError(
                f"Cette année contient des données liées ({stats['classes_count']} classe(s), {stats['enrollments_count']} inscription(s), {stats['assessments_count']} évaluation(s), {stats['report_cards_count']} bulletin(s)). Confirmez la suppression complète pour tout effacer."
            )

        # Suppression ordonnée pour respecter ON DELETE RESTRICT sur academic_year_id / term_id
        term_ids = [t["id"] for t in year["terms"]]
        if term_ids:
            ph = ",".join("?" for _ in term_ids)
            conn.execute(f"DELETE FROM report_cards WHERE term_id IN ({ph})", tuple(term_ids))
            conn.execute(f"DELETE FROM assessments WHERE term_id IN ({ph})", tuple(term_ids))
        conn.execute("DELETE FROM student_attendances WHERE academic_year_id = ?", (year_id,))
        conn.execute("DELETE FROM enrollments WHERE academic_year_id = ?", (year_id,))
        conn.execute("DELETE FROM classes WHERE academic_year_id = ?", (year_id,))
        conn.execute("DELETE FROM academic_years WHERE id = ?", (year_id,))

        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="ACADEMIC_YEAR_DELETED",
            entity_type="academic_year",
            entity_id=year_id,
            details={"name": year["name"], "force": force, "stats": stats},
        )


def duplicate_academic_year(
    source_year_id: int,
    data: dict[str, Any],
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    actor.require_permission("academic_years:manage")
    name = str(data.get("name", "")).strip()
    start_date = str(data.get("start_date", "")).strip()
    end_date = str(data.get("end_date", "")).strip()
    period_mode = str(data.get("period_mode", "COPY_SHIFTED")).strip()
    copy_classes = bool(data.get("copy_classes", True))
    copy_curriculum = bool(data.get("copy_curriculum", True)) and copy_classes

    if len(name) < 4 or not is_valid_iso_date(start_date) or not is_valid_iso_date(end_date) or start_date >= end_date:
        raise ValidationError("Paramètres de duplication invalides.")

    with db_session(db_path) as conn:
        src_row = conn.execute("SELECT * FROM academic_years WHERE id = ?", (source_year_id,)).fetchone()
        if not src_row:
            raise NotFoundError("Année scolaire source introuvable.")
        src = _hydrate_academic_year(conn, src_row)

        if conn.execute("SELECT id FROM academic_years WHERE name = ?", (name,)).fetchone():
            raise ConflictError(f"L’année scolaire « {name} » existe déjà.")

        if period_mode == "COPY_SHIFTED":
            if src["terms"]:
                try:
                    years_delta = int(start_date[:4]) - int(src["start_date"][:4])
                except ValueError:
                    years_delta = 1
                initial_terms = []
                for idx, t in enumerate(src["terms"]):
                    s = max(start_date, _shift_iso_date_by_years(t["start_date"], years_delta))
                    e = min(end_date, _shift_iso_date_by_years(t["end_date"], years_delta))
                    if s >= e:
                        raise ValidationError(
                            f"Impossible de transposer la période « {t['name']} ». Choisissez Trimestres ou Semestres."
                        )
                    initial_terms.append(
                        {
                            "name": t["name"],
                            "term_type": t["term_type"],
                            "order_index": t["order_index"],
                            "start_date": s,
                            "end_date": e,
                            "is_current": idx == 0,
                        }
                    )
            else:
                initial_terms = generate_periods_for_year(start_date, end_date, "TRIMESTER")
        else:
            initial_terms = generate_periods_for_year(start_date, end_date, period_mode)

        ts = now_ms()
        cur = conn.execute(
            """
            INSERT INTO academic_years (name, start_date, end_date, status, created_at, updated_at)
            VALUES (?, ?, ?, 'DRAFT', ?, ?)
            """,
            (name, start_date, end_date, ts, ts),
        )
        new_year_id = cur.lastrowid
        for t in initial_terms:
            conn.execute(
                """
                INSERT INTO terms
                (academic_year_id, name, term_type, order_index, start_date, end_date, is_current, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    new_year_id,
                    t["name"],
                    t["term_type"],
                    t["order_index"],
                    t["start_date"],
                    t["end_date"],
                    1 if t["is_current"] else 0,
                    ts,
                    ts,
                ),
            )

        copied_classes = 0
        copied_subjects = 0
        if copy_classes:
            src_classes = conn.execute(
                "SELECT * FROM classes WHERE academic_year_id = ? AND is_archived = 0",
                (source_year_id,),
            ).fetchall()
            for cls in src_classes:
                cur_c = conn.execute(
                    """
                    INSERT INTO classes
                    (name, academic_year_id, level_id, series_id, classroom_id, capacity, is_archived, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)
                    """,
                    (
                        cls["name"],
                        new_year_id,
                        cls["level_id"],
                        cls["series_id"],
                        cls["classroom_id"],
                        cls["capacity"],
                        ts,
                        ts,
                    ),
                )
                new_cls_id = cur_c.lastrowid
                copied_classes += 1
                if copy_curriculum:
                    cs_rows = conn.execute(
                        "SELECT * FROM class_subjects WHERE class_id = ?", (cls["id"],)
                    ).fetchall()
                    for cs in cs_rows:
                        conn.execute(
                            """
                            INSERT INTO class_subjects
                            (class_id, subject_id, teacher_id, coefficient, weekly_hours, is_optional, created_at, updated_at)
                            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                            """,
                            (
                                new_cls_id,
                                cs["subject_id"],
                                cs["teacher_id"],
                                cs["coefficient"],
                                cs["weekly_hours"],
                                cs["is_optional"],
                                ts,
                                ts,
                            ),
                        )
                        copied_subjects += 1

        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="ACADEMIC_YEAR_DUPLICATED",
            entity_type="academic_year",
            entity_id=new_year_id,
            details={
                "source": src["name"],
                "target": name,
                "copied_classes": copied_classes,
                "copied_subjects": copied_subjects,
            },
        )
        new_row = conn.execute("SELECT * FROM academic_years WHERE id = ?", (new_year_id,)).fetchone()
        return {
            "year": _hydrate_academic_year(conn, new_row),
            "copied_classes_count": copied_classes,
            "copied_subjects_count": copied_subjects,
        }


def add_term(
    academic_year_id: int,
    data: dict[str, Any],
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    actor.require_permission("academic_years:manage")
    name = str(data.get("name", "")).strip()
    term_type = str(data.get("term_type", "TRIMESTER")).strip()
    start_date = str(data.get("start_date", "")).strip()
    end_date = str(data.get("end_date", "")).strip()
    order_index = int(data.get("order_index", 1))
    is_current = bool(data.get("is_current", False))

    if len(name) < 2:
        raise ValidationError("Le nom de la période est requis.")
    if not is_valid_iso_date(start_date) or not is_valid_iso_date(end_date):
        raise ValidationError("Format de date attendu : AAAA-MM-JJ.")

    with db_session(db_path) as conn:
        row = conn.execute("SELECT * FROM academic_years WHERE id = ?", (academic_year_id,)).fetchone()
        if not row:
            raise NotFoundError("Année scolaire introuvable.")
        year = _hydrate_academic_year(conn, row)
        if year["status"] == "CLOSED":
            raise ForbiddenError("Impossible d’ajouter une période à une année clôturée.")
        if any(t["order_index"] == order_index for t in year["terms"]):
            raise ConflictError(f"Une période d’ordre {order_index} existe déjà.")
        _validate_term_dates(year, start_date, end_date, year["terms"])

        ts = now_ms()
        if is_current:
            conn.execute(
                "UPDATE terms SET is_current = 0, updated_at = ? WHERE academic_year_id = ?",
                (ts, academic_year_id),
            )
        cur = conn.execute(
            """
            INSERT INTO terms
            (academic_year_id, name, term_type, order_index, start_date, end_date, is_current, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (academic_year_id, name, term_type, order_index, start_date, end_date, 1 if is_current else 0, ts, ts),
        )
        tid = cur.lastrowid
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="TERM_CREATED",
            entity_type="term",
            entity_id=tid,
            details={"academic_year_id": academic_year_id, "name": name},
        )
        trow = conn.execute("SELECT * FROM terms WHERE id = ?", (tid,)).fetchone()
        return dict(trow)


def set_current_term(
    term_id: int,
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    actor.require_permission("academic_years:manage")
    with db_session(db_path) as conn:
        trow = conn.execute("SELECT * FROM terms WHERE id = ?", (term_id,)).fetchone()
        if not trow:
            raise NotFoundError("Période introuvable.")
        yrow = conn.execute(
            "SELECT * FROM academic_years WHERE id = ?", (trow["academic_year_id"],)
        ).fetchone()
        if yrow and yrow["status"] == "CLOSED":
            raise ForbiddenError("Impossible d’activer une période sur une année clôturée.")
        ts = now_ms()
        conn.execute(
            "UPDATE terms SET is_current = 0, updated_at = ? WHERE academic_year_id = ?",
            (ts, trow["academic_year_id"]),
        )
        conn.execute(
            "UPDATE terms SET is_current = 1, updated_at = ? WHERE id = ?",
            (ts, term_id),
        )
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="TERM_SET_CURRENT",
            entity_type="term",
            entity_id=term_id,
            details={"name": trow["name"]},
        )
        return dict(conn.execute("SELECT * FROM terms WHERE id = ?", (term_id,)).fetchone())


def update_term(
    term_id: int,
    data: dict[str, Any],
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    actor.require_permission("academic_years:manage")
    with db_session(db_path) as conn:
        trow = conn.execute("SELECT * FROM terms WHERE id = ?", (term_id,)).fetchone()
        if not trow:
            raise NotFoundError("Période introuvable.")
        yrow = conn.execute(
            "SELECT * FROM academic_years WHERE id = ?", (trow["academic_year_id"],)
        ).fetchone()
        year = _hydrate_academic_year(conn, yrow)
        if year["status"] == "CLOSED":
            raise ForbiddenError("Impossible de modifier une période d’une année clôturée.")

        name = str(data.get("name", trow["name"])).strip()
        start_date = str(data.get("start_date", trow["start_date"])).strip()
        end_date = str(data.get("end_date", trow["end_date"])).strip()
        order_index = int(data.get("order_index", trow["order_index"]))
        if order_index != trow["order_index"] and any(
            t["id"] != term_id and t["order_index"] == order_index for t in year["terms"]
        ):
            raise ConflictError(f"Une période d’ordre {order_index} existe déjà.")
        _validate_term_dates(year, start_date, end_date, year["terms"], exclude_term_id=term_id)

        conn.execute(
            "UPDATE terms SET name = ?, order_index = ?, start_date = ?, end_date = ?, updated_at = ? WHERE id = ?",
            (name, order_index, start_date, end_date, now_ms(), term_id),
        )
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="TERM_UPDATED",
            entity_type="term",
            entity_id=term_id,
            details={"name": name},
        )
        return dict(conn.execute("SELECT * FROM terms WHERE id = ?", (term_id,)).fetchone())


def delete_term(
    term_id: int,
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> None:
    actor.require_permission("academic_years:manage")
    with db_session(db_path) as conn:
        trow = conn.execute("SELECT * FROM terms WHERE id = ?", (term_id,)).fetchone()
        if not trow:
            raise NotFoundError("Période introuvable.")
        yrow = conn.execute(
            "SELECT status FROM academic_years WHERE id = ?", (trow["academic_year_id"],)
        ).fetchone()
        if yrow and yrow["status"] == "CLOSED":
            raise ForbiddenError("Impossible de supprimer une période d’une année clôturée.")
        assessments_cnt = conn.execute(
            "SELECT COUNT(*) FROM assessments WHERE term_id = ?", (term_id,)
        ).fetchone()[0]
        rc_cnt = conn.execute(
            "SELECT COUNT(*) FROM report_cards WHERE term_id = ?", (term_id,)
        ).fetchone()[0]
        if assessments_cnt > 0 or rc_cnt > 0:
            raise ConflictError(
                f"Impossible de supprimer « {trow['name']} » : {assessments_cnt} évaluation(s) et {rc_cnt} bulletin(s) y sont rattachés."
            )
        conn.execute("DELETE FROM terms WHERE id = ?", (term_id,))
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="TERM_DELETED",
            entity_type="term",
            entity_id=term_id,
            details={"name": trow["name"]},
        )
