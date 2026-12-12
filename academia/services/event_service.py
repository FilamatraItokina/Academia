"""Service de gestion des événements, examens et réunions scolaires."""

from __future__ import annotations

import sqlite3
from datetime import date, timedelta
from pathlib import Path
from typing import Any

from academia.config.rbac import RoleCode
from academia.core.errors import NotFoundError, ValidationError
from academia.core.security import is_valid_iso_date
from academia.core.session import ActorContext
from academia.db.connection import db_session, now_ms
from academia.services.audit_service import record_audit_event

EVENT_CATEGORIES = {"ACADEMIC", "EXAM", "MEETING", "HOLIDAY", "SPORTS", "OTHER"}
EVENT_AUDIENCES = {"ALL", "STAFF", "TEACHERS", "STUDENTS_PARENTS"}

CATEGORY_LABELS = {
    "ACADEMIC": "Pédagogie",
    "EXAM": "Examen",
    "MEETING": "Réunion",
    "HOLIDAY": "Vacances / Férié",
    "SPORTS": "Sport & Culture",
    "OTHER": "Autre",
}

AUDIENCE_LABELS = {
    "ALL": "Tout l'établissement",
    "STAFF": "Administration & Direction",
    "TEACHERS": "Corps enseignant",
    "STUDENTS_PARENTS": "Élèves & Parents",
}


def _row_to_event(r: sqlite3.Row, today_iso: str, soon_iso: str) -> dict[str, Any]:
    d = dict(r)
    end_d = d.get("end_date") or d["start_date"]
    d["is_ongoing"] = d["start_date"] <= today_iso <= end_d
    d["is_urgent"] = today_iso <= d["start_date"] <= soon_iso or d["is_ongoing"]
    d["category_label"] = CATEGORY_LABELS.get(d["category"], d["category"])
    d["audience_label"] = AUDIENCE_LABELS.get(d["target_audience"], d["target_audience"])
    return d


def list_events(
    *,
    actor: ActorContext | None = None,
    include_past: bool = False,
    category: str | None = None,
    limit: int = 50,
    db_path: Path | str | None = None,
) -> list[dict[str, Any]]:
    today = date.today()
    today_iso = today.isoformat()
    soon_iso = (today + timedelta(days=3)).isoformat()

    allowed_audiences: set[str] | None = None
    if actor is not None:
        roles = set(actor.role_codes)
        if roles & {RoleCode.ADMIN, RoleCode.PRINCIPAL, RoleCode.SECRETARY, RoleCode.SUPERVISOR, RoleCode.ACCOUNTANT}:
            allowed_audiences = None  # Voit tous les publics
        elif RoleCode.TEACHER in roles:
            allowed_audiences = {"ALL", "TEACHERS", "STAFF"}
        else:
            allowed_audiences = {"ALL", "STUDENTS_PARENTS"}

    with db_session(db_path) as conn:
        clauses: list[str] = []
        params: list[Any] = []
        if not include_past:
            clauses.append("COALESCE(NULLIF(e.end_date, ''), e.start_date) >= ?")
            params.append(today_iso)
        if category and category != "ALL":
            clauses.append("e.category = ?")
            params.append(category)
        if allowed_audiences is not None:
            ph = ",".join("?" for _ in allowed_audiences)
            clauses.append(f"e.target_audience IN ({ph})")
            params.extend(sorted(allowed_audiences))

        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        rows = conn.execute(
            f"""
            SELECT e.*, ay.name AS academic_year_name
            FROM school_events e
            LEFT JOIN academic_years ay ON ay.id = e.academic_year_id
            {where_sql}
            ORDER BY e.start_date ASC, e.start_time ASC, e.id ASC
            LIMIT ?
            """,
            tuple(params + [max(1, min(200, int(limit)))]),
        ).fetchall()
        return [_row_to_event(r, today_iso, soon_iso) for r in rows]


