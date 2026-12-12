"""Tests pédagogiques : matières, emplois du temps (conflits), notes, bulletins, exports et seed démo."""

from __future__ import annotations

import os
import tempfile
import unittest
from pathlib import Path

from academia.config.rbac import RoleCode
from academia.core.errors import ConflictError, ForbiddenError
from academia.core.session import ActorContext
from academia.db.connection import init_database
from academia.db.seed_demo import seed_demo_data
from academia.services.academic_year_service import activate_academic_year, create_academic_year
from academia.services.attendance_service import (
    delete_attendance_record,
    get_class_attendance_analytics,
    save_class_roll_bulk,
    update_attendance_record,
)
from academia.services.auth_service import setup_initial_admin
from academia.services.class_service import create_class, create_classroom, initialize_default_levels
from academia.services.event_service import create_event, delete_event, list_events
from academia.services.grade_service import (
    assign_class_ranks,
    compute_weighted_general_average,
    compute_weighted_subject_average,
    create_assessment,
    export_class_term_summary_csv,
    get_class_term_summary,
    save_grades_bulk,
)
from academia.services.report_card_service import (
    compute_honor_mention,
    delete_report_card,
    generate_class_report_cards,
    get_report_card_detail,
    reopen_report_card,
    update_report_card_remarks,
    validate_report_card,
)
from academia.services.student_service import create_student
from academia.services.subject_service import assign_subject_to_class, create_subject, delete_subject
from academia.services.teacher_service import create_teacher
from academia.services.timetable_service import (
    copy_class_timetable,
    create_timetable_slot,
    get_class_timetable,
    slots_overlap,
)


class PedagogyTimetableAndReportsTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.db_path = Path(self.tmp.name) / "test_pedagogy.db"
        os.environ["ACADEMIA_DATA_DIR"] = self.tmp.name
        init_database(self.db_path)
        self.admin = setup_initial_admin(
            school_name="Lycée Excellence",
            school_type="LYCEE",
            academic_system="TRIMESTER",
            grading_scale=20,
            first_name="Admin",
            last_name="Test",
            email="admin@pedagogy.fr",
            password="AdminPassword123!",
            db_path=self.db_path,
        )

    def tearDown(self) -> None:
        os.environ.pop("ACADEMIA_DATA_DIR", None)
        self.tmp.cleanup()

    def test_pure_grade_and_rank_calculations(self) -> None:
        avg = compute_weighted_subject_average(
            [
                {"score": 10.0, "is_absent": False, "max_score": 10.0, "weight": 1.0},  # 20/20 * 1
                {"score": 14.0, "is_absent": False, "max_score": 20.0, "weight": 2.0},  # 14/20 * 2
                {"score": None, "is_absent": True, "max_score": 20.0, "weight": 5.0},   # ignoré
            ]
        )
        self.assertEqual(avg, 16.0)
        gen = compute_weighted_general_average(
            [{"average": 16.0, "coefficient": 3.0}, {"average": 12.0, "coefficient": 1.0}]
        )
        self.assertEqual(gen, 15.0)
        ranks = assign_class_ranks([(1, 15.0), (2, 15.0), (3, 12.0), (4, None)])
        self.assertEqual(ranks, {1: 1, 2: 1, 3: 3, 4: None})
        self.assertEqual(compute_honor_mention(16.2), "Félicitations du conseil")

    def test_timetable_conflicts_grades_and_report_cards(self) -> None:
        self.assertTrue(slots_overlap("08:00", "10:00", "09:30", "11:00"))
        self.assertFalse(slots_overlap("08:00", "10:00", "10:00", "12:00"))

        year = create_academic_year(
            {
                "name": "2026-2027",
                "start_date": "2026-09-01",
                "end_date": "2027-07-04",
                "auto_generate_periods": "TRIMESTER",
            },
            self.admin,
            db_path=self.db_path,
        )
        activate_academic_year(year["id"], self.admin, db_path=self.db_path)
        term_id = year["terms"][0]["id"]
        levels = initialize_default_levels(self.admin, db_path=self.db_path)

        room1 = create_classroom({"code": "R1", "name": "Salle R1", "capacity": 35}, self.admin, db_path=self.db_path)
        room2 = create_classroom({"code": "R2", "name": "Salle R2", "capacity": 35}, self.admin, db_path=self.db_path)
        c1 = create_class({"name": "Tle A", "academic_year_id": year["id"], "level_id": levels[6]["id"], "classroom_id": room1["id"]}, self.admin, db_path=self.db_path)
        c2 = create_class({"name": "Tle B", "academic_year_id": year["id"], "level_id": levels[6]["id"], "classroom_id": room2["id"]}, self.admin, db_path=self.db_path)

        t1 = create_teacher({"first_name": "Paul", "last_name": "Maths", "email": "paul@ecole.fr", "specialty": "Maths"}, self.admin, db_path=self.db_path)
        sub_m = create_subject({"code": "MATH", "name": "Mathématiques", "default_coefficient": 4.0}, self.admin, db_path=self.db_path)
        sub_f = create_subject({"code": "FR", "name": "Français", "default_coefficient": 3.0}, self.admin, db_path=self.db_path)

        cs_c1_m = assign_subject_to_class(c1["id"], {"subject_id": sub_m["id"], "teacher_id": t1["id"], "coefficient": 4.0, "weekly_hours": 4.0}, self.admin, db_path=self.db_path)
        cs_c1_f = assign_subject_to_class(c1["id"], {"subject_id": sub_f["id"], "teacher_id": None, "coefficient": 3.0, "weekly_hours": 3.0}, self.admin, db_path=self.db_path)
        cs_c2_m = assign_subject_to_class(c2["id"], {"subject_id": sub_m["id"], "teacher_id": t1["id"], "coefficient": 4.0, "weekly_hours": 4.0}, self.admin, db_path=self.db_path)

        # Emploi du temps & conflits (classe, enseignant, salle)
        create_timetable_slot({"class_subject_id": cs_c1_m["id"], "classroom_id": room1["id"], "day_of_week": 1, "start_time": "08:00", "end_time": "10:00"}, self.admin, db_path=self.db_path)
        with self.assertRaises(ConflictError):
            create_timetable_slot({"class_subject_id": cs_c1_f["id"], "classroom_id": room2["id"], "day_of_week": 1, "start_time": "09:00", "end_time": "11:00"}, self.admin, db_path=self.db_path)
        with self.assertRaises(ConflictError):
            create_timetable_slot({"class_subject_id": cs_c2_m["id"], "classroom_id": room2["id"], "day_of_week": 1, "start_time": "08:30", "end_time": "09:30"}, self.admin, db_path=self.db_path)

        tt = get_class_timetable(c1["id"], db_path=self.db_path)
        math_alloc = next(a for a in tt["allocations"] if a["class_subject_id"] == cs_c1_m["id"])
        self.assertEqual(math_alloc["scheduled_hours"], 2.0)

        copy_res = copy_class_timetable(c2["id"], c1["id"], self.admin, db_path=self.db_path)
        self.assertGreaterEqual(copy_res["skipped_conflicts"], 1)

        # Élèves, présences, événements, notes et bulletins
        st1 = create_student({"first_name": "Alice", "last_name": "Alpha", "gender": "F", "date_of_birth": "2009-01-10", "initial_enrollment": {"academic_year_id": year["id"], "class_id": c1["id"]}}, self.admin, db_path=self.db_path)
        st2 = create_student({"first_name": "Bob", "last_name": "Beta", "gender": "M", "date_of_birth": "2009-03-11", "initial_enrollment": {"academic_year_id": year["id"], "class_id": c1["id"]}}, self.admin, db_path=self.db_path)

        roll_res = save_class_roll_bulk(
            c1["id"],
            "2026-09-15",
            [{"student_id": st1["id"], "status": "PRESENT"}, {"student_id": st2["id"], "status": "ABSENT"}],
            self.admin,
            db_path=self.db_path,
        )
        self.assertEqual(roll_res["saved_count"], 2)
        analytics = get_class_attendance_analytics(days=30, db_path=self.db_path)
        self.assertTrue(any(a["class_id"] == c1["id"] for a in analytics))

        from academia.services.attendance_service import get_class_roll_for_date
        roll_data = get_class_roll_for_date(c1["id"], "2026-09-15", db_path=self.db_path)
        absent_row = next(r for r in roll_data["entries"] if r["student_id"] == st2["id"])
        updated_att = update_attendance_record(
            absent_row["attendance_id"],
            {"is_justified": True, "justification": "Certificat médical"},
            self.admin,
            db_path=self.db_path,
        )
        self.assertTrue(updated_att["is_justified"])
        delete_attendance_record(absent_row["attendance_id"], self.admin, db_path=self.db_path)

        ev = create_event({"title": "Examen Blanc", "category": "EXAM", "start_date": "2026-11-10"}, self.admin, db_path=self.db_path)
        self.assertGreaterEqual(len(list_events(actor=self.admin, include_past=True, db_path=self.db_path)), 1)
        delete_event(ev["id"], self.admin, db_path=self.db_path)

        assess = create_assessment(
            {"class_subject_id": cs_c1_m["id"], "term_id": term_id, "title": "Devoir 1", "assessment_date": "2026-10-10", "max_score": 20.0, "weight": 1.0},
            self.admin,
            db_path=self.db_path,
        )
        save_grades_bulk(
            assess["id"],
            [{"student_id": st1["id"], "score": 16.5}, {"student_id": st2["id"], "score": 11.0}],
            self.admin,
            db_path=self.db_path,
        )
        summary = get_class_term_summary(c1["id"], term_id, db_path=self.db_path)
        self.assertEqual(summary["rows"][0]["rank"], 1)
        self.assertIn(b"Alpha Alice", export_class_term_summary_csv(c1["id"], term_id, db_path=self.db_path))

        gen = generate_class_report_cards(c1["id"], term_id, self.admin, db_path=self.db_path)
        self.assertEqual(gen["generated_count"], 2)
        from academia.services.report_card_service import list_class_report_cards
        cards = list_class_report_cards(c1["id"], term_id, db_path=self.db_path)
        rc_id = cards[0]["id"]

        # Un enseignant non assigné à la matière ne peut pas modifier son appréciation
        other_teacher_actor = ActorContext(
            id=999,
            email="autre.prof@ecole.fr",
            first_name="Autre",
            last_name="Prof",
            phone=None,
            avatar_url=None,
            is_active=True,
            role_codes=[RoleCode.TEACHER],
            role_names=["Enseignant"],
            permissions=["report_cards:read"],
        )
        with self.assertRaises(ForbiddenError):
            update_report_card_remarks(
                rc_id,
                {"subject_remarks": [{"class_subject_id": cs_c1_m["id"], "teacher_remark": "Test"}]},
                other_teacher_actor,
                db_path=self.db_path,
            )

        update_report_card_remarks(
            rc_id,
            {
                "honor_mention": "Félicitations",
                "council_remark": "Très bon trimestre.",
                "subject_remarks": [{"class_subject_id": cs_c1_m["id"], "teacher_remark": "Excellent travail."}],
            },
            self.admin,
            db_path=self.db_path,
        )
        validate_report_card(rc_id, self.admin, db_path=self.db_path)
        with self.assertRaises(ConflictError):
            delete_report_card(rc_id, self.admin, db_path=self.db_path)
        reopen_report_card(rc_id, self.admin, db_path=self.db_path)
        detail = get_report_card_detail(rc_id, db_path=self.db_path)
        self.assertEqual(detail["status"], "DRAFT")
        delete_report_card(rc_id, self.admin, db_path=self.db_path)

        # Suppression forcée d'une matière encore affectée
        with self.assertRaises(ConflictError):
            delete_subject(sub_f["id"], False, self.admin, db_path=self.db_path)
        delete_subject(sub_f["id"], True, self.admin, db_path=self.db_path)

        # Statistiques, recherche globale et journal d'audit
        from academia.services.audit_service import list_audit_logs
        from academia.services.search_service import get_dashboard_overview, global_quick_search
        from academia.services.settings_service import get_database_stats

        db_stats = get_database_stats(db_path=self.db_path)
        self.assertGreaterEqual(db_stats["counts"]["students"], 2)
        overview = get_dashboard_overview(db_path=self.db_path)
        self.assertGreaterEqual(overview["kpis"]["students_count"], 2)
        search_res = global_quick_search("Alpha", db_path=self.db_path)
        self.assertGreaterEqual(len(search_res["students"]), 1)
        audit_res = list_audit_logs(limit=20, db_path=self.db_path)
        self.assertGreater(audit_res["total"], 0)

    def test_seed_demo_is_idempotent_and_personal_portals(self) -> None:
        demo_db = Path(self.tmp.name) / "demo.db"
        res1 = seed_demo_data(demo_db)
        self.assertTrue(res1["seeded"])
        self.assertGreaterEqual(res1["students_count"], 100)
        res2 = seed_demo_data(demo_db)
        self.assertFalse(res2["seeded"])

        from academia.db.seed_demo import DEMO_DEFAULT_PASSWORD
        from academia.services.auth_service import login_local
        from academia.services.grade_service import get_my_published_grades
        from academia.services.report_card_service import list_my_validated_report_cards
        from academia.services.timetable_service import get_my_timetable

        prof = login_local("prof.maths@academia.local", DEMO_DEFAULT_PASSWORD, db_path=demo_db)
        tt_prof = get_my_timetable(prof, db_path=demo_db)
        self.assertEqual(tt_prof["mode"], "TEACHER")
        self.assertGreater(len(tt_prof["slots"]), 0)

        student = login_local("eleve.demo@academia.local", DEMO_DEFAULT_PASSWORD, db_path=demo_db)
        tt_st = get_my_timetable(student, db_path=demo_db)
        self.assertEqual(tt_st["mode"], "STUDENT")
        grades_st = get_my_published_grades(student, db_path=demo_db)
        self.assertEqual(len(grades_st["students"]), 1)
        self.assertGreater(len(grades_st["students"][0]["grades"]), 0)
        reports_st = list_my_validated_report_cards(student, db_path=demo_db)
        self.assertGreater(len(reports_st), 0)


if __name__ == "__main__":
    unittest.main()
