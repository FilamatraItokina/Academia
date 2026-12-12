"""Service de gestion des matières et des programmes par classe."""

from __future__ import annotations

import sqlite3
from pathlib import Path
from typing import Any

from academia.core.errors import ConflictError, ForbiddenError, NotFoundError, ValidationError
from academia.core.session import ActorContext
from academia.db.connection import db_session, now_ms
from academia.services.audit_service import record_audit_event


def _row_to_subject(r: sqlite3.Row) -> dict[str, Any]:
    d = dict(r)
    d["default_coefficient"] = float(d["default_coefficient"])
    d["is_active"] = bool(d["is_active"])
    return d


def _row_to_class_subject(r: sqlite3.Row) -> dict[str, Any]:
    d = dict(r)
    d["coefficient"] = float(d["coefficient"])
    d["weekly_hours"] = float(d["weekly_hours"])
    d["is_optional"] = bool(d["is_optional"])
    d["subject_is_active"] = bool(d["subject_is_active"])
    d["teacher_full_name"] = (
        f"{d['teacher_last_name']} {d['teacher_first_name']}".strip()
        if d.get("teacher_id")
        else None
    )
    return d


def list_subjects(
    *,
    search: str = "",
    active_only: bool = False,
    db_path: Path | str | None = None,
) -> list[dict[str, Any]]:
    with db_session(db_path) as conn:
        clauses: list[str] = []
        params: list[Any] = []
        if active_only:
            clauses.append("s.is_active = 1")
        if search.strip():
            q = f"%{search.strip().lower()}%"
            clauses.append(
                "(LOWER(s.code) LIKE ? OR LOWER(s.name) LIKE ? OR LOWER(s.department) LIKE ?)"
            )
            params.extend([q, q, q])
        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        rows = conn.execute(
            f"""
            SELECT s.*,
                   (SELECT COUNT(*) FROM class_subjects cs WHERE cs.subject_id = s.id) AS assigned_classes_count
            FROM subjects s
            {where_sql}
            ORDER BY s.department ASC, s.name ASC
            """,
            tuple(params),
        ).fetchall()
        return [_row_to_subject(r) for r in rows]


def create_subject(data: dict[str, Any], actor: ActorContext, db_path: Path | str | None = None) -> dict[str, Any]:
    actor.require_permission("subjects:write")
    code = str(data.get("code", "")).strip().upper()
    name = str(data.get("name", "")).strip()
    department = str(data.get("department", "Général")).strip() or "Général"
    default_coeff = float(data.get("default_coefficient", 1.0))
    description = str(data.get("description", "")).strip()
    if not code or len(name) < 2:
        raise ValidationError("Le code et le nom de la matière sont requis.")
    if default_coeff <= 0:
        raise ValidationError("Le coefficient par défaut doit être positif.")

    with db_session(db_path) as conn:
        if conn.execute("SELECT id FROM subjects WHERE code = ?", (code,)).fetchone():
            raise ConflictError(f"Une matière avec le code « {code} » existe déjà.")
        ts = now_ms()
        cur = conn.execute(
            """
            INSERT INTO subjects
            (code, name, department, default_coefficient, description, is_active, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, 1, ?, ?)
            """,
            (code, name, department, f"{default_coeff:.1f}", description, ts, ts),
        )
        sid = cur.lastrowid
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="SUBJECT_CREATED",
            entity_type="SUBJECT",
            entity_id=sid,
            details={"code": code, "name": name},
        )
        row = conn.execute(
            "SELECT *, 0 AS assigned_classes_count FROM subjects WHERE id = ?", (sid,)
        ).fetchone()
        return _row_to_subject(row)