def create_event(
    data: dict[str, Any],
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    actor.require_permission("announcements:write")
    title = str(data.get("title", "")).strip()
    category = str(data.get("category", "OTHER")).strip().upper()
    description = str(data.get("description", "")).strip()
    start_date = str(data.get("start_date", "")).strip()
    end_date = str(data.get("end_date") or "").strip() or None
    start_time = str(data.get("start_time", "")).strip()
    location = str(data.get("location", "")).strip()
    target_audience = str(data.get("target_audience", "ALL")).strip().upper()

    if len(title) < 2:
        raise ValidationError("Le titre de l'événement est requis.")
    if category not in EVENT_CATEGORIES:
        raise ValidationError("Catégorie d'événement invalide.")
    if target_audience not in EVENT_AUDIENCES:
        raise ValidationError("Public cible invalide.")
    if not is_valid_iso_date(start_date):
        raise ValidationError("Date de début invalide (AAAA-MM-JJ).")
    if end_date:
        if not is_valid_iso_date(end_date):
            raise ValidationError("Date de fin invalide (AAAA-MM-JJ).")
        if end_date < start_date:
            raise ValidationError("La date de fin doit être postérieure ou égale au début.")

    with db_session(db_path) as conn:
        active_year = conn.execute(
            "SELECT id FROM academic_years WHERE status = 'ACTIVE' LIMIT 1"
        ).fetchone()
        year_id = data.get("academic_year_id") or (active_year["id"] if active_year else None)
        ts = now_ms()
        cur = conn.execute(
            """
            INSERT INTO school_events
            (title, category, description, start_date, end_date, start_time, location, target_audience, academic_year_id, created_by_user_id, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                title,
                category,
                description,
                start_date,
                end_date,
                start_time,
                location,
                target_audience,
                year_id,
                actor.id,
                ts,
                ts,
            ),
        )
        eid = cur.lastrowid
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="EVENT_CREATED",
            entity_type="EVENT",
            entity_id=eid,
            details={"title": title, "start_date": start_date, "category": category},
        )
        row = conn.execute(
            "SELECT e.*, ay.name AS academic_year_name FROM school_events e LEFT JOIN academic_years ay ON ay.id = e.academic_year_id WHERE e.id = ?",
            (eid,),
        ).fetchone()
        today = date.today()
        return _row_to_event(row, today.isoformat(), (today + timedelta(days=3)).isoformat())


def update_event(
    event_id: int,
    data: dict[str, Any],
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    actor.require_permission("announcements:write")
    with db_session(db_path) as conn:
        existing = conn.execute("SELECT * FROM school_events WHERE id = ?", (event_id,)).fetchone()
        if not existing:
            raise NotFoundError("Événement introuvable.")

        title = str(data.get("title", existing["title"])).strip()
        category = str(data.get("category", existing["category"])).strip().upper()
        description = str(data.get("description", existing["description"])).strip()
        start_date = str(data.get("start_date", existing["start_date"])).strip()
        raw_end = data.get("end_date", existing["end_date"])
        end_date = str(raw_end).strip() if raw_end else None
        start_time = str(data.get("start_time", existing["start_time"])).strip()
        location = str(data.get("location", existing["location"])).strip()
        target_audience = str(data.get("target_audience", existing["target_audience"])).strip().upper()

        if len(title) < 2:
            raise ValidationError("Le titre de l'événement est requis.")
        if category not in EVENT_CATEGORIES:
            raise ValidationError("Catégorie d'événement invalide.")
        if target_audience not in EVENT_AUDIENCES:
            raise ValidationError("Public cible invalide.")
        if not is_valid_iso_date(start_date):
            raise ValidationError("Date de début invalide.")
        if end_date and (not is_valid_iso_date(end_date) or end_date < start_date):
            raise ValidationError("Date de fin invalide.")

        conn.execute(
            """
            UPDATE school_events
            SET title = ?, category = ?, description = ?, start_date = ?, end_date = ?,
                start_time = ?, location = ?, target_audience = ?, updated_at = ?
            WHERE id = ?
            """,
            (title, category, description, start_date, end_date, start_time, location, target_audience, now_ms(), event_id),
        )
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="EVENT_UPDATED",
            entity_type="EVENT",
            entity_id=event_id,
            details={"title": title},
        )
        row = conn.execute(
            "SELECT e.*, ay.name AS academic_year_name FROM school_events e LEFT JOIN academic_years ay ON ay.id = e.academic_year_id WHERE e.id = ?",
            (event_id,),
        ).fetchone()
        today = date.today()
        return _row_to_event(row, today.isoformat(), (today + timedelta(days=3)).isoformat())


def delete_event(
    event_id: int,
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> None:
    actor.require_permission("announcements:write")
    with db_session(db_path) as conn:
        existing = conn.execute("SELECT * FROM school_events WHERE id = ?", (event_id,)).fetchone()
        if not existing:
            raise NotFoundError("Événement introuvable.")
        conn.execute("DELETE FROM school_events WHERE id = ?", (event_id,))
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="EVENT_DELETED",
            entity_type="EVENT",
            entity_id=event_id,
            details={"title": existing["title"]},
        )
