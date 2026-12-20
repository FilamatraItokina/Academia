import { and, count, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { db } from '../../../db/index.ts';
import {
  localCredentials,
  permissions,
  rolePermissions,
  roles,
  userRoles,
  users,
} from '../../../db/schema.ts';
import {
  ensureFoundationSeeded,
  getPermissionsForRoleIds,
  ROLE_CODES,
} from '../../config/rbac.ts';
import { ConflictError, ForbiddenError } from '../../shared/errors.ts';
import { ciLike, escapeLikePattern, isSafeHttpsImageUrl } from '../../shared/sanitize.ts';
import type { ListUsersQuery } from './user.schema.ts';
import type {
  PermissionItem,
  RoleSummary,
  RoleWithPermissions,
  UserWithRoles,
} from './user.types.ts';

async function hydrateUsers(
  userRows: Array<typeof users.$inferSelect>
): Promise<UserWithRoles[]> {
  if (userRows.length === 0) return [];
  const userIds = userRows.map((u) => u.id);

  const roleMappings = await db
    .select({
      userId: userRoles.userId,
      roleId: roles.id,
      code: roles.code,
      name: roles.name,
      description: roles.description,
      isSystem: roles.isSystem,
    })
    .from(userRoles)
    .innerJoin(roles, eq(userRoles.roleId, roles.id))
    .where(inArray(userRoles.userId, userIds));

  const allRoleIds = Array.from(new Set(roleMappings.map((m) => m.roleId)));
  const rolePermRows =
    allRoleIds.length > 0
      ? await db
          .select({
            roleId: rolePermissions.roleId,
            code: permissions.code,
          })
          .from(rolePermissions)
          .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
          .where(inArray(rolePermissions.roleId, allRoleIds))
      : [];

  const permsByRoleId = new Map<number, string[]>();
  for (const rp of rolePermRows) {
    const list = permsByRoleId.get(rp.roleId) ?? [];
    list.push(rp.code);
    permsByRoleId.set(rp.roleId, list);
  }

  const rolesByUserId = new Map<number, RoleSummary[]>();
  const permsByUserId = new Map<number, Set<string>>();

  for (const m of roleMappings) {
    const rList = rolesByUserId.get(m.userId) ?? [];
    rList.push({
      id: m.roleId,
      code: m.code,
      name: m.name,
      description: m.description,
      isSystem: m.isSystem,
    });
    rolesByUserId.set(m.userId, rList);

    const pSet = permsByUserId.get(m.userId) ?? new Set<string>();
    for (const p of permsByRoleId.get(m.roleId) ?? []) {
      pSet.add(p);
    }
    permsByUserId.set(m.userId, pSet);
  }

  return userRows.map((u) => ({
    id: u.id,
    uid: u.uid,
    email: u.email,
    firstName: u.firstName,
    lastName: u.lastName,
    phone: u.phone,
    avatarUrl: u.avatarUrl,
    isActive: u.isActive,
    lastLoginAt: u.lastLoginAt,
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
    roles: rolesByUserId.get(u.id) ?? [],
    permissions: Array.from(permsByUserId.get(u.id) ?? []),
  }));
}

export async function findUserById(id: number): Promise<UserWithRoles | null> {
  try {
    const rows = await db.select().from(users).where(eq(users.id, id)).limit(1);
    if (rows.length === 0) return null;
    const hydrated = await hydrateUsers(rows);
    return hydrated[0] ?? null;
  } catch (error) {
    console.error('Database query failed in findUserById:', error);
    throw new Error('Impossible de récupérer le profil utilisateur.', { cause: error });
  }
}

export async function findUserByEmail(email: string): Promise<UserWithRoles | null> {
  try {
    const normalized = email.trim().toLowerCase();
    const rows = await db
      .select()
      .from(users)
      .where(eq(users.email, normalized))
      .limit(1);
    if (rows.length === 0) return null;
    const hydrated = await hydrateUsers(rows);
    return hydrated[0] ?? null;
  } catch (error) {
    console.error('Database query failed in findUserByEmail:', error);
    throw new Error('Impossible de vérifier l’adresse e-mail.', { cause: error });
  }
}

export async function syncFirebaseUser(params: {
  uid: string;
  email: string;
  displayName?: string;
  avatarUrl?: string;
}): Promise<{ user: UserWithRoles; isNewBootstrapUser: boolean }> {
  try {
    await ensureFoundationSeeded();
    const openTestAccess = process.env.OPEN_TEST_ACCESS === 'true';
    const normalizedEmail = params.email.trim().toLowerCase();
    const bootstrapEmail = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
    const configuredRoleCode =
      process.env.BOOTSTRAP_ROLE_CODE?.trim().toUpperCase() || ROLE_CODES.ADMIN;
    const bootstrapRoleCode = Object.values(ROLE_CODES).find(
      (code) => code === configuredRoleCode
    );
    if (!bootstrapRoleCode) {
      throw new Error('BOOTSTRAP_ROLE_CODE must match a supported system role.');
    }
    const nameParts = (params.displayName ?? normalizedEmail.split('@')[0] ?? 'Utilisateur')
      .trim()
      .split(/\s+/);
    const firstName = nameParts[0] || 'Utilisateur';
    const lastName = nameParts.slice(1).join(' ') || 'Académia';
    const safeAvatarUrl =
      params.avatarUrl && isSafeHttpsImageUrl(params.avatarUrl) ? params.avatarUrl : undefined;

    const { userRecord, isNewBootstrapUser } = await db.transaction(async (tx) => {

      const bootstrapRoleRow = await tx
        .select({ id: roles.id })
        .from(roles)
        .where(eq(roles.code, bootstrapRoleCode))
        .limit(1);

      const existingBootstrapRoleCount =
        bootstrapRoleRow.length > 0
          ? await tx
              .select({ value: count() })
              .from(userRoles)
              .where(eq(userRoles.roleId, bootstrapRoleRow[0].id))
          : [{ value: 0 }];
      const hasBootstrapUser = Number(existingBootstrapRoleCount[0]?.value ?? 0) > 0;

      const byUid = await tx
        .select()
        .from(users)
        .where(eq(users.uid, params.uid))
        .limit(1);

      const byEmail =
        byUid.length === 0
          ? await tx
              .select()
              .from(users)
              .where(eq(users.email, normalizedEmail))
              .limit(1)
          : [];

      const existing = byUid[0] ?? byEmail[0] ?? null;

      if (existing) {
        if (existing.uid !== null && existing.uid !== params.uid) {
          throw new ForbiddenError(
            'Cette adresse e-mail est déjà liée à un autre identifiant d’authentification.'
          );
        }

        let reactivateForOpenTest = false;
        if (openTestAccess && !existing.isActive) {
          const existingRoleRows = await tx
            .select({ roleId: userRoles.roleId })
            .from(userRoles)
            .where(eq(userRoles.userId, existing.id))
            .limit(1);
          if (existingRoleRows.length === 0) {
            reactivateForOpenTest = true;
          }
        }

        const bootstrapUser =
          !hasBootstrapUser &&
          bootstrapRoleRow.length > 0 &&
          Boolean(bootstrapEmail) &&
          normalizedEmail === bootstrapEmail;
        const updated = await tx
          .update(users)
          .set({
            uid: params.uid,
            avatarUrl: safeAvatarUrl ?? existing.avatarUrl,
            ...(reactivateForOpenTest || bootstrapUser ? { isActive: true } : {}),
            lastLoginAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(users.id, existing.id))
          .returning();

        if (bootstrapUser) {
          await tx
            .insert(userRoles)
            .values({
              userId: existing.id,
              roleId: bootstrapRoleRow[0].id,
            })
            .onConflictDoNothing();
        }

        return { userRecord: updated[0], isNewBootstrapUser: bootstrapUser };
      }
      const bootstrapUser = !hasBootstrapUser && Boolean(bootstrapEmail) &&
        normalizedEmail === bootstrapEmail;
      const shouldActivate = bootstrapUser || openTestAccess;

      const inserted = await tx
        .insert(users)
        .values({
          uid: params.uid,
          email: normalizedEmail,
          firstName,
          lastName,
          avatarUrl: safeAvatarUrl ?? null,
          isActive: shouldActivate,
          lastLoginAt: new Date(),
        })
        .returning();

      const newRecord = inserted[0];

      if (bootstrapUser && bootstrapRoleRow.length > 0) {
        await tx
          .insert(userRoles)
          .values({
            userId: newRecord.id,
            roleId: bootstrapRoleRow[0].id,
          })
          .onConflictDoNothing();
      }

      return { userRecord: newRecord, isNewBootstrapUser: bootstrapUser };
    });

    const hydrated = await hydrateUsers([userRecord]);
    return {
      user: hydrated[0],
      isNewBootstrapUser,
    };
  } catch (error) {
    if (error instanceof ForbiddenError) {
      throw error;
    }
    console.error('Database query failed in syncFirebaseUser:', error);
    throw new Error('Erreur lors de la synchronisation du compte utilisateur.', {
      cause: error,
    });
  }
}

export async function findUsers(
  query: ListUsersQuery
): Promise<{ items: UserWithRoles[]; total: number }> {
  try {
    const conditions = [];
    if (query.isActive !== undefined) {
      conditions.push(eq(users.isActive, query.isActive));
    }
    if (query.search) {
      const pattern = `%${escapeLikePattern(query.search)}%`;
      conditions.push(
        or(
          ciLike(users.email, pattern),
          ciLike(users.firstName, pattern),
          ciLike(users.lastName, pattern)
        )
      );
    }
    if (query.roleCode) {
      const userIdsWithRole = db
        .select({ userId: userRoles.userId })
        .from(userRoles)
        .innerJoin(roles, eq(userRoles.roleId, roles.id))
        .where(eq(roles.code, query.roleCode));
      conditions.push(inArray(users.id, userIdsWithRole));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const offset = (query.page - 1) * query.limit;

    const [rows, totalRows] = await Promise.all([
      db
        .select()
        .from(users)
        .where(whereClause)
        .orderBy(desc(users.createdAt))
        .limit(query.limit)
        .offset(offset),
      db.select({ value: count() }).from(users).where(whereClause),
    ]);

    const items = await hydrateUsers(rows);
    return { items, total: Number(totalRows[0]?.value ?? 0) };
  } catch (error) {
    console.error('Database query failed in findUsers:', error);
    throw new Error('Impossible de charger la liste des utilisateurs.', { cause: error });
  }
}

export async function createUserWithRoles(input: {
  email: string;
  firstName: string;
  lastName: string;
  phone?: string | null;
  isActive: boolean;
  roleIds: number[];
}): Promise<UserWithRoles> {
  try {
    const createdId = await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(users)
        .values({
          email: input.email.trim().toLowerCase(),
          firstName: input.firstName,
          lastName: input.lastName,
          phone: input.phone ?? null,
          isActive: input.isActive,
        })
        .returning();

      const newUser = inserted[0];
      await tx.insert(userRoles).values(
        input.roleIds.map((roleId) => ({
          userId: newUser.id,
          roleId,
        }))
      );
      return newUser.id;
    });

    const created = await findUserById(createdId);
    if (!created) {
      throw new Error('Utilisateur créé introuvable.');
    }
    return created;
  } catch (error) {
    console.error('Database query failed in createUserWithRoles:', error);
    throw new Error('Échec de la création du compte utilisateur.', { cause: error });
  }
}

export async function updateUserWithRoles(
  userId: number,
  updates: {
    firstName?: string;
    lastName?: string;
    phone?: string | null;
    isActive?: boolean;
    roleIds?: number[];
  }
): Promise<UserWithRoles> {
  try {
    await db.transaction(async (tx) => {
      const setPayload: Partial<typeof users.$inferInsert> = {
        updatedAt: new Date(),
      };
      if (updates.firstName !== undefined) setPayload.firstName = updates.firstName;
      if (updates.lastName !== undefined) setPayload.lastName = updates.lastName;
      if (updates.phone !== undefined) setPayload.phone = updates.phone;
      if (updates.isActive !== undefined) setPayload.isActive = updates.isActive;

      await tx.update(users).set(setPayload).where(eq(users.id, userId));

      if (updates.roleIds !== undefined) {
        await tx.delete(userRoles).where(eq(userRoles.userId, userId));
        if (updates.roleIds.length > 0) {
          await tx.insert(userRoles).values(
            updates.roleIds.map((roleId) => ({
              userId,
              roleId,
            }))
          );
        }
      }
    });

    const updated = await findUserById(userId);
    if (!updated) {
      throw new Error('Utilisateur mis à jour introuvable.');
    }
    return updated;
  } catch (error) {
    console.error('Database query failed in updateUserWithRoles:', error);
    throw new Error('Échec de la mise à jour du compte utilisateur.', { cause: error });
  }
}

export async function deleteUserRecord(userId: number): Promise<void> {
  try {
    await db.delete(users).where(eq(users.id, userId));
  } catch (error) {
    console.error('Database query failed in deleteUserRecord:', error);
    throw new Error('Échec de la suppression du compte utilisateur.', { cause: error });
  }
}

export async function countActiveAdmins(excludeUserId?: number): Promise<number> {
  try {
    const conditions = [eq(roles.code, ROLE_CODES.ADMIN), eq(users.isActive, true)];
    if (excludeUserId !== undefined) {
      conditions.push(sql`${users.id} <> ${excludeUserId}`);
    }
    const rows = await db
      .select({ value: count() })
      .from(userRoles)
      .innerJoin(roles, eq(userRoles.roleId, roles.id))
      .innerJoin(users, eq(userRoles.userId, users.id))
      .where(and(...conditions));
    return Number(rows[0]?.value ?? 0);
  } catch (error) {
    console.error('Database query failed in countActiveAdmins:', error);
    throw new Error('Impossible de vérifier les administrateurs actifs.', { cause: error });
  }
}

export async function findAllRoles(): Promise<RoleWithPermissions[]> {
  try {
    await ensureFoundationSeeded();
    const [roleRows, rpRows, userCounts] = await Promise.all([
      db.select().from(roles).orderBy(roles.id),
      db
        .select({
          roleId: rolePermissions.roleId,
          code: permissions.code,
        })
        .from(rolePermissions)
        .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id)),
      db
        .select({
          roleId: userRoles.roleId,
          value: count(),
        })
        .from(userRoles)
        .groupBy(userRoles.roleId),
    ]);

    const permsByRole = new Map<number, string[]>();
    for (const row of rpRows) {
      const arr = permsByRole.get(row.roleId) ?? [];
      arr.push(row.code);
      permsByRole.set(row.roleId, arr);
    }

    const countByRole = new Map<number, number>();
    for (const row of userCounts) {
      countByRole.set(row.roleId, Number(row.value));
    }

    return roleRows.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      description: r.description,
      isSystem: r.isSystem,
      permissionCodes: permsByRole.get(r.id) ?? [],
      userCount: countByRole.get(r.id) ?? 0,
    }));
  } catch (error) {
    console.error('Database query failed in findAllRoles:', error);
    throw new Error('Impossible de charger les rôles.', { cause: error });
  }
}

