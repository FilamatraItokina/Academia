"""Jeu de données de démonstration réaliste et idempotent pour Académia Desktop."""

from __future__ import annotations

import random
import sqlite3
from datetime import date, timedelta
from pathlib import Path
from typing import Any

from academia.config.rbac import RoleCode, ensure_foundation_seeded
from academia.core.security import hash_local_password
from academia.db.connection import db_session, init_database, now_ms

DEMO_DEFAULT_PASSWORD = "Academia2026!"

_FIRST_NAMES_M = [
    "Lucas", "Hugo", "Noah", "Gabriel", "Léo", "Raphaël", "Arthur", "Louis", "Jules", "Adam",
    "Nathan", "Enzo", "Théo", "Mathis", "Maxime", "Clément", "Victor", "Baptiste", "Paul", "Ethan",
]
_FIRST_NAMES_F = [
    "Emma", "Jade", "Louise", "Alice", "Chloé", "Lina", "Léa", "Manon", "Rose", "Camille",
    "Inès", "Sarah", "Clara", "Zoé", "Juliette", "Anna", "Eva", "Romane", "Lucie", "Margaux",
]
_LAST_NAMES = [
    "Martin", "Bernard", "Thomas", "Petit", "Robert", "Richard", "Durand", "Dubois", "Moreau",
    "Laurent", "Simon", "Michel", "Lefebvre", "Leroy", "Roux", "David", "Bertrand", "Morel",
    "Fournier", "Girard", "Bonnet", "Dupont", "Lambert", "Fontaine", "Rousseau", "Vincent",
]


def _upsert_user(
    conn: sqlite3.Connection,
    *,
    email: str,
    first_name: str,
    last_name: str,
    role_code: str,
    password_hash: str,
    ts: int,
) -> int:
    row = conn.execute("SELECT id FROM users WHERE LOWER(email) = ?", (email.lower(),)).fetchone()
    if row:
        uid = row["id"]
    else:
        cur = conn.execute(
            """
            INSERT INTO users (uid, email, first_name, last_name, is_active, created_at, updated_at)
            VALUES (?, ?, ?, ?, 1, ?, ?)
            """,
            (f"local-{email}", email.lower(), first_name, last_name, ts, ts),
        )
        uid = cur.lastrowid
        conn.execute(
            "INSERT OR REPLACE INTO local_credentials (user_id, password_hash, updated_at) VALUES (?, ?, ?)",
            (uid, password_hash, ts),
        )
    role_row = conn.execute("SELECT id FROM roles WHERE code = ?", (role_code,)).fetchone()
    if role_row:
        conn.execute(
            "INSERT OR IGNORE INTO user_roles (user_id, role_id, assigned_at) VALUES (?, ?, ?)",
            (uid, role_row["id"], ts),
        )
    return uid


