"""Tests des années scolaires (clôture/réouverture/suppression), classes, élèves, CSV, enseignants et parents."""

from __future__ import annotations

import os
import tempfile
import unittest
from pathlib import Path

from academia.core.errors import ConflictError, ForbiddenError
from academia.db.connection import init_database
from academia.services.academic_year_service import (
    activate_academic_year,
    add_term,
    close_academic_year,
    create_academic_year,
    delete_academic_year,
    delete_term,
    duplicate_academic_year,
    reopen_academic_year,
    set_current_term,
)
from academia.services.auth_service import setup_initial_admin
from academia.services.class_service import (
    create_class,
    create_classroom,
    delete_class,
    initialize_default_levels,
    initialize_default_series,
)
from academia.services.guardian_service import (
    create_guardian,
    delete_guardian,
    link_student_to_guardian,
    unlink_student_from_guardian,
)
from academia.services.student_service import (
    create_student,
    delete_student,
    enroll_student,
    export_students_csv,
    get_student_dossier,
    import_students_from_csv,
)
from academia.services.teacher_service import create_teacher, delete_teacher, list_teachers


class AcademicAndSchoolTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.db_path = Path(self.tmp.name) / "test_school.db"
        os.environ["ACADEMIA_DATA_DIR"] = self.tmp.name
        init_database(self.db_path)
        self.admin = setup_initial_admin(
            school_name="Collège Test",
            school_type="COLLEGE",
            academic_system="TRIMESTER",
            grading_scale=20,
            first_name="Admin",
            last_name="Principal",
            email="admin@test.fr",
            password="AdminPassword123!",
            db_path=self.db_path,
        )

    def tearDown(self) -> None:
        os.environ.pop("ACADEMIA_DATA_DIR", None)
        self.tmp.cleanup()

    def test_academic_year_lifecycle_reopen_duplicate_and_delete(self) -> None:
        y1 = create_academic_year(
            {
                "name": "2026-2027",
                "start_date": "2026-09-01",
                "end_date": "2027-07-04",
                "auto_generate_periods": "TRIMESTER",
            },
            self.admin,
            db_path=self.db_path,
        )
        self.assertEqual(len(y1["terms"]), 3)
        y1 = activate_academic_year(y1["id"], self.admin, db_path=self.db_path)
        self.assertEqual(y1["status"], "ACTIVE")

        # Impossible de supprimer une année active
        with self.assertRaises(ConflictError):
            delete_academic_year(y1["id"], False, self.admin, db_path=self.db_path)

        # Clôture puis blocage de modification
        y1 = close_academic_year(y1["id"], self.admin, db_path=self.db_path)
        self.assertEqual(y1["status"], "CLOSED")
        with self.assertRaises(ForbiddenError):
            set_current_term(y1["terms"][1]["id"], self.admin, db_path=self.db_path)

        # Réouverture vers ACTIVE
        y1 = reopen_academic_year(y1["id"], "ACTIVE", self.admin, db_path=self.db_path)
        self.assertEqual(y1["status"], "ACTIVE")

        # Ajout / suppression d'une période personnalisée sur une année brouillon
        y2 = create_academic_year(
            {
                "name": "2027-2028",
                "start_date": "2027-09-01",
                "end_date": "2028-07-04",
                "auto_generate_periods": "NONE",
            },
            self.admin,
            db_path=self.db_path,
        )
        t_custom = add_term(
            y2["id"],
            {
                "name": "Semestre 1",
                "term_type": "SEMESTER",
                "order_index": 1,
                "start_date": "2027-09-01",
                "end_date": "2028-01-31",
            },
            self.admin,
            db_path=self.db_path,
        )
        delete_term(t_custom["id"], self.admin, db_path=self.db_path)

        # Duplication d'année avec classes
        levels = initialize_default_levels(self.admin, db_path=self.db_path)
        series = initialize_default_series(self.admin, db_path=self.db_path)
        room = create_classroom(
            {"code": "S101", "name": "Salle 101", "capacity": 35},
            self.admin,
            db_path=self.db_path,
        )
        cls = create_class(
            {
                "name": "6ème A",
                "academic_year_id": y1["id"],
                "level_id": levels[0]["id"],
                "series_id": series[0]["id"],
                "classroom_id": room["id"],
                "capacity": 2,
            },
            self.admin,
            db_path=self.db_path,
        )
        dup_res = duplicate_academic_year(
            y1["id"],
            {
                "name": "2028-2029",
                "start_date": "2028-09-01",
                "end_date": "2029-07-04",
                "period_mode": "COPY_SHIFTED",
                "copy_classes": True,
                "copy_curriculum": False,
            },
            self.admin,
            db_path=self.db_path,
        )
        self.assertEqual(dup_res["copied_classes_count"], 1)

        # Suppression forcée d'une année non-active avec classes liées
        with self.assertRaises(ConflictError):
            delete_academic_year(dup_res["year"]["id"], False, self.admin, db_path=self.db_path)
        delete_academic_year(dup_res["year"]["id"], True, self.admin, db_path=self.db_path)

        # Suppression de classe sécurisée
        delete_class(cls["id"], False, self.admin, db_path=self.db_path)

    def test_students_capacity_csv_teachers_and_guardians(self) -> None:
        y = create_academic_year(
            {
                "name": "2026-2027",
                "start_date": "2026-09-01",
                "end_date": "2027-07-04",
                "auto_generate_periods": "TRIMESTER",
            },
            self.admin,
            db_path=self.db_path,
        )
        activate_academic_year(y["id"], self.admin, db_path=self.db_path)
        levels = initialize_default_levels(self.admin, db_path=self.db_path)
        cls = create_class(
            {
                "name": "5ème B",
                "academic_year_id": y["id"],
                "level_id": levels[1]["id"],
                "capacity": 1,
            },
            self.admin,
            db_path=self.db_path,
        )

        st1 = create_student(
            {
                "first_name": "Léa",
                "last_name": "Dupont",
                "gender": "F",
                "date_of_birth": "2013-05-10",
                "initial_enrollment": {"academic_year_id": y["id"], "class_id": cls["id"]},
            },
            self.admin,
            db_path=self.db_path,
        )
        st2 = create_student(
            {
                "first_name": "Noah",
                "last_name": "Martin",
                "gender": "M",
                "date_of_birth": "2013-08-22",
            },
            self.admin,
            db_path=self.db_path,
        )
        # Capacité max = 1 atteinte
        with self.assertRaises(ConflictError):
            enroll_student(
                st2["id"],
                {"academic_year_id": y["id"], "class_id": cls["id"]},
                self.admin,
                db_path=self.db_path,
            )

        # Import & Export CSV
        csv_in = "Nom;Prénom;Sexe;Date de naissance\nMoreau;Alice;F;2013-02-14\nInvalide;X;M;bad-date"
        imp = import_students_from_csv(csv_in, actor=self.admin, db_path=self.db_path)
        self.assertEqual(imp["imported"], 1)
        self.assertEqual(imp["failed"], 1)
        csv_out = export_students_csv(db_path=self.db_path)
        self.assertTrue(csv_out.startswith("\ufeff"))
        self.assertIn("Dupont", csv_out)

        # Enseignants & Parents
        t = create_teacher(
            {
                "first_name": "Marc",
                "last_name": "Leroy",
                "email": "m.leroy@test.fr",
                "specialty": "Mathématiques",
            },
            self.admin,
            db_path=self.db_path,
        )
        self.assertEqual(len(list_teachers(db_path=self.db_path)), 1)
        delete_teacher(t["id"], self.admin, db_path=self.db_path)

        g = create_guardian(
            {
                "first_name": "Claire",
                "last_name": "Dupont",
                "phone": "0600000001",
                "initial_student_link": {"student_id": st1["id"], "relationship": "MOTHER"},
            },
            self.admin,
            db_path=self.db_path,
        )
        link_student_to_guardian(g["id"], {"student_id": st2["id"]}, self.admin, db_path=self.db_path)
        unlink_student_from_guardian(g["id"], st2["id"], self.admin, db_path=self.db_path)
        dossier = get_student_dossier(st1["id"], db_path=self.db_path)
        self.assertEqual(len(dossier["guardians"]), 1)
        delete_guardian(g["id"], self.admin, db_path=self.db_path)

        # Suppression élève avec données liées
        with self.assertRaises(ConflictError):
            delete_student(st1["id"], False, self.admin, db_path=self.db_path)
        delete_student(st1["id"], True, self.admin, db_path=self.db_path)


if __name__ == "__main__":
    unittest.main()
