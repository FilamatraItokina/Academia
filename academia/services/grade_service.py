"""Service de gestion des évaluations, saisie des notes, moyennes pondérées et classements."""

from __future__ import annotations

import csv
import io
import sqlite3
from pathlib import Path
from typing import Any

from academia.config.rbac import RoleCode
from academia.core.errors import ForbiddenError, NotFoundError, ValidationError
from academia.core.security import is_valid_iso_date, sanitize_csv_cell
from academia.core.session import ActorContext
from academia.db.connection import db_session, now_ms
from academia.services.audit_service import record_audit_event

ASSESSMENT_TYPES = {
    "TEST": "Devoir",
    "QUIZ": "Interrogation",
    "EXAM": "Composition",
    "HOMEWORK": "Devoir maison",
    "PRACTICAL": "Travaux pratiques",
}


def compute_weighted_subject_average(entries: list[dict[str, Any]]) -> float | None:
    """Calcule la moyenne pondérée ramenée sur 20 à partir de {score, is_absent, max_score, weight}."""
    num = 0.0
    den = 0.0
    for e in entries:
        if e.get("is_absent"):
            continue
        score = e.get("score")
        if score is None:
            continue
        max_score = float(e.get("max_score", 20.0))
        weight = float(e.get("weight", 1.0))
        if max_score <= 0 or weight <= 0:
            continue
        normalized_20 = (float(score) / max_score) * 20.0
        num += normalized_20 * weight
        den += weight
    if den <= 0:
        return None
    return round(num / den, 2)


def compute_weighted_general_average(subject_entries: list[dict[str, Any]]) -> float | None:
    """Calcule la moyenne générale pondérée par le coefficient de chaque matière."""
    num = 0.0
    den = 0.0
    for item in subject_entries:
        avg = item.get("average")
        coeff = float(item.get("coefficient", 1.0))
        if avg is None or coeff <= 0:
            continue
        num += float(avg) * coeff
        den += coeff
    if den <= 0:
        return None
    return round(num / den, 2)


def assign_class_ranks(averages: list[tuple[int, float | None]]) -> dict[int, int | None]:
    """Classement décroissant avec gestion des ex aequo (1, 1, 3...)."""
    ranked_input = [(sid, avg) for sid, avg in averages if avg is not None]
    ranked_input.sort(key=lambda pair: (-pair[1], pair[0]))
    ranks: dict[int, int | None] = {sid: None for sid, _ in averages}
    prev_avg: float | None = None
    prev_rank = 0
    for idx, (sid, avg) in enumerate(ranked_input, start=1):
        if prev_avg is not None and abs(avg - prev_avg) < 1e-6:
            ranks[sid] = prev_rank
        else:
            ranks[sid] = idx
            prev_rank = idx
            prev_avg = avg
    return ranks


def _resolve_teacher_id_for_actor(conn: sqlite3.Connection, actor: ActorContext) -> int | None:
    row = conn.execute(
        "SELECT id FROM teachers WHERE user_id = ? OR LOWER(email) = ? LIMIT 1",
        (actor.id, actor.email.lower()),
    ).fetchone()
    return row["id"] if row else None


def _can_manage_all_grades(actor: ActorContext) -> bool:
    return bool(set(actor.role_codes) & {RoleCode.ADMIN, RoleCode.PRINCIPAL, RoleCode.SECRETARY})


def _row_to_assessment(r: sqlite3.Row) -> dict[str, Any]:
    d = dict(r)
    d["max_score"] = float(d["max_score"])
    d["weight"] = float(d["weight"])
    d["is_published"] = bool(d["is_published"])
    d["type_label"] = ASSESSMENT_TYPES.get(d["assessment_type"], d["assessment_type"])
    d["teacher_full_name"] = (
        f"{d['teacher_last_name']} {d['teacher_first_name']}".strip()
        if d.get("teacher_id")
        else None
    )
    return d