def seed_demo_data(db_path: Path | str | None = None) -> dict[str, Any]:
    """Insère un établissement complet de démonstration si la base est vide (hors admin existant)."""
    init_database(db_path)
    rng = random.Random(20260901)
    ts = now_ms()
    demo_pw_hash = hash_local_password(DEMO_DEFAULT_PASSWORD)

    with db_session(db_path) as conn:
        ensure_foundation_seeded(conn)
        existing_students = conn.execute("SELECT COUNT(*) FROM students").fetchone()[0]
        existing_years = conn.execute("SELECT COUNT(*) FROM academic_years").fetchone()[0]
        if existing_students > 0 or existing_years > 0:
            return {"seeded": False, "message": "Des données scolaires existent déjà dans cette base."}

        # 1. Paramètres établissement
        conn.execute(
            """
            UPDATE school_settings
            SET school_name = 'Lycée & Collège Académia International',
                school_type = 'LYCEE_COLLEGE',
                academic_system = 'TRIMESTER',
                grading_scale = 20,
                currency = 'EUR',
                address = '14 Avenue des Sciences, 75005 Paris',
                phone = '+33 1 42 68 55 10',
                email = 'direction@academia-ecole.fr',
                updated_at = ?
            """,
            (ts,),
        )

        # 2. Comptes utilisateurs de démo
        _upsert_user(
            conn,
            email="admin@academia.local",
            first_name="Claire",
            last_name="Delacroix",
            role_code=RoleCode.ADMIN,
            password_hash=demo_pw_hash,
            ts=ts,
        )
        _upsert_user(
            conn,
            email="directeur@academia.local",
            first_name="Henri",
            last_name="Valéry",
            role_code=RoleCode.PRINCIPAL,
            password_hash=demo_pw_hash,
            ts=ts,
        )
        _upsert_user(
            conn,
            email="secretariat@academia.local",
            first_name="Sophie",
            last_name="Mercier",
            role_code=RoleCode.SECRETARY,
            password_hash=demo_pw_hash,
            ts=ts,
        )
        prof_uid = _upsert_user(
            conn,
            email="prof.maths@academia.local",
            first_name="Antoine",
            last_name="Morel",
            role_code=RoleCode.TEACHER,
            password_hash=demo_pw_hash,
            ts=ts,
        )
        student_uid = _upsert_user(
            conn,
            email="eleve.demo@academia.local",
            first_name="Camille",
            last_name="Laurent",
            role_code=RoleCode.STUDENT,
            password_hash=demo_pw_hash,
            ts=ts,
        )
        parent_uid = _upsert_user(
            conn,
            email="parent.demo@academia.local",
            first_name="Marc",
            last_name="Laurent",
            role_code=RoleCode.PARENT,
            password_hash=demo_pw_hash,
            ts=ts,
        )

        # 3. Années scolaires (2025-2026 clôturée + 2026-2027 active)
        cur_prev = conn.execute(
            """
            INSERT INTO academic_years (name, start_date, end_date, status, closed_at, created_at, updated_at)
            VALUES ('2025-2026', '2025-09-01', '2026-07-04', 'CLOSED', ?, ?, ?)
            """,
            (ts, ts, ts),
        )
        prev_year_id = cur_prev.lastrowid
        for idx, (nm, sd, ed) in enumerate(
            [
                ("Trimestre 1", "2025-09-01", "2025-12-19"),
                ("Trimestre 2", "2026-01-05", "2026-03-27"),
                ("Trimestre 3", "2026-03-30", "2026-07-04"),
            ],
            start=1,
        ):
            conn.execute(
                """
                INSERT INTO terms (academic_year_id, name, term_type, order_index, start_date, end_date, is_current, created_at, updated_at)
                VALUES (?, ?, 'TRIMESTER', ?, ?, ?, ?, ?, ?)
                """,
                (prev_year_id, nm, idx, sd, ed, 1 if idx == 3 else 0, ts, ts),
            )

        cur_act = conn.execute(
            """
            INSERT INTO academic_years (name, start_date, end_date, status, created_at, updated_at)
            VALUES ('2026-2027', '2026-09-01', '2027-07-03', 'ACTIVE', ?, ?)
            """,
            (ts, ts),
        )
        active_year_id = cur_act.lastrowid
        active_term_ids: list[int] = []
        for idx, (nm, sd, ed) in enumerate(
            [
                ("Trimestre 1", "2026-09-01", "2026-12-18"),
                ("Trimestre 2", "2027-01-04", "2027-03-26"),
                ("Trimestre 3", "2027-03-29", "2027-07-03"),
            ],
            start=1,
        ):
            c_t = conn.execute(
                """
                INSERT INTO terms (academic_year_id, name, term_type, order_index, start_date, end_date, is_current, created_at, updated_at)
                VALUES (?, ?, 'TRIMESTER', ?, ?, ?, ?, ?, ?)
                """,
                (active_year_id, nm, idx, sd, ed, 1 if idx == 1 else 0, ts, ts),
            )
            active_term_ids.append(c_t.lastrowid)
        current_term_id = active_term_ids[0]

        # 4. Niveaux, Séries, Salles
        levels_seed = [
            ("6E", "6ème", "COLLEGE", 1),
            ("5E", "5ème", "COLLEGE", 2),
            ("4E", "4ème", "COLLEGE", 3),
            ("3E", "3ème", "COLLEGE", 4),
            ("2ND", "Seconde", "LYCEE", 5),
            ("1ERE", "Première", "LYCEE", 6),
            ("TLE", "Terminale", "LYCEE", 7),
        ]
        level_ids: dict[str, int] = {}
        for code, name, cycle, order_idx in levels_seed:
            c = conn.execute(
                "INSERT INTO levels (code, name, cycle, order_index, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
                (code, name, cycle, order_idx, ts, ts),
            )
            level_ids[code] = c.lastrowid

        series_seed = [
            ("GEN", "Générale", "Tronc commun collège et seconde générale"),
            ("S", "Scientifique", "Dominante mathématiques, physique et SVT"),
            ("L", "Littéraire", "Dominante lettres, philosophie et langues"),
            ("ES", "Économique et Sociale", "Sciences économiques, histoire et mathématiques"),
        ]
        series_ids: dict[str, int] = {}
        for code, name, desc in series_seed:
            c = conn.execute(
                "INSERT INTO series (code, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
                (code, name, desc, ts, ts),
            )
            series_ids[code] = c.lastrowid

        rooms_seed = [
            ("A101", "Salle A101", "Bâtiment A", 36, "CLASSROOM"),
            ("A102", "Salle A102", "Bâtiment A", 36, "CLASSROOM"),
            ("A103", "Salle A103", "Bâtiment A", 35, "CLASSROOM"),
            ("A201", "Salle A201", "Bâtiment A", 36, "CLASSROOM"),
            ("A202", "Salle A202", "Bâtiment A", 36, "CLASSROOM"),
            ("B101", "Salle B101", "Bâtiment B", 34, "CLASSROOM"),
            ("B102", "Salle B102", "Bâtiment B", 34, "CLASSROOM"),
            ("B201", "Salle B201", "Bâtiment B", 34, "CLASSROOM"),
            ("LABO-PC", "Laboratoire Physique-Chimie", "Pôle Sciences", 28, "LAB"),
            ("LABO-SVT", "Laboratoire SVT", "Pôle Sciences", 28, "LAB"),
            ("INFO-01", "Salle Informatique", "Pôle Numérique", 30, "COMPUTER"),
            ("GYM", "Gymnase Principal", "Complexe Sportif", 45, "SPORTS"),
        ]
        room_ids: dict[str, int] = {}
        for code, name, bld, cap, rtype in rooms_seed:
            c = conn.execute(
                "INSERT INTO classrooms (code, name, building, capacity, room_type, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)",
                (code, name, bld, cap, rtype, ts, ts),
            )
            room_ids[code] = c.lastrowid

        # 5. Classes (10 actives + 2 historiques)
        active_classes_spec = [
            ("6ème A", "6E", "GEN", "A101", 32),
            ("6ème B", "6E", "GEN", "A102", 32),
            ("5ème A", "5E", "GEN", "A103", 32),
            ("4ème A", "4E", "GEN", "A201", 32),
            ("3ème A", "3E", "GEN", "A202", 32),
            ("Seconde A", "2ND", "GEN", "B101", 35),
            ("Première S", "1ERE", "S", "B102", 34),
            ("Première ES", "1ERE", "ES", "B201", 34),
            ("Terminale S", "TLE", "S", "B102", 34),
            ("Terminale L", "TLE", "L", "B201", 32),
        ]
        class_ids: dict[str, int] = {}
        for cname, lvl_code, ser_code, rm_code, cap in active_classes_spec:
            c = conn.execute(
                """
                INSERT INTO classes (name, academic_year_id, level_id, series_id, classroom_id, capacity, is_archived, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)
                """,
                (cname, active_year_id, level_ids[lvl_code], series_ids[ser_code], room_ids[rm_code], cap, ts, ts),
            )
            class_ids[cname] = c.lastrowid

        for cname, lvl_code, ser_code, rm_code in [
            ("3ème A (2025)", "3E", "GEN", "A202"),
            ("Terminale S (2025)", "TLE", "S", "B102"),
        ]:
            conn.execute(
                """
                INSERT INTO classes (name, academic_year_id, level_id, series_id, classroom_id, capacity, is_archived, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, 34, 0, ?, ?)
                """,
                (cname, prev_year_id, level_ids[lvl_code], series_ids[ser_code], room_ids[rm_code], ts, ts),
            )

        # 6. Enseignants (12)
        teachers_spec = [
            ("ENS-001", "Antoine", "Morel", "prof.maths@academia.local", "Mathématiques", "Agrégation de Mathématiques", prof_uid),
            ("ENS-002", "Nadia", "Benali", "n.benali@academia.local", "Français & Littérature", "CAPES Lettres Modernes", None),
            ("ENS-003", "Julien", "Fournier", "j.fournier@academia.local", "Physique-Chimie", "Master Physique", None),
            ("ENS-004", "Claire", "Girard", "c.girard@academia.local", "SVT", "CAPES Sciences de la Vie", None),
            ("ENS-005", "Olivier", "Rousseau", "o.rousseau@academia.local", "Histoire-Géographie", "Agrégation Histoire", None),
            ("ENS-006", "Sarah", "Kowalski", "s.kowalski@academia.local", "Anglais", "CAPES Anglais", None),
            ("ENS-007", "Carlos", "Mendez", "c.mendez@academia.local", "Espagnol", "Master Langues", None),
            ("ENS-008", "Hélène", "Marchand", "h.marchand@academia.local", "Philosophie", "Agrégation Philosophie", None),
            ("ENS-009", "David", "Perrot", "d.perrot@academia.local", "SES", "CAPES Sciences Économiques", None),
            ("ENS-010", "Romain", "Gauthier", "r.gauthier@academia.local", "EPS", "CAPEPS", None),
            ("ENS-011", "Yasmine", "Tazi", "y.tazi@academia.local", "Informatique / NSI", "Ingénieur Informatique", None),
            ("ENS-012", "Luc", "Chevalier", "l.chevalier@academia.local", "Mathématiques", "CAPES Mathématiques", None),
        ]
        teacher_ids: dict[str, int] = {}
        for code, fn, ln, mail, spec, qual, uid in teachers_spec:
            c = conn.execute(
                """
                INSERT INTO teachers (employee_code, user_id, first_name, last_name, email, phone, specialty, qualification, contract_type, hire_date, is_active, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, '+33 6 12 34 56 78', ?, ?, 'PERMANENT', '2022-09-01', 1, ?, ?)
                """,
                (code, uid, fn, ln, mail, spec, qual, ts, ts),
            )
            teacher_ids[code] = c.lastrowid

        # 7. Matières (11)
        subjects_spec = [
            ("MATH", "Mathématiques", "Sciences", "4.0", "ENS-001", 4.0),
            ("FR", "Français", "Lettres", "3.0", "ENS-002", 4.0),
            ("HIST", "Histoire-Géographie", "Sciences Humaines", "3.0", "ENS-005", 3.0),
            ("ANG", "Anglais LV1", "Langues", "3.0", "ENS-006", 3.0),
            ("ESP", "Espagnol LV2", "Langues", "2.0", "ENS-007", 2.0),
            ("PC", "Physique-Chimie", "Sciences", "3.0", "ENS-003", 3.0),
            ("SVT", "Sciences de la Vie et de la Terre", "Sciences", "2.0", "ENS-004", 2.0),
            ("INFO", "Numérique & Informatique", "Technologie", "2.0", "ENS-011", 2.0),
            ("EPS", "Éducation Physique et Sportive", "Sport", "1.0", "ENS-010", 2.0),
            ("PHILO", "Philosophie", "Lettres", "3.0", "ENS-008", 3.0),
            ("SES", "Sciences Économiques et Sociales", "Sciences Humaines", "4.0", "ENS-009", 4.0),
        ]
        subject_ids: dict[str, int] = {}
        for code, name, dept, def_c, _, _ in subjects_spec:
            c = conn.execute(
                """
                INSERT INTO subjects (code, name, department, default_coefficient, description, is_active, created_at, updated_at)
                VALUES (?, ?, ?, ?, '', 1, ?, ?)
                """,
                (code, name, dept, def_c, ts, ts),
            )
            subject_ids[code] = c.lastrowid

        # Programme par classe
        class_subject_map: dict[str, dict[str, int]] = {}
        for cname, cid in class_ids.items():
            class_subject_map[cname] = {}
            is_lycee = any(k in cname for k in ("Seconde", "Première", "Terminale"))
            is_tle = "Terminale" in cname
            is_es = "ES" in cname
            for idx, (scode, _, _, def_c, tcode, wh) in enumerate(subjects_spec):
                if scode == "PHILO" and not is_tle:
                    continue
                if scode == "SES" and not (is_lycee and (is_es or "Seconde" in cname)):
                    continue
                chosen_t = teacher_ids[tcode]
                if scode == "MATH" and cname.startswith(("6ème", "5ème")):
                    chosen_t = teacher_ids["ENS-012"]
                coeff = float(def_c)
                if scode in {"MATH", "PC"} and "S" in cname:
                    coeff = 6.0 if scode == "MATH" else 5.0
                c_cs = conn.execute(
                    """
                    INSERT INTO class_subjects (class_id, subject_id, teacher_id, coefficient, weekly_hours, is_optional, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, 0, ?, ?)
                    """,
                    (cid, subject_ids[scode], chosen_t, f"{coeff:.1f}", f"{wh:.1f}", ts, ts),
                )
                class_subject_map[cname][scode] = c_cs.lastrowid

        # 8. Parents & Élèves (120 élèves répartis sur les 10 classes actives, dont Camille Laurent)
        parent_cur = conn.execute(
            """
            INSERT INTO guardians (user_id, first_name, last_name, email, phone, address, profession, created_at, updated_at)
            VALUES (?, 'Marc', 'Laurent', 'parent.demo@academia.local', '+33 6 45 12 89 00', '22 Rue Monge, Paris', 'Architecte', ?, ?)
            """,
            (parent_uid, ts, ts),
        )
        demo_parent_id = parent_cur.lastrowid

        guardian_ids: list[int] = [demo_parent_id]
        for g_idx in range(1, 50):
            ln = _LAST_NAMES[g_idx % len(_LAST_NAMES)]
            fn = _FIRST_NAMES_M[g_idx % len(_FIRST_NAMES_M)] if g_idx % 2 == 0 else _FIRST_NAMES_F[g_idx % len(_FIRST_NAMES_F)]
            gc = conn.execute(
                """
                INSERT INTO guardians (first_name, last_name, email, phone, address, profession, created_at, updated_at)
                VALUES (?, ?, ?, ?, 'Paris & Île-de-France', 'Cadre / Profession libérale', ?, ?)
                """,
                (fn, ln, f"parent{g_idx}@famille.fr", f"+33 6 {10 + (g_idx % 80):02d} 22 33 {10 + g_idx:02d}", ts, ts),
            )
            guardian_ids.append(gc.lastrowid)

        students_by_class: dict[str, list[int]] = {cname: [] for cname in class_ids}
        matricule_seq = 1
        for c_idx, (cname, cid) in enumerate(class_ids.items()):
            for s_idx in range(12):
                matricule = f"ACA-2026-{matricule_seq:04d}"
                if c_idx == 8 and s_idx == 0:
                    # Élève démo en Terminale S
                    sc = conn.execute(
                        """
                        INSERT INTO students (matricule, user_id, first_name, last_name, gender, date_of_birth, place_of_birth, nationality, address, phone, email, is_archived, created_at, updated_at)
                        VALUES (?, ?, 'Camille', 'Laurent', 'F', '2009-04-14', 'Paris', 'Française', '22 Rue Monge, Paris', '+33 6 98 11 22 33', 'eleve.demo@academia.local', 0, ?, ?)
                        """,
                        (matricule, student_uid, ts, ts),
                    )
                    sid = sc.lastrowid
                    gid = demo_parent_id
                else:
                    gender = "F" if (matricule_seq % 2 == 0) else "M"
                    fn = rng.choice(_FIRST_NAMES_F if gender == "F" else _FIRST_NAMES_M)
                    ln = rng.choice(_LAST_NAMES)
                    birth_year = 2015 - min(6, c_idx // 2 + (1 if c_idx >= 5 else 0))
                    dob = f"{birth_year}-{rng.randint(1,12):02d}-{rng.randint(1,28):02d}"
                    sc = conn.execute(
                        """
                        INSERT INTO students (matricule, first_name, last_name, gender, date_of_birth, place_of_birth, nationality, address, phone, email, is_archived, created_at, updated_at)
                        VALUES (?, ?, ?, ?, ?, 'Paris', 'Française', 'Paris', '', ?, 0, ?, ?)
                        """,
                        (matricule, fn, ln, gender, dob, f"{fn.lower()}.{ln.lower()}{matricule_seq}@eleve.academia.local", ts, ts),
                    )
                    sid = sc.lastrowid
                    gid = guardian_ids[(matricule_seq % (len(guardian_ids) - 1)) + 1]

                conn.execute(
                    """
                    INSERT INTO enrollments (student_id, academic_year_id, class_id, enrollment_date, status, notes, created_at, updated_at)
                    VALUES (?, ?, ?, '2026-09-01', 'ACTIVE', '', ?, ?)
                    """,
                    (sid, active_year_id, cid, ts, ts),
                )
                conn.execute(
                    """
                    INSERT INTO student_guardians (student_id, guardian_id, relationship, is_primary_contact, has_legal_custody, can_pickup, created_at)
                    VALUES (?, ?, 'PARENT', 1, 1, 1, ?)
                    """,
                    (sid, gid, ts),
                )
                students_by_class[cname].append(sid)
                matricule_seq += 1

        # 9. Vie scolaire : 14 jours de présences récentes
        today = date.today()
        for day_offset in range(14):
            d = today - timedelta(days=day_offset)
            if d.weekday() >= 5:
                continue
            d_iso = d.isoformat()
            for cname, cid in class_ids.items():
                for sid in students_by_class[cname]:
                    roll = rng.random()
                    if roll < 0.90:
                        st_status, just, reason = "PRESENT", 0, ""
                    elif roll < 0.95:
                        st_status, just, reason = "LATE", 0, "Retard transport"
                    elif roll < 0.98:
                        st_status, just, reason = "EXCUSED", 1, "Certificat médical"
                    else:
                        st_status, just, reason = "ABSENT", 0, ""
                    conn.execute(
                        """
                        INSERT INTO student_attendances
                        (student_id, class_id, academic_year_id, attendance_date, status, reason, is_justified, created_at, updated_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (sid, cid, active_year_id, d_iso, st_status, reason, just, ts, ts),
                    )

        # 10. Événements scolaires
        events_seed = [
            ("Conseils de classe Trimestre 1", "MEETING", (today + timedelta(days=2)).isoformat(), None, "17:30", "Salle des Conférences", "TEACHERS"),
            ("Devoir Commun Mathématiques Terminale", "EXAM", (today + timedelta(days=5)).isoformat(), None, "08:30", "Bâtiment B", "STUDENTS_PARENTS"),
            ("Réunion Parents-Professeurs", "MEETING", (today + timedelta(days=9)).isoformat(), None, "16:30", "Hall Principal", "ALL"),
            ("Tournoi Inter-Classes de Basket", "SPORTS", (today + timedelta(days=14)).isoformat(), None, "14:00", "Gymnase Principal", "ALL"),
        ]
        for title, cat, sd, ed, stime, loc, aud in events_seed:
            conn.execute(
                """
                INSERT INTO school_events
                (title, category, description, start_date, end_date, start_time, location, target_audience, academic_year_id, created_at, updated_at)
                VALUES (?, ?, 'Événement planifié au calendrier officiel de l’établissement.', ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (title, cat, sd, ed, stime, loc, aud, active_year_id, ts, ts),
            )

        # 11. Emploi du temps (Terminale S & 6ème A sans conflits)
        tle_cs = class_subject_map["Terminale S"]
        six_cs = class_subject_map["6ème A"]
        sample_slots = [
            (tle_cs["MATH"], room_ids["B102"], 1, "08:00", "10:00", "COURSE"),
            (tle_cs["PC"], room_ids["LABO-PC"], 1, "10:15", "12:15", "TP"),
            (tle_cs["PHILO"], room_ids["B102"], 2, "08:00", "10:00", "COURSE"),
            (tle_cs["ANG"], room_ids["B102"], 2, "10:15", "11:15", "COURSE"),
            (tle_cs["SVT"], room_ids["LABO-SVT"], 3, "09:00", "11:00", "TP"),
            (tle_cs["HIST"], room_ids["B102"], 4, "08:00", "10:00", "COURSE"),
            (tle_cs["MATH"], room_ids["B102"], 5, "08:00", "10:00", "TD"),
            (tle_cs["EPS"], room_ids["GYM"], 5, "14:00", "16:00", "COURSE"),
            (six_cs["MATH"], room_ids["A101"], 1, "08:00", "09:00", "COURSE"),
            (six_cs["FR"], room_ids["A101"], 1, "09:00", "11:00", "COURSE"),
            (six_cs["ANG"], room_ids["A101"], 2, "08:00", "09:00", "COURSE"),
            (six_cs["HIST"], room_ids["A101"], 2, "10:15", "11:15", "COURSE"),
            (six_cs["INFO"], room_ids["INFO-01"], 4, "14:00", "16:00", "TP"),
        ]
        for cs_id, rm_id, day_w, stime, etime, stype in sample_slots:
            conn.execute(
                """
                INSERT INTO timetable_slots
                (class_subject_id, classroom_id, day_of_week, start_time, end_time, slot_type, notes, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, '', ?, ?)
                """,
                (cs_id, rm_id, day_w, stime, etime, stype, ts, ts),
            )

        # 12. Évaluations & Notes pour toutes les classes sur Trimestre 1
        for cname, sids in students_by_class.items():
            cs_dict = class_subject_map[cname]
            for scode, cs_id in cs_dict.items():
                if scode not in {"MATH", "FR", "ANG", "HIST", "PC", "SVT"}:
                    continue
                for title, atype, weight, days_ago in [
                    ("Devoir surveillé n°1", "TEST", "1.00", 25),
                    ("Composition Trimestre 1", "EXAM", "2.00", 7),
                ]:
                    a_date = (today - timedelta(days=days_ago)).isoformat()
                    c_a = conn.execute(
                        """
                        INSERT INTO assessments
                        (class_subject_id, term_id, title, assessment_type, assessment_date, max_score, weight, description, is_published, created_at, updated_at)
                        VALUES (?, ?, ?, ?, ?, '20.00', ?, '', 1, ?, ?)
                        """,
                        (cs_id, current_term_id, title, atype, a_date, weight, ts, ts),
                    )
                    aid = c_a.lastrowid
                    for idx_st, sid in enumerate(sids):
                        base = 15.8 if (cname == "Terminale S" and idx_st == 0) else rng.uniform(7.5, 17.8)
                        score = round(min(20.0, max(3.0, base + rng.uniform(-1.5, 1.5))), 2)
                        conn.execute(
                            """
                            INSERT INTO grades (assessment_id, student_id, score, is_absent, comment, created_at, updated_at)
                            VALUES (?, ?, ?, 0, '', ?, ?)
                            """,
                            (aid, sid, f"{score:.2f}", ts, ts),
                        )

    # 13. Générer et valider les bulletins de Terminale S pour démo immédiate
    from academia.core.session import ActorContext
    from academia.services.report_card_service import (
        generate_class_report_cards,
        validate_all_class_report_cards,
    )

    sys_actor = ActorContext(
        id=1,
        email="admin@academia.local",
        first_name="Claire",
        last_name="Delacroix",
        phone=None,
        avatar_url=None,
        is_active=True,
        role_codes=[RoleCode.ADMIN],
        role_names=["Administrateur"],
        permissions=["report_cards:manage", "report_cards:read"],
    )
    tle_s_id = class_ids["Terminale S"]
    generate_class_report_cards(tle_s_id, current_term_id, sys_actor, db_path)
    validate_all_class_report_cards(tle_s_id, current_term_id, sys_actor, db_path)

    return {
        "seeded": True,
        "demo_password": DEMO_DEFAULT_PASSWORD,
        "students_count": matricule_seq - 1,
        "classes_count": len(class_ids),
    }
