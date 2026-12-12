"""Service de gestion des utilisateurs, rôles et matrice des permissions."""

from __future__ import annotations

import sqlite3
from pathlib import Path
from typing import Any

from academia.config.rbac import RoleCode, is_local_single_pc_mode, resolve_default_role_permissions
from academia.core.errors import ConflictError, ForbiddenError, NotFoundError, ValidationError
from academia.core.security import hash_local_password, is_valid_email
from academia.core.session import ActorContext
from academia.db.connection import db_session, now_ms
from academia.services.audit_service import record_audit_event


def _hydrate_users(conn: sqlite3.Connection, user_rows: list[sqlite3.Row]) -> list[dict[str, Any]]:
    if not user_rows:
        return []
    user_ids = [r["id"] for r in user_rows]
    placeholders = ",".join("?" for _ in user_ids)
    role_rows = conn.execute(
        f"""
        SELECT ur.user_id, r.id AS role_id, r.code, r.name
        FROM user_roles ur
        INNER JOIN roles r ON r.id = ur.role_id
        WHERE ur.user_id IN ({placeholders})
        ORDER BY r.id
        """,
        tuple(user_ids),
    ).fetchall()
    cred_rows = conn.execute(
        f"SELECT user_id FROM local_credentials WHERE user_id IN ({placeholders})",
        tuple(user_ids),
    ).fetchall()
    has_cred_ids = {r["user_id"] for r in cred_rows}

    roles_by_user: dict[int, list[dict[str, Any]]] = {}
    for rr in role_rows:
        roles_by_user.setdefault(rr["user_id"], []).append(
            {"id": rr["role_id"], "code": rr["code"], "name": rr["name"]}
        )

    result = []
    for u in user_rows:
        result.append(
            {
                "id": u["id"],
                "email": u["email"],
                "first_name": u["first_name"],
                "last_name": u["last_name"],
                "phone": u["phone"] or "",
                "is_active": bool(u["is_active"]),
                "has_local_password": u["id"] in has_cred_ids,
                "last_login_at": u["last_login_at"],
                "created_at": u["created_at"],
                "roles": roles_by_user.get(u["id"], []),
            }
        )
    return result


def _count_other_active_admins(conn: sqlite3.Connection, exclude_user_id: int) -> int:
    row = conn.execute(
        """
        SELECT COUNT(DISTINCT u.id) AS cnt
        FROM users u
        INNER JOIN user_roles ur ON ur.user_id = u.id
        INNER JOIN roles r ON r.id = ur.role_id
        WHERE r.code = ? AND u.is_active = 1 AND u.id != ?
        """,
        (RoleCode.ADMIN, exclude_user_id),
    ).fetchone()
    return int(row["cnt"])


def list_users(
    *,
    search: str = "",
    role_code: str = "",
    is_active: bool | None = None,
    db_path: Path | str | None = None,
) -> list[dict[str, Any]]:
    with db_session(db_path) as conn:
        clauses: list[str] = []
        params: list[Any] = []
        if search.strip():
            q = f"%{search.strip().lower()}%"
            clauses.append(
                "(LOWER(u.email) LIKE ? OR LOWER(u.first_name) LIKE ? OR LOWER(u.last_name) LIKE ?)"
            )
            params.extend([q, q, q])
        if is_active is not None:
            clauses.append("u.is_active = ?")
            params.append(1 if is_active else 0)
        if role_code.strip():
            clauses.append(
                "EXISTS (SELECT 1 FROM user_roles ur INNER JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id AND r.code = ?)"
            )
            params.append(role_code.strip())

        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        rows = conn.execute(
            f"SELECT u.* FROM users u {where_sql} ORDER BY u.last_name, u.first_name",
            tuple(params),
        ).fetchall()
        return _hydrate_users(conn, rows)


