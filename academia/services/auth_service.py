"""Service d'authentification locale, assistant 1er lancement et gestion du profil."""

from __future__ import annotations

import sqlite3
from pathlib import Path
from typing import Any

from academia.config.rbac import RoleCode, get_permissions_for_role_ids
from academia.core.errors import AuthError, ConflictError, ValidationError
from academia.core.security import (
    hash_local_password,
    is_valid_email,
    verify_local_password,
)
from academia.core.session import ActorContext
from academia.db.connection import db_session, now_ms
from academia.services.audit_service import record_audit_event


def _build_actor_from_user_id(conn: sqlite3.Connection, user_id: int) -> ActorContext | None:
    user = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    if not user:
        return None
    role_rows = conn.execute(
        """
        SELECT r.id, r.code, r.name
        FROM user_roles ur
        INNER JOIN roles r ON r.id = ur.role_id
        WHERE ur.user_id = ?
        ORDER BY r.id
        """,
        (user_id,),
    ).fetchall()
    role_ids = [r["id"] for r in role_rows]
    perms = get_permissions_for_role_ids(conn, role_ids)
    return ActorContext(
        id=user["id"],
        email=user["email"],
        first_name=user["first_name"],
        last_name=user["last_name"],
        phone=user["phone"],
        avatar_url=user["avatar_url"],
        is_active=bool(user["is_active"]),
        role_codes=[r["code"] for r in role_rows],
        role_names=[r["name"] for r in role_rows],
        permissions=perms,
    )


def needs_initial_setup(db_path: Path | str | None = None) -> bool:
    """Retourne True si aucun identifiant local n'est encore configuré."""
    with db_session(db_path) as conn:
        row = conn.execute("SELECT COUNT(*) AS cnt FROM local_credentials").fetchone()
        return int(row["cnt"]) == 0


