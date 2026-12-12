"""Service des paramètres de l'établissement, statistiques et sauvegarde SQLite."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from academia.config.paths import get_database_path
from academia.core.errors import ValidationError
from academia.core.security import is_valid_email
from academia.core.session import ActorContext
from academia.db.connection import (
    backup_database_file,
    db_session,
    now_ms,
    restore_database_file,
)
from academia.services.audit_service import record_audit_event


def get_school_settings(db_path: Path | str | None = None) -> dict[str, Any]:
    with db_session(db_path) as conn:
        row = conn.execute("SELECT * FROM school_settings LIMIT 1").fetchone()
        if not row:
            conn.execute(
                """
                INSERT INTO school_settings
                (school_name, school_type, academic_system, grading_scale, currency, address, phone, email)
                VALUES ('Lycée Académia', 'LYCEE_COLLEGE', 'TRIMESTER', 20, 'EUR', '', '', '')
                """
            )
            row = conn.execute("SELECT * FROM school_settings LIMIT 1").fetchone()
        return dict(row)


def update_school_settings(
    data: dict[str, Any],
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    actor.require_permission("settings:manage")
    school_name = str(data.get("school_name", "")).strip()
    if len(school_name) < 2:
        raise ValidationError("Le nom de l'établissement doit contenir au moins 2 caractères.")

    school_type = str(data.get("school_type", "LYCEE_COLLEGE")).strip()
    if school_type not in {"PRIMAIRE", "COLLEGE", "LYCEE", "LYCEE_COLLEGE", "COMPLEXE"}:
        raise ValidationError("Type d'établissement invalide.")

    academic_system = str(data.get("academic_system", "TRIMESTER")).strip()
    if academic_system not in {"TRIMESTER", "SEMESTER"}:
        raise ValidationError("Système académique invalide.")

    try:
        grading_scale = int(data.get("grading_scale", 20))
    except (TypeError, ValueError) as exc:
        raise ValidationError("L'échelle de notation doit être un entier.") from exc
    if grading_scale not in {10, 20, 100}:
        raise ValidationError("L'échelle de notation autorisée est 10, 20 ou 100.")

    currency = str(data.get("currency", "EUR")).strip().upper() or "EUR"
    if len(currency) > 8:
        raise ValidationError("Devise invalide.")

    email = str(data.get("email", "")).strip()
    if email and not is_valid_email(email):
        raise ValidationError("Adresse e-mail de l'établissement invalide.")

    address = str(data.get("address", "")).strip()
    phone = str(data.get("phone", "")).strip()

    with db_session(db_path) as conn:
        current = conn.execute("SELECT id FROM school_settings LIMIT 1").fetchone()
        if not current:
            conn.execute(
                """
                INSERT INTO school_settings
                (school_name, school_type, academic_system, grading_scale, currency, address, phone, email, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    school_name,
                    school_type,
                    academic_system,
                    grading_scale,
                    currency,
                    address,
                    phone,
                    email,
                    now_ms(),
                ),
            )
            sid = conn.execute("SELECT last_insert_rowid()").fetchone()[0]
        else:
            sid = current["id"]
            conn.execute(
                """
                UPDATE school_settings
                SET school_name = ?, school_type = ?, academic_system = ?, grading_scale = ?,
                    currency = ?, address = ?, phone = ?, email = ?, updated_at = ?
                WHERE id = ?
                """,
                (
                    school_name,
                    school_type,
                    academic_system,
                    grading_scale,
                    currency,
                    address,
                    phone,
                    email,
                    now_ms(),
                    sid,
                ),
            )

        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="SETTINGS_UPDATED",
            entity_type="school_settings",
            entity_id=sid,
            details={
                "school_name": school_name,
                "academic_system": academic_system,
                "grading_scale": grading_scale,
                "currency": currency,
            },
        )
        updated = conn.execute("SELECT * FROM school_settings WHERE id = ?", (sid,)).fetchone()
        return dict(updated)


def get_database_stats(db_path: Path | str | None = None) -> dict[str, Any]:
    target = Path(db_path) if db_path is not None else get_database_path()
    size_bytes = target.stat().st_size if target.exists() else 0
    with db_session(db_path) as conn:
        counts = {
            "users": conn.execute("SELECT COUNT(*) FROM users").fetchone()[0],
            "students": conn.execute("SELECT COUNT(*) FROM students").fetchone()[0],
            "teachers": conn.execute("SELECT COUNT(*) FROM teachers").fetchone()[0],
            "classes": conn.execute("SELECT COUNT(*) FROM classes").fetchone()[0],
            "academic_years": conn.execute("SELECT COUNT(*) FROM academic_years").fetchone()[0],
            "assessments": conn.execute("SELECT COUNT(*) FROM assessments").fetchone()[0],
            "report_cards": conn.execute("SELECT COUNT(*) FROM report_cards").fetchone()[0],
        }
    return {
        "db_path": str(target),
        "size_bytes": size_bytes,
        "counts": counts,
    }


def export_database_backup(
    destination: Path | str,
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> Path:
    actor.require_permission("settings:manage")
    dest = backup_database_file(destination, db_path)
    with db_session(db_path) as conn:
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="DATABASE_BACKUP_EXPORTED",
            entity_type="database",
            details={"destination": str(dest)},
        )
    return dest


def import_database_restore(
    source: Path | str,
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> Path:
    actor.require_permission("settings:manage")
    target = restore_database_file(source, db_path)
    with db_session(target) as conn:
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="DATABASE_RESTORED",
            entity_type="database",
            details={"source": str(source)},
        )
    return target
