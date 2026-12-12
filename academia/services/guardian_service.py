"""Service de gestion des parents & responsables légaux."""

from __future__ import annotations

import sqlite3
from pathlib import Path
from typing import Any

from academia.core.errors import NotFoundError, ValidationError
from academia.core.security import is_valid_email
from academia.core.session import ActorContext
from academia.db.connection import db_session, now_ms
from academia.services.audit_service import record_audit_event


def _hydrate_guardians(conn: sqlite3.Connection, rows: list[sqlite3.Row]) -> list[dict[str, Any]]:
    if not rows:
        return []
    g_ids = [r["id"] for r in rows]
    ph = ",".join("?" for _ in g_ids)
    link_rows = conn.execute(
        f"""
        SELECT sg.*, s.matricule, s.first_name AS student_first_name, s.last_name AS student_last_name
        FROM student_guardians sg
        INNER JOIN students s ON s.id = sg.student_id
        WHERE sg.guardian_id IN ({ph})
        ORDER BY s.last_name, s.first_name
        """,
        tuple(g_ids),
    ).fetchall()
    by_g: dict[int, list[dict[str, Any]]] = {}
    for lr in link_rows:
        by_g.setdefault(lr["guardian_id"], []).append(
            {
                "student_id": lr["student_id"],
                "matricule": lr["matricule"],
                "first_name": lr["student_first_name"],
                "last_name": lr["student_last_name"],
                "relationship": lr["relationship"],
                "is_primary_contact": bool(lr["is_primary_contact"]),
                "has_legal_custody": bool(lr["has_legal_custody"]),
                "can_pickup": bool(lr["can_pickup"]),
            }
        )
    return [{**dict(r), "students": by_g.get(r["id"], [])} for r in rows]


def list_guardians(
    *,
    search: str = "",
    db_path: Path | str | None = None,
) -> list[dict[str, Any]]:
    with db_session(db_path) as conn:
        clauses: list[str] = []
        params: list[Any] = []
        if search.strip():
            q = f"%{search.strip().lower()}%"
            clauses.append(
                "(LOWER(first_name) LIKE ? OR LOWER(last_name) LIKE ? OR LOWER(phone) LIKE ? OR LOWER(email) LIKE ?)"
            )
            params.extend([q, q, q, q])
        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        rows = conn.execute(
            f"SELECT * FROM guardians {where_sql} ORDER BY last_name ASC, first_name ASC",
            tuple(params),
        ).fetchall()
        return _hydrate_guardians(conn, rows)


def create_guardian(data: dict[str, Any], actor: ActorContext, db_path: Path | str | None = None) -> dict[str, Any]:
    actor.require_permission("guardians:write")
    first_name = str(data.get("first_name", "")).strip()
    last_name = str(data.get("last_name", "")).strip()
    phone = str(data.get("phone", "")).strip()
    email = str(data.get("email", "")).strip()
    secondary_phone = str(data.get("secondary_phone", "")).strip()
    address = str(data.get("address", "")).strip()
    profession = str(data.get("profession", "")).strip()

    if len(first_name) < 2 or len(last_name) < 2:
        raise ValidationError("Le prénom et le nom sont requis.")
    if len(phone) < 4:
        raise ValidationError("Le numéro de téléphone principal est requis.")
    if email and not is_valid_email(email):
        raise ValidationError("Adresse e-mail invalide.")

    with db_session(db_path) as conn:
        ts = now_ms()
        cur = conn.execute(
            """
            INSERT INTO guardians
            (first_name, last_name, email, phone, secondary_phone, address, profession, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (first_name, last_name, email, phone, secondary_phone, address, profession, ts, ts),
        )
        gid = cur.lastrowid
        initial_link = data.get("initial_student_link")
        if isinstance(initial_link, dict) and initial_link.get("student_id"):
            st_id = int(initial_link["student_id"])
            if not conn.execute("SELECT id FROM students WHERE id = ?", (st_id,)).fetchone():
                raise NotFoundError("Élève à associer introuvable.")
            conn.execute(
                """
                INSERT INTO student_guardians
                (student_id, guardian_id, relationship, is_primary_contact, has_legal_custody, can_pickup, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    st_id,
                    gid,
                    str(initial_link.get("relationship", "LEGAL_GUARDIAN")),
                    1 if initial_link.get("is_primary_contact", True) else 0,
                    1 if initial_link.get("has_legal_custody", True) else 0,
                    1 if initial_link.get("can_pickup", True) else 0,
                    ts,
                ),
            )

        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="GUARDIAN_CREATED",
            entity_type="guardian",
            entity_id=gid,
            details={"full_name": f"{first_name} {last_name}", "phone": phone},
        )
        row = conn.execute("SELECT * FROM guardians WHERE id = ?", (gid,)).fetchone()
        return _hydrate_guardians(conn, [row])[0]