def update_subject(subject_id: int, data: dict[str, Any], actor: ActorContext, db_path: Path | str | None = None) -> dict[str, Any]:
    actor.require_permission("subjects:write")
    with db_session(db_path) as conn:
        existing = conn.execute("SELECT * FROM subjects WHERE id = ?", (subject_id,)).fetchone()
        if not existing:
            raise NotFoundError("Matière introuvable.")
        code = str(data.get("code", existing["code"])).strip().upper()
        name = str(data.get("name", existing["name"])).strip()
        department = str(data.get("department", existing["department"])).strip()
        default_coeff = float(data.get("default_coefficient", existing["default_coefficient"]))
        description = str(data.get("description", existing["description"])).strip()
        is_active = bool(data.get("is_active", existing["is_active"]))
        if default_coeff <= 0:
            raise ValidationError("Le coefficient par défaut doit être positif.")
        if code != existing["code"] and conn.execute(
            "SELECT id FROM subjects WHERE code = ? AND id != ?", (code, subject_id)
        ).fetchone():
            raise ConflictError(f"Le code matière « {code} » est déjà utilisé.")

        conn.execute(
            """
            UPDATE subjects
            SET code = ?, name = ?, department = ?, default_coefficient = ?, description = ?,
                is_active = ?, updated_at = ?
            WHERE id = ?
            """,
            (code, name, department, f"{default_coeff:.1f}", description, 1 if is_active else 0, now_ms(), subject_id),
        )
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="SUBJECT_UPDATED",
            entity_type="SUBJECT",
            entity_id=subject_id,
            details={"code": code, "name": name, "is_active": is_active},
        )
        row = conn.execute(
            "SELECT *, (SELECT COUNT(*) FROM class_subjects cs WHERE cs.subject_id = subjects.id) AS assigned_classes_count FROM subjects WHERE id = ?",
            (subject_id,),
        ).fetchone()
        return _row_to_subject(row)


def delete_subject(subject_id: int, force: bool, actor: ActorContext, db_path: Path | str | None = None) -> None:
    actor.require_permission("subjects:write")
    with db_session(db_path) as conn:
        existing = conn.execute("SELECT * FROM subjects WHERE id = ?", (subject_id,)).fetchone()
        if not existing:
            raise NotFoundError("Matière introuvable.")
        assigned_cnt = conn.execute(
            "SELECT COUNT(*) FROM class_subjects WHERE subject_id = ?", (subject_id,)
        ).fetchone()[0]
        if assigned_cnt > 0 and not force:
            raise ConflictError(
                f"La matière « {existing['name']} » est affectée à {assigned_cnt} classe(s). Confirmez la suppression complète pour la retirer des programmes concernés."
            )
        conn.execute("DELETE FROM class_subjects WHERE subject_id = ?", (subject_id,))
        conn.execute("DELETE FROM subjects WHERE id = ?", (subject_id,))
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="SUBJECT_DELETED",
            entity_type="SUBJECT",
            entity_id=subject_id,
            details={"code": existing["code"], "name": existing["name"], "force": force},
        )


def compute_curriculum_summary(items: list[dict[str, Any]]) -> dict[str, Any]:
    mandatory_cnt = sum(1 for i in items if not i["is_optional"])
    optional_cnt = len(items) - mandatory_cnt
    total_coeff = round(sum(i["coefficient"] for i in items), 1)
    total_hours = round(sum(i["weekly_hours"] for i in items), 1)
    assigned = sum(1 for i in items if i["teacher_id"] is not None)
    return {
        "subject_count": len(items),
        "mandatory_count": mandatory_cnt,
        "optional_count": optional_cnt,
        "total_coefficient": total_coeff,
        "total_weekly_hours": total_hours,
        "assigned_teachers_count": assigned,
        "unassigned_teachers_count": len(items) - assigned,
    }


def _query_class_subjects(conn: sqlite3.Connection, class_id: int) -> list[dict[str, Any]]:
    rows = conn.execute(
        """
        SELECT cs.*,
               s.code AS subject_code, s.name AS subject_name, s.department AS subject_department, s.is_active AS subject_is_active,
               t.first_name AS teacher_first_name, t.last_name AS teacher_last_name,
               c.name AS class_name, ay.id AS academic_year_id, ay.status AS academic_year_status
        FROM class_subjects cs
        INNER JOIN subjects s ON s.id = cs.subject_id
        INNER JOIN classes c ON c.id = cs.class_id
        INNER JOIN academic_years ay ON ay.id = c.academic_year_id
        LEFT JOIN teachers t ON t.id = cs.teacher_id
        WHERE cs.class_id = ?
        ORDER BY cs.is_optional ASC, s.name ASC
        """,
        (class_id,),
    ).fetchall()
    return [_row_to_class_subject(r) for r in rows]


