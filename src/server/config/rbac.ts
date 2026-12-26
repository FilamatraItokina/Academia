import { eq, inArray, isNotNull } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  guardians,
  permissions,
  rolePermissions,
  roles,
  schoolSettings,
  students,
  teachers,
  userRoles,
  users,
} from '../../db/schema.ts';

export const ROLE_CODES = {
  ADMIN: 'ADMIN',
  PRINCIPAL: 'PRINCIPAL',
  SECRETARY: 'SECRETARY',
  ACCOUNTANT: 'ACCOUNTANT',
  SUPERVISOR: 'SUPERVISOR',
} as const;

const REMOVED_ROLE_CODES = ['STUDENT', 'PARENT', 'TEACHER'] as const;

export type RoleCode = (typeof ROLE_CODES)[keyof typeof ROLE_CODES];

export interface RoleDefinition {
  code: RoleCode;
  name: string;
  description: string;
}

export interface PermissionDefinition {
  code: string;
  module: string;
  description: string;
}

export const SYSTEM_ROLES: RoleDefinition[] = [
  {
    code: ROLE_CODES.ADMIN,
    name: 'Administrateur',
    description: 'Accès complet à la configuration système, aux comptes, rôles et journaux d’audit.',
  },
  {
    code: ROLE_CODES.PRINCIPAL,
    name: 'Directeur',
    description: 'Supervision générale de l’établissement, des années scolaires, bulletins et statistiques.',
  },
  {
    code: ROLE_CODES.SECRETARY,
    name: 'Secrétaire',
    description: 'Gestion administrative des inscriptions, dossiers élèves, parents et certificats.',
  },
  {
    code: ROLE_CODES.ACCOUNTANT,
    name: 'Comptable',
    description: 'Gestion des frais de scolarité, facturation, encaissements, reçus et impayés.',
  },
  {
    code: ROLE_CODES.SUPERVISOR,
    name: 'Surveillant',
    description: 'Suivi de la vie scolaire, absences, retards, justificatifs.',
  },
];

