import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ROLE_PERMISSIONS,
  ROLE_CODES,
  SYSTEM_PERMISSIONS,
  SYSTEM_ROLES,
  resolveDefaultRolePermissions,
} from '../src/server/config/rbac.ts';
import { updateSettingsSchema } from '../src/server/modules/settings/settings.schema.ts';
import {
  createUserSchema,
  updateRolePermissionsSchema,
  updateUserSchema,
} from '../src/server/modules/users/user.schema.ts';
import { buildPaginatedResult } from '../src/server/shared/pagination.ts';

describe('Phase 1 — RBAC & Fondations techniques', () => {
  it('définit exactement les 5 rôles du personnel attendus (sans compte enseignant)', () => {
    expect(SYSTEM_ROLES).toHaveLength(5);
    const codes = SYSTEM_ROLES.map((r) => r.code);
    expect(codes).toEqual(
      expect.arrayContaining([
        ROLE_CODES.ADMIN,
        ROLE_CODES.PRINCIPAL,
        ROLE_CODES.SECRETARY,
        ROLE_CODES.ACCOUNTANT,
        ROLE_CODES.SUPERVISOR,
      ])
    );
  });

  it('garde le rôle Secrétaire strictement restreint même avec le drapeau historique mono-PC', () => {
    const validCodes = new Set(SYSTEM_PERMISSIONS.map((p) => p.code));
    expect(DEFAULT_ROLE_PERMISSIONS.ADMIN.length).toBe(SYSTEM_PERMISSIONS.length);
    expect(resolveDefaultRolePermissions(false).SECRETARY).toEqual(
      DEFAULT_ROLE_PERMISSIONS.SECRETARY
    );
    expect(resolveDefaultRolePermissions(true).SECRETARY).toEqual(
      DEFAULT_ROLE_PERMISSIONS.SECRETARY
    );

    for (const [roleCode, perms] of Object.entries(DEFAULT_ROLE_PERMISSIONS)) {
      expect(perms.length, `Le rôle ${roleCode} doit avoir au moins une permission`).toBeGreaterThan(0);
      for (const perm of perms) {
        expect(validCodes.has(perm), `Permission inconnue ${perm} pour ${roleCode}`).toBe(true);
      }
    }
  });

  it('valide les données de création d’utilisateur avec Zod', () => {
    const valid = createUserSchema.safeParse({
      email: '  Secretaire.Dupont@Lycee.fr ',
      firstName: 'Jean',
      lastName: 'Dupont',
      roleCodes: ['SECRETARY'],
      isActive: true,
      localPassword: 'SecretaryPassword#2026',
      confirmLocalPassword: 'SecretaryPassword#2026',
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.email).toBe('secretaire.dupont@lycee.fr');
    }

    const invalidNoRole = createUserSchema.safeParse({
      email: 'eleve@lycee.fr',
      firstName: 'Lina',
      lastName: 'Martin',
      roleCodes: [],
    });
    expect(invalidNoRole.success).toBe(false);
  });

  it('valide la mise à jour partielle des utilisateurs et des permissions', () => {
    expect(updateUserSchema.safeParse({ isActive: false }).success).toBe(true);
    expect(
      updateRolePermissionsSchema.safeParse({
        permissionCodes: ['users:read', 'students:read'],
      }).success
    ).toBe(true);
  });

  it('valide les paramètres de l’établissement', () => {
    const res = updateSettingsSchema.safeParse({
      schoolName: 'Lycée Jean Jaurès',
      schoolType: 'LYCEE_COLLEGE',
      academicSystem: 'TRIMESTER',
      gradingScale: '20',
      currency: 'eur',
      address: '12 avenue de la République',
      phone: '+33 1 40 00 00 00',
      email: 'contact@lycee-jaures.fr',
    });
    expect(res.success).toBe(true);
    if (res.success) {
      expect(res.data.gradingScale).toBe(20);
      expect(res.data.currency).toBe('EUR');
    }
  });

  it('calcule correctement les métadonnées de pagination', () => {
    const page1 = buildPaginatedResult(['a', 'b'], 45, 1, 20);
    expect(page1.pagination).toEqual({
      page: 1,
      limit: 20,
      total: 45,
      totalPages: 3,
    });
    const empty = buildPaginatedResult([], 0, 1, 20);
    expect(empty.pagination.totalPages).toBe(1);
  });

  it('purge les rôles et comptes Élève/Parent/Enseignant tout en conservant les fiches élèves, parents, enseignants et comptes mixtes du personnel', async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const crypto = await import('node:crypto');
    const { eq, inArray } = await import('drizzle-orm');
    const { vi } = await import('vitest');

    const prevDb = process.env.SQLITE_DB_PATH;
    const prevClient = globalThis._sqliteClient;
    const prevInitPromise = globalThis._sqliteInitPromise;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'academia-purge-test-'));
    process.env.SQLITE_DB_PATH = path.join(tmpDir, `purge-${crypto.randomUUID()}.db`);
    globalThis._sqliteClient = undefined;
    globalThis._sqliteInitPromise = undefined;
    vi.resetModules();

    const { db, initializeSqliteDatabase, closeDatabase } = await import('../src/db/index.ts');
    const schema = await import('../src/db/schema.ts');
    const { purgeStudentAndParentAccountsAndRoles } = await import('../src/server/config/rbac.ts');

    try {
      await initializeSqliteDatabase();

      // Seed obsolete STUDENT / PARENT / TEACHER roles and keep SECRETARY staff role
      await db
        .insert(schema.roles)
        .values([
          { code: 'STUDENT', name: 'Élève', description: 'Obsolète', isSystem: true },
          { code: 'PARENT', name: 'Parent', description: 'Obsolète', isSystem: true },
          { code: 'TEACHER', name: 'Enseignant', description: 'Obsolète', isSystem: true },
          { code: 'SECRETARY', name: 'Secrétaire', description: 'Personnel', isSystem: true },
        ])
        .onConflictDoNothing({ target: schema.roles.code });

      const roleRows = await db.select().from(schema.roles);
      const roleByCode = new Map(roleRows.map((r) => [r.code, r.id]));

      const [studentUser, parentUser, teacherUser, mixedUser] = await db
        .insert(schema.users)
        .values([
          { email: 'eleve.only@test.local', firstName: 'Lina', lastName: 'Solo' },
          { email: 'parent.only@test.local', firstName: 'Paul', lastName: 'Parent' },
          { email: 'prof.only@test.local', firstName: 'Claire', lastName: 'Prof' },
          { email: 'sec.parent@test.local', firstName: 'Marc', lastName: 'Mixte' },
        ])
        .returning();

      await db.insert(schema.userRoles).values([
        { userId: studentUser.id, roleId: roleByCode.get('STUDENT')! },
        { userId: parentUser.id, roleId: roleByCode.get('PARENT')! },
        { userId: teacherUser.id, roleId: roleByCode.get('TEACHER')! },
        { userId: mixedUser.id, roleId: roleByCode.get('SECRETARY')! },
        { userId: mixedUser.id, roleId: roleByCode.get('TEACHER')! },
        { userId: mixedUser.id, roleId: roleByCode.get('PARENT')! },
      ]);

      const [stRecord] = await db
        .insert(schema.students)
        .values({
          matricule: 'PURGE-001',
          userId: studentUser.id,
          firstName: 'Lina',
          lastName: 'Solo',
          gender: 'F',
          dateOfBirth: '2010-05-10',
        })
        .returning();

      const [gdRecord] = await db
        .insert(schema.guardians)
        .values({
          userId: parentUser.id,
          firstName: 'Paul',
          lastName: 'Parent',
          phone: '034 11 222 33',
        })
        .returning();

      const [trRecord] = await db
        .insert(schema.teachers)
        .values({
          employeeCode: 'ENS-PURGE-01',
          userId: teacherUser.id,
          firstName: 'Claire',
          lastName: 'Prof',
          email: 'prof.only@test.local',
          specialty: 'Mathématiques',
        })
        .returning();

      const summary = await purgeStudentAndParentAccountsAndRoles();
      expect(summary.deletedUsersCount).toBe(3);
      expect(summary.deletedRolesCount).toBe(3);

      // Administrative records preserved with userId set to null
      const [stAfter] = await db.select().from(schema.students).where(eq(schema.students.id, stRecord.id));
      expect(stAfter).toBeDefined();
      expect(stAfter.userId).toBeNull();

      const [gdAfter] = await db.select().from(schema.guardians).where(eq(schema.guardians.id, gdRecord.id));
      expect(gdAfter).toBeDefined();
      expect(gdAfter.userId).toBeNull();

      const [trAfter] = await db.select().from(schema.teachers).where(eq(schema.teachers.id, trRecord.id));
      expect(trAfter).toBeDefined();
      expect(trAfter.userId).toBeNull();

      // Only mixed staff account remains, with SECRETARY role intact and obsolete roles stripped
      const remainingUsers = await db
        .select()
        .from(schema.users)
        .where(inArray(schema.users.id, [studentUser.id, parentUser.id, teacherUser.id, mixedUser.id]));
      expect(remainingUsers.map((u) => u.id)).toEqual([mixedUser.id]);

      const mixedRoles = await db
        .select({ code: schema.roles.code })
        .from(schema.userRoles)
        .innerJoin(schema.roles, eq(schema.userRoles.roleId, schema.roles.id))
        .where(eq(schema.userRoles.userId, mixedUser.id));
      expect(mixedRoles.map((r) => r.code)).toEqual(['SECRETARY']);

      // Obsolete roles deleted
      const obsoleteLeft = await db
        .select()
        .from(schema.roles)
        .where(inArray(schema.roles.code, ['STUDENT', 'PARENT', 'TEACHER']));
      expect(obsoleteLeft).toHaveLength(0);
    } finally {
      await closeDatabase();
      globalThis._sqliteClient = prevClient;
      globalThis._sqliteInitPromise = prevInitPromise;
      if (fs.existsSync(tmpDir)) fs.rmSync(tmpDir, { recursive: true, force: true });
      if (prevDb === undefined) delete process.env.SQLITE_DB_PATH;
      else process.env.SQLITE_DB_PATH = prevDb;
    }
  });
});
