"""Service de recherche globale (palette Ctrl+K) et indicateurs du tableau de bord."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from academia.db.connection import db_session


def get_dashboard_overview(db_path: Path | str | None = None) -> dict[str, Any]:
    with db_session(db_path) as conn:
        active_year = conn.execute(
            "SELECT * FROM academic_years WHERE status = 'ACTIVE' LIMIT 1"
        ).fetchone()
        current_term = None
        if active_year:
            trow = conn.execute(
                "SELECT * FROM terms WHERE academic_year_id = ? ORDER BY is_current DESC, order_index ASC LIMIT 1",
                (active_year["id"],),
            ).fetchone()
            current_term = dict(trow) if trow else None

        active_students = conn.execute(
            "SELECT COUNT(*) FROM students WHERE is_archived = 0"
        ).fetchone()[0]
        active_teachers = conn.execute(
            "SELECT COUNT(*) FROM teachers WHERE is_active = 1"
        ).fetchone()[0]
        if active_year:
            active_classes = conn.execute(
                "SELECT COUNT(*) FROM classes WHERE academic_year_id = ? AND is_archived = 0",
                (active_year["id"],),
            ).fetchone()[0]
            enrolled_students = conn.execute(
                "SELECT COUNT(*) FROM enrollments WHERE academic_year_id = ? AND status = 'ACTIVE'",
                (active_year["id"],),
            ).fetchone()[0]
        else:
            active_classes = conn.execute(
                "SELECT COUNT(*) FROM classes WHERE is_archived = 0"
            ).fetchone()[0]
            enrolled_students = 0

        subjects_count = conn.execute(
            "SELECT COUNT(*) FROM subjects WHERE is_active = 1"
        ).fetchone()[0]

        return {
            "active_year": dict(active_year) if active_year else None,
            "current_term": current_term,
            "kpis": {
                "students_count": active_students,
                "enrolled_count": enrolled_students,
                "teachers_count": active_teachers,
                "classes_count": active_classes,
                "subjects_count": subjects_count,
            },
        }


def global_quick_search(
    query: str,
    *,
    limit_per_group: int = 6,
    db_path: Path | str | None = None,
) -> dict[str, list[dict[str, Any]]]:
    q_raw = query.strip().lower()
    if not q_raw:
        return {"students": [], "teachers": [], "classes": []}
    q = f"%{q_raw}%"

    with db_session(db_path) as conn:
        students = conn.execute(
            """
            SELECT s.id, s.matricule, s.first_name, s.last_name,
                   (SELECT c.name FROM enrollments e INNER JOIN classes c ON c.id = e.class_id
                    WHERE e.student_id = s.id AND e.status = 'ACTIVE' ORDER BY e.id DESC LIMIT 1) AS class_name
            FROM students s
            WHERE s.is_archived = 0
              AND (LOWER(s.matricule) LIKE ? OR LOWER(s.first_name) LIKE ? OR LOWER(s.last_name) LIKE ?)
            ORDER BY s.last_name ASC, s.first_name ASC
            LIMIT ?
            """,
            (q, q, q, limit_per_group),
        ).fetchall()

        teachers = conn.execute(
            """
            SELECT id, employee_code, first_name, last_name, specialty
            FROM teachers
            WHERE is_active = 1
              AND (LOWER(employee_code) LIKE ? OR LOWER(first_name) LIKE ? OR LOWER(last_name) LIKE ? OR LOWER(specialty) LIKE ?)
            ORDER BY last_name ASC, first_name ASC
            LIMIT ?
            """,
            (q, q, q, q, limit_per_group),
        ).fetchall()

        classes = conn.execute(
            """
            SELECT c.id, c.name, l.name AS level_name, ay.name AS academic_year_name
            FROM classes c
            INNER JOIN levels l ON l.id = c.level_id
            INNER JOIN academic_years ay ON ay.id = c.academic_year_id
            WHERE c.is_archived = 0
              AND (LOWER(c.name) LIKE ? OR LOWER(l.name) LIKE ?)
            ORDER BY ay.start_date DESC, l.order_index ASC, c.name ASC
            LIMIT ?
            """,
            (q, q, limit_per_group),
        ).fetchall()

        return {
            "students": [dict(r) for r in students],
            "teachers": [dict(r) for r in teachers],
            "classes": [dict(r) for r in classes],
        }