export const SYSTEM_PERMISSIONS: PermissionDefinition[] = [
  { code: 'users:read', module: 'Utilisateurs', description: 'Consulter la liste et les profils des utilisateurs' },
  { code: 'users:write', module: 'Utilisateurs', description: 'Créer, modifier, activer ou désactiver des comptes' },
  { code: 'roles:read', module: 'Rôles & Accès', description: 'Consulter les rôles et la matrice des permissions' },
  { code: 'roles:manage', module: 'Rôles & Accès', description: 'Modifier les permissions associées aux rôles' },
  { code: 'audit:read', module: 'Sécurité & Audit', description: 'Consulter le journal des opérations sensibles' },
  { code: 'settings:read', module: 'Établissement', description: 'Consulter les paramètres de l’établissement' },
  { code: 'settings:manage', module: 'Établissement', description: 'Modifier la configuration de l’établissement' },
  { code: 'academic_years:read', module: 'Années scolaires', description: 'Consulter les années et périodes scolaires' },
  { code: 'academic_years:manage', module: 'Années scolaires', description: 'Créer, activer et clôturer les années scolaires' },
  { code: 'classes:read', module: 'Classes & Niveaux', description: 'Consulter les niveaux, séries, classes et salles' },
  { code: 'classes:manage', module: 'Classes & Niveaux', description: 'Créer et organiser les classes et capacités' },
  { code: 'students:read', module: 'Élèves', description: 'Consulter les dossiers scolaires et inscriptions' },
  { code: 'students:write', module: 'Élèves', description: 'Inscrire, modifier et archiver des dossiers élèves' },
  { code: 'students:medical_read', module: 'Élèves', description: 'Consulter les notes médicales sensibles des élèves' },
  { code: 'students:medical_write', module: 'Élèves', description: 'Modifier les notes médicales sensibles des élèves' },
  { code: 'teachers:read', module: 'Enseignants', description: 'Consulter les dossiers et affectations enseignants' },
  { code: 'teachers:write', module: 'Enseignants', description: 'Gérer les enseignants et leurs affectations' },
  { code: 'guardians:read', module: 'Parents', description: 'Consulter les responsables légaux' },
  { code: 'guardians:write', module: 'Parents', description: 'Créer et associer les parents aux élèves' },
  { code: 'attendance:read', module: 'Vie scolaire', description: 'Consulter les présences, absences et retards' },
  { code: 'attendance:write', module: 'Vie scolaire', description: 'Saisir les présences et valider les justificatifs' },
  { code: 'subjects:read', module: 'Matières & Programmes', description: 'Consulter le référentiel des matières, coefficients et affectations' },
  { code: 'subjects:write', module: 'Matières & Programmes', description: 'Créer des matières et configurer les programmes par classe' },
  { code: 'grades:read', module: 'Évaluations & Notes', description: 'Consulter les notes et moyennes' },
  { code: 'grades:write', module: 'Évaluations & Notes', description: 'Créer des évaluations et saisir les notes' },
  { code: 'report_cards:read', module: 'Bulletins', description: 'Consulter et télécharger les bulletins scolaires' },
  { code: 'report_cards:manage', module: 'Bulletins', description: 'Générer et valider les bulletins trimestriels' },
  { code: 'timetables:read', module: 'Emplois du temps', description: 'Consulter les emplois du temps' },
  { code: 'timetables:manage', module: 'Emplois du temps', description: 'Planifier les créneaux et résoudre les conflits' },
  { code: 'finance:read', module: 'Finances', description: 'Consulter les factures, paiements et reçus' },
  { code: 'finance:manage', module: 'Finances', description: 'Émettre des factures et enregistrer des paiements' },
  { code: 'announcements:read', module: 'Communication', description: 'Consulter les annonces et notifications' },
  { code: 'announcements:write', module: 'Communication', description: 'Publier des annonces officielles' },
  { code: 'analytics:read', module: 'Statistiques', description: 'Consulter les indicateurs et tableaux de bord' },
  { code: 'deliberation:read', module: 'Évaluations & Notes', description: 'Consulter la délibération' },
  { code: 'deliberation:generate', module: 'Évaluations & Notes', description: 'Générer les propositions de délibération' },
  { code: 'deliberation:decide', module: 'Évaluations & Notes', description: 'Modifier une décision de délibération' },
  { code: 'deliberation:validate', module: 'Évaluations & Notes', description: 'Valider une délibération' },
  { code: 'deliberation:reopen', module: 'Évaluations & Notes', description: 'Rouvrir une délibération validée' },
  { code: 'tasks:read', module: 'Tâches', description: 'Consulter sa liste de tâches et les notifications internes' },
  { code: 'tasks:manage', module: 'Tâches', description: 'Créer, assigner et gérer les tâches internes' },
  { code: 'calendar:read', module: 'Calendrier', description: 'Consulter le calendrier scolaire unifié' },
  { code: 'calendar:manage', module: 'Calendrier', description: 'Créer et modifier les événements et dates administratives' },
  { code: 'archives:snapshot', module: 'Archives', description: 'Créer et consulter les instantanés immuables de résultats' },
];

