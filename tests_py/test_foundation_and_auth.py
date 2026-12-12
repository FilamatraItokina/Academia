"""Tests du socle SQLite (28 tables), sécurité scrypt, RBAC, utilisateurs et sauvegardes."""

from __future__ import annotations

import os
import tempfile
import unittest
from pathlib import Path

from academia.config.rbac import RoleCode
from academia.core.errors import AuthError, ForbiddenError, ValidationError
from academia.core.security import (
    hash_local_password,
    sanitize_csv_cell,
    verify_local_password,
)
from academia.db.connection import db_session, init_database
from academia.services.auth_service import (
    change_own_password,
    login_local,
    needs_initial_setup,
    setup_initial_admin,
)
from academia.services.settings_service import (
    export_database_backup,
    get_database_stats,
    import_database_restore,
    update_school_settings,
)
from academia.services.user_service import (
    create_user,
    delete_user,
    list_permissions,
    list_roles,
    update_role_permissions,
    update_user,
)


class FoundationAndAuthTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.db_path = Path(self.tmp.name) / "test_academia.db"
        os.environ["ACADEMIA_DATA_DIR"] = self.tmp.name
        init_database(self.db_path)

    def tearDown(self) -> None:
        os.environ.pop("ACADEMIA_DATA_DIR", None)
        self.tmp.cleanup()

    def test_schema_and_foundation_seeded(self) -> None:
        with db_session(self.db_path) as conn:
            tables = {
                r["name"]
                for r in conn.execute(
                    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
                ).fetchall()
            }
        self.assertEqual(len(tables), 28)
        roles = list_roles(self.db_path)
        perms = list_permissions(self.db_path)
        self.assertEqual(len(roles), 8)
        self.assertEqual(len(perms), 32)
        self.assertTrue(needs_initial_setup(self.db_path))

    def test_scrypt_hash_and_csv_sanitization(self) -> None:
        h = hash_local_password("Secret2026!")
        self.assertTrue(h.startswith("scrypt$"))
        self.assertTrue(verify_local_password("Secret2026!", h))
        self.assertFalse(verify_local_password("WrongPass!", h))
        self.assertEqual(sanitize_csv_cell("=SUM(A1:A2)"), "'=SUM(A1:A2)")
        self.assertEqual(sanitize_csv_cell("+cmd"), "'+cmd")
        self.assertEqual(sanitize_csv_cell("Normal"), "Normal")

    def test_setup_login_last_admin_and_backup_restore(self) -> None:
        admin = setup_initial_admin(
            school_name="Lycée Pilote",
            school_type="LYCEE",
            academic_system="TRIMESTER",
            grading_scale=20,
            first_name="Claire",
            last_name="Admin",
            email="admin@ecole.fr",
            password="Password123!",
            db_path=self.db_path,
        )
        self.assertFalse(needs_initial_setup(self.db_path))
        self.assertIn(RoleCode.ADMIN, admin.role_codes)

        # Connexion valide / invalide
        logged = login_local("admin@ecole.fr", "Password123!", db_path=self.db_path)
        self.assertEqual(logged.id, admin.id)
        with self.assertRaises(AuthError):
            login_local("admin@ecole.fr", "MauvaisMotDePasse", db_path=self.db_path)

        # Protection du dernier administrateur
        with self.assertRaises(ForbiddenError):
            update_user(admin.id, {"is_active": False}, admin, db_path=self.db_path)
        with self.assertRaises(ForbiddenError):
            update_user(admin.id, {"role_codes": [RoleCode.TEACHER]}, admin, db_path=self.db_path)

        # Changement de mot de passe
        change_own_password(
            admin,
            current_password="Password123!",
            new_password="NewPassword456!",
            db_path=self.db_path,
        )
        login_local("admin@ecole.fr", "NewPassword456!", db_path=self.db_path)

        # Création d'un autre utilisateur et protection SECRETARY en mode mono-PC
        sec = create_user(
            {
                "email": "sec@ecole.fr",
                "first_name": "Sophie",
                "last_name": "Secrétaire",
                "role_codes": [RoleCode.SECRETARY],
                "local_password": "SecPassword1!",
            },
            admin,
            db_path=self.db_path,
        )
        sec_role = next(r for r in list_roles(self.db_path) if r["code"] == RoleCode.SECRETARY)
        with self.assertRaises(ForbiddenError):
            update_role_permissions(sec_role["id"], ["users:read"], admin, db_path=self.db_path)
        delete_user(sec["id"], admin, db_path=self.db_path)

        # Sauvegarde + modification + restauration SQLite
        backup_file = Path(self.tmp.name) / "backup.db"
        export_database_backup(backup_file, admin, db_path=self.db_path)
        self.assertTrue(backup_file.exists())

        update_school_settings({"school_name": "Nom Temporaire"}, admin, db_path=self.db_path)
        import_database_restore(backup_file, admin, db_path=self.db_path)
        stats = get_database_stats(self.db_path)
        self.assertGreaterEqual(stats["counts"]["users"], 1)

        bad_file = Path(self.tmp.name) / "corrupt.db"
        bad_file.write_text("not a sqlite file", encoding="utf-8")
        with self.assertRaises(ValidationError):
            import_database_restore(bad_file, admin, db_path=self.db_path)


if __name__ == "__main__":
    unittest.main()
