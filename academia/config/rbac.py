"""Définition des 8 rôles système, des 32 permissions granulaires et initialisation RBAC."""

from __future__ import annotations

import os
import sqlite3
from dataclasses import dataclass


class RoleCode:
    ADMIN = "ADMIN"
    PRINCIPAL = "PRINCIPAL"
    SECRETARY = "SECRETARY"
    TEACHER = "TEACHER"
    STUDENT = "STUDENT"
    PARENT = "PARENT"
    ACCOUNTANT = "ACCOUNTANT"
    SUPERVISOR = "SUPERVISOR"


@dataclass(frozen=True)
class RoleDefinition:
    code: str
    name: str
    description: str


@dataclass(frozen=True)
class PermissionDefinition:
    code: str
    module: str
    description: str


SYSTEM_ROLES: list[RoleDefinition] = [
    RoleDefinition(
        code=RoleCode.ADMIN,
        name="Administrateur",
        description="Accès complet à la configuration système, aux comptes, rôles et journaux d’audit.",
    ),
    RoleDefinition(
        code=RoleCode.PRINCIPAL,
        name="Directeur",
        description="Supervision générale de l’établissement, des années scolaires, bulletins et statistiques.",
    ),
    RoleDefinition(
        code=RoleCode.SECRETARY,
        name="Secrétaire",
        description="Gestion administrative des inscriptions, dossiers élèves, parents et certificats.",
    ),
    RoleDefinition(
        code=RoleCode.TEACHER,
        name="Enseignant",
        description="Saisie des notes, relevés de présences, appréciations et consultation des emplois du temps.",
    ),
    RoleDefinition(
        code=RoleCode.STUDENT,
        name="Élève",
        description="Consultation personnelle de l’emploi du temps, des notes, bulletins et absences.",
    ),
    RoleDefinition(
        code=RoleCode.PARENT,
        name="Parent",
        description="Suivi de la scolarité, des absences, bulletins et paiements des enfants rattachés.",
    ),
    RoleDefinition(
        code=RoleCode.ACCOUNTANT,
        name="Comptable",
        description="Gestion des frais de scolarité, facturation, encaissements, reçus et impayés.",
    ),
    RoleDefinition(
        code=RoleCode.SUPERVISOR,
        name="Surveillant",
        description="Suivi de la vie scolaire, absences, retards, justificatifs et surveillance des examens.",
    ),
]

