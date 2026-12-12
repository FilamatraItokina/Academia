"""Service de gestion de la vie scolaire : présences, absences, retards et statistiques."""

from __future__ import annotations

import sqlite3
from datetime import date, timedelta
from pathlib import Path
from typing import Any

from academia.core.errors import ConflictError, ForbiddenError, NotFoundError, ValidationError
from academia.core.security import is_valid_iso_date
from academia.core.session import ActorContext
from academia.db.connection import db_session, now_ms
from academia.services.audit_service import record_audit_event

VALID_ATTENDANCE_STATUSES = {"PRESENT", "ABSENT", "LATE", "EXCUSED"}


def _row_to_attendance(r: sqlite3.Row) -> dict[str, Any]:
    d = dict(r)
    d["is_justified"] = bool(d["is_justified"])
    d["student_full_name"] = f"{d.get('student_last_name', '')} {d.get('student_first_name', '')}".strip()
    return d


def get_daily_attendance_summary(
    attendance_date: str | None = None,
    *,
    class_id: int | None = None,
    status_filter: str | None = None,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    target_date = attendance_date or date.today().isoformat()
    if not is_valid_iso_date(target_date):
        raise ValidationError("Date d’appel invalide (AAAA-MM-JJ).")

    with db_session(db_path) as conn:
        active_year = conn.execute(
            "SELECT id, name FROM academic_years WHERE status = 'ACTIVE' LIMIT 1"
        ).fetchone()
        if not active_year:
            return {
                "date": target_date,
                "academic_year": None,
                "stats": {
                    "total_enrolled": 0,
                    "marked_count": 0,
                    "present_count": 0,
                    "absent_count": 0,
                    "late_count": 0,
                    "excused_count": 0,
                    "unjustified_absences": 0,
                    "attendance_rate": 100.0,
                },
                "records": [],
            }

        year_id = active_year["id"]
        enr_sql = "SELECT COUNT(*) FROM enrollments WHERE academic_year_id = ? AND status = 'ACTIVE'"
        enr_params: list[Any] = [year_id]
        if class_id is not None:
            enr_sql += " AND class_id = ?"
            enr_params.append(class_id)
        total_enrolled = conn.execute(enr_sql, tuple(enr_params)).fetchone()[0]

        base_clauses = ["sa.academic_year_id = ?", "sa.attendance_date = ?"]
        base_params: list[Any] = [year_id, target_date]
        if class_id is not None:
            base_clauses.append("sa.class_id = ?")
            base_params.append(class_id)

        all_rows = conn.execute(
            f"""
            SELECT sa.*,
                   s.matricule, s.first_name AS student_first_name, s.last_name AS student_last_name,
                   c.name AS class_name
            FROM student_attendances sa
            INNER JOIN students s ON s.id = sa.student_id
            INNER JOIN classes c ON c.id = sa.class_id
            WHERE {' AND '.join(base_clauses)}
            ORDER BY c.name ASC, s.last_name ASC, s.first_name ASC
            """,
            tuple(base_params),
        ).fetchall()

        present_cnt = sum(1 for r in all_rows if r["status"] == "PRESENT")
        absent_cnt = sum(1 for r in all_rows if r["status"] == "ABSENT")
        late_cnt = sum(1 for r in all_rows if r["status"] == "LATE")
        excused_cnt = sum(1 for r in all_rows if r["status"] == "EXCUSED")
        unjustified = sum(1 for r in all_rows if r["status"] == "ABSENT" and not r["is_justified"])
        marked_cnt = len(all_rows)
        attended = present_cnt + late_cnt + excused_cnt
        rate = round((attended / marked_cnt) * 100.0, 1) if marked_cnt > 0 else 100.0

        filtered_rows = all_rows
        if status_filter and status_filter != "ALL":
            filtered_rows = [r for r in all_rows if r["status"] == status_filter]

        return {
            "date": target_date,
            "academic_year": dict(active_year),
            "stats": {
                "total_enrolled": total_enrolled,
                "marked_count": marked_cnt,
                "present_count": present_cnt,
                "absent_count": absent_cnt,
                "late_count": late_cnt,
                "excused_count": excused_cnt,
                "unjustified_absences": unjustified,
                "attendance_rate": rate,
            },
            "records": [_row_to_attendance(r) for r in filtered_rows],
        }


def get_class_roll_for_date(
    class_id: int,
    attendance_date: str | None = None,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    target_date = attendance_date or date.today().isoformat()
    if not is_valid_iso_date(target_date):
        raise ValidationError("Date d’appel invalide.")

    with db_session(db_path) as conn:
        cls = conn.execute(
            """
            SELECT c.*, ay.name AS academic_year_name, ay.status AS academic_year_status
            FROM classes c
            INNER JOIN academic_years ay ON ay.id = c.academic_year_id
            WHERE c.id = ?
            """,
            (class_id,),
        ).fetchone()
        if not cls:
            raise NotFoundError("Classe introuvable.")

        students = conn.execute(
            """
            SELECT e.student_id, s.matricule, s.first_name, s.last_name, s.gender
            FROM enrollments e
            INNER JOIN students s ON s.id = e.student_id
            WHERE e.class_id = ? AND e.status = 'ACTIVE' AND s.is_archived = 0
            ORDER BY s.last_name ASC, s.first_name ASC
            """,
            (class_id,),
        ).fetchall()

        existing_rows = conn.execute(
            """
            SELECT * FROM student_attendances
            WHERE class_id = ? AND attendance_date = ?
            """,
            (class_id, target_date),
        ).fetchall()
        by_student = {r["student_id"]: dict(r) for r in existing_rows}

        entries: list[dict[str, Any]] = []
        for st in students:
            ex = by_student.get(st["student_id"])
            entries.append(
                {
                    "student_id": st["student_id"],
                    "matricule": st["matricule"],
                    "first_name": st["first_name"],
                    "last_name": st["last_name"],
                    "full_name": f"{st['last_name']} {st['first_name']}",
                    "attendance_id": ex["id"] if ex else None,
                    "status": ex["status"] if ex else "PRESENT",
                    "reason": ex["reason"] if ex else "",
                    "is_justified": bool(ex["is_justified"]) if ex else False,
                }
            )

        return {
            "class_info": dict(cls),
            "date": target_date,
            "entries": entries,
        }


def save_class_roll_bulk(
    class_id: int,
    attendance_date: str,
    records: list[dict[str, Any]],
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    actor.require_permission("attendance:write")
    if not is_valid_iso_date(attendance_date):
        raise ValidationError("Date d’appel invalide (AAAA-MM-JJ).")
    if not records:
        raise ValidationError("Aucun élève dans la liste d’appel.")

    with db_session(db_path) as conn:
        cls = conn.execute(
            """
            SELECT c.*, ay.status AS academic_year_status
            FROM classes c
            INNER JOIN academic_years ay ON ay.id = c.academic_year_id
            WHERE c.id = ?
            """,
            (class_id,),
        ).fetchone()
        if not cls:
            raise NotFoundError("Classe introuvable.")
        if cls["academic_year_status"] == "CLOSED":
            raise ForbiddenError("Année scolaire clôturée : saisie d’appel impossible.")

        enrolled_ids = {
            r["student_id"]
            for r in conn.execute(
                "SELECT student_id FROM enrollments WHERE class_id = ? AND status = 'ACTIVE'",
                (class_id,),
            ).fetchall()
        }

        ts = now_ms()
        saved_count = 0
        for rec in records:
            sid = int(rec["student_id"])
            if sid not in enrolled_ids:
                continue
            status = str(rec.get("status", "PRESENT")).strip().upper()
            if status not in VALID_ATTENDANCE_STATUSES:
                raise ValidationError(f"Statut d’assiduité invalide : {status}")
            reason = str(rec.get("reason", "")).strip()
            is_justified = 1 if (status == "EXCUSED" or bool(rec.get("is_justified", False))) else 0

            existing = conn.execute(
                "SELECT id FROM student_attendances WHERE student_id = ? AND attendance_date = ?",
                (sid, attendance_date),
            ).fetchone()
            if existing:
                conn.execute(
                    """
                    UPDATE student_attendances
                    SET class_id = ?, academic_year_id = ?, status = ?, reason = ?, is_justified = ?,
                        recorded_by_user_id = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (
                        class_id,
                        cls["academic_year_id"],
                        status,
                        reason,
                        is_justified,
                        actor.id,
                        ts,
                        existing["id"],
                    ),
                )
            else:
                conn.execute(
                    """
                    INSERT INTO student_attendances
                    (student_id, class_id, academic_year_id, attendance_date, status, reason, is_justified, recorded_by_user_id, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        sid,
                        class_id,
                        cls["academic_year_id"],
                        attendance_date,
                        status,
                        reason,
                        is_justified,
                        actor.id,
                        ts,
                        ts,
                    ),
                )
            saved_count += 1

        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="ATTENDANCE_ROLL_SAVED",
            entity_type="CLASS",
            entity_id=class_id,
            details={"class_name": cls["name"], "date": attendance_date, "count": saved_count},
        )
        return {"saved_count": saved_count, "date": attendance_date, "class_name": cls["name"]}


def update_attendance_record(
    attendance_id: int,
    data: dict[str, Any],
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    actor.require_permission("attendance:write")
    with db_session(db_path) as conn:
        existing = conn.execute(
            """
            SELECT sa.*, ay.status AS academic_year_status
            FROM student_attendances sa
            INNER JOIN academic_years ay ON ay.id = sa.academic_year_id
            WHERE sa.id = ?
            """,
            (attendance_id,),
        ).fetchone()
        if not existing:
            raise NotFoundError("Enregistrement de présence introuvable.")
        if existing["academic_year_status"] == "CLOSED":
            raise ForbiddenError("Année scolaire clôturée : modification impossible.")

        status = str(data.get("status", existing["status"])).strip().upper()
        if status not in VALID_ATTENDANCE_STATUSES:
            raise ValidationError("Statut d’assiduité invalide.")
        reason = str(data.get("reason", existing["reason"])).strip()
        is_justified = bool(data.get("is_justified", existing["is_justified"]))
        if status == "EXCUSED":
            is_justified = True

        conn.execute(
            """
            UPDATE student_attendances
            SET status = ?, reason = ?, is_justified = ?, recorded_by_user_id = ?, updated_at = ?
            WHERE id = ?
            """,
            (status, reason, 1 if is_justified else 0, actor.id, now_ms(), attendance_id),
        )
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="ATTENDANCE_UPDATED",
            entity_type="ATTENDANCE",
            entity_id=attendance_id,
            details={"status": status, "is_justified": is_justified},
        )
        row = conn.execute(
            """
            SELECT sa.*, s.matricule, s.first_name AS student_first_name, s.last_name AS student_last_name, c.name AS class_name
            FROM student_attendances sa
            INNER JOIN students s ON s.id = sa.student_id
            INNER JOIN classes c ON c.id = sa.class_id
            WHERE sa.id = ?
            """,
            (attendance_id,),
        ).fetchone()
        return _row_to_attendance(row)


def delete_attendance_record(
    attendance_id: int,
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> None:
    actor.require_permission("attendance:write")
    with db_session(db_path) as conn:
        existing = conn.execute(
            """
            SELECT sa.*, ay.status AS academic_year_status
            FROM student_attendances sa
            INNER JOIN academic_years ay ON ay.id = sa.academic_year_id
            WHERE sa.id = ?
            """,
            (attendance_id,),
        ).fetchone()
        if not existing:
            raise NotFoundError("Enregistrement de présence introuvable.")
        if existing["academic_year_status"] == "CLOSED":
            raise ForbiddenError("Année scolaire clôturée : suppression impossible.")
        conn.execute("DELETE FROM student_attendances WHERE id = ?", (attendance_id,))
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="ATTENDANCE_DELETED",
            entity_type="ATTENDANCE",
            entity_id=attendance_id,
            details={"date": existing["attendance_date"], "student_id": existing["student_id"]},
        )


def get_class_attendance_analytics(
    days: int = 7,
    db_path: Path | str | None = None,
) -> list[dict[str, Any]]:
    days = max(1, min(90, int(days)))
    end_d = date.today()
    start_d = (end_d - timedelta(days=days - 1)).isoformat()
    end_iso = end_d.isoformat()

    with db_session(db_path) as conn:
        active_year = conn.execute(
            "SELECT id FROM academic_years WHERE status = 'ACTIVE' LIMIT 1"
        ).fetchone()
        if not active_year:
            return []
        year_id = active_year["id"]
        classes = conn.execute(
            """
            SELECT c.id, c.name, l.name AS level_name,
                   (SELECT COUNT(*) FROM enrollments e WHERE e.class_id = c.id AND e.status = 'ACTIVE') AS enrolled_count
            FROM classes c
            INNER JOIN levels l ON l.id = c.level_id
            WHERE c.academic_year_id = ? AND c.is_archived = 0
            ORDER BY l.order_index ASC, c.name ASC
            """,
            (year_id,),
        ).fetchall()

        results: list[dict[str, Any]] = []
        for c in classes:
            rows = conn.execute(
                """
                SELECT status FROM student_attendances
                WHERE class_id = ? AND attendance_date BETWEEN ? AND ?
                """,
                (c["id"], start_d, end_iso),
            ).fetchall()
            total = len(rows)
            present = sum(1 for r in rows if r["status"] == "PRESENT")
            late = sum(1 for r in rows if r["status"] == "LATE")
            excused = sum(1 for r in rows if r["status"] == "EXCUSED")
            absent = sum(1 for r in rows if r["status"] == "ABSENT")
            rate = round(((present + late + excused) / total) * 100.0, 1) if total > 0 else 100.0
            results.append(
                {
                    "class_id": c["id"],
                    "class_name": c["name"],
                    "level_name": c["level_name"],
                    "enrolled_count": c["enrolled_count"],
                    "records_count": total,
                    "present_count": present,
                    "absent_count": absent,
                    "late_count": late,
                    "excused_count": excused,
                    "attendance_rate": rate,
                }
            )
        return results
