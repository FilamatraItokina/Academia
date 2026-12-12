"""Service de gestion des niveaux, séries, salles et classes."""

from __future__ import annotations

import sqlite3
from pathlib import Path
from typing import Any

from academia.core.errors import ConflictError, ForbiddenError, NotFoundError, ValidationError
from academia.core.session import ActorContext
from academia.db.connection import db_session, now_ms
from academia.services.audit_service import record_audit_event

DEFAULT_LEVELS = [
    ("6E", "Sixième (6e)", "COLLEGE", 1),
    ("5E", "Cinquième (5e)", "COLLEGE", 2),
    ("4E", "Quatrième (4e)", "COLLEGE", 3),
    ("3E", "Troisième (3e)", "COLLEGE", 4),
    ("2NDE", "Seconde", "LYCEE", 5),
    ("1ERE", "Première", "LYCEE", 6),
    ("TLE", "Terminale", "LYCEE", 7),
]

DEFAULT_SERIES = [
    ("GEN", "Générale", "Tronc commun général"),
    ("L", "Littéraire (L)", "Série littéraire, langues et philosophie"),
    ("ES", "Économique & Sociale (ES)", "Sciences économiques, sociales et mathématiques"),
    ("S", "Scientifique (S)", "Mathématiques, physique-chimie et SVT"),
]


def list_levels(db_path: Path | str | None = None) -> list[dict[str, Any]]:
    with db_session(db_path) as conn:
        rows = conn.execute(
            """
            SELECT l.*,
                   (SELECT COUNT(*) FROM classes c WHERE c.level_id = l.id) AS classes_count
            FROM levels l
            ORDER BY l.order_index ASC, l.id ASC
            """
        ).fetchall()
        return [dict(r) for r in rows]


def create_level(data: dict[str, Any], actor: ActorContext, db_path: Path | str | None = None) -> dict[str, Any]:
    actor.require_permission("classes:manage")
    code = str(data.get("code", "")).strip().upper()
    name = str(data.get("name", "")).strip()
    cycle = str(data.get("cycle", "COLLEGE")).strip()
    order_index = int(data.get("order_index", 1))
    if not code or len(name) < 2:
        raise ValidationError("Le code et le nom du niveau sont requis.")
    if cycle not in {"PRIMAIRE", "COLLEGE", "LYCEE"}:
        raise ValidationError("Cycle scolaire invalide.")

    with db_session(db_path) as conn:
        if conn.execute("SELECT id FROM levels WHERE code = ?", (code,)).fetchone():
            raise ConflictError(f"Un niveau avec le code « {code} » existe déjà.")
        ts = now_ms()
        cur = conn.execute(
            "INSERT INTO levels (code, name, cycle, order_index, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
            (code, name, cycle, order_index, ts, ts),
        )
        lid = cur.lastrowid
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="LEVEL_CREATED",
            entity_type="level",
            entity_id=lid,
            details={"code": code, "name": name},
        )
        return dict(conn.execute("SELECT *, 0 AS classes_count FROM levels WHERE id = ?", (lid,)).fetchone())


def update_level(level_id: int, data: dict[str, Any], actor: ActorContext, db_path: Path | str | None = None) -> dict[str, Any]:
    actor.require_permission("classes:manage")
    with db_session(db_path) as conn:
        existing = conn.execute("SELECT * FROM levels WHERE id = ?", (level_id,)).fetchone()
        if not existing:
            raise NotFoundError("Niveau introuvable.")
        code = str(data.get("code", existing["code"])).strip().upper()
        name = str(data.get("name", existing["name"])).strip()
        cycle = str(data.get("cycle", existing["cycle"])).strip()
        order_index = int(data.get("order_index", existing["order_index"]))
        if code != existing["code"] and conn.execute("SELECT id FROM levels WHERE code = ?", (code,)).fetchone():
            raise ConflictError(f"Un niveau avec le code « {code} » existe déjà.")
        conn.execute(
            "UPDATE levels SET code = ?, name = ?, cycle = ?, order_index = ?, updated_at = ? WHERE id = ?",
            (code, name, cycle, order_index, now_ms(), level_id),
        )
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="LEVEL_UPDATED",
            entity_type="level",
            entity_id=level_id,
            details={"code": code, "name": name},
        )
        return dict(conn.execute("SELECT * FROM levels WHERE id = ?", (level_id,)).fetchone())