SYSTEM_PERMISSIONS: list[PermissionDefinition] = [
    PermissionDefinition("users:read", "Utilisateurs", "Consulter la liste et les profils des utilisateurs"),
    PermissionDefinition("users:write", "Utilisateurs", "Créer, modifier, activer ou désactiver des comptes"),
    PermissionDefinition("roles:read", "Rôles & Accès", "Consulter les rôles et la matrice des permissions"),
    PermissionDefinition("roles:manage", "Rôles & Accès", "Modifier les permissions associées aux rôles"),
    PermissionDefinition("audit:read", "Sécurité & Audit", "Consulter le journal des opérations sensibles"),
    PermissionDefinition("settings:read", "Établissement", "Consulter les paramètres de l’établissement"),
    PermissionDefinition("settings:manage", "Établissement", "Modifier la configuration de l’établissement"),
    PermissionDefinition("academic_years:read", "Années scolaires", "Consulter les années et périodes scolaires"),
    PermissionDefinition("academic_years:manage", "Années scolaires", "Créer, activer et clôturer les années scolaires"),
    PermissionDefinition("classes:read", "Classes & Niveaux", "Consulter les niveaux, séries, classes et salles"),
    PermissionDefinition("classes:manage", "Classes & Niveaux", "Créer et organiser les classes et capacités"),
    PermissionDefinition("students:read", "Élèves", "Consulter les dossiers scolaires et inscriptions"),
    PermissionDefinition("students:write", "Élèves", "Inscrire, modifier et archiver des dossiers élèves"),
    PermissionDefinition("teachers:read", "Enseignants", "Consulter les dossiers et affectations enseignants"),
    PermissionDefinition("teachers:write", "Enseignants", "Gérer les enseignants et leurs affectations"),
    PermissionDefinition("guardians:read", "Parents", "Consulter les responsables légaux"),
    PermissionDefinition("guardians:write", "Parents", "Créer et associer les parents aux élèves"),
    PermissionDefinition("attendance:read", "Vie scolaire", "Consulter les présences, absences et retards"),
    PermissionDefinition("attendance:write", "Vie scolaire", "Saisir les présences et valider les justificatifs"),
    PermissionDefinition("subjects:read", "Matières & Programmes", "Consulter le référentiel des matières, coefficients et affectations"),
    PermissionDefinition("subjects:write", "Matières & Programmes", "Créer des matières et configurer les programmes par classe"),
    PermissionDefinition("grades:read", "Évaluations & Notes", "Consulter les notes et moyennes"),
    PermissionDefinition("grades:write", "Évaluations & Notes", "Créer des évaluations et saisir les notes"),
    PermissionDefinition("report_cards:read", "Bulletins", "Consulter et télécharger les bulletins scolaires"),
    PermissionDefinition("report_cards:manage", "Bulletins", "Générer et valider les bulletins trimestriels"),
    PermissionDefinition("timetables:read", "Emplois du temps", "Consulter les emplois du temps"),
    PermissionDefinition("timetables:manage", "Emplois du temps", "Planifier les créneaux et résoudre les conflits"),
    PermissionDefinition("finance:read", "Finances", "Consulter les factures, paiements et reçus"),
    PermissionDefinition("finance:manage", "Finances", "Émettre des factures et enregistrer des paiements"),
    PermissionDefinition("announcements:read", "Communication", "Consulter les annonces et notifications"),
    PermissionDefinition("announcements:write", "Communication", "Publier des annonces officielles"),
    PermissionDefinition("analytics:read", "Statistiques", "Consulter les indicateurs et tableaux de bord"),
]

DEFAULT_ROLE_PERMISSIONS: dict[str, list[str]] = {
    RoleCode.ADMIN: [p.code for p in SYSTEM_PERMISSIONS],
    RoleCode.PRINCIPAL: [
        "users:read",
        "roles:read",
        "audit:read",
        "settings:read",
        "settings:manage",
        "academic_years:read",
        "academic_years:manage",
        "classes:read",
        "classes:manage",
        "students:read",
        "students:write",
        "teachers:read",
        "teachers:write",
        "guardians:read",
        "attendance:read",
        "subjects:read",
        "subjects:write",
        "grades:read",
        "report_cards:read",
        "report_cards:manage",
        "timetables:read",
        "timetables:manage",
        "finance:read",
        "announcements:read",
        "announcements:write",
        "analytics:read",
    ],
    RoleCode.SECRETARY: [
        "settings:read",
        "academic_years:read",
        "classes:read",
        "classes:manage",
        "students:read",
        "students:write",
        "teachers:read",
        "guardians:read",
        "guardians:write",
        "attendance:read",
        "subjects:read",
        "subjects:write",
        "report_cards:read",
        "timetables:read",
        "announcements:read",
        "announcements:write",
    ],
    RoleCode.TEACHER: [
        "academic_years:read",
        "classes:read",
        "students:read",
        "attendance:read",
        "attendance:write",
        "subjects:read",
        "grades:read",
        "grades:write",
        "report_cards:read",
        "timetables:read",
        "announcements:read",
    ],
    RoleCode.STUDENT: [
        "academic_years:read",
        "attendance:read",
        "subjects:read",
        "grades:read",
        "report_cards:read",
        "timetables:read",
        "announcements:read",
    ],
    RoleCode.PARENT: [
        "academic_years:read",
        "attendance:read",
        "subjects:read",
        "grades:read",
        "report_cards:read",
        "timetables:read",
        "finance:read",
        "announcements:read",
    ],
    RoleCode.ACCOUNTANT: [
        "settings:read",
        "academic_years:read",
        "students:read",
        "guardians:read",
        "finance:read",
        "finance:manage",
        "announcements:read",
        "analytics:read",
    ],
    RoleCode.SUPERVISOR: [
        "academic_years:read",
        "classes:read",
        "students:read",
        "guardians:read",
        "attendance:read",
        "attendance:write",
        "subjects:read",
        "timetables:read",
        "announcements:read",
        "announcements:write",
    ],
}