def get_class_curriculum(class_id: int, db_path: Path | str | None = None) -> dict[str, Any]:
    with db_session(db_path) as conn:
        cls = conn.execute(
            """
            SELECT c.*, ay.name AS academic_year_name, ay.status AS academic_year_status,
                   l.name AS level_name, s.name AS series_name,
                   (SELECT COUNT(*) FROM enrollments e WHERE e.class_id = c.id AND e.status = 'ACTIVE') AS enrolled_count
            FROM classes c
            INNER JOIN academic_years ay ON ay.id = c.academic_year_id
            INNER JOIN levels l ON l.id = c.level_id
            LEFT JOIN series s ON s.id = c.series_id
            WHERE c.id = ?
            """,
            (class_id,),
        ).fetchone()
        if not cls:
            raise NotFoundError("Classe introuvable.")
        items = _query_class_subjects(conn, class_id)
        return {
            "class_info": dict(cls),
            "items": items,
            "summary": compute_curriculum_summary(items),
        }


def assign_subject_to_class(
    class_id: int,
    data: dict[str, Any],
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    actor.require_permission("subjects:write")
    subject_id = int(data["subject_id"])
    teacher_id = int(data["teacher_id"]) if data.get("teacher_id") else None
    coefficient = float(data.get("coefficient", 1.0))
    weekly_hours = float(data.get("weekly_hours", 2.0))
    is_optional = bool(data.get("is_optional", False))

    if coefficient <= 0 or weekly_hours <= 0:
        raise ValidationError("Le coefficient et le volume horaire doivent être positifs.")

    with db_session(db_path) as conn:
        cls = conn.execute(
            """
            SELECT c.*, ay.status AS academic_year_status
            FROM classes c INNER JOIN academic_years ay ON ay.id = c.academic_year_id
            WHERE c.id = ?
            """,
            (class_id,),
        ).fetchone()
        if not cls:
            raise NotFoundError("Classe introuvable.")
        if cls["academic_year_status"] == "CLOSED":
            raise ForbiddenError("Impossible de modifier le programme d’une année scolaire clôturée.")
        sub = conn.execute("SELECT * FROM subjects WHERE id = ?", (subject_id,)).fetchone()
        if not sub:
            raise NotFoundError("Matière introuvable.")
        if not sub["is_active"]:
            raise ValidationError("Impossible d’affecter une matière archivée.")
        if conn.execute(
            "SELECT id FROM class_subjects WHERE class_id = ? AND subject_id = ?",
            (class_id, subject_id),
        ).fetchone():
            raise ConflictError(f"La matière « {sub['name']} » figure déjà au programme de {cls['name']}.")
        if teacher_id is not None:
            tchr = conn.execute("SELECT * FROM teachers WHERE id = ?", (teacher_id,)).fetchone()
            if not tchr:
                raise NotFoundError("Enseignant introuvable.")
            if not tchr["is_active"]:
                raise ValidationError("Impossible d’affecter un enseignant inactif.")

        ts = now_ms()
        cur = conn.execute(
            """
            INSERT INTO class_subjects
            (class_id, subject_id, teacher_id, coefficient, weekly_hours, is_optional, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (class_id, subject_id, teacher_id, f"{coefficient:.1f}", f"{weekly_hours:.1f}", 1 if is_optional else 0, ts, ts),
        )
        cs_id = cur.lastrowid
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="CLASS_SUBJECT_ASSIGNED",
            entity_type="CLASS",
            entity_id=class_id,
            details={"class_name": cls["name"], "subject_code": sub["code"], "coefficient": coefficient},
        )
        return next(i for i in _query_class_subjects(conn, class_id) if i["id"] == cs_id)


def update_class_subject(
    class_subject_id: int,
    data: dict[str, Any],
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    actor.require_permission("subjects:write")
    with db_session(db_path) as conn:
        existing = conn.execute(
            """
            SELECT cs.*, c.name AS class_name, ay.status AS academic_year_status, s.code AS subject_code
            FROM class_subjects cs
            INNER JOIN classes c ON c.id = cs.class_id
            INNER JOIN academic_years ay ON ay.id = c.academic_year_id
            INNER JOIN subjects s ON s.id = cs.subject_id
            WHERE cs.id = ?
            """,
            (class_subject_id,),
        ).fetchone()
        if not existing:
            raise NotFoundError("Ligne de programme introuvable.")
        if existing["academic_year_status"] == "CLOSED":
            raise ForbiddenError("Année scolaire clôturée : modification impossible.")

        teacher_id = (
            (int(data["teacher_id"]) if data["teacher_id"] else None)
            if "teacher_id" in data
            else existing["teacher_id"]
        )
        if teacher_id is not None:
            tchr = conn.execute("SELECT * FROM teachers WHERE id = ?", (teacher_id,)).fetchone()
            if not tchr:
                raise NotFoundError("Enseignant introuvable.")
            if not tchr["is_active"]:
                raise ValidationError("Impossible d’affecter un enseignant inactif.")

        coeff = float(data.get("coefficient", existing["coefficient"]))
        hours = float(data.get("weekly_hours", existing["weekly_hours"]))
        is_opt = bool(data.get("is_optional", existing["is_optional"]))
        if coeff <= 0 or hours <= 0:
            raise ValidationError("Le coefficient et le volume horaire doivent être positifs.")

        conn.execute(
            """
            UPDATE class_subjects
            SET teacher_id = ?, coefficient = ?, weekly_hours = ?, is_optional = ?, updated_at = ?
            WHERE id = ?
            """,
            (teacher_id, f"{coeff:.1f}", f"{hours:.1f}", 1 if is_opt else 0, now_ms(), class_subject_id),
        )
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="CLASS_SUBJECT_UPDATED",
            entity_type="CLASS_SUBJECT",
            entity_id=class_subject_id,
            details={"class_name": existing["class_name"], "subject_code": existing["subject_code"]},
        )
        return next(i for i in _query_class_subjects(conn, existing["class_id"]) if i["id"] == class_subject_id)


def remove_class_subject(class_subject_id: int, actor: ActorContext, db_path: Path | str | None = None) -> None:
    actor.require_permission("subjects:write")
    with db_session(db_path) as conn:
        existing = conn.execute(
            """
            SELECT cs.*, c.name AS class_name, ay.status AS academic_year_status, s.code AS subject_code
            FROM class_subjects cs
            INNER JOIN classes c ON c.id = cs.class_id
            INNER JOIN academic_years ay ON ay.id = c.academic_year_id
            INNER JOIN subjects s ON s.id = cs.subject_id
            WHERE cs.id = ?
            """,
            (class_subject_id,),
        ).fetchone()
        if not existing:
            raise NotFoundError("Ligne de programme introuvable.")
        if existing["academic_year_status"] == "CLOSED":
            raise ForbiddenError("Année scolaire clôturée : suppression impossible.")
        conn.execute("DELETE FROM class_subjects WHERE id = ?", (class_subject_id,))
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="CLASS_SUBJECT_REMOVED",
            entity_type="CLASS",
            entity_id=existing["class_id"],
            details={"class_name": existing["class_name"], "subject_code": existing["subject_code"]},
        )


def copy_curriculum_from_class(
    target_class_id: int,
    source_class_id: int,
    *,
    include_teachers: bool = True,
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    actor.require_permission("subjects:write")
    if target_class_id == source_class_id:
        raise ValidationError("La classe source et la classe cible doivent être différentes.")
    with db_session(db_path) as conn:
        target = conn.execute(
            "SELECT c.*, ay.status AS academic_year_status FROM classes c INNER JOIN academic_years ay ON ay.id = c.academic_year_id WHERE c.id = ?",
            (target_class_id,),
        ).fetchone()
        source = conn.execute("SELECT * FROM classes WHERE id = ?", (source_class_id,)).fetchone()
        if not target or not source:
            raise NotFoundError("Classe source ou cible introuvable.")
        if target["academic_year_status"] == "CLOSED":
            raise ForbiddenError("Impossible de modifier une classe sur une année clôturée.")
        src_items = [i for i in _query_class_subjects(conn, source_class_id) if i["subject_is_active"]]
        if not src_items:
            raise ValidationError(f"La classe {source['name']} ne contient aucune matière à copier.")

        ts = now_ms()
        copied = 0
        for item in src_items:
            exists = conn.execute(
                "SELECT id FROM class_subjects WHERE class_id = ? AND subject_id = ?",
                (target_class_id, item["subject_id"]),
            ).fetchone()
            if exists:
                continue
            conn.execute(
                """
                INSERT INTO class_subjects
                (class_id, subject_id, teacher_id, coefficient, weekly_hours, is_optional, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    target_class_id,
                    item["subject_id"],
                    item["teacher_id"] if include_teachers else None,
                    f"{item['coefficient']:.1f}",
                    f"{item['weekly_hours']:.1f}",
                    1 if item["is_optional"] else 0,
                    ts,
                    ts,
                ),
            )
            copied += 1

        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="CLASS_CURRICULUM_COPIED",
            entity_type="CLASS",
            entity_id=target_class_id,
            details={"source": source["name"], "target": target["name"], "copied_count": copied},
        )
        return {
            "copied_count": copied,
            "target_class_name": target["name"],
            "source_class_name": source["name"],
        }
