"""Service de gestion des emplois du temps et détection des conflits horaires."""

from __future__ import annotations

import re
import sqlite3
from pathlib import Path
from typing import Any

from academia.config.rbac import RoleCode
from academia.core.errors import ConflictError, ForbiddenError, NotFoundError, ValidationError
from academia.core.session import ActorContext
from academia.db.connection import db_session, now_ms
from academia.services.audit_service import record_audit_event

WEEKDAYS = [
    (1, "Lundi"),
    (2, "Mardi"),
    (3, "Mercredi"),
    (4, "Jeudi"),
    (5, "Vendredi"),
    (6, "Samedi"),
]
WEEKDAY_MAP = dict(WEEKDAYS)

SLOT_TYPES = {
    "COURSE": "Cours",
    "TD": "Travaux dirigés",
    "TP": "Travaux pratiques",
    "EXAM": "Devoir surveillé",
}

_TIME_RE = re.compile(r"^([01]\d|2[0-3]):([0-5]\d)$")


def parse_time_to_minutes(hhmm: str) -> int:
    m = _TIME_RE.match(str(hhmm).strip())
    if not m:
        raise ValidationError(f"Heure invalide ({hhmm}). Format attendu : HH:MM.")
    return int(m.group(1)) * 60 + int(m.group(2))


def slots_overlap(start_a: str, end_a: str, start_b: str, end_b: str) -> bool:
    sa, ea = parse_time_to_minutes(start_a), parse_time_to_minutes(end_a)
    sb, eb = parse_time_to_minutes(start_b), parse_time_to_minutes(end_b)
    return sa < eb and sb < ea


