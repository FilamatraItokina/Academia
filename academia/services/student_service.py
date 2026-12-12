"""Service de gestion des élèves, dossiers, inscriptions, photos et import/export CSV."""

from __future__ import annotations

import re
import sqlite3
from datetime import date
from pathlib import Path
from typing import Any

from academia.core.errors import ConflictError, ForbiddenError, NotFoundError, ValidationError
from academia.core.security import (
    import_student_photo,
    is_valid_email,
    is_valid_iso_date,
    quote_csv_cell,
    save_student_photo_bytes,
)
from academia.core.session import ActorContext
from academia.db.connection import db_session, now_ms
from academia.services.audit_service import record_audit_event

MAX_CSV_IMPORT_ROWS = 500


def _generate_next_matricule(conn: sqlite3.Connection) -> str:
    rows = conn.execute("SELECT matricule FROM students").fetchall()
    year_str = str(date.today().year)
    max_seq = 0
    for r in rows:
        m = re.search(r"(\d+)$", r["matricule"])
        if m:
            max_seq = max(max_seq, int(m.group(1)))
    return f"ETU-{year_str}-{max_seq + 1:04d}"


def _assert_class_available_for_enrollment(
    conn: sqlite3.Connection,
    academic_year_id: int,
    class_id: int,
) -> None:
    year = conn.execute("SELECT * FROM academic_years WHERE id = ?", (academic_year_id,)).fetchone()
    if not year:
        raise NotFoundError("Année scolaire introuvable.")
    if year["status"] == "CLOSED":
        raise ForbiddenError("Impossible d’inscrire un élève dans une année scolaire clôturée.")
    cls = conn.execute("SELECT * FROM classes WHERE id = ?", (class_id,)).fetchone()
    if not cls:
        raise NotFoundError("Classe introuvable.")
    if cls["academic_year_id"] != academic_year_id:
        raise ValidationError("La classe sélectionnée n’appartient pas à cette année scolaire.")
    if cls["is_archived"]:
        raise ValidationError("Impossible d’inscrire un élève dans une classe archivée.")
    active_cnt = conn.execute(
        "SELECT COUNT(*) FROM enrollments WHERE class_id = ? AND status = 'ACTIVE'",
        (class_id,),
    ).fetchone()[0]
    if active_cnt >= cls["capacity"]:
        raise ConflictError(
            f"La classe « {cls['name']} » a atteint sa capacité maximale ({cls['capacity']} élèves)."
        )


def _hydrate_students_summary(conn: sqlite3.Connection, rows: list[sqlite3.Row]) -> list[dict[str, Any]]:
    if not rows:
        return []
    st_ids = [r["id"] for r in rows]
    ph = ",".join("?" for _ in st_ids)
    enr_rows = conn.execute(
        f"""
        SELECT e.*, c.name AS class_name, ay.name AS academic_year_name, ay.status AS academic_year_status
        FROM enrollments e
        INNER JOIN classes c ON c.id = e.class_id
        INNER JOIN academic_years ay ON ay.id = e.academic_year_id
        WHERE e.student_id IN ({ph})
        ORDER BY ay.start_date DESC, e.id DESC
        """,
        tuple(st_ids),
    ).fetchall()
    current_enr_by_student: dict[int, dict[str, Any]] = {}
    for er in enr_rows:
        if er["student_id"] not in current_enr_by_student:
            current_enr_by_student[er["student_id"]] = dict(er)
        elif er["academic_year_status"] == "ACTIVE":
            current_enr_by_student[er["student_id"]] = dict(er)

    out = []
    for r in rows:
        d = dict(r)
        d["is_archived"] = bool(d["is_archived"])
        d["current_enrollment"] = current_enr_by_student.get(r["id"])
        out.append(d)
    return out


