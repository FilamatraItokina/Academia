"""Service du journal d'audit et suivi des opérations sensibles."""

from __future__ import annotations

import json
import sqlite3
from pathlib import Path
from typing import Any

from academia.db.connection import db_session, now_ms


def record_audit_event(
    conn: sqlite3.Connection,
    *,
    actor_user_id: int | None,
    actor_email: str | None,
    action: str,
    entity_type: str,
    entity_id: str | int | None = None,
    details: dict[str, Any] | None = None,
    ip_address: str | None = "local-desktop",
) -> None:
    conn.execute(
        """
        INSERT INTO audit_logs
        (actor_user_id, actor_email, action, entity_type, entity_id, details, ip_address, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            actor_user_id,
            actor_email,
            action,
            entity_type,
            None if entity_id is None else str(entity_id),
            None if details is None else json.dumps(details, ensure_ascii=False),
            ip_address,
            now_ms(),
        ),
    )


def list_audit_logs(
    *,
    search: str = "",
    action: str = "",
    entity_type: str = "",
    limit: int = 200,
    offset: int = 0,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    with db_session(db_path) as conn:
        clauses: list[str] = []
        params: list[Any] = []
        if search.strip():
            q = f"%{search.strip().lower()}%"
            clauses.append(
                "(LOWER(COALESCE(actor_email, '')) LIKE ? OR LOWER(action) LIKE ? OR LOWER(entity_type) LIKE ? OR LOWER(COALESCE(details, '')) LIKE ?)"
            )
            params.extend([q, q, q, q])
        if action.strip():
            clauses.append("action = ?")
            params.append(action.strip())
        if entity_type.strip():
            clauses.append("entity_type = ?")
            params.append(entity_type.strip())

        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        total = conn.execute(
            f"SELECT COUNT(*) AS cnt FROM audit_logs {where_sql}", tuple(params)
        ).fetchone()["cnt"]

        rows = conn.execute(
            f"""
            SELECT al.*, u.first_name AS actor_first_name, u.last_name AS actor_last_name
            FROM audit_logs al
            LEFT JOIN users u ON u.id = al.actor_user_id
            {where_sql}
            ORDER BY al.created_at DESC, al.id DESC
            LIMIT ? OFFSET ?
            """,
            (*params, limit, offset),
        ).fetchall()

        actions_rows = conn.execute(
            "SELECT DISTINCT action FROM audit_logs ORDER BY action"
        ).fetchall()
        entities_rows = conn.execute(
            "SELECT DISTINCT entity_type FROM audit_logs ORDER BY entity_type"
        ).fetchall()

        items = []
        for r in rows:
            parsed_details = None
            if r["details"]:
                try:
                    parsed_details = json.loads(r["details"])
                except Exception:
                    parsed_details = r["details"]
            items.append(
                {
                    "id": r["id"],
                    "actor_user_id": r["actor_user_id"],
                    "actor_email": r["actor_email"] or "Système",
                    "actor_name": f"{r['actor_first_name'] or ''} {r['actor_last_name'] or ''}".strip(),
                    "action": r["action"],
                    "entity_type": r["entity_type"],
                    "entity_id": r["entity_id"],
                    "details": parsed_details,
                    "created_at": r["created_at"],
                }
            )

        return {
            "items": items,
            "total": int(total),
            "actions": [r["action"] for r in actions_rows],
            "entity_types": [r["entity_type"] for r in entities_rows],
        }