def update_guardian(guardian_id: int, data: dict[str, Any], actor: ActorContext, db_path: Path | str | None = None) -> dict[str, Any]:
    actor.require_permission("guardians:write")
    with db_session(db_path) as conn:
        existing = conn.execute("SELECT * FROM guardians WHERE id = ?", (guardian_id,)).fetchone()
        if not existing:
            raise NotFoundError("Responsable légal introuvable.")
        first_name = str(data.get("first_name", existing["first_name"])).strip()
        last_name = str(data.get("last_name", existing["last_name"])).strip()
        phone = str(data.get("phone", existing["phone"])).strip()
        email = str(data.get("email", existing["email"])).strip()
        secondary_phone = str(data.get("secondary_phone", existing["secondary_phone"])).strip()
        address = str(data.get("address", existing["address"])).strip()
        profession = str(data.get("profession", existing["profession"])).strip()
        if email and not is_valid_email(email):
            raise ValidationError("Adresse e-mail invalide.")
        conn.execute(
            """
            UPDATE guardians
            SET first_name = ?, last_name = ?, email = ?, phone = ?, secondary_phone = ?,
                address = ?, profession = ?, updated_at = ?
            WHERE id = ?
            """,
            (first_name, last_name, email, phone, secondary_phone, address, profession, now_ms(), guardian_id),
        )
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="GUARDIAN_UPDATED",
            entity_type="guardian",
            entity_id=guardian_id,
            details={"full_name": f"{first_name} {last_name}"},
        )
        row = conn.execute("SELECT * FROM guardians WHERE id = ?", (guardian_id,)).fetchone()
        return _hydrate_guardians(conn, [row])[0]


def link_student_to_guardian(
    guardian_id: int,
    data: dict[str, Any],
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    actor.require_permission("guardians:write")
    student_id = int(data["student_id"])
    relationship = str(data.get("relationship", "LEGAL_GUARDIAN")).strip()
    is_primary = bool(data.get("is_primary_contact", False))
    has_custody = bool(data.get("has_legal_custody", True))
    can_pickup = bool(data.get("can_pickup", True))

    with db_session(db_path) as conn:
        if not conn.execute("SELECT id FROM guardians WHERE id = ?", (guardian_id,)).fetchone():
            raise NotFoundError("Responsable légal introuvable.")
        if not conn.execute("SELECT id FROM students WHERE id = ?", (student_id,)).fetchone():
            raise NotFoundError("Élève introuvable.")
        ts = now_ms()
        conn.execute(
            """
            INSERT INTO student_guardians
            (student_id, guardian_id, relationship, is_primary_contact, has_legal_custody, can_pickup, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(student_id, guardian_id) DO UPDATE SET
                relationship = excluded.relationship,
                is_primary_contact = excluded.is_primary_contact,
                has_legal_custody = excluded.has_legal_custody,
                can_pickup = excluded.can_pickup
            """,
            (student_id, guardian_id, relationship, 1 if is_primary else 0, 1 if has_custody else 0, 1 if can_pickup else 0, ts),
        )
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="STUDENT_GUARDIAN_LINKED",
            entity_type="guardian",
            entity_id=guardian_id,
            details={"student_id": student_id, "relationship": relationship},
        )
        row = conn.execute("SELECT * FROM guardians WHERE id = ?", (guardian_id,)).fetchone()
        return _hydrate_guardians(conn, [row])[0]


def unlink_student_from_guardian(
    guardian_id: int,
    student_id: int,
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    actor.require_permission("guardians:write")
    with db_session(db_path) as conn:
        if not conn.execute("SELECT id FROM guardians WHERE id = ?", (guardian_id,)).fetchone():
            raise NotFoundError("Responsable légal introuvable.")
        conn.execute(
            "DELETE FROM student_guardians WHERE guardian_id = ? AND student_id = ?",
            (guardian_id, student_id),
        )
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="STUDENT_GUARDIAN_UNLINKED",
            entity_type="guardian",
            entity_id=guardian_id,
            details={"student_id": student_id},
        )
        row = conn.execute("SELECT * FROM guardians WHERE id = ?", (guardian_id,)).fetchone()
        return _hydrate_guardians(conn, [row])[0]


def delete_guardian(guardian_id: int, actor: ActorContext, db_path: Path | str | None = None) -> None:
    actor.require_permission("guardians:write")
    with db_session(db_path) as conn:
        existing = conn.execute("SELECT * FROM guardians WHERE id = ?", (guardian_id,)).fetchone()
        if not existing:
            raise NotFoundError("Responsable légal introuvable.")
        conn.execute("DELETE FROM guardians WHERE id = ?", (guardian_id,))
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="GUARDIAN_DELETED",
            entity_type="guardian",
            entity_id=guardian_id,
            details={"full_name": f"{existing['first_name']} {existing['last_name']}"},
        )
