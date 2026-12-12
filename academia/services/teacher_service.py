"""Service de gestion des enseignants."""

from __future__ import annotations

import re
import sqlite3
from pathlib import Path
from typing import Any

from academia.core.errors import ConflictError, NotFoundError, ValidationError
from academia.core.security import is_valid_email
from academia.core.session import ActorContext
from academia.db.connection import db_session, now_ms
from academia.services.audit_service import record_audit_event


def _next_employee_code(conn: sqlite3.Connection) -> str:
    rows = conn.execute("SELECT employee_code FROM teachers").fetchall()
    max_seq = 0
    for r in rows:
        m = re.search(r"(\d+)$", r["employee_code"])
        if m:
            max_seq = max(max_seq, int(m.group(1)))
    return f"ENS-2026-{max_seq + 1:03d}"


def _hydrate_teachers(conn: sqlite3.Connection, rows: list[sqlite3.Row]) -> list[dict[str, Any]]:
    if not rows:
        return []
    t_ids = [r["id"] for r in rows]
    ph = ",".join("?" for _ in t_ids)
    cs_rows = conn.execute(
        f"""
        SELECT cs.teacher_id, COUNT(*) AS subjects_count,
               GROUP_CONCAT(DISTINCT c.name || ' (' || s.code || ')') AS assignments
        FROM class_subjects cs
        INNER JOIN classes c ON c.id = cs.class_id
        INNER JOIN subjects s ON s.id = cs.subject_id
        WHERE cs.teacher_id IN ({ph}) AND c.is_archived = 0
        GROUP BY cs.teacher_id
        """,
        tuple(t_ids),
    ).fetchall()
    assign_map = {r["teacher_id"]: dict(r) for r in cs_rows}
    out = []
    for r in rows:
        d = dict(r)
        d["is_active"] = bool(d["is_active"])
        info = assign_map.get(r["id"], {})
        d["assigned_subjects_count"] = info.get("subjects_count", 0)
        d["assignments_preview"] = info.get("assignments") or ""
        out.append(d)
    return out


def list_teachers(
    *,
    search: str = "",
    specialty: str = "",
    active_only: bool = False,
    db_path: Path | str | None = None,
) -> list[dict[str, Any]]:
    with db_session(db_path) as conn:
        clauses: list[str] = []
        params: list[Any] = []
        if search.strip():
            q = f"%{search.strip().lower()}%"
            clauses.append(
                "(LOWER(first_name) LIKE ? OR LOWER(last_name) LIKE ? OR LOWER(employee_code) LIKE ? OR LOWER(email) LIKE ? OR LOWER(specialty) LIKE ?)"
            )
            params.extend([q, q, q, q, q])
        if specialty.strip():
            clauses.append("specialty = ?")
            params.append(specialty.strip())
        if active_only:
            clauses.append("is_active = 1")
        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        rows = conn.execute(
            f"SELECT * FROM teachers {where_sql} ORDER BY last_name ASC, first_name ASC",
            tuple(params),
        ).fetchall()
        return _hydrate_teachers(conn, rows)