def compute_subject_hours_allocations(
    curriculum_items: list[dict[str, Any]],
    slots: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    scheduled_minutes_by_cs: dict[int, int] = {}
    for sl in slots:
        cs_id = sl["class_subject_id"]
        dur = parse_time_to_minutes(sl["end_time"]) - parse_time_to_minutes(sl["start_time"])
        scheduled_minutes_by_cs[cs_id] = scheduled_minutes_by_cs.get(cs_id, 0) + max(0, dur)

    allocations = []
    for item in curriculum_items:
        cs_id = item["id"]
        target_hours = float(item["weekly_hours"])
        scheduled_hours = round(scheduled_minutes_by_cs.get(cs_id, 0) / 60.0, 2)
        allocations.append(
            {
                "class_subject_id": cs_id,
                "subject_name": item["subject_name"],
                "subject_code": item["subject_code"],
                "teacher_name": item.get("teacher_full_name") or "Non assigné",
                "target_hours": target_hours,
                "scheduled_hours": scheduled_hours,
                "remaining_hours": round(target_hours - scheduled_hours, 2),
            }
        )
    return allocations


def _row_to_slot(r: sqlite3.Row) -> dict[str, Any]:
    d = dict(r)
    d["day_label"] = WEEKDAY_MAP.get(d["day_of_week"], str(d["day_of_week"]))
    d["slot_type_label"] = SLOT_TYPES.get(d["slot_type"], d["slot_type"])
    d["teacher_full_name"] = (
        f"{d['teacher_last_name']} {d['teacher_first_name']}".strip()
        if d.get("teacher_id")
        else None
    )
    return d


def _base_slot_query(where_sql: str, params: tuple[Any, ...], conn: sqlite3.Connection) -> list[dict[str, Any]]:
    rows = conn.execute(
        f"""
        SELECT ts.*,
               cs.class_id, cs.subject_id, cs.teacher_id, cs.coefficient, cs.weekly_hours,
               c.name AS class_name, c.academic_year_id,
               ay.name AS academic_year_name, ay.status AS academic_year_status,
               sub.code AS subject_code, sub.name AS subject_name, sub.department AS subject_department,
               t.first_name AS teacher_first_name, t.last_name AS teacher_last_name,
               cr.code AS classroom_code, cr.name AS classroom_name, cr.building AS classroom_building
        FROM timetable_slots ts
        INNER JOIN class_subjects cs ON cs.id = ts.class_subject_id
        INNER JOIN classes c ON c.id = cs.class_id
        INNER JOIN academic_years ay ON ay.id = c.academic_year_id
        INNER JOIN subjects sub ON sub.id = cs.subject_id
        LEFT JOIN teachers t ON t.id = cs.teacher_id
        LEFT JOIN classrooms cr ON cr.id = ts.classroom_id
        {where_sql}
        ORDER BY ts.day_of_week ASC, ts.start_time ASC, c.name ASC
        """,
        params,
    ).fetchall()
    return [_row_to_slot(r) for r in rows]


def _detect_conflicts_in_conn(
    conn: sqlite3.Connection,
    *,
    academic_year_id: int,
    class_id: int,
    teacher_id: int | None,
    classroom_id: int | None,
    day_of_week: int,
    start_time: str,
    end_time: str,
    exclude_slot_id: int | None = None,
) -> list[str]:
    candidates = conn.execute(
        """
        SELECT ts.id, ts.start_time, ts.end_time, ts.classroom_id,
               cs.class_id, cs.teacher_id,
               c.name AS class_name,
               sub.name AS subject_name,
               t.first_name AS teacher_first_name, t.last_name AS teacher_last_name,
               cr.name AS classroom_name
        FROM timetable_slots ts
        INNER JOIN class_subjects cs ON cs.id = ts.class_subject_id
        INNER JOIN classes c ON c.id = cs.class_id
        INNER JOIN subjects sub ON sub.id = cs.subject_id
        LEFT JOIN teachers t ON t.id = cs.teacher_id
        LEFT JOIN classrooms cr ON cr.id = ts.classroom_id
        WHERE c.academic_year_id = ? AND ts.day_of_week = ?
        """,
        (academic_year_id, day_of_week),
    ).fetchall()

    conflicts: list[str] = []
    for row in candidates:
        if exclude_slot_id is not None and row["id"] == exclude_slot_id:
            continue
        if not slots_overlap(start_time, end_time, row["start_time"], row["end_time"]):
            continue
        span = f"{row['start_time']}–{row['end_time']}"
        if row["class_id"] == class_id:
            conflicts.append(
                f"Conflit de classe : {row['class_name']} a déjà « {row['subject_name']} » sur {span}."
            )
        if teacher_id is not None and row["teacher_id"] == teacher_id:
            tname = f"{row['teacher_last_name']} {row['teacher_first_name']}".strip()
            conflicts.append(
                f"Conflit enseignant : {tname} enseigne déjà en {row['class_name']} ({row['subject_name']}) sur {span}."
            )
        if classroom_id is not None and row["classroom_id"] == classroom_id:
            conflicts.append(
                f"Conflit de salle : {row['classroom_name']} est déjà occupée par {row['class_name']} sur {span}."
            )
    return conflicts


def get_class_timetable(class_id: int, db_path: Path | str | None = None) -> dict[str, Any]:
    with db_session(db_path) as conn:
        cls = conn.execute(
            """
            SELECT c.*, ay.name AS academic_year_name, ay.status AS academic_year_status,
                   l.name AS level_name
            FROM classes c
            INNER JOIN academic_years ay ON ay.id = c.academic_year_id
            INNER JOIN levels l ON l.id = c.level_id
            WHERE c.id = ?
            """,
            (class_id,),
        ).fetchone()
        if not cls:
            raise NotFoundError("Classe introuvable.")

        slots = _base_slot_query("WHERE cs.class_id = ?", (class_id,), conn)
        cs_rows = conn.execute(
            """
            SELECT cs.*, sub.code AS subject_code, sub.name AS subject_name,
                   t.first_name AS teacher_first_name, t.last_name AS teacher_last_name
            FROM class_subjects cs
            INNER JOIN subjects sub ON sub.id = cs.subject_id
            LEFT JOIN teachers t ON t.id = cs.teacher_id
            WHERE cs.class_id = ?
            ORDER BY sub.name ASC
            """,
            (class_id,),
        ).fetchall()
        curriculum = []
        for r in cs_rows:
            d = dict(r)
            d["weekly_hours"] = float(d["weekly_hours"])
            d["coefficient"] = float(d["coefficient"])
            d["teacher_full_name"] = (
                f"{d['teacher_last_name']} {d['teacher_first_name']}".strip()
                if d.get("teacher_id")
                else None
            )
            curriculum.append(d)

        return {
            "class_info": dict(cls),
            "slots": slots,
            "curriculum": curriculum,
            "allocations": compute_subject_hours_allocations(curriculum, slots),
        }


def get_teacher_timetable(
    teacher_id: int,
    academic_year_id: int | None = None,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    with db_session(db_path) as conn:
        tchr = conn.execute("SELECT * FROM teachers WHERE id = ?", (teacher_id,)).fetchone()
        if not tchr:
            raise NotFoundError("Enseignant introuvable.")
        year_id = academic_year_id
        if year_id is None:
            ay = conn.execute("SELECT id FROM academic_years WHERE status = 'ACTIVE' LIMIT 1").fetchone()
            year_id = ay["id"] if ay else None

        if year_id is not None:
            slots = _base_slot_query(
                "WHERE cs.teacher_id = ? AND c.academic_year_id = ?",
                (teacher_id, year_id),
                conn,
            )
        else:
            slots = _base_slot_query("WHERE cs.teacher_id = ?", (teacher_id,), conn)

        total_hours = round(
            sum(
                (parse_time_to_minutes(s["end_time"]) - parse_time_to_minutes(s["start_time"])) / 60.0
                for s in slots
            ),
            2,
        )
        return {"teacher": dict(tchr), "slots": slots, "total_weekly_hours": total_hours}


def get_classroom_timetable(
    classroom_id: int,
    academic_year_id: int | None = None,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    with db_session(db_path) as conn:
        room = conn.execute("SELECT * FROM classrooms WHERE id = ?", (classroom_id,)).fetchone()
        if not room:
            raise NotFoundError("Salle introuvable.")
        year_id = academic_year_id
        if year_id is None:
            ay = conn.execute("SELECT id FROM academic_years WHERE status = 'ACTIVE' LIMIT 1").fetchone()
            year_id = ay["id"] if ay else None

        if year_id is not None:
            slots = _base_slot_query(
                "WHERE ts.classroom_id = ? AND c.academic_year_id = ?",
                (classroom_id, year_id),
                conn,
            )
        else:
            slots = _base_slot_query("WHERE ts.classroom_id = ?", (classroom_id,), conn)

        return {"classroom": dict(room), "slots": slots}


def get_my_timetable(actor: ActorContext, db_path: Path | str | None = None) -> dict[str, Any]:
    with db_session(db_path) as conn:
        active_ay = conn.execute("SELECT id, name FROM academic_years WHERE status = 'ACTIVE' LIMIT 1").fetchone()
        year_id = active_ay["id"] if active_ay else None

        if RoleCode.TEACHER in actor.role_codes:
            tchr = conn.execute("SELECT * FROM teachers WHERE user_id = ? OR LOWER(email) = ?", (actor.id, actor.email.lower())).fetchone()
            if tchr:
                res = get_teacher_timetable(tchr["id"], year_id, db_path)
                res["mode"] = "TEACHER"
                res["label"] = f"Emploi du temps enseignant — {tchr['last_name']} {tchr['first_name']}"
                return res

        if RoleCode.STUDENT in actor.role_codes:
            st = conn.execute("SELECT * FROM students WHERE user_id = ? OR LOWER(email) = ?", (actor.id, actor.email.lower())).fetchone()
            if st and year_id is not None:
                enr = conn.execute(
                    "SELECT class_id FROM enrollments WHERE student_id = ? AND academic_year_id = ? AND status = 'ACTIVE' LIMIT 1",
                    (st["id"], year_id),
                ).fetchone()
                if enr:
                    res = get_class_timetable(enr["class_id"], db_path)
                    res["mode"] = "STUDENT"
                    res["label"] = f"Emploi du temps — {res['class_info']['name']}"
                    return res

        if RoleCode.PARENT in actor.role_codes:
            grd = conn.execute("SELECT * FROM guardians WHERE user_id = ? OR LOWER(email) = ?", (actor.id, actor.email.lower())).fetchone()
            if grd and year_id is not None:
                links = conn.execute(
                    """
                    SELECT s.id, s.first_name, s.last_name, e.class_id, c.name AS class_name
                    FROM student_guardians sg
                    INNER JOIN students s ON s.id = sg.student_id
                    INNER JOIN enrollments e ON e.student_id = s.id AND e.academic_year_id = ? AND e.status = 'ACTIVE'
                    INNER JOIN classes c ON c.id = e.class_id
                    WHERE sg.guardian_id = ?
                    ORDER BY s.last_name ASC
                    """,
                    (year_id, grd["id"]),
                ).fetchall()
                if links:
                    first = links[0]
                    res = get_class_timetable(first["class_id"], db_path)
                    res["mode"] = "PARENT"
                    res["children"] = [dict(l) for l in links]
                    res["label"] = f"Emploi du temps — {first['last_name']} {first['first_name']} ({first['class_name']})"
                    return res

        return {"mode": "NONE", "label": "Aucun emploi du temps rattaché à votre compte", "slots": []}


def create_timetable_slot(
    data: dict[str, Any],
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    actor.require_permission("timetables:manage")
    class_subject_id = int(data["class_subject_id"])
    classroom_id = int(data["classroom_id"]) if data.get("classroom_id") else None
    day_of_week = int(data["day_of_week"])
    start_time = str(data.get("start_time", "")).strip()
    end_time = str(data.get("end_time", "")).strip()
    slot_type = str(data.get("slot_type", "COURSE")).strip().upper()
    notes = str(data.get("notes", "")).strip()

    if day_of_week not in WEEKDAY_MAP:
        raise ValidationError("Jour de la semaine invalide (1=Lundi à 6=Samedi).")
    if slot_type not in SLOT_TYPES:
        raise ValidationError("Type de séance invalide.")
    s_min = parse_time_to_minutes(start_time)
    e_min = parse_time_to_minutes(end_time)
    if e_min <= s_min:
        raise ValidationError("L’heure de fin doit être postérieure à l’heure de début.")
    if s_min < 7 * 60 or e_min > 20 * 60:
        raise ValidationError("Les créneaux doivent être compris entre 07:00 et 20:00.")

    with db_session(db_path) as conn:
        cs = conn.execute(
            """
            SELECT cs.*, c.academic_year_id, c.name AS class_name, ay.status AS academic_year_status,
                   sub.name AS subject_name
            FROM class_subjects cs
            INNER JOIN classes c ON c.id = cs.class_id
            INNER JOIN academic_years ay ON ay.id = c.academic_year_id
            INNER JOIN subjects sub ON sub.id = cs.subject_id
            WHERE cs.id = ?
            """,
            (class_subject_id,),
        ).fetchone()
        if not cs:
            raise NotFoundError("Matière de classe introuvable.")
        if cs["academic_year_status"] == "CLOSED":
            raise ForbiddenError("Année scolaire clôturée : modification d'emploi du temps impossible.")
        if classroom_id is not None:
            room = conn.execute("SELECT id, is_active FROM classrooms WHERE id = ?", (classroom_id,)).fetchone()
            if not room:
                raise NotFoundError("Salle introuvable.")
            if not room["is_active"]:
                raise ValidationError("La salle sélectionnée est inactive.")

        conflicts = _detect_conflicts_in_conn(
            conn,
            academic_year_id=cs["academic_year_id"],
            class_id=cs["class_id"],
            teacher_id=cs["teacher_id"],
            classroom_id=classroom_id,
            day_of_week=day_of_week,
            start_time=start_time,
            end_time=end_time,
        )
        if conflicts:
            raise ConflictError("\n".join(conflicts))

        ts = now_ms()
        cur = conn.execute(
            """
            INSERT INTO timetable_slots
            (class_subject_id, classroom_id, day_of_week, start_time, end_time, slot_type, notes, created_by_user_id, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (class_subject_id, classroom_id, day_of_week, start_time, end_time, slot_type, notes, actor.id, ts, ts),
        )
        sid = cur.lastrowid
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="TIMETABLE_SLOT_CREATED",
            entity_type="TIMETABLE_SLOT",
            entity_id=sid,
            details={"class_name": cs["class_name"], "subject": cs["subject_name"], "day": day_of_week, "span": f"{start_time}-{end_time}"},
        )
        return _base_slot_query("WHERE ts.id = ?", (sid,), conn)[0]


def update_timetable_slot(
    slot_id: int,
    data: dict[str, Any],
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    actor.require_permission("timetables:manage")
    with db_session(db_path) as conn:
        existing = conn.execute(
            """
            SELECT ts.*, cs.class_id, cs.teacher_id, c.academic_year_id, ay.status AS academic_year_status
            FROM timetable_slots ts
            INNER JOIN class_subjects cs ON cs.id = ts.class_subject_id
            INNER JOIN classes c ON c.id = cs.class_id
            INNER JOIN academic_years ay ON ay.id = c.academic_year_id
            WHERE ts.id = ?
            """,
            (slot_id,),
        ).fetchone()
        if not existing:
            raise NotFoundError("Créneau introuvable.")
        if existing["academic_year_status"] == "CLOSED":
            raise ForbiddenError("Année scolaire clôturée : modification impossible.")

        class_subject_id = int(data.get("class_subject_id", existing["class_subject_id"]))
        classroom_id = (
            (int(data["classroom_id"]) if data["classroom_id"] else None)
            if "classroom_id" in data
            else existing["classroom_id"]
        )
        day_of_week = int(data.get("day_of_week", existing["day_of_week"]))
        start_time = str(data.get("start_time", existing["start_time"])).strip()
        end_time = str(data.get("end_time", existing["end_time"])).strip()
        slot_type = str(data.get("slot_type", existing["slot_type"])).strip().upper()
        notes = str(data.get("notes", existing["notes"])).strip()

        if day_of_week not in WEEKDAY_MAP or slot_type not in SLOT_TYPES:
            raise ValidationError("Jour ou type de séance invalide.")
        s_min = parse_time_to_minutes(start_time)
        e_min = parse_time_to_minutes(end_time)
        if e_min <= s_min or s_min < 7 * 60 or e_min > 20 * 60:
            raise ValidationError("Plage horaire invalide (07:00 – 20:00).")

        cs = conn.execute(
            "SELECT cs.*, c.academic_year_id FROM class_subjects cs INNER JOIN classes c ON c.id = cs.class_id WHERE cs.id = ?",
            (class_subject_id,),
        ).fetchone()
        if not cs:
            raise NotFoundError("Matière de classe introuvable.")

        conflicts = _detect_conflicts_in_conn(
            conn,
            academic_year_id=cs["academic_year_id"],
            class_id=cs["class_id"],
            teacher_id=cs["teacher_id"],
            classroom_id=classroom_id,
            day_of_week=day_of_week,
            start_time=start_time,
            end_time=end_time,
            exclude_slot_id=slot_id,
        )
        if conflicts:
            raise ConflictError("\n".join(conflicts))

        conn.execute(
            """
            UPDATE timetable_slots
            SET class_subject_id = ?, classroom_id = ?, day_of_week = ?, start_time = ?, end_time = ?,
                slot_type = ?, notes = ?, updated_at = ?
            WHERE id = ?
            """,
            (class_subject_id, classroom_id, day_of_week, start_time, end_time, slot_type, notes, now_ms(), slot_id),
        )
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="TIMETABLE_SLOT_UPDATED",
            entity_type="TIMETABLE_SLOT",
            entity_id=slot_id,
            details={"day": day_of_week, "span": f"{start_time}-{end_time}"},
        )
        return _base_slot_query("WHERE ts.id = ?", (slot_id,), conn)[0]


def delete_timetable_slot(
    slot_id: int,
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> None:
    actor.require_permission("timetables:manage")
    with db_session(db_path) as conn:
        existing = conn.execute(
            """
            SELECT ts.*, ay.status AS academic_year_status
            FROM timetable_slots ts
            INNER JOIN class_subjects cs ON cs.id = ts.class_subject_id
            INNER JOIN classes c ON c.id = cs.class_id
            INNER JOIN academic_years ay ON ay.id = c.academic_year_id
            WHERE ts.id = ?
            """,
            (slot_id,),
        ).fetchone()
        if not existing:
            raise NotFoundError("Créneau introuvable.")
        if existing["academic_year_status"] == "CLOSED":
            raise ForbiddenError("Année scolaire clôturée : suppression impossible.")
        conn.execute("DELETE FROM timetable_slots WHERE id = ?", (slot_id,))
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="TIMETABLE_SLOT_DELETED",
            entity_type="TIMETABLE_SLOT",
            entity_id=slot_id,
            details={"day": existing["day_of_week"], "span": f"{existing['start_time']}-{existing['end_time']}"},
        )


def clear_class_timetable(
    class_id: int,
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> int:
    actor.require_permission("timetables:manage")
    with db_session(db_path) as conn:
        cls = conn.execute(
            "SELECT c.*, ay.status AS academic_year_status FROM classes c INNER JOIN academic_years ay ON ay.id = c.academic_year_id WHERE c.id = ?",
            (class_id,),
        ).fetchone()
        if not cls:
            raise NotFoundError("Classe introuvable.")
        if cls["academic_year_status"] == "CLOSED":
            raise ForbiddenError("Année scolaire clôturée.")
        cur = conn.execute(
            "DELETE FROM timetable_slots WHERE class_subject_id IN (SELECT id FROM class_subjects WHERE class_id = ?)",
            (class_id,),
        )
        deleted = cur.rowcount
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="TIMETABLE_CLEARED",
            entity_type="CLASS",
            entity_id=class_id,
            details={"class_name": cls["name"], "deleted_count": deleted},
        )
        return deleted


def copy_class_timetable(
    target_class_id: int,
    source_class_id: int,
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    actor.require_permission("timetables:manage")
    if target_class_id == source_class_id:
        raise ValidationError("Les classes source et cible doivent être distinctes.")

    with db_session(db_path) as conn:
        target = conn.execute(
            "SELECT c.*, ay.status AS academic_year_status FROM classes c INNER JOIN academic_years ay ON ay.id = c.academic_year_id WHERE c.id = ?",
            (target_class_id,),
        ).fetchone()
        source = conn.execute("SELECT * FROM classes WHERE id = ?", (source_class_id,)).fetchone()
        if not target or not source:
            raise NotFoundError("Classe source ou cible introuvable.")
        if target["academic_year_status"] == "CLOSED":
            raise ForbiddenError("Année scolaire clôturée.")

        src_slots = _base_slot_query("WHERE cs.class_id = ?", (source_class_id,), conn)
        if not src_slots:
            raise ValidationError(f"La classe {source['name']} n’a aucun créneau à copier.")

        target_cs_by_subject = {
            r["subject_id"]: dict(r)
            for r in conn.execute("SELECT * FROM class_subjects WHERE class_id = ?", (target_class_id,)).fetchall()
        }

        copied = 0
        skipped_missing_subject = 0
        skipped_conflicts = 0
        ts = now_ms()
        for sl in src_slots:
            t_cs = target_cs_by_subject.get(sl["subject_id"])
            if not t_cs:
                skipped_missing_subject += 1
                continue
            conflicts = _detect_conflicts_in_conn(
                conn,
                academic_year_id=target["academic_year_id"],
                class_id=target_class_id,
                teacher_id=t_cs["teacher_id"],
                classroom_id=sl["classroom_id"],
                day_of_week=sl["day_of_week"],
                start_time=sl["start_time"],
                end_time=sl["end_time"],
            )
            if conflicts:
                skipped_conflicts += 1
                continue
            conn.execute(
                """
                INSERT INTO timetable_slots
                (class_subject_id, classroom_id, day_of_week, start_time, end_time, slot_type, notes, created_by_user_id, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    t_cs["id"],
                    sl["classroom_id"],
                    sl["day_of_week"],
                    sl["start_time"],
                    sl["end_time"],
                    sl["slot_type"],
                    sl["notes"],
                    actor.id,
                    ts,
                    ts,
                ),
            )
            copied += 1

        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="TIMETABLE_COPIED",
            entity_type="CLASS",
            entity_id=target_class_id,
            details={"source": source["name"], "target": target["name"], "copied": copied, "skipped_conflicts": skipped_conflicts},
        )
        return {
            "copied_count": copied,
            "skipped_missing_subject": skipped_missing_subject,
            "skipped_conflicts": skipped_conflicts,
        }