def is_local_single_pc_mode() -> bool:
    return os.environ.get("LOCAL_SINGLE_PC_MODE", "true").strip().lower() == "true"


def resolve_default_role_permissions(local_single_pc: bool | None = None) -> dict[str, list[str]]:
    if local_single_pc is None:
        local_single_pc = is_local_single_pc_mode()
    resolved = {k: list(v) for k, v in DEFAULT_ROLE_PERMISSIONS.items()}
    if local_single_pc:
        resolved[RoleCode.SECRETARY] = [p.code for p in SYSTEM_PERMISSIONS]
    return resolved


def ensure_foundation_seeded(conn: sqlite3.Connection) -> None:
    """Initialise de manière idempotente les rôles, permissions, matrice par défaut et paramètres école."""
    with conn:
        for r in SYSTEM_ROLES:
            conn.execute(
                """
                INSERT OR IGNORE INTO roles (code, name, description, is_system)
                VALUES (?, ?, ?, 1)
                """,
                (r.code, r.name, r.description),
            )

        existing_perm_codes = {
            row["code"] for row in conn.execute("SELECT code FROM permissions").fetchall()
        }
        newly_inserted_codes: set[str] = set()
        for p in SYSTEM_PERMISSIONS:
            if p.code not in existing_perm_codes:
                newly_inserted_codes.add(p.code)
            conn.execute(
                """
                INSERT OR IGNORE INTO permissions (code, module, description)
                VALUES (?, ?, ?)
                """,
                (p.code, p.module, p.description),
            )

        has_role_perms = conn.execute("SELECT 1 FROM role_permissions LIMIT 1").fetchone() is not None
        if not has_role_perms or newly_inserted_codes:
            role_by_code = {
                row["code"]: row["id"]
                for row in conn.execute("SELECT id, code FROM roles").fetchall()
            }
            perm_by_code = {
                row["code"]: row["id"]
                for row in conn.execute("SELECT id, code FROM permissions").fetchall()
            }
            for role_code, perm_codes in resolve_default_role_permissions().items():
                role_id = role_by_code.get(role_code)
                if not role_id:
                    continue
                for p_code in perm_codes:
                    if has_role_perms and p_code not in newly_inserted_codes:
                        continue
                    perm_id = perm_by_code.get(p_code)
                    if perm_id:
                        conn.execute(
                            "INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)",
                            (role_id, perm_id),
                        )

        has_settings = conn.execute("SELECT 1 FROM school_settings LIMIT 1").fetchone() is not None
        if not has_settings:
            conn.execute(
                """
                INSERT INTO school_settings
                (school_name, school_type, academic_system, grading_scale, currency, address, phone, email)
                VALUES ('Lycée Académia', 'LYCEE_COLLEGE', 'TRIMESTER', 20, 'EUR', '', '', '')
                """
            )


def get_permissions_for_role_ids(conn: sqlite3.Connection, role_ids: list[int]) -> list[str]:
    if not role_ids:
        return []
    placeholders = ",".join("?" for _ in role_ids)
    rows = conn.execute(
        f"""
        SELECT DISTINCT p.code
        FROM role_permissions rp
        INNER JOIN permissions p ON p.id = rp.permission_id
        WHERE rp.role_id IN ({placeholders})
        ORDER BY p.code
        """,
        tuple(role_ids),
    ).fetchall()
    return [row["code"] for row in rows]