export const DEFAULT_ROLE_PERMISSIONS: Record<RoleCode, string[]> = {
  ADMIN: SYSTEM_PERMISSIONS.map((p) => p.code),
  PRINCIPAL: [
    'users:read',
    'roles:read',
    'audit:read',
    'settings:read',
    'settings:manage',
    'academic_years:read',
    'academic_years:manage',
    'classes:read',
    'classes:manage',
    'students:read',
    'students:write',
    'students:medical_read',
    'students:medical_write',
    'teachers:read',
    'teachers:write',
    'guardians:read',
    'attendance:read',
    'subjects:read',
    'grades:read',
    'report_cards:read',
    'report_cards:manage',
    'timetables:read',
    'timetables:manage',
    'finance:read',
    'announcements:read',
    'announcements:write',
    'analytics:read',
    'subjects:write',
    'deliberation:read',
    'deliberation:generate',
    'deliberation:decide',
    'deliberation:validate',
    'deliberation:reopen',
    'tasks:read',
    'tasks:manage',
    'calendar:read',
    'calendar:manage',
    'archives:snapshot',
  ],
  SECRETARY: [
    'settings:read',
    'academic_years:read',
    'classes:read',
    'classes:manage',
    'students:read',
    'students:write',
    'students:medical_read',
    'students:medical_write',
    'teachers:read',
    'guardians:read',
    'guardians:write',
    'attendance:read',
    'subjects:read',
    'subjects:write',
    'grades:read',
    'report_cards:read',
    'timetables:read',
    'announcements:read',
    'announcements:write',
    'tasks:read',
    'tasks:manage',
    'calendar:read',
    'calendar:manage',
  ],
  ACCOUNTANT: [
    'settings:read',
    'academic_years:read',
    'students:read',
    'guardians:read',
    'finance:read',
    'finance:manage',
    'announcements:read',
    'analytics:read',
    'tasks:read',
    'calendar:read',
  ],
  SUPERVISOR: [
    'academic_years:read',
    'classes:read',
    'students:read',
    'students:medical_read',
    'guardians:read',
    'attendance:read',
    'attendance:write',
    'subjects:read',
    'timetables:read',
    'announcements:read',
    'announcements:write',
    'tasks:read',
    'calendar:read',
  ],
};

export function resolveDefaultRolePermissions(
  _localSinglePcMode = false
): Record<RoleCode, string[]> {
  // Aucune configuration locale ne doit élargir implicitement les privilèges.
  return { ...DEFAULT_ROLE_PERMISSIONS };
}

const seedPromises = new Map<string, Promise<void>>();
const seededScopes = new Set<string>();

export async function purgeStudentAndParentAccountsAndRoles(): Promise<{
  deletedUsersCount: number;
  deletedRolesCount: number;
}> {
  // Always detach student/guardian/teacher account links so administrative records are never deleted
  await db.update(students).set({ userId: null }).where(isNotNull(students.userId));
  await db.update(guardians).set({ userId: null }).where(isNotNull(guardians.userId));
  await db.update(teachers).set({ userId: null }).where(isNotNull(teachers.userId));

  const obsoleteRoles = await db
    .select({ id: roles.id })
    .from(roles)
    .where(inArray(roles.code, [...REMOVED_ROLE_CODES]));

  if (obsoleteRoles.length === 0) {
    return { deletedUsersCount: 0, deletedRolesCount: 0 };
  }

  const obsoleteRoleIds = obsoleteRoles.map((r) => r.id);

  const affectedLinks = await db
    .select({ userId: userRoles.userId })
    .from(userRoles)
    .where(inArray(userRoles.roleId, obsoleteRoleIds));
  const candidateUserIds = Array.from(new Set(affectedLinks.map((l) => l.userId)));

  // Remove obsolete role assignments first
  await db.delete(userRoles).where(inArray(userRoles.roleId, obsoleteRoleIds));

  let deletedUsersCount = 0;
  if (candidateUserIds.length > 0) {
    const remainingLinks = await db
      .select({ userId: userRoles.userId })
      .from(userRoles)
      .where(inArray(userRoles.userId, candidateUserIds));
    const usersWithStaffRole = new Set(remainingLinks.map((l) => l.userId));
    const usersToDelete = candidateUserIds.filter((uid) => !usersWithStaffRole.has(uid));

    if (usersToDelete.length > 0) {
      const deleted = await db
        .delete(users)
        .where(inArray(users.id, usersToDelete))
        .returning({ id: users.id });
      deletedUsersCount = deleted.length;
    }
  }

  await db.delete(rolePermissions).where(inArray(rolePermissions.roleId, obsoleteRoleIds));
  const deletedRoles = await db
    .delete(roles)
    .where(inArray(roles.id, obsoleteRoleIds))
    .returning({ id: roles.id });

  return { deletedUsersCount, deletedRolesCount: deletedRoles.length };
}