export async function findRolesByCodes(codes: string[]): Promise<RoleSummary[]> {
  try {
    if (codes.length === 0) return [];
    return await db.select().from(roles).where(inArray(roles.code, codes));
  } catch (error) {
    console.error('Database query failed in findRolesByCodes:', error);
    throw new Error('Impossible de valider les rôles.', { cause: error });
  }
}

export async function findRoleById(roleId: number): Promise<RoleSummary | null> {
  try {
    const rows = await db.select().from(roles).where(eq(roles.id, roleId)).limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database query failed in findRoleById:', error);
    throw new Error('Impossible de trouver le rôle.', { cause: error });
  }
}

export async function findAllPermissions(): Promise<PermissionItem[]> {
  try {
    await ensureFoundationSeeded();
    return await db.select().from(permissions).orderBy(permissions.module, permissions.code);
  } catch (error) {
    console.error('Database query failed in findAllPermissions:', error);
    throw new Error('Impossible de charger les permissions.', { cause: error });
  }
}

export async function replaceRolePermissions(
  roleId: number,
  permissionIds: number[]
): Promise<string[]> {
  try {
    await db.transaction(async (tx) => {
      await tx.delete(rolePermissions).where(eq(rolePermissions.roleId, roleId));
      if (permissionIds.length > 0) {
        await tx.insert(rolePermissions).values(
          permissionIds.map((permissionId) => ({
            roleId,
            permissionId,
          }))
        );
      }
    });
    return await getPermissionsForRoleIds([roleId]);
  } catch (error) {
    console.error('Database query failed in replaceRolePermissions:', error);
    throw new Error('Échec de la mise à jour des permissions du rôle.', { cause: error });
  }
}