def create_teacher(data: dict[str, Any], actor: ActorContext, db_path: Path | str | None = None) -> dict[str, Any]:
    actor.require_permission("teachers:write")
    first_name = str(data.get("first_name", "")).strip()
    last_name = str(data.get("last_name", "")).strip()
    email = str(data.get("email", "")).strip().lower()
    specialty = str(data.get("specialty", "")).strip()
    phone = str(data.get("phone", "")).strip()
    qualification = str(data.get("qualification", "")).strip()
    contract_type = str(data.get("contract_type", "PERMANENT")).strip()
    hire_date = str(data.get("hire_date", "")).strip() or None
    is_active = bool(data.get("is_active", True))
    raw_code = str(data.get("employee_code", "")).strip().upper()

    if len(first_name) < 2 or len(last_name) < 2:
        raise ValidationError("Le prénom et le nom sont requis.")
    if not is_valid_email(email):
        raise ValidationError("Adresse e-mail invalide.")
    if not specialty:
        raise ValidationError("La spécialité est requise.")

    with db_session(db_path) as conn:
        if conn.execute("SELECT id FROM teachers WHERE LOWER(email) = ?", (email,)).fetchone():
            raise ConflictError("Un enseignant existe déjà avec cette adresse e-mail.")
        employee_code = raw_code or _next_employee_code(conn)
        if conn.execute("SELECT id FROM teachers WHERE employee_code = ?", (employee_code,)).fetchone():
            raise ConflictError(f"Le matricule enseignant « {employee_code} » est déjà utilisé.")
        ts = now_ms()
        cur = conn.execute(
            """
            INSERT INTO teachers
            (employee_code, first_name, last_name, email, phone, specialty, qualification, contract_type, hire_date, is_active, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                employee_code,
                first_name,
                last_name,
                email,
                phone,
                specialty,
                qualification,
                contract_type,
                hire_date,
                1 if is_active else 0,
                ts,
                ts,
            ),
        )
        tid = cur.lastrowid
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="TEACHER_CREATED",
            entity_type="teacher",
            entity_id=tid,
            details={"employee_code": employee_code, "full_name": f"{first_name} {last_name}"},
        )
        row = conn.execute("SELECT * FROM teachers WHERE id = ?", (tid,)).fetchone()
        return _hydrate_teachers(conn, [row])[0]


def update_teacher(teacher_id: int, data: dict[str, Any], actor: ActorContext, db_path: Path | str | None = None) -> dict[str, Any]:
    actor.require_permission("teachers:write")
    with db_session(db_path) as conn:
        existing = conn.execute("SELECT * FROM teachers WHERE id = ?", (teacher_id,)).fetchone()
        if not existing:
            raise NotFoundError("Dossier enseignant introuvable.")
        first_name = str(data.get("first_name", existing["first_name"])).strip()
        last_name = str(data.get("last_name", existing["last_name"])).strip()
        email = str(data.get("email", existing["email"])).strip().lower()
        phone = str(data.get("phone", existing["phone"])).strip()
        specialty = str(data.get("specialty", existing["specialty"])).strip()
        qualification = str(data.get("qualification", existing["qualification"])).strip()
        contract_type = str(data.get("contract_type", existing["contract_type"])).strip()
        hire_date = (
            (str(data["hire_date"]).strip() or None)
            if "hire_date" in data
            else existing["hire_date"]
        )
        is_active = bool(data.get("is_active", existing["is_active"]))

        if not is_valid_email(email):
            raise ValidationError("Adresse e-mail invalide.")
        if email != existing["email"].lower() and conn.execute(
            "SELECT id FROM teachers WHERE LOWER(email) = ? AND id != ?", (email, teacher_id)
        ).fetchone():
            raise ConflictError("Cette adresse e-mail est déjà utilisée.")

        conn.execute(
            """
            UPDATE teachers
            SET first_name = ?, last_name = ?, email = ?, phone = ?, specialty = ?, qualification = ?,
                contract_type = ?, hire_date = ?, is_active = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                first_name,
                last_name,
                email,
                phone,
                specialty,
                qualification,
                contract_type,
                hire_date,
                1 if is_active else 0,
                now_ms(),
                teacher_id,
            ),
        )
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="TEACHER_UPDATED",
            entity_type="teacher",
            entity_id=teacher_id,
            details={"employee_code": existing["employee_code"], "is_active": is_active},
        )
        row = conn.execute("SELECT * FROM teachers WHERE id = ?", (teacher_id,)).fetchone()
        return _hydrate_teachers(conn, [row])[0]


def delete_teacher(teacher_id: int, actor: ActorContext, db_path: Path | str | None = None) -> None:
    actor.require_permission("teachers:write")
    with db_session(db_path) as conn:
        existing = conn.execute("SELECT * FROM teachers WHERE id = ?", (teacher_id,)).fetchone()
        if not existing:
            raise NotFoundError("Dossier enseignant introuvable.")
        conn.execute("DELETE FROM teachers WHERE id = ?", (teacher_id,))
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="TEACHER_DELETED",
            entity_type="teacher",
            entity_id=teacher_id,
            details={
                "employee_code": existing["employee_code"],
                "full_name": f"{existing['first_name']} {existing['last_name']}",
            },
        )