def list_assessments(
    *,
    class_id: int | None = None,
    term_id: int | None = None,
    class_subject_id: int | None = None,
    actor: ActorContext | None = None,
    db_path: Path | str | None = None,
) -> list[dict[str, Any]]:
    with db_session(db_path) as conn:
        clauses: list[str] = []
        params: list[Any] = []
        if class_id is not None:
            clauses.append("cs.class_id = ?")
            params.append(class_id)
        if term_id is not None:
            clauses.append("a.term_id = ?")
            params.append(term_id)
        if class_subject_id is not None:
            clauses.append("a.class_subject_id = ?")
            params.append(class_subject_id)

        if actor is not None and not _can_manage_all_grades(actor) and RoleCode.TEACHER in actor.role_codes:
            tid = _resolve_teacher_id_for_actor(conn, actor)
            if tid is not None:
                clauses.append("cs.teacher_id = ?")
                params.append(tid)

        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        rows = conn.execute(
            f"""
            SELECT a.*,
                   cs.class_id, cs.subject_id, cs.teacher_id, cs.coefficient,
                   c.name AS class_name,
                   sub.code AS subject_code, sub.name AS subject_name,
                   t.first_name AS teacher_first_name, t.last_name AS teacher_last_name,
                   tm.name AS term_name,
                   (SELECT COUNT(*) FROM grades g WHERE g.assessment_id = a.id AND (g.score IS NOT NULL OR g.is_absent = 1)) AS graded_count,
                   (SELECT COUNT(*) FROM enrollments e WHERE e.class_id = cs.class_id AND e.status = 'ACTIVE') AS students_count
            FROM assessments a
            INNER JOIN class_subjects cs ON cs.id = a.class_subject_id
            INNER JOIN classes c ON c.id = cs.class_id
            INNER JOIN subjects sub ON sub.id = cs.subject_id
            INNER JOIN terms tm ON tm.id = a.term_id
            LEFT JOIN teachers t ON t.id = cs.teacher_id
            {where_sql}
            ORDER BY a.assessment_date DESC, a.id DESC
            """,
            tuple(params),
        ).fetchall()
        return [_row_to_assessment(r) for r in rows]