export async function countLocalCredentials(): Promise<number> {
  try {
    const rows = await db.select({ value: count() }).from(localCredentials);
    return Number(rows[0]?.value ?? 0);
  } catch (error) {
    console.error('Database query failed in countLocalCredentials:', error);
    throw new Error('Impossible de vérifier la configuration locale.', { cause: error });
  }
}

export async function findLocalCredentialByEmail(email: string): Promise<{
  user: UserWithRoles;
  passwordHash: string;
} | null> {
  try {
    const normalized = email.trim().toLowerCase();
    const rows = await db
      .select({
        user: users,
        passwordHash: localCredentials.passwordHash,
      })
      .from(users)
      .innerJoin(localCredentials, eq(localCredentials.userId, users.id))
      .where(eq(users.email, normalized))
      .limit(1);

    if (rows.length === 0) return null;
    const hydrated = await hydrateUsers([rows[0].user]);
    return {
      user: hydrated[0],
      passwordHash: rows[0].passwordHash,
    };
  } catch (error) {
    console.error('Database query failed in findLocalCredentialByEmail:', error);
    throw new Error('Impossible de vérifier les identifiants locaux.', { cause: error });
  }
}

export async function recordUserLoginTimestamp(userId: number): Promise<void> {
  await db
    .update(users)
    .set({ lastLoginAt: new Date(), updatedAt: new Date() })
    .where(eq(users.id, userId));
}