def delete_level(level_id: int, actor: ActorContext, db_path: Path | str | None = None) -> None:
    actor.require_permission("classes:manage")
    with db_session(db_path) as conn:
        existing = conn.execute("SELECT * FROM levels WHERE id = ?", (level_id,)).fetchone()
        if not existing:
            raise NotFoundError("Niveau introuvable.")
        cnt = conn.execute("SELECT COUNT(*) FROM classes WHERE level_id = ?", (level_id,)).fetchone()[0]
        if cnt > 0:
            raise ConflictError(
                f"Impossible de supprimer le niveau « {existing['name']} » : {cnt} classe(s) y sont encore rattachées."
            )
        conn.execute("DELETE FROM levels WHERE id = ?", (level_id,))
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="LEVEL_DELETED",
            entity_type="level",
            entity_id=level_id,
            details={"code": existing["code"], "name": existing["name"]},
        )


def initialize_default_levels(actor: ActorContext, db_path: Path | str | None = None) -> list[dict[str, Any]]:
    actor.require_permission("classes:manage")
    with db_session(db_path) as conn:
        ts = now_ms()
        for code, name, cycle, order_idx in DEFAULT_LEVELS:
            conn.execute(
                "INSERT OR IGNORE INTO levels (code, name, cycle, order_index, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
                (code, name, cycle, order_idx, ts, ts),
            )
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="LEVELS_SEEDED",
            entity_type="level",
        )
    return list_levels(db_path)


def list_series(db_path: Path | str | None = None) -> list[dict[str, Any]]:
    with db_session(db_path) as conn:
        rows = conn.execute("SELECT * FROM series ORDER BY name ASC").fetchall()
        return [dict(r) for r in rows]


def create_series(data: dict[str, Any], actor: ActorContext, db_path: Path | str | None = None) -> dict[str, Any]:
    actor.require_permission("classes:manage")
    code = str(data.get("code", "")).strip().upper()
    name = str(data.get("name", "")).strip()
    description = str(data.get("description", "")).strip()
    if not code or len(name) < 2:
        raise ValidationError("Le code et le nom de la série sont requis.")
    with db_session(db_path) as conn:
        if conn.execute("SELECT id FROM series WHERE code = ?", (code,)).fetchone():
            raise ConflictError(f"Une série avec le code « {code} » existe déjà.")
        ts = now_ms()
        cur = conn.execute(
            "INSERT INTO series (code, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
            (code, name, description, ts, ts),
        )
        sid = cur.lastrowid
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="SERIES_CREATED",
            entity_type="series",
            entity_id=sid,
            details={"code": code, "name": name},
        )
        return dict(conn.execute("SELECT * FROM series WHERE id = ?", (sid,)).fetchone())


def update_series(series_id: int, data: dict[str, Any], actor: ActorContext, db_path: Path | str | None = None) -> dict[str, Any]:
    actor.require_permission("classes:manage")
    with db_session(db_path) as conn:
        existing = conn.execute("SELECT * FROM series WHERE id = ?", (series_id,)).fetchone()
        if not existing:
            raise NotFoundError("Série introuvable.")
        code = str(data.get("code", existing["code"])).strip().upper()
        name = str(data.get("name", existing["name"])).strip()
        description = str(data.get("description", existing["description"])).strip()
        if code != existing["code"] and conn.execute("SELECT id FROM series WHERE code = ?", (code,)).fetchone():
            raise ConflictError(f"Une série avec le code « {code} » existe déjà.")
        conn.execute(
            "UPDATE series SET code = ?, name = ?, description = ?, updated_at = ? WHERE id = ?",
            (code, name, description, now_ms(), series_id),
        )
        return dict(conn.execute("SELECT * FROM series WHERE id = ?", (series_id,)).fetchone())


def delete_series(series_id: int, actor: ActorContext, db_path: Path | str | None = None) -> None:
    actor.require_permission("classes:manage")
    with db_session(db_path) as conn:
        existing = conn.execute("SELECT * FROM series WHERE id = ?", (series_id,)).fetchone()
        if not existing:
            raise NotFoundError("Série introuvable.")
        conn.execute("DELETE FROM series WHERE id = ?", (series_id,))
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="SERIES_DELETED",
            entity_type="series",
            entity_id=series_id,
            details={"code": existing["code"], "name": existing["name"]},
        )


def initialize_default_series(actor: ActorContext, db_path: Path | str | None = None) -> list[dict[str, Any]]:
    actor.require_permission("classes:manage")
    with db_session(db_path) as conn:
        ts = now_ms()
        for code, name, desc in DEFAULT_SERIES:
            conn.execute(
                "INSERT OR IGNORE INTO series (code, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
                (code, name, desc, ts, ts),
            )
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="SERIES_SEEDED",
            entity_type="series",
        )
    return list_series(db_path)