def create_assessment(
    data: dict[str, Any],
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    actor.require_permission("grades:write")
    class_subject_id = int(data["class_subject_id"])
    term_id = int(data["term_id"])
    title = str(data.get("title", "")).strip()
    assessment_type = str(data.get("assessment_type", "TEST")).strip().upper()
    assessment_date = str(data.get("assessment_date", "")).strip()
    max_score = float(data.get("max_score", 20.0))
    weight = float(data.get("weight", 1.0))
    description = str(data.get("description", "")).strip()
    is_published = bool(data.get("is_published", True))

    if len(title) < 2:
        raise ValidationError("L’intitulé de l’évaluation est requis.")
    if assessment_type not in ASSESSMENT_TYPES:
        raise ValidationError("Type d’évaluation invalide.")
    if not is_valid_iso_date(assessment_date):
        raise ValidationError("Date d’évaluation invalide (AAAA-MM-JJ).")
    if max_score <= 0 or weight <= 0:
        raise ValidationError("Le barème et le coefficient doivent être strictement positifs.")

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
            raise ForbiddenError("Année scolaire clôturée : création d’évaluation impossible.")

        if not _can_manage_all_grades(actor):
            tid = _resolve_teacher_id_for_actor(conn, actor)
            if tid is None or cs["teacher_id"] != tid:
                raise ForbiddenError("Vous ne pouvez créer des évaluations que sur vos propres matières assignées.")

        term = conn.execute("SELECT * FROM terms WHERE id = ?", (term_id,)).fetchone()
        if not term:
            raise NotFoundError("Période scolaire introuvable.")
        if term["academic_year_id"] != cs["academic_year_id"]:
            raise ValidationError("La période sélectionnée n’appartient pas à la même année que la classe.")

        ts = now_ms()
        cur = conn.execute(
            """
            INSERT INTO assessments
            (class_subject_id, term_id, title, assessment_type, assessment_date, max_score, weight, description, is_published, created_by_user_id, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                class_subject_id,
                term_id,
                title,
                assessment_type,
                assessment_date,
                f"{max_score:.2f}",
                f"{weight:.2f}",
                description,
                1 if is_published else 0,
                actor.id,
                ts,
                ts,
            ),
        )
        aid = cur.lastrowid
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="ASSESSMENT_CREATED",
            entity_type="ASSESSMENT",
            entity_id=aid,
            details={"title": title, "class_name": cs["class_name"], "subject": cs["subject_name"]},
        )
    items = list_assessments(class_subject_id=class_subject_id, term_id=term_id, db_path=db_path)
    return next(item for item in items if item["id"] == aid)


def update_assessment(
    assessment_id: int,
    data: dict[str, Any],
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    actor.require_permission("grades:write")
    with db_session(db_path) as conn:
        existing = conn.execute(
            """
            SELECT a.*, cs.teacher_id, ay.status AS academic_year_status
            FROM assessments a
            INNER JOIN class_subjects cs ON cs.id = a.class_subject_id
            INNER JOIN classes c ON c.id = cs.class_id
            INNER JOIN academic_years ay ON ay.id = c.academic_year_id
            WHERE a.id = ?
            """,
            (assessment_id,),
        ).fetchone()
        if not existing:
            raise NotFoundError("Évaluation introuvable.")
        if existing["academic_year_status"] == "CLOSED":
            raise ForbiddenError("Année scolaire clôturée : modification impossible.")
        if not _can_manage_all_grades(actor):
            tid = _resolve_teacher_id_for_actor(conn, actor)
            if tid is None or existing["teacher_id"] != tid:
                raise ForbiddenError("Accès refusé : vous n’êtes pas l’enseignant de cette matière.")

        title = str(data.get("title", existing["title"])).strip()
        assessment_type = str(data.get("assessment_type", existing["assessment_type"])).strip().upper()
        assessment_date = str(data.get("assessment_date", existing["assessment_date"])).strip()
        max_score = float(data.get("max_score", existing["max_score"]))
        weight = float(data.get("weight", existing["weight"]))
        description = str(data.get("description", existing["description"])).strip()
        is_published = bool(data.get("is_published", existing["is_published"]))

        if len(title) < 2 or assessment_type not in ASSESSMENT_TYPES or not is_valid_iso_date(assessment_date):
            raise ValidationError("Paramètres de l’évaluation invalides.")
        if max_score <= 0 or weight <= 0:
            raise ValidationError("Le barème et le coefficient doivent être positifs.")

        conn.execute(
            """
            UPDATE assessments
            SET title = ?, assessment_type = ?, assessment_date = ?, max_score = ?, weight = ?,
                description = ?, is_published = ?, updated_at = ?
            WHERE id = ?
            """,
            (title, assessment_type, assessment_date, f"{max_score:.2f}", f"{weight:.2f}", description, 1 if is_published else 0, now_ms(), assessment_id),
        )
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="ASSESSMENT_UPDATED",
            entity_type="ASSESSMENT",
            entity_id=assessment_id,
            details={"title": title, "is_published": is_published},
        )
    return next(a for a in list_assessments(db_path=db_path) if a["id"] == assessment_id)


def delete_assessment(
    assessment_id: int,
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> None:
    actor.require_permission("grades:write")
    with db_session(db_path) as conn:
        existing = conn.execute(
            """
            SELECT a.*, cs.teacher_id, ay.status AS academic_year_status
            FROM assessments a
            INNER JOIN class_subjects cs ON cs.id = a.class_subject_id
            INNER JOIN classes c ON c.id = cs.class_id
            INNER JOIN academic_years ay ON ay.id = c.academic_year_id
            WHERE a.id = ?
            """,
            (assessment_id,),
        ).fetchone()
        if not existing:
            raise NotFoundError("Évaluation introuvable.")
        if existing["academic_year_status"] == "CLOSED":
            raise ForbiddenError("Année scolaire clôturée : suppression impossible.")
        if not _can_manage_all_grades(actor):
            tid = _resolve_teacher_id_for_actor(conn, actor)
            if tid is None or existing["teacher_id"] != tid:
                raise ForbiddenError("Vous ne pouvez supprimer que vos propres évaluations.")
        conn.execute("DELETE FROM assessments WHERE id = ?", (assessment_id,))
        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="ASSESSMENT_DELETED",
            entity_type="ASSESSMENT",
            entity_id=assessment_id,
            details={"title": existing["title"]},
        )


def get_assessment_grade_sheet(assessment_id: int, db_path: Path | str | None = None) -> dict[str, Any]:
    with db_session(db_path) as conn:
        assess = conn.execute(
            """
            SELECT a.*,
                   cs.class_id, cs.subject_id, cs.teacher_id, cs.coefficient,
                   c.name AS class_name,
                   sub.code AS subject_code, sub.name AS subject_name,
                   t.first_name AS teacher_first_name, t.last_name AS teacher_last_name,
                   tm.name AS term_name, ay.status AS academic_year_status
            FROM assessments a
            INNER JOIN class_subjects cs ON cs.id = a.class_subject_id
            INNER JOIN classes c ON c.id = cs.class_id
            INNER JOIN academic_years ay ON ay.id = c.academic_year_id
            INNER JOIN subjects sub ON sub.id = cs.subject_id
            INNER JOIN terms tm ON tm.id = a.term_id
            LEFT JOIN teachers t ON t.id = cs.teacher_id
            WHERE a.id = ?
            """,
            (assessment_id,),
        ).fetchone()
        if not assess:
            raise NotFoundError("Évaluation introuvable.")

        students = conn.execute(
            """
            SELECT e.student_id, s.matricule, s.first_name, s.last_name
            FROM enrollments e
            INNER JOIN students s ON s.id = e.student_id
            WHERE e.class_id = ? AND e.status = 'ACTIVE' AND s.is_archived = 0
            ORDER BY s.last_name ASC, s.first_name ASC
            """,
            (assess["class_id"],),
        ).fetchall()

        grade_rows = conn.execute(
            "SELECT * FROM grades WHERE assessment_id = ?", (assessment_id,)
        ).fetchall()
        by_student = {g["student_id"]: dict(g) for g in grade_rows}

        entries: list[dict[str, Any]] = []
        valid_scores: list[float] = []
        for st in students:
            gr = by_student.get(st["student_id"])
            score_val = float(gr["score"]) if (gr and gr["score"] is not None) else None
            is_abs = bool(gr["is_absent"]) if gr else False
            if score_val is not None and not is_abs:
                valid_scores.append(score_val)
            entries.append(
                {
                    "student_id": st["student_id"],
                    "matricule": st["matricule"],
                    "first_name": st["first_name"],
                    "last_name": st["last_name"],
                    "full_name": f"{st['last_name']} {st['first_name']}",
                    "score": score_val,
                    "is_absent": is_abs,
                    "comment": gr["comment"] if gr else "",
                }
            )

        info = dict(assess)
        info["max_score"] = float(info["max_score"])
        info["weight"] = float(info["weight"])
        info["is_published"] = bool(info["is_published"])
        stats = {
            "count_total": len(entries),
            "count_graded": len(valid_scores),
            "count_absent": sum(1 for e in entries if e["is_absent"]),
            "average": round(sum(valid_scores) / len(valid_scores), 2) if valid_scores else None,
            "min_score": min(valid_scores) if valid_scores else None,
            "max_score_obtained": max(valid_scores) if valid_scores else None,
        }
        return {"assessment": info, "entries": entries, "stats": stats}


def save_grades_bulk(
    assessment_id: int,
    entries: list[dict[str, Any]],
    actor: ActorContext,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    actor.require_permission("grades:write")
    with db_session(db_path) as conn:
        assess = conn.execute(
            """
            SELECT a.*, cs.class_id, cs.teacher_id, ay.status AS academic_year_status
            FROM assessments a
            INNER JOIN class_subjects cs ON cs.id = a.class_subject_id
            INNER JOIN classes c ON c.id = cs.class_id
            INNER JOIN academic_years ay ON ay.id = c.academic_year_id
            WHERE a.id = ?
            """,
            (assessment_id,),
        ).fetchone()
        if not assess:
            raise NotFoundError("Évaluation introuvable.")
        if assess["academic_year_status"] == "CLOSED":
            raise ForbiddenError("Année scolaire clôturée : saisie de notes impossible.")
        if not _can_manage_all_grades(actor):
            tid = _resolve_teacher_id_for_actor(conn, actor)
            if tid is None or assess["teacher_id"] != tid:
                raise ForbiddenError("Vous ne pouvez saisir des notes que pour vos propres évaluations.")

        max_score = float(assess["max_score"])
        enrolled_ids = {
            r["student_id"]
            for r in conn.execute(
                "SELECT student_id FROM enrollments WHERE class_id = ? AND status = 'ACTIVE'",
                (assess["class_id"],),
            ).fetchall()
        }

        ts = now_ms()
        saved = 0
        for item in entries:
            sid = int(item["student_id"])
            if sid not in enrolled_ids:
                continue
            is_absent = bool(item.get("is_absent", False))
            raw_score = item.get("score")
            comment = str(item.get("comment", "")).strip()

            score_str: str | None = None
            if is_absent:
                score_str = None
            elif raw_score is not None and str(raw_score).strip() != "":
                val = float(str(raw_score).replace(",", "."))
                if val < 0 or val > max_score:
                    raise ValidationError(
                        f"Note hors barème ({val}). La note doit être comprise entre 0 et {max_score:g}."
                    )
                score_str = f"{val:.2f}"

            existing = conn.execute(
                "SELECT id FROM grades WHERE assessment_id = ? AND student_id = ?",
                (assessment_id, sid),
            ).fetchone()
            if existing:
                conn.execute(
                    """
                    UPDATE grades
                    SET score = ?, is_absent = ?, comment = ?, graded_by_user_id = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (score_str, 1 if is_absent else 0, comment, actor.id, ts, existing["id"]),
                )
            else:
                conn.execute(
                    """
                    INSERT INTO grades
                    (assessment_id, student_id, score, is_absent, comment, graded_by_user_id, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (assessment_id, sid, score_str, 1 if is_absent else 0, comment, actor.id, ts, ts),
                )
            saved += 1

        record_audit_event(
            conn,
            actor_user_id=actor.id,
            actor_email=actor.email,
            action="GRADES_SAVED_BULK",
            entity_type="ASSESSMENT",
            entity_id=assessment_id,
            details={"title": assess["title"], "saved_count": saved},
        )
        return {"saved_count": saved}


def get_class_term_summary(
    class_id: int,
    term_id: int,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    with db_session(db_path) as conn:
        cls = conn.execute(
            """
            SELECT c.*, ay.name AS academic_year_name, l.name AS level_name
            FROM classes c
            INNER JOIN academic_years ay ON ay.id = c.academic_year_id
            INNER JOIN levels l ON l.id = c.level_id
            WHERE c.id = ?
            """,
            (class_id,),
        ).fetchone()
        term = conn.execute("SELECT * FROM terms WHERE id = ?", (term_id,)).fetchone()
        if not cls or not term:
            raise NotFoundError("Classe ou période introuvable.")

        subjects = conn.execute(
            """
            SELECT cs.id AS class_subject_id, cs.subject_id, cs.coefficient,
                   sub.code AS subject_code, sub.name AS subject_name
            FROM class_subjects cs
            INNER JOIN subjects sub ON sub.id = cs.subject_id
            WHERE cs.class_id = ?
            ORDER BY cs.is_optional ASC, sub.name ASC
            """,
            (class_id,),
        ).fetchall()

        students = conn.execute(
            """
            SELECT e.student_id, s.matricule, s.first_name, s.last_name
            FROM enrollments e
            INNER JOIN students s ON s.id = e.student_id
            WHERE e.class_id = ? AND e.status = 'ACTIVE' AND s.is_archived = 0
            ORDER BY s.last_name ASC, s.first_name ASC
            """,
            (class_id,),
        ).fetchall()

        assess_rows = conn.execute(
            """
            SELECT a.id, a.class_subject_id, a.max_score, a.weight
            FROM assessments a
            INNER JOIN class_subjects cs ON cs.id = a.class_subject_id
            WHERE cs.class_id = ? AND a.term_id = ?
            """,
            (class_id, term_id),
        ).fetchall()
        assess_by_cs: dict[int, list[sqlite3.Row]] = {}
        assess_ids: list[int] = []
        for a in assess_rows:
            assess_by_cs.setdefault(a["class_subject_id"], []).append(a)
            assess_ids.append(a["id"])

        grade_lookup: dict[tuple[int, int], sqlite3.Row] = {}
        if assess_ids:
            ph = ",".join("?" for _ in assess_ids)
            for g in conn.execute(f"SELECT * FROM grades WHERE assessment_id IN ({ph})", tuple(assess_ids)).fetchall():
                grade_lookup[(g["assessment_id"], g["student_id"])] = g

        student_rows: list[dict[str, Any]] = []
        avg_pairs: list[tuple[int, float | None]] = []
        subject_avgs_collect: dict[int, list[float]] = {s["class_subject_id"]: [] for s in subjects}

        for st in students:
            sid = st["student_id"]
            sub_map: dict[int, float | None] = {}
            weighted_inputs: list[dict[str, Any]] = []
            for sub in subjects:
                cs_id = sub["class_subject_id"]
                entries = []
                for a in assess_by_cs.get(cs_id, []):
                    gr = grade_lookup.get((a["id"], sid))
                    if not gr:
                        continue
                    entries.append(
                        {
                            "score": float(gr["score"]) if gr["score"] is not None else None,
                            "is_absent": bool(gr["is_absent"]),
                            "max_score": float(a["max_score"]),
                            "weight": float(a["weight"]),
                        }
                    )
                s_avg = compute_weighted_subject_average(entries)
                sub_map[cs_id] = s_avg
                if s_avg is not None:
                    subject_avgs_collect[cs_id].append(s_avg)
                weighted_inputs.append({"average": s_avg, "coefficient": float(sub["coefficient"])})

            gen_avg = compute_weighted_general_average(weighted_inputs)
            avg_pairs.append((sid, gen_avg))
            student_rows.append(
                {
                    "student_id": sid,
                    "matricule": st["matricule"],
                    "full_name": f"{st['last_name']} {st['first_name']}",
                    "subject_averages": sub_map,
                    "general_average": gen_avg,
                    "rank": None,
                }
            )

        ranks = assign_class_ranks(avg_pairs)
        valid_gens: list[float] = []
        for row in student_rows:
            row["rank"] = ranks.get(row["student_id"])
            if row["general_average"] is not None:
                valid_gens.append(row["general_average"])

        class_subject_averages = {
            cs_id: (round(sum(vals) / len(vals), 2) if vals else None)
            for cs_id, vals in subject_avgs_collect.items()
        }
        class_general_average = round(sum(valid_gens) / len(valid_gens), 2) if valid_gens else None

        return {
            "class_info": dict(cls),
            "term": dict(term),
            "subjects": [
                {
                    "class_subject_id": s["class_subject_id"],
                    "subject_code": s["subject_code"],
                    "subject_name": s["subject_name"],
                    "coefficient": float(s["coefficient"]),
                    "class_average": class_subject_averages.get(s["class_subject_id"]),
                }
                for s in subjects
            ],
            "rows": student_rows,
            "class_general_average": class_general_average,
        }


def export_class_term_summary_csv(
    class_id: int,
    term_id: int,
    db_path: Path | str | None = None,
) -> bytes:
    summary = get_class_term_summary(class_id, term_id, db_path)
    buf = io.StringIO()
    writer = csv.writer(buf, delimiter=";")
    headers = ["Matricule", "Élève"] + [
        f"{s['subject_name']} (x{s['coefficient']:g})" for s in summary["subjects"]
    ] + ["Moyenne Générale", "Rang"]
    writer.writerow([sanitize_csv_cell(h) for h in headers])

    for r in summary["rows"]:
        line = [r["matricule"], r["full_name"]]
        for s in summary["subjects"]:
            val = r["subject_averages"].get(s["class_subject_id"])
            line.append(f"{val:.2f}" if val is not None else "-")
        line.append(f"{r['general_average']:.2f}" if r["general_average"] is not None else "-")
        line.append(str(r["rank"]) if r["rank"] is not None else "-")
        writer.writerow([sanitize_csv_cell(x) for x in line])

    return ("\ufeff" + buf.getvalue()).encode("utf-8")


def get_my_published_grades(
    actor: ActorContext,
    term_id: int | None = None,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    with db_session(db_path) as conn:
        student_ids: list[int] = []
        if RoleCode.STUDENT in actor.role_codes:
            st = conn.execute(
                "SELECT id FROM students WHERE user_id = ? OR LOWER(email) = ? LIMIT 1",
                (actor.id, actor.email.lower()),
            ).fetchone()
            if st:
                student_ids.append(st["id"])
        elif RoleCode.PARENT in actor.role_codes:
            grd = conn.execute(
                "SELECT id FROM guardians WHERE user_id = ? OR LOWER(email) = ? LIMIT 1",
                (actor.id, actor.email.lower()),
            ).fetchone()
            if grd:
                student_ids.extend(
                    r["student_id"]
                    for r in conn.execute(
                        "SELECT student_id FROM student_guardians WHERE guardian_id = ?", (grd["id"],)
                    ).fetchall()
                )

        if not student_ids:
            return {"students": []}

        output_students = []
        for sid in student_ids:
            st = conn.execute("SELECT id, matricule, first_name, last_name FROM students WHERE id = ?", (sid,)).fetchone()
            if not st:
                continue
            clauses = ["g.student_id = ?", "a.is_published = 1"]
            params: list[Any] = [sid]
            if term_id is not None:
                clauses.append("a.term_id = ?")
                params.append(term_id)
            rows = conn.execute(
                f"""
                SELECT g.score, g.is_absent, g.comment,
                       a.title, a.assessment_type, a.assessment_date, a.max_score, a.weight,
                       tm.name AS term_name, sub.name AS subject_name, sub.code AS subject_code
                FROM grades g
                INNER JOIN assessments a ON a.id = g.assessment_id
                INNER JOIN terms tm ON tm.id = a.term_id
                INNER JOIN class_subjects cs ON cs.id = a.class_subject_id
                INNER JOIN subjects sub ON sub.id = cs.subject_id
                WHERE {' AND '.join(clauses)}
                ORDER BY a.assessment_date DESC
                """,
                tuple(params),
            ).fetchall()
            output_students.append(
                {
                    "student": dict(st),
                    "grades": [
                        {
                            **dict(r),
                            "score": float(r["score"]) if r["score"] is not None else None,
                            "max_score": float(r["max_score"]),
                            "weight": float(r["weight"]),
                            "is_absent": bool(r["is_absent"]),
                        }
                        for r in rows
                    ],
                }
            )
        return {"students": output_students}


def get_grades_analytics(term_id: int | None = None, db_path: Path | str | None = None) -> list[dict[str, Any]]:
    with db_session(db_path) as conn:
        if term_id is None:
            ay = conn.execute("SELECT id FROM academic_years WHERE status = 'ACTIVE' LIMIT 1").fetchone()
            if not ay:
                return []
            tm = conn.execute(
                "SELECT id FROM terms WHERE academic_year_id = ? ORDER BY is_current DESC, order_index ASC LIMIT 1",
                (ay["id"],),
            ).fetchone()
            if not tm:
                return []
            term_id = tm["id"]
        else:
            tm = conn.execute("SELECT academic_year_id FROM terms WHERE id = ?", (term_id,)).fetchone()
            if not tm:
                return []

        classes = conn.execute(
            """
            SELECT c.id, c.name, l.name AS level_name
            FROM classes c
            INNER JOIN levels l ON l.id = c.level_id
            WHERE c.academic_year_id = ? AND c.is_archived = 0
            ORDER BY l.order_index ASC, c.name ASC
            """,
            (tm["academic_year_id"],),
        ).fetchall()

    results = []
    for c in classes:
        summ = get_class_term_summary(c["id"], term_id, db_path)
        valid = [r["general_average"] for r in summ["rows"] if r["general_average"] is not None]
        pass_cnt = sum(1 for v in valid if v >= 10.0)
        pass_rate = round((pass_cnt / len(valid)) * 100.0, 1) if valid else 0.0
        results.append(
            {
                "class_id": c["id"],
                "class_name": c["name"],
                "level_name": c["level_name"],
                "students_count": len(summ["rows"]),
                "evaluated_count": len(valid),
                "class_average": summ["class_general_average"],
                "pass_rate": pass_rate,
            }
        )
    return results