def list_students(
    *,
    search: str = "",
    academic_year_id: int | None = None,
    class_id: int | None = None,
    include_archived: bool = False,
    limit: int = 100,
    offset: int = 0,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    with db_session(db_path) as conn:
        clauses: list[str] = []
        params: list[Any] = []
        if not include_archived:
            clauses.append("s.is_archived = 0")
        if search.strip():
            q = f"%{search.strip().lower()}%"
            clauses.append(
                "(LOWER(s.first_name) LIKE ? OR LOWER(s.last_name) LIKE ? OR LOWER(s.matricule) LIKE ? OR LOWER(s.email) LIKE ?)"
            )
            params.extend([q, q, q, q])
        if academic_year_id is not None:
            clauses.append(
                "EXISTS (SELECT 1 FROM enrollments e WHERE e.student_id = s.id AND e.academic_year_id = ?)"
            )
            params.append(academic_year_id)
        if class_id is not None:
            clauses.append(
                "EXISTS (SELECT 1 FROM enrollments e WHERE e.student_id = s.id AND e.class_id = ? AND e.status = 'ACTIVE')"
            )
            params.append(class_id)

        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        total = conn.execute(
            f"SELECT COUNT(*) FROM students s {where_sql}", tuple(params)
        ).fetchone()[0]
        rows = conn.execute(
            f"""
            SELECT s.*
            FROM students s
            {where_sql}
            ORDER BY s.last_name ASC, s.first_name ASC
            LIMIT ? OFFSET ?
            """,
            (*params, limit, offset),
        ).fetchall()
        return {
            "items": _hydrate_students_summary(conn, rows),
            "total": int(total),
        }


def get_student_dossier(student_id: int, db_path: Path | str | None = None) -> dict[str, Any]:
    with db_session(db_path) as conn:
        row = conn.execute("SELECT * FROM students WHERE id = ?", (student_id,)).fetchone()
        if not row:
            raise NotFoundError("Dossier élève introuvable.")
        d = _hydrate_students_summary(conn, [row])[0]
        enr_rows = conn.execute(
            """
            SELECT e.*, c.name AS class_name, l.name AS level_name,
                   ay.name AS academic_year_name, ay.status AS academic_year_status
            FROM enrollments e
            INNER JOIN classes c ON c.id = e.class_id
            INNER JOIN levels l ON l.id = c.level_id
            INNER JOIN academic_years ay ON ay.id = e.academic_year_id
            WHERE e.student_id = ?
            ORDER BY ay.start_date DESC
            """,
            (student_id,),
        ).fetchall()
        g_rows = conn.execute(
            """
            SELECT sg.*, g.first_name, g.last_name, g.phone, g.email, g.profession
            FROM student_guardians sg
            INNER JOIN guardians g ON g.id = sg.guardian_id
            WHERE sg.student_id = ?
            ORDER BY sg.is_primary_contact DESC, g.last_name ASC
            """,
            (student_id,),
        ).fetchall()
        d["enrollments"] = [dict(r) for r in enr_rows]
        d["guardians"] = [
            {
                **dict(r),
                "is_primary_contact": bool(r["is_primary_contact"]),
                "has_legal_custody": bool(r["has_legal_custody"]),
                "can_pickup": bool(r["can_pickup"]),
            }
            for r in g_rows
        ]
        return d


def create_student(data: dict[str, Any], actor: ActorContext, db_path: Path | str | None = None) -> dict[str, Any]:
    actor.require_permission("students:write")
    first_name = str(data.get("first_name", "")).strip()
    last_name = str(data.get("last_name", "")).strip()
    gender = str(data.get("gender", "M")).strip().upper()
    dob = str(data.get("date_of_birth", "")).strip()
    place_of_birth = str(data.get("place_of_birth", "")).strip()
    nationality = str(data.get("nationality", "")).strip()
    address = str(data.get("address", "")).strip()
    phone = str(data.get("phone", "")).strip()
    email = str(data.get("email", "")).strip()
    medical_notes = str(data.get("medical_notes", "")).strip()
    raw_matricule = str(data.get("matricule", "")).strip().upper()
    photo_source = data.get("photo_source_path")

    if len(first_name) < 2 or len(last_name) < 2:
        raise ValidationError("Le prénom et le nom de l'élève sont requis.")
    if gender not in {"M", "F"}:
        raise ValidationError("Le sexe doit être M ou F.")
    if not is_valid_iso_date(dob):
        raise ValidationError("Date de naissance attendue au format AAAA-MM-JJ.")
    if email and not is_valid_email(email):
        raise ValidationError("Adresse e-mail de l'élève invalide.")

    with db_session(db_path) as conn:
        matricule = raw_matricule or _generate_next_matricule(conn)
        if conn.execute("SELECT id FROM students WHERE matricule = ?", (matricule,)).fetchone():
            raise ConflictError(f"Un élève avec le matricule « {matricule} » existe déjà.")

        initial_enr = data.get("initial_enrollment")
        if isinstance(initial_enr, dict) and initial_enr.get("academic_year_id") and initial_enr.get("class_id"):
            _assert_class_available_for_enrollment(
                conn, int(initial_enr["academic_year_id"]), int(initial_enr["class_id"])
            )

        photo_url = None
        if data.get("photo_bytes"):
            photo_url = save_student_photo_bytes(
                data["photo_bytes"], str(data.get("photo_ext", ".png")), matricule
            )
        elif photo_source:
            photo_url = import_student_photo(photo_source, matricule)

        ts = now_ms()
        cur = conn.execute(
            """
            INSERT INTO students
            (matricule, first_name, last_name, gender, date_of_birth, place_of_birth, nationality,
             address, phone, email, photo_url, medical_notes, is_archived, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
            """,
            (
                matricule,
                first_name,
                last_name,
                gender,
                dob,
                place_of_birth,
                nationality,
                address,
                phone,
                email,
                photo_url,
                medical_notes,
                ts,
                ts,
            ),
        )
        sid = cur.lastrowid

        if isinstance(initial_enr, dict) and initial_enr.get("academic_year_id") and initial_enr.get("class_id"):
            conn.execute(
                """
                INSERT INTO enrollments
                (student_id, academic_year_id, class_id, enrollment_date, status, notes, created_at, updated_at)
                VALUES (?, ?, ?, ?, 'ACTIVE', ?, ?, ?)
                """,
                (
                    sid,
                    int(initial_enr["academic_year_id"]),
                    int(initial_enr["class_id"]),
                    str(initial_enr.get("enrollment_date") or date.today().isoformat()),
                    str(initial_enr.get("notes", "")).strip(),
                    ts,
                    ts,
                ),
            )

        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="STUDENT_CREATED",
            entity_type="student",
            entity_id=sid,
            details={"matricule": matricule, "full_name": f"{first_name} {last_name}"},
        )
    return get_student_dossier(sid, db_path)