def create_user(
    data: dict[str, Any],
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    actor.require_permission("users:write")
    email = str(data.get("email", "")).strip().lower()
    first_name = str(data.get("first_name", "")).strip()
    last_name = str(data.get("last_name", "")).strip()
    phone = str(data.get("phone", "")).strip() or None
    is_active = bool(data.get("is_active", True))
    role_codes = [str(c).strip() for c in data.get("role_codes", []) if str(c).strip()]
    local_password = str(data.get("local_password", "")).strip()

    if not is_valid_email(email):
        raise ValidationError("Adresse e-mail invalide.")
    if len(first_name) < 2 or len(last_name) < 2:
        raise ValidationError("Le prénom et le nom doivent contenir au moins 2 caractères.")
    if not role_codes:
        raise ValidationError("Sélectionnez au moins un rôle.")

    pw_hash = hash_local_password(local_password) if local_password else None

    with db_session(db_path) as conn:
        dup = conn.execute("SELECT id FROM users WHERE LOWER(email) = ?", (email,)).fetchone()
        if dup:
            raise ConflictError("Un compte existe déjà avec cette adresse e-mail.")

        placeholders = ",".join("?" for _ in set(role_codes))
        matched = conn.execute(
            f"SELECT id, code FROM roles WHERE code IN ({placeholders})",
            tuple(set(role_codes)),
        ).fetchall()
        if len(matched) != len(set(role_codes)):
            raise ValidationError("Un ou plusieurs codes de rôle sont invalides.")

        ts = now_ms()
        cur = conn.execute(
            """
            INSERT INTO users (email, first_name, last_name, phone, is_active, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (email, first_name, last_name, phone, 1 if is_active else 0, ts, ts),
        )
        user_id = cur.lastrowid
        for r in matched:
            conn.execute(
                "INSERT INTO user_roles (user_id, role_id, assigned_at) VALUES (?, ?, ?)",
                (user_id, r["id"], ts),
            )
        if pw_hash:
            conn.execute(
                "INSERT INTO local_credentials (user_id, password_hash, updated_at) VALUES (?, ?, ?)",
                (user_id, pw_hash, ts),
            )

        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="USER_CREATED",
            entity_type="user",
            entity_id=user_id,
            details={"email": email, "roles": [r["code"] for r in matched], "is_active": is_active},
        )
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        return _hydrate_users(conn, [row])[0]


def update_user(
    target_user_id: int,
    data: dict[str, Any],
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    actor.require_permission("users:write")
    with db_session(db_path) as conn:
        row = conn.execute("SELECT * FROM users WHERE id = ?", (target_user_id,)).fetchone()
        if not row:
            raise NotFoundError("Utilisateur introuvable.")
        target = _hydrate_users(conn, [row])[0]

        if actor.id == target_user_id and data.get("is_active") is False:
            raise ForbiddenError("Vous ne pouvez pas désactiver votre propre compte.")

        role_codes_input = data.get("role_codes")
        if role_codes_input is not None:
            role_codes = [str(c).strip() for c in role_codes_input if str(c).strip()]
            if not role_codes:
                raise ValidationError("L'utilisateur doit posséder au moins un rôle.")
        else:
            role_codes = None

        target_was_admin = any(r["code"] == RoleCode.ADMIN for r in target["roles"])
        will_be_admin = (
            target_was_admin if role_codes is None else (RoleCode.ADMIN in role_codes)
        )
        will_be_active = (
            target["is_active"] if "is_active" not in data else bool(data["is_active"])
        )

        if target_was_admin and target["is_active"] and (not will_be_admin or not will_be_active):
            if _count_other_active_admins(conn, target_user_id) == 0:
                raise ForbiddenError(
                    "Impossible de retirer ou désactiver le dernier administrateur actif."
                )

        first_name = str(data.get("first_name", target["first_name"])).strip()
        last_name = str(data.get("last_name", target["last_name"])).strip()
        if len(first_name) < 2 or len(last_name) < 2:
            raise ValidationError("Le prénom et le nom doivent contenir au moins 2 caractères.")
        phone = (
            str(data["phone"]).strip() or None
            if "phone" in data
            else (target["phone"] or None)
        )

        ts = now_ms()
        conn.execute(
            """
            UPDATE users
            SET first_name = ?, last_name = ?, phone = ?, is_active = ?, updated_at = ?
            WHERE id = ?
            """,
            (first_name, last_name, phone, 1 if will_be_active else 0, ts, target_user_id),
        )

        if role_codes is not None:
            placeholders = ",".join("?" for _ in set(role_codes))
            matched = conn.execute(
                f"SELECT id, code FROM roles WHERE code IN ({placeholders})",
                tuple(set(role_codes)),
            ).fetchall()
            if len(matched) != len(set(role_codes)):
                raise ValidationError("Un ou plusieurs codes de rôle sont invalides.")
            conn.execute("DELETE FROM user_roles WHERE user_id = ?", (target_user_id,))
            for r in matched:
                conn.execute(
                    "INSERT INTO user_roles (user_id, role_id, assigned_at) VALUES (?, ?, ?)",
                    (target_user_id, r["id"], ts),
                )

        if data.get("local_password"):
            pw_hash = hash_local_password(str(data["local_password"]))
            has_cred = conn.execute(
                "SELECT 1 FROM local_credentials WHERE user_id = ?", (target_user_id,)
            ).fetchone()
            if has_cred:
                conn.execute(
                    "UPDATE local_credentials SET password_hash = ?, updated_at = ? WHERE user_id = ?",
                    (pw_hash, ts, target_user_id),
                )
            else:
                conn.execute(
                    "INSERT INTO local_credentials (user_id, password_hash, updated_at) VALUES (?, ?, ?)",
                    (target_user_id, pw_hash, ts),
                )

        action = (
            "USER_STATUS_CHANGED"
            if will_be_active != target["is_active"]
            else "USER_UPDATED"
        )
        updated_row = conn.execute("SELECT * FROM users WHERE id = ?", (target_user_id,)).fetchone()
        hydrated = _hydrate_users(conn, [updated_row])[0]
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action=action,
            entity_type="user",
            entity_id=target_user_id,
            details={
                "email": hydrated["email"],
                "is_active": hydrated["is_active"],
                "roles": [r["code"] for r in hydrated["roles"]],
            },
        )
        return hydrated


def set_user_password(
    target_user_id: int,
    new_password: str,
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> None:
    actor.require_permission("users:write")
    pw_hash = hash_local_password(new_password)
    with db_session(db_path) as conn:
        user = conn.execute("SELECT id, email FROM users WHERE id = ?", (target_user_id,)).fetchone()
        if not user:
            raise NotFoundError("Utilisateur introuvable.")
        ts = now_ms()
        conn.execute(
            """
            INSERT INTO local_credentials (user_id, password_hash, updated_at)
            VALUES (?, ?, ?)
            ON CONFLICT(user_id) DO UPDATE SET password_hash = excluded.password_hash, updated_at = excluded.updated_at
            """,
            (target_user_id, pw_hash, ts),
        )
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="USER_LOCAL_PASSWORD_SET",
            entity_type="user",
            entity_id=target_user_id,
            details={"email": user["email"]},
        )


def delete_user(
    target_user_id: int,
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> None:
    actor.require_permission("users:write")
    if actor.id == target_user_id:
        raise ForbiddenError("Vous ne pouvez pas supprimer votre propre compte.")
    with db_session(db_path) as conn:
        row = conn.execute("SELECT * FROM users WHERE id = ?", (target_user_id,)).fetchone()
        if not row:
            raise NotFoundError("Utilisateur introuvable.")
        target = _hydrate_users(conn, [row])[0]
        is_active_admin = target["is_active"] and any(
            r["code"] == RoleCode.ADMIN for r in target["roles"]
        )
        if is_active_admin and _count_other_active_admins(conn, target_user_id) == 0:
            raise ForbiddenError("Impossible de supprimer le dernier administrateur actif.")

        conn.execute("DELETE FROM users WHERE id = ?", (target_user_id,))
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="USER_DELETED",
            entity_type="user",
            entity_id=target_user_id,
            details={
                "email": target["email"],
                "full_name": f"{target['first_name']} {target['last_name']}",
                "roles": [r["code"] for r in target["roles"]],
            },
        )


def list_roles(db_path: Path | str | None = None) -> list[dict[str, Any]]:
    with db_session(db_path) as conn:
        roles = conn.execute("SELECT * FROM roles ORDER BY id").fetchall()
        rp_rows = conn.execute(
            """
            SELECT rp.role_id, p.code
            FROM role_permissions rp
            INNER JOIN permissions p ON p.id = rp.permission_id
            ORDER BY p.code
            """
        ).fetchall()
        perms_by_role: dict[int, list[str]] = {}
        for row in rp_rows:
            perms_by_role.setdefault(row["role_id"], []).append(row["code"])
        return [
            {
                "id": r["id"],
                "code": r["code"],
                "name": r["name"],
                "description": r["description"],
                "is_system": bool(r["is_system"]),
                "permissions": perms_by_role.get(r["id"], []),
            }
            for r in roles
        ]


def list_permissions(db_path: Path | str | None = None) -> list[dict[str, Any]]:
    with db_session(db_path) as conn:
        rows = conn.execute("SELECT * FROM permissions ORDER BY id").fetchall()
        return [dict(r) for r in rows]


def update_role_permissions(
    role_id: int,
    permission_codes: list[str],
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> list[str]:
    actor.require_permission("roles:manage")
    requested = sorted(set(permission_codes))
    with db_session(db_path) as conn:
        role = conn.execute("SELECT * FROM roles WHERE id = ?", (role_id,)).fetchone()
        if not role:
            raise NotFoundError("Rôle introuvable.")

        if (
            is_local_single_pc_mode()
            and role["code"] == RoleCode.SECRETARY
            and not all(
                c in requested for c in resolve_default_role_permissions(True)[RoleCode.SECRETARY]
            )
        ):
            raise ForbiddenError(
                "En mode mono-PC, le rôle Secrétaire doit conserver toutes les permissions système."
            )

        if role["code"] == RoleCode.ADMIN and "roles:manage" not in requested:
            raise ForbiddenError(
                "Le rôle Administrateur doit conserver la permission roles:manage."
            )

        all_perms = conn.execute("SELECT id, code FROM permissions").fetchall()
        perm_by_code = {p["code"]: p["id"] for p in all_perms}
        perm_ids: list[int] = []
        for code in requested:
            if code not in perm_by_code:
                raise ValidationError(f"Permission inconnue : {code}")
            perm_ids.append(perm_by_code[code])

        conn.execute("DELETE FROM role_permissions WHERE role_id = ?", (role_id,))
        for pid in perm_ids:
            conn.execute(
                "INSERT INTO role_permissions (role_id, permission_id) VALUES (?, ?)",
                (role_id, pid),
            )

        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="ROLE_PERMISSIONS_UPDATED",
            entity_type="role",
            entity_id=role_id,
            details={"role_code": role["code"], "permission_count": len(requested)},
        )
        return requested