def setup_initial_admin(
    *,
    school_name: str,
    school_type: str,
    academic_system: str,
    grading_scale: int,
    first_name: str,
    last_name: str,
    email: str,
    password: str,
    db_path: Path | str | None = None,
) -> ActorContext:
    """Configure l'établissement et le premier compte Administrateur local."""
    school_name = school_name.strip()
    first_name = first_name.strip()
    last_name = last_name.strip()
    email_norm = email.strip().lower()

    if len(school_name) < 2:
        raise ValidationError("Le nom de l'établissement doit contenir au moins 2 caractères.")
    if len(first_name) < 2 or len(last_name) < 2:
        raise ValidationError("Le nom et le prénom doivent contenir au moins 2 caractères.")
    if not is_valid_email(email_norm):
        raise ValidationError("Adresse e-mail administrateur invalide.")
    pw_hash = hash_local_password(password)

    with db_session(db_path) as conn:
        cred_count = conn.execute("SELECT COUNT(*) AS cnt FROM local_credentials").fetchone()["cnt"]
        if cred_count > 0:
            raise ConflictError("Un compte administrateur local est déjà configuré.")

        existing_settings = conn.execute("SELECT id FROM school_settings LIMIT 1").fetchone()
        if existing_settings:
            conn.execute(
                """
                UPDATE school_settings
                SET school_name = ?, school_type = ?, academic_system = ?, grading_scale = ?, updated_at = ?
                WHERE id = ?
                """,
                (school_name, school_type, academic_system, grading_scale, now_ms(), existing_settings["id"]),
            )
        else:
            conn.execute(
                """
                INSERT INTO school_settings
                (school_name, school_type, academic_system, grading_scale, updated_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (school_name, school_type, academic_system, grading_scale, now_ms()),
            )

        existing_user = conn.execute(
            "SELECT id FROM users WHERE LOWER(email) = ?", (email_norm,)
        ).fetchone()
        ts = now_ms()
        if existing_user:
            user_id = existing_user["id"]
            conn.execute(
                "UPDATE users SET first_name = ?, last_name = ?, is_active = 1, last_login_at = ?, updated_at = ? WHERE id = ?",
                (first_name, last_name, ts, ts, user_id),
            )
        else:
            cur = conn.execute(
                """
                INSERT INTO users (email, first_name, last_name, is_active, last_login_at, created_at, updated_at)
                VALUES (?, ?, ?, 1, ?, ?, ?)
                """,
                (email_norm, first_name, last_name, ts, ts, ts),
            )
            user_id = cur.lastrowid

        admin_role = conn.execute(
            "SELECT id FROM roles WHERE code = ?", (RoleCode.ADMIN,)
        ).fetchone()
        if admin_role:
            conn.execute(
                "INSERT OR IGNORE INTO user_roles (user_id, role_id, assigned_at) VALUES (?, ?, ?)",
                (user_id, admin_role["id"], ts),
            )

        conn.execute(
            "INSERT INTO local_credentials (user_id, password_hash, updated_at) VALUES (?, ?, ?)",
            (user_id, pw_hash, ts),
        )

        record_audit_event(
            conn,
            actor_user_id=user_id,
            actor_email=email_norm,
            action="INITIAL_ADMIN_SETUP",
            entity_type="user",
            entity_id=user_id,
            details={"school_name": school_name},
        )
        actor = _build_actor_from_user_id(conn, user_id)
        if not actor:
            raise AuthError("Impossible d'ouvrir la session administrateur.")
        return actor


def login_local(
    email: str,
    password: str,
    db_path: Path | str | None = None,
) -> ActorContext:
    email_norm = email.strip().lower()
    if not email_norm or not password:
        raise AuthError("Veuillez saisir votre e-mail et votre mot de passe.")

    with db_session(db_path) as conn:
        user = conn.execute(
            "SELECT * FROM users WHERE LOWER(email) = ?", (email_norm,)
        ).fetchone()
        if not user:
            raise AuthError("Identifiants incorrects.")
        if not user["is_active"]:
            raise AuthError("Ce compte est désactivé. Contactez un administrateur.")

        cred = conn.execute(
            "SELECT password_hash FROM local_credentials WHERE user_id = ?",
            (user["id"],),
        ).fetchone()
        if not cred or not verify_local_password(password, cred["password_hash"]):
            raise AuthError("Identifiants incorrects.")

        ts = now_ms()
        conn.execute(
            "UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?",
            (ts, ts, user["id"]),
        )
        record_audit_event(
            conn,
            actor_user_id=user["id"],
            actor_email=user["email"],
            action="AUTH_LOGIN",
            entity_type="session",
            entity_id=user["id"],
        )
        actor = _build_actor_from_user_id(conn, user["id"])
        if not actor:
            raise AuthError("Profil utilisateur introuvable.")
        return actor


def log_logout(actor: ActorContext, db_path: Path | str | None = None) -> None:
    with db_session(db_path) as conn:
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="AUTH_LOGOUT",
            entity_type="session",
            entity_id=actor.id,
        )


def refresh_actor_context(user_id: int, db_path: Path | str | None = None) -> ActorContext | None:
    with db_session(db_path) as conn:
        return _build_actor_from_user_id(conn, user_id)


def update_own_profile(
    actor: ActorContext,
    *,
    first_name: str,
    last_name: str,
    phone: str | None,
    db_path: Path | str | None = None,
) -> ActorContext:
    first_name = first_name.strip()
    last_name = last_name.strip()
    if len(first_name) < 2 or len(last_name) < 2:
        raise ValidationError("Le prénom et le nom doivent contenir au moins 2 caractères.")

    with db_session(db_path) as conn:
        conn.execute(
            """
            UPDATE users
            SET first_name = ?, last_name = ?, phone = ?, updated_at = ?
            WHERE id = ?
            """,
            (first_name, last_name, (phone or "").strip() or None, now_ms(), actor.id),
        )
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="PROFILE_UPDATED",
            entity_type="user",
            entity_id=actor.id,
            details={"first_name": first_name, "last_name": last_name},
        )
        refreshed = _build_actor_from_user_id(conn, actor.id)
        assert refreshed is not None
        return refreshed


def change_own_password(
    actor: ActorContext,
    *,
    current_password: str,
    new_password: str,
    db_path: Path | str | None = None,
) -> None:
    new_hash = hash_local_password(new_password)
    with db_session(db_path) as conn:
        cred = conn.execute(
            "SELECT password_hash FROM local_credentials WHERE user_id = ?",
            (actor.id,),
        ).fetchone()
        if cred and not verify_local_password(current_password, cred["password_hash"]):
            raise AuthError("Le mot de passe actuel est incorrect.")

        ts = now_ms()
        if cred:
            conn.execute(
                "UPDATE local_credentials SET password_hash = ?, updated_at = ? WHERE user_id = ?",
                (new_hash, ts, actor.id),
            )
        else:
            conn.execute(
                "INSERT INTO local_credentials (user_id, password_hash, updated_at) VALUES (?, ?, ?)",
                (actor.id, new_hash, ts),
            )
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="PASSWORD_CHANGED",
            entity_type="user",
            entity_id=actor.id,
        )