def update_student(student_id: int, data: dict[str, Any], actor: ActorContext, db_path: Path | str | None = None) -> dict[str, Any]:
    actor.require_permission("students:write")
    with db_session(db_path) as conn:
        existing = conn.execute("SELECT * FROM students WHERE id = ?", (student_id,)).fetchone()
        if not existing:
            raise NotFoundError("Dossier élève introuvable.")

        first_name = str(data.get("first_name", existing["first_name"])).strip()
        last_name = str(data.get("last_name", existing["last_name"])).strip()
        gender = str(data.get("gender", existing["gender"])).strip().upper()
        dob = str(data.get("date_of_birth", existing["date_of_birth"])).strip()
        place_of_birth = str(data.get("place_of_birth", existing["place_of_birth"])).strip()
        nationality = str(data.get("nationality", existing["nationality"])).strip()
        address = str(data.get("address", existing["address"])).strip()
        phone = str(data.get("phone", existing["phone"])).strip()
        email = str(data.get("email", existing["email"])).strip()
        medical_notes = str(data.get("medical_notes", existing["medical_notes"])).strip()
        is_archived = bool(data.get("is_archived", existing["is_archived"]))

        if not is_valid_iso_date(dob):
            raise ValidationError("Date de naissance attendue au format AAAA-MM-JJ.")
        if email and not is_valid_email(email):
            raise ValidationError("Adresse e-mail invalide.")

        photo_url = existing["photo_url"]
        if data.get("remove_photo"):
            photo_url = None
        elif data.get("photo_bytes"):
            photo_url = save_student_photo_bytes(
                data["photo_bytes"], str(data.get("photo_ext", ".png")), existing["matricule"]
            )
        elif data.get("photo_source_path"):
            photo_url = import_student_photo(data["photo_source_path"], existing["matricule"])

        ts = now_ms()
        archived_at = ts if (is_archived and not existing["is_archived"]) else (None if not is_archived else existing["archived_at"])
        conn.execute(
            """
            UPDATE students
            SET first_name = ?, last_name = ?, gender = ?, date_of_birth = ?, place_of_birth = ?,
                nationality = ?, address = ?, phone = ?, email = ?, photo_url = ?, medical_notes = ?,
                is_archived = ?, archived_at = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                first_name,
                last_name,
                gender,
                dob,
                place_of_birth,
                nationality,
                address,
                phone,
                email,
                photo_url,
                medical_notes,
                1 if is_archived else 0,
                archived_at,
                ts,
                student_id,
            ),
        )
        action = (
            ("STUDENT_ARCHIVED" if is_archived else "STUDENT_RESTORED")
            if is_archived != bool(existing["is_archived"])
            else "STUDENT_UPDATED"
        )
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action=action,
            entity_type="student",
            entity_id=student_id,
            details={"matricule": existing["matricule"], "is_archived": is_archived},
        )
    return get_student_dossier(student_id, db_path)


def delete_student(student_id: int, force: bool, actor: ActorContext, db_path: Path | str | None = None) -> None:
    actor.require_permission("students:write")
    dossier = get_student_dossier(student_id, db_path)
    if any(e["academic_year_status"] == "CLOSED" for e in dossier["enrollments"]):
        raise ForbiddenError(
            "Cet élève possède une inscription sur une année scolaire clôturée. Réouvrez l’année concernée ou archivez plutôt la fiche."
        )
    with db_session(db_path) as conn:
        enr_cnt = len(dossier["enrollments"])
        grades_cnt = conn.execute("SELECT COUNT(*) FROM grades WHERE student_id = ?", (student_id,)).fetchone()[0]
        rc_cnt = conn.execute("SELECT COUNT(*) FROM report_cards WHERE student_id = ?", (student_id,)).fetchone()[0]
        att_cnt = conn.execute("SELECT COUNT(*) FROM student_attendances WHERE student_id = ?", (student_id,)).fetchone()[0]
        total = enr_cnt + grades_cnt + rc_cnt + att_cnt
        if total > 0 and not force:
            raise ConflictError(
                f"Ce dossier élève contient des données liées ({enr_cnt} inscription(s), {grades_cnt} note(s), {rc_cnt} bulletin(s), {att_cnt} appel(s)). Confirmez la suppression complète pour tout effacer."
            )
        conn.execute("DELETE FROM students WHERE id = ?", (student_id,))
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="STUDENT_DELETED",
            entity_type="student",
            entity_id=student_id,
            details={"matricule": dossier["matricule"], "force": force},
        )


def enroll_student(
    student_id: int,
    data: dict[str, Any],
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    actor.require_permission("students:write")
    academic_year_id = int(data["academic_year_id"])
    class_id = int(data["class_id"])
    enrollment_date = str(data.get("enrollment_date") or date.today().isoformat()).strip()
    notes = str(data.get("notes", "")).strip()

    with db_session(db_path) as conn:
        st = conn.execute("SELECT * FROM students WHERE id = ?", (student_id,)).fetchone()
        if not st:
            raise NotFoundError("Élève introuvable.")
        if st["is_archived"]:
            raise ForbiddenError("Impossible d’inscrire un élève archivé.")
        if conn.execute(
            "SELECT id FROM enrollments WHERE student_id = ? AND academic_year_id = ?",
            (student_id, academic_year_id),
        ).fetchone():
            raise ConflictError(
                "Cet élève possède déjà une inscription pour cette année scolaire. Modifiez son inscription existante."
            )
        _assert_class_available_for_enrollment(conn, academic_year_id, class_id)
        ts = now_ms()
        cur = conn.execute(
            """
            INSERT INTO enrollments
            (student_id, academic_year_id, class_id, enrollment_date, status, notes, created_at, updated_at)
            VALUES (?, ?, ?, ?, 'ACTIVE', ?, ?, ?)
            """,
            (student_id, academic_year_id, class_id, enrollment_date, notes, ts, ts),
        )
        eid = cur.lastrowid
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="STUDENT_ENROLLED",
            entity_type="enrollment",
            entity_id=eid,
            details={"student_id": student_id, "class_id": class_id},
        )
        return dict(conn.execute("SELECT * FROM enrollments WHERE id = ?", (eid,)).fetchone())


def update_enrollment(
    enrollment_id: int,
    data: dict[str, Any],
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    actor.require_permission("students:write")
    with db_session(db_path) as conn:
        existing = conn.execute("SELECT * FROM enrollments WHERE id = ?", (enrollment_id,)).fetchone()
        if not existing:
            raise NotFoundError("Inscription introuvable.")
        year = conn.execute("SELECT status FROM academic_years WHERE id = ?", (existing["academic_year_id"],)).fetchone()
        if year and year["status"] == "CLOSED":
            raise ForbiddenError("Impossible de modifier une inscription d’une année clôturée.")
        new_class_id = int(data.get("class_id", existing["class_id"]))
        new_status = str(data.get("status", existing["status"])).strip()
        new_notes = str(data.get("notes", existing["notes"])).strip()
        if new_class_id != existing["class_id"]:
            _assert_class_available_for_enrollment(conn, existing["academic_year_id"], new_class_id)
        conn.execute(
            "UPDATE enrollments SET class_id = ?, status = ?, notes = ?, updated_at = ? WHERE id = ?",
            (new_class_id, new_status, new_notes, now_ms(), enrollment_id),
        )
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="ENROLLMENT_UPDATED",
            entity_type="enrollment",
            entity_id=enrollment_id,
            details={"class_id": new_class_id, "status": new_status},
        )
        return dict(conn.execute("SELECT * FROM enrollments WHERE id = ?", (enrollment_id,)).fetchone())


def delete_enrollment(
    enrollment_id: int,
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> None:
    actor.require_permission("students:write")
    with db_session(db_path) as conn:
        existing = conn.execute("SELECT * FROM enrollments WHERE id = ?", (enrollment_id,)).fetchone()
        if not existing:
            raise NotFoundError("Inscription introuvable.")
        year = conn.execute("SELECT status FROM academic_years WHERE id = ?", (existing["academic_year_id"],)).fetchone()
        if year and year["status"] == "CLOSED":
            raise ForbiddenError("Impossible de supprimer une inscription d’une année clôturée.")
        conn.execute("DELETE FROM enrollments WHERE id = ?", (enrollment_id,))
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="ENROLLMENT_DELETED",
            entity_type="enrollment",
            entity_id=enrollment_id,
            details={"student_id": existing["student_id"]},
        )


def serialize_students_csv(items: list[dict[str, Any]]) -> str:
    header = ";".join(
        [
            "Matricule",
            "Nom",
            "Prénom",
            "Sexe",
            "Date de naissance",
            "Classe actuelle",
            "Année scolaire",
            "Téléphone",
            "Email",
            "Adresse",
        ]
    )
    lines = []
    for s in items:
        cur_enr = s.get("current_enrollment") or {}
        lines.append(
            ";".join(
                [
                    quote_csv_cell(s.get("matricule")),
                    quote_csv_cell(s.get("last_name")),
                    quote_csv_cell(s.get("first_name")),
                    quote_csv_cell(s.get("gender")),
                    quote_csv_cell(s.get("date_of_birth")),
                    quote_csv_cell(cur_enr.get("class_name", "")),
                    quote_csv_cell(cur_enr.get("academic_year_name", "")),
                    quote_csv_cell(s.get("phone", "")),
                    quote_csv_cell(s.get("email", "")),
                    quote_csv_cell(s.get("address", "")),
                ]
            )
        )
    return "\ufeff" + "\n".join([header, *lines])


def export_students_csv(
    *,
    search: str = "",
    academic_year_id: int | None = None,
    class_id: int | None = None,
    include_archived: bool = False,
    db_path: Path | str | None = None,
) -> str:
    res = list_students(
        search=search,
        academic_year_id=academic_year_id,
        class_id=class_id,
        include_archived=include_archived,
        limit=2000,
        offset=0,
        db_path=db_path,
    )
    return serialize_students_csv(res["items"])


def parse_csv_lines(csv_content: str) -> list[list[str]]:
    raw_lines = [
        line.strip()
        for line in csv_content.lstrip("\ufeff").splitlines()
        if line.strip()
    ]
    if not raw_lines:
        return []
    delimiter = ";" if ";" in raw_lines[0] else ","
    rows: list[list[str]] = []
    for line in raw_lines:
        cells: list[str] = []
        current: list[str] = []
        in_quotes = False
        i = 0
        while i < len(line):
            ch = line[i]
            if ch == '"':
                if in_quotes and i + 1 < len(line) and line[i + 1] == '"':
                    current.append('"')
                    i += 2
                    continue
                in_quotes = not in_quotes
            elif ch == delimiter and not in_quotes:
                cells.append("".join(current).strip())
                current = []
            else:
                current.append(ch)
            i += 1
        cells.append("".join(current).strip())
        rows.append(cells)
    return rows


def import_students_from_csv(
    csv_content: str,
    *,
    academic_year_id: int | None = None,
    class_id: int | None = None,
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    actor.require_permission("students:write")
    rows = parse_csv_lines(csv_content)
    if len(rows) < 2:
        raise ValidationError(
            "Le fichier CSV doit contenir une ligne d’en-tête et au moins un élève."
        )
    if len(rows) - 1 > MAX_CSV_IMPORT_ROWS:
        raise ValidationError(
            f"L’import CSV est limité à {MAX_CSV_IMPORT_ROWS} élèves par lot."
        )

    if academic_year_id and class_id:
        with db_session(db_path) as conn:
            _assert_class_available_for_enrollment(conn, academic_year_id, class_id)

    headers = [h.lower() for h in rows[0]]

    def find_col(aliases: list[str]) -> int:
        for idx, h in enumerate(headers):
            if any(a in h for a in aliases):
                return idx
        return -1

    idx_last = find_col(["nom", "last"])
    idx_first = find_col(["prénom", "prenom", "first"])
    idx_gender = find_col(["sexe", "genre", "gender"])
    idx_dob = find_col(["naissance", "birth", "dob"])
    idx_phone = find_col(["tél", "tel", "phone"])
    idx_email = find_col(["mail", "email"])
    idx_address = find_col(["adresse", "address"])

    if idx_last == -1 or idx_first == -1 or idx_dob == -1:
        raise ValidationError(
            "Colonnes obligatoires manquantes : Nom, Prénom, Date de naissance (AAAA-MM-JJ)."
        )

    results = []
    imported = 0
    failed = 0

    for row_num, cols in enumerate(rows[1:], start=2):
        def cell(idx: int) -> str:
            return cols[idx] if 0 <= idx < len(cols) else ""

        last_name = cell(idx_last)
        first_name = cell(idx_first)
        raw_gender = (cell(idx_gender) or "M").upper()
        gender = "F" if raw_gender.startswith("F") else "M"
        dob = cell(idx_dob)
        phone = cell(idx_phone)
        email = cell(idx_email)
        address = cell(idx_address)
        full_name = f"{first_name} {last_name}".strip() or f"Ligne {row_num}"

        try:
            created = create_student(
                {
                    "first_name": first_name,
                    "last_name": last_name,
                    "gender": gender,
                    "date_of_birth": dob,
                    "phone": phone,
                    "email": email,
                    "address": address,
                    "initial_enrollment": (
                        {
                            "academic_year_id": academic_year_id,
                            "class_id": class_id,
                            "notes": "Import CSV",
                        }
                        if academic_year_id and class_id
                        else None
                    ),
                },
                actor=actor,
                db_path=db_path,
            )
            imported += 1
            results.append(
                {
                    "row_number": row_num,
                    "matricule": created["matricule"],
                    "full_name": full_name,
                    "status": "CREATED",
                    "message": "Inscrit avec succès.",
                }
            )
        except Exception as exc:
            failed += 1
            results.append(
                {
                    "row_number": row_num,
                    "matricule": None,
                    "full_name": full_name,
                    "status": "ERROR",
                    "message": str(exc),
                }
            )

    return {"imported": imported, "failed": failed, "results": results}