def list_classrooms(db_path: Path | str | None = None) -> list[dict[str, Any]]:
    with db_session(db_path) as conn:
        rows = conn.execute("SELECT * FROM classrooms ORDER BY code ASC").fetchall()
        out = []
        for r in rows:
            d = dict(r)
            d["is_active"] = bool(d["is_active"])
            out.append(d)
        return out


def create_classroom(data: dict[str, Any], actor: ActorContext, db_path: Path | str | None = None) -> dict[str, Any]:
    actor.require_permission("classes:manage")
    code = str(data.get("code", "")).strip().upper()
    name = str(data.get("name", "")).strip()
    building = str(data.get("building", "Bâtiment principal")).strip() or "Bâtiment principal"
    capacity = int(data.get("capacity", 35))
    room_type = str(data.get("room_type", "CLASSROOM")).strip()
    is_active = bool(data.get("is_active", True))
    if not code or len(name) < 2:
        raise ValidationError("Le code et le nom de la salle sont requis.")
    if capacity < 1:
        raise ValidationError("La capacité doit être supérieure à 0.")

    with db_session(db_path) as conn:
        if conn.execute("SELECT id FROM classrooms WHERE code = ?", (code,)).fetchone():
            raise ConflictError(f"Une salle avec le code « {code} » existe déjà.")
        ts = now_ms()
        cur = conn.execute(
            """
            INSERT INTO classrooms (code, name, building, capacity, room_type, is_active, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (code, name, building, capacity, room_type, 1 if is_active else 0, ts, ts),
        )
        cid = cur.lastrowid
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="CLASSROOM_CREATED",
            entity_type="classroom",
            entity_id=cid,
            details={"code": code, "name": name, "capacity": capacity},
        )
        d = dict(conn.execute("SELECT * FROM classrooms WHERE id = ?", (cid,)).fetchone())
        d["is_active"] = bool(d["is_active"])
        return d


def update_classroom(classroom_id: int, data: dict[str, Any], actor: ActorContext, db_path: Path | str | None = None) -> dict[str, Any]:
    actor.require_permission("classes:manage")
    with db_session(db_path) as conn:
        existing = conn.execute("SELECT * FROM classrooms WHERE id = ?", (classroom_id,)).fetchone()
        if not existing:
            raise NotFoundError("Salle introuvable.")
        code = str(data.get("code", existing["code"])).strip().upper()
        name = str(data.get("name", existing["name"])).strip()
        building = str(data.get("building", existing["building"])).strip()
        capacity = int(data.get("capacity", existing["capacity"]))
        room_type = str(data.get("room_type", existing["room_type"])).strip()
        is_active = bool(data.get("is_active", existing["is_active"]))
        if capacity < 1:
            raise ValidationError("La capacité doit être supérieure à 0.")
        if code != existing["code"] and conn.execute("SELECT id FROM classrooms WHERE code = ?", (code,)).fetchone():
            raise ConflictError(f"Une salle avec le code « {code} » existe déjà.")
        conn.execute(
            """
            UPDATE classrooms
            SET code = ?, name = ?, building = ?, capacity = ?, room_type = ?, is_active = ?, updated_at = ?
            WHERE id = ?
            """,
            (code, name, building, capacity, room_type, 1 if is_active else 0, now_ms(), classroom_id),
        )
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="CLASSROOM_UPDATED",
            entity_type="classroom",
            entity_id=classroom_id,
            details={"code": code, "capacity": capacity, "is_active": is_active},
        )
        d = dict(conn.execute("SELECT * FROM classrooms WHERE id = ?", (classroom_id,)).fetchone())
        d["is_active"] = bool(d["is_active"])
        return d


def delete_classroom(classroom_id: int, actor: ActorContext, db_path: Path | str | None = None) -> None:
    actor.require_permission("classes:manage")
    with db_session(db_path) as conn:
        existing = conn.execute("SELECT * FROM classrooms WHERE id = ?", (classroom_id,)).fetchone()
        if not existing:
            raise NotFoundError("Salle introuvable.")
        conn.execute("DELETE FROM classrooms WHERE id = ?", (classroom_id,))
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="CLASSROOM_DELETED",
            entity_type="classroom",
            entity_id=classroom_id,
            details={"code": existing["code"], "name": existing["name"]},
        )


def _fetch_class_row(conn: sqlite3.Connection, class_id: int) -> dict[str, Any] | None:
    row = conn.execute(
        """
        SELECT c.*,
               ay.name AS academic_year_name, ay.status AS academic_year_status,
               l.code AS level_code, l.name AS level_name, l.order_index AS level_order,
               s.code AS series_code, s.name AS series_name,
               cr.code AS classroom_code, cr.name AS classroom_name,
               (SELECT COUNT(*) FROM enrollments e WHERE e.class_id = c.id AND e.status = 'ACTIVE') AS enrolled_count
        FROM classes c
        INNER JOIN academic_years ay ON ay.id = c.academic_year_id
        INNER JOIN levels l ON l.id = c.level_id
        LEFT JOIN series s ON s.id = c.series_id
        LEFT JOIN classrooms cr ON cr.id = c.classroom_id
        WHERE c.id = ?
        """,
        (class_id,),
    ).fetchone()
    if not row:
        return None
    d = dict(row)
    d["is_archived"] = bool(d["is_archived"])
    return d


def list_classes(
    *,
    academic_year_id: int | None = None,
    search: str = "",
    include_archived: bool = False,
    db_path: Path | str | None = None,
) -> list[dict[str, Any]]:
    with db_session(db_path) as conn:
        clauses: list[str] = []
        params: list[Any] = []
        if academic_year_id is not None:
            clauses.append("c.academic_year_id = ?")
            params.append(academic_year_id)
        if not include_archived:
            clauses.append("c.is_archived = 0")
        if search.strip():
            q = f"%{search.strip().lower()}%"
            clauses.append("(LOWER(c.name) LIKE ? OR LOWER(l.name) LIKE ?)")
            params.extend([q, q])
        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        rows = conn.execute(
            f"""
            SELECT c.*,
                   ay.name AS academic_year_name, ay.status AS academic_year_status,
                   l.code AS level_code, l.name AS level_name, l.order_index AS level_order,
                   s.code AS series_code, s.name AS series_name,
                   cr.code AS classroom_code, cr.name AS classroom_name,
                   (SELECT COUNT(*) FROM enrollments e WHERE e.class_id = c.id AND e.status = 'ACTIVE') AS enrolled_count
            FROM classes c
            INNER JOIN academic_years ay ON ay.id = c.academic_year_id
            INNER JOIN levels l ON l.id = c.level_id
            LEFT JOIN series s ON s.id = c.series_id
            LEFT JOIN classrooms cr ON cr.id = c.classroom_id
            {where_sql}
            ORDER BY ay.start_date DESC, l.order_index ASC, c.name ASC
            """,
            tuple(params),
        ).fetchall()
        out = []
        for r in rows:
            d = dict(r)
            d["is_archived"] = bool(d["is_archived"])
            out.append(d)
        return out


def create_class(data: dict[str, Any], actor: ActorContext, db_path: Path | str | None = None) -> dict[str, Any]:
    actor.require_permission("classes:manage")
    name = str(data.get("name", "")).strip()
    academic_year_id = int(data["academic_year_id"])
    level_id = int(data["level_id"])
    series_id = int(data["series_id"]) if data.get("series_id") else None
    classroom_id = int(data["classroom_id"]) if data.get("classroom_id") else None
    capacity = int(data.get("capacity", 35))
    if len(name) < 2:
        raise ValidationError("Le nom de la classe est requis.")
    if capacity < 1:
        raise ValidationError("La capacité doit être supérieure à 0.")

    with db_session(db_path) as conn:
        year = conn.execute("SELECT * FROM academic_years WHERE id = ?", (academic_year_id,)).fetchone()
        if not year:
            raise NotFoundError("Année scolaire introuvable.")
        if year["status"] == "CLOSED":
            raise ForbiddenError("Impossible de créer une classe dans une année scolaire clôturée.")
        level = conn.execute("SELECT * FROM levels WHERE id = ?", (level_id,)).fetchone()
        if not level:
            raise NotFoundError("Niveau scolaire introuvable.")
        if classroom_id:
            room = conn.execute("SELECT * FROM classrooms WHERE id = ?", (classroom_id,)).fetchone()
            if not room:
                raise NotFoundError("Salle attribuée introuvable.")
            if not room["is_active"]:
                raise ValidationError("La salle sélectionnée est désactivée.")
            if capacity > room["capacity"]:
                raise ValidationError(
                    f"La capacité de la classe ({capacity}) dépasse celle de la salle « {room['name']} » ({room['capacity']} places)."
                )
        if conn.execute(
            "SELECT id FROM classes WHERE academic_year_id = ? AND name = ?",
            (academic_year_id, name),
        ).fetchone():
            raise ConflictError(f"Une classe nommée « {name} » existe déjà pour l’année {year['name']}.")

        ts = now_ms()
        cur = conn.execute(
            """
            INSERT INTO classes
            (name, academic_year_id, level_id, series_id, classroom_id, capacity, is_archived, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)
            """,
            (name, academic_year_id, level_id, series_id, classroom_id, capacity, ts, ts),
        )
        cid = cur.lastrowid
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="CLASS_CREATED",
            entity_type="class",
            entity_id=cid,
            details={"name": name, "year": year["name"], "level": level["code"]},
        )
        return _fetch_class_row(conn, cid)  # type: ignore[return-value]


def update_class(class_id: int, data: dict[str, Any], actor: ActorContext, db_path: Path | str | None = None) -> dict[str, Any]:
    actor.require_permission("classes:manage")
    with db_session(db_path) as conn:
        existing = _fetch_class_row(conn, class_id)
        if not existing:
            raise NotFoundError("Classe introuvable.")
        if existing["academic_year_status"] == "CLOSED":
            raise ForbiddenError("Les classes d’une année clôturée sont en lecture seule.")

        name = str(data.get("name", existing["name"])).strip()
        level_id = int(data.get("level_id", existing["level_id"]))
        series_id = (
            (int(data["series_id"]) if data["series_id"] else None)
            if "series_id" in data
            else existing["series_id"]
        )
        classroom_id = (
            (int(data["classroom_id"]) if data["classroom_id"] else None)
            if "classroom_id" in data
            else existing["classroom_id"]
        )
        capacity = int(data.get("capacity", existing["capacity"]))
        is_archived = bool(data.get("is_archived", existing["is_archived"]))

        if classroom_id:
            room = conn.execute("SELECT * FROM classrooms WHERE id = ?", (classroom_id,)).fetchone()
            if not room:
                raise NotFoundError("Salle introuvable.")
            if capacity > room["capacity"]:
                raise ValidationError(
                    f"La capacité de la classe ({capacity}) dépasse celle de la salle « {room['name']} » ({room['capacity']} places)."
                )
        if name != existing["name"] and conn.execute(
            "SELECT id FROM classes WHERE academic_year_id = ? AND name = ? AND id != ?",
            (existing["academic_year_id"], name, class_id),
        ).fetchone():
            raise ConflictError(f"Une classe nommée « {name} » existe déjà cette année.")

        conn.execute(
            """
            UPDATE classes
            SET name = ?, level_id = ?, series_id = ?, classroom_id = ?, capacity = ?, is_archived = ?, updated_at = ?
            WHERE id = ?
            """,
            (name, level_id, series_id, classroom_id, capacity, 1 if is_archived else 0, now_ms(), class_id),
        )
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="CLASS_UPDATED",
            entity_type="class",
            entity_id=class_id,
            details={"name": name, "is_archived": is_archived},
        )
        return _fetch_class_row(conn, class_id)  # type: ignore[return-value]


def delete_class(class_id: int, force: bool, actor: ActorContext, db_path: Path | str | None = None) -> None:
    actor.require_permission("classes:manage")
    with db_session(db_path) as conn:
        existing = _fetch_class_row(conn, class_id)
        if not existing:
            raise NotFoundError("Classe introuvable.")
        if existing["academic_year_status"] == "CLOSED":
            raise ForbiddenError(
                "Impossible de supprimer une classe d’une année scolaire clôturée. Réouvrez l’année d’abord."
            )
        enrollments_cnt = conn.execute("SELECT COUNT(*) FROM enrollments WHERE class_id = ?", (class_id,)).fetchone()[0]
        cs_cnt = conn.execute("SELECT COUNT(*) FROM class_subjects WHERE class_id = ?", (class_id,)).fetchone()[0]
        rc_cnt = conn.execute("SELECT COUNT(*) FROM report_cards WHERE class_id = ?", (class_id,)).fetchone()[0]
        att_cnt = conn.execute("SELECT COUNT(*) FROM student_attendances WHERE class_id = ?", (class_id,)).fetchone()[0]
        total = enrollments_cnt + cs_cnt + rc_cnt + att_cnt
        if total > 0 and not force:
            raise ConflictError(
                f"La classe « {existing['name']} » contient des données liées ({enrollments_cnt} inscription(s), {cs_cnt} matière(s), {rc_cnt} bulletin(s)). Confirmez la suppression complète pour tout effacer."
            )
        conn.execute("DELETE FROM enrollments WHERE class_id = ?", (class_id,))
        conn.execute("DELETE FROM classes WHERE id = ?", (class_id,))
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="CLASS_DELETED",
            entity_type="class",
            entity_id=class_id,
            details={"name": existing["name"], "force": force},
        )