export async function ensureFoundationSeeded(): Promise<void> {
  const { getActiveDatabaseScopeKey } = await import('../../db/index.ts');
  const scopeKey = getActiveDatabaseScopeKey();
  if (seededScopes.has(scopeKey)) return;

  const existingPromise = seedPromises.get(scopeKey);
  if (existingPromise) {
    return existingPromise;
  }

  const nextPromise = (async () => {
    try {
      await purgeStudentAndParentAccountsAndRoles();

      for (const roleDef of SYSTEM_ROLES) {
        await db
          .insert(roles)
          .values({
            code: roleDef.code,
            name: roleDef.name,
            description: roleDef.description,
            isSystem: true,
          })
          .onConflictDoNothing({ target: roles.code });
      }

      const existingPerms = await db.select({ code: permissions.code }).from(permissions);
      const existingPermCodeSet = new Set(existingPerms.map((p) => p.code));
      const newlyInsertedPermCodes = new Set<string>();

      for (const permDef of SYSTEM_PERMISSIONS) {
        if (!existingPermCodeSet.has(permDef.code)) {
          newlyInsertedPermCodes.add(permDef.code);
        }
        await db
          .insert(permissions)
          .values({
            code: permDef.code,
            module: permDef.module,
            description: permDef.description,
          })
          .onConflictDoNothing({ target: permissions.code });
      }

      const existingRolePerms = await db.select().from(rolePermissions).limit(1);
      if (existingRolePerms.length === 0 || newlyInsertedPermCodes.size > 0) {
        const allRoles = await db.select().from(roles);
        const allPerms = await db.select().from(permissions);
        const roleByCode = new Map(allRoles.map((r) => [r.code, r.id]));
        const permByCode = new Map(allPerms.map((p) => [p.code, p.id]));

        const pairs: Array<{ roleId: number; permissionId: number }> = [];
        for (const [roleCode, permCodes] of Object.entries(resolveDefaultRolePermissions())) {
          const roleId = roleByCode.get(roleCode);
          if (!roleId) continue;
          for (const pCode of permCodes) {
            if (existingRolePerms.length > 0 && !newlyInsertedPermCodes.has(pCode)) {
              continue;
            }
            const permissionId = permByCode.get(pCode);
            if (permissionId) {
              pairs.push({ roleId, permissionId });
            }
          }
        }
        if (pairs.length > 0) {
          await db.insert(rolePermissions).values(pairs).onConflictDoNothing();
        }
      }

      // Keep existing installations aligned with the secretary's read-only grades default
      // without overwriting any role permissions customized by the school.
      const secretaryRole = await db.select({ id: roles.id }).from(roles).where(eq(roles.code, ROLE_CODES.SECRETARY)).limit(1);
      const gradesReadPermission = await db.select({ id: permissions.id }).from(permissions).where(eq(permissions.code, 'grades:read')).limit(1);
      if (secretaryRole[0] && gradesReadPermission[0]) {
        await db.insert(rolePermissions).values({ roleId: secretaryRole[0].id, permissionId: gradesReadPermission[0].id }).onConflictDoNothing();
      }

      const existingSettings = await db.select().from(schoolSettings).limit(1);
      if (existingSettings.length === 0) {
        await db.insert(schoolSettings).values({
          schoolName: 'Lycée Académia',
          schoolType: 'LYCEE_COLLEGE',
          academicSystem: 'TRIMESTER',
          gradingScale: 20,
          currency: 'MGA',
          address: '',
          phone: '',
          email: '',
        });
      }

      seededScopes.add(scopeKey);
    } finally {
      seedPromises.delete(scopeKey);
    }
  })();

  seedPromises.set(scopeKey, nextPromise);
  return nextPromise;
}

export async function getPermissionsForRoleIds(roleIds: number[]): Promise<string[]> {
  if (roleIds.length === 0) return [];
  const rows = await db
    .select({ code: permissions.code })
    .from(rolePermissions)
    .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
    .where(inArray(rolePermissions.roleId, roleIds));

  return Array.from(new Set(rows.map((r) => r.code)));
}