export async function listLocalCredentials(): Promise<Array<{ userId: number; passwordHash: string }>> {
  return db
    .select({ userId: localCredentials.userId, passwordHash: localCredentials.passwordHash })
    .from(localCredentials);
}

export async function upsertLocalCredential(userId: number, passwordHash: string): Promise<void> {
  await db
    .insert(localCredentials)
    .values({ userId, passwordHash, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: localCredentials.userId,
      set: { passwordHash, updatedAt: new Date() },
    });
}

export async function createLocalAdminWithCredentials(params: {
  email: string;
  firstName: string;
  lastName: string;
  passwordHash: string;
}): Promise<UserWithRoles> {
  await ensureFoundationSeeded();
  const normalizedEmail = params.email.trim().toLowerCase();

  const userId = await db.transaction(async (tx) => {
    const existingCreds = await tx.select({ value: count() }).from(localCredentials);
    if (Number(existingCreds[0]?.value ?? 0) > 0) {
      throw new ConflictError('Un compte administrateur local est déjà configuré.');
    }

    const adminRoleRows = await tx
      .select({ id: roles.id })
      .from(roles)
      .where(eq(roles.code, ROLE_CODES.ADMIN))
      .limit(1);
    if (adminRoleRows.length === 0) {
      throw new Error('Rôle ADMIN introuvable.');
    }
    const adminRoleId = adminRoleRows[0].id;

    const existingUsers = await tx
      .select()
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    let targetUserId: number;
    if (existingUsers.length > 0) {
      targetUserId = existingUsers[0].id;
      await tx
        .update(users)
        .set({
          firstName: params.firstName,
          lastName: params.lastName,
          isActive: true,
          lastLoginAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(users.id, targetUserId));
    } else {
      const inserted = await tx
        .insert(users)
        .values({
          email: normalizedEmail,
          firstName: params.firstName,
          lastName: params.lastName,
          isActive: true,
          lastLoginAt: new Date(),
        })
        .returning({ id: users.id });
      targetUserId = inserted[0].id;
    }

    await tx
      .insert(userRoles)
      .values({ userId: targetUserId, roleId: adminRoleId })
      .onConflictDoNothing();

    await tx
      .insert(localCredentials)
      .values({ userId: targetUserId, passwordHash: params.passwordHash })
      .onConflictDoUpdate({
        target: localCredentials.userId,
        set: { passwordHash: params.passwordHash, updatedAt: new Date() },
      });

    return targetUserId;
  });

  const created = await findUserById(userId);
  if (!created) throw new Error('Compte administrateur local introuvable.');
  return created;
}

