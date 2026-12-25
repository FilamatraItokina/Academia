import { eq, inArray } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  classes,
  enrollments,
  levels,
  studentGuardians,
  userAccessScopes,
} from '../../db/schema.ts';
import { ForbiddenError } from '../shared/errors.ts';
import type { UserWithRoles } from '../modules/users/user.types.ts';

export type AccessScopeType = 'CYCLE' | 'LEVEL' | 'CLASS';

export interface AccessScopeEntry {
  id: number;
  userId: number;
  scopeType: AccessScopeType;
  scopeValue: string;
}

export interface ResolvedAccessScope {
  unrestricted: boolean;
  allowedCycles: string[];
  allowedLevelIds: number[];
  allowedClassIds: number[] | null; // null means unrestricted
  rawScopes: AccessScopeEntry[];
}

export async function getUserRawAccessScopes(userId: number): Promise<AccessScopeEntry[]> {
  const rows = await db
    .select({
      id: userAccessScopes.id,
      userId: userAccessScopes.userId,
      scopeType: userAccessScopes.scopeType,
      scopeValue: userAccessScopes.scopeValue,
    })
    .from(userAccessScopes)
    .where(eq(userAccessScopes.userId, userId));

  return rows.map((r) => ({
    id: r.id,
    userId: r.userId,
    scopeType: (r.scopeType === 'CYCLE' || r.scopeType === 'LEVEL' || r.scopeType === 'CLASS'
      ? r.scopeType
      : 'CLASS') as AccessScopeType,
    scopeValue: r.scopeValue,
  }));
}

/**
 * Resolves the effective server-side access scope for a user.
 * - ADMIN role is always unrestricted.
 * - Users with NO configured scopes are unrestricted (preserves existing staff workflows).
 * - Users WITH one or more scopes (CYCLE, LEVEL, or CLASS) are strictly restricted
 *   to the union of matching classes, students enrolled in those classes, and their guardians.
 */
export async function resolveUserAccessScope(user: UserWithRoles): Promise<ResolvedAccessScope> {
  const isAdmin = user.roles.some((r) => r.code === 'ADMIN');
  if (isAdmin) {
    return {
      unrestricted: true,
      allowedCycles: [],
      allowedLevelIds: [],
      allowedClassIds: null,
      rawScopes: [],
    };
  }

  const rawScopes = await getUserRawAccessScopes(user.id);
  if (rawScopes.length === 0) {
    return {
      unrestricted: true,
      allowedCycles: [],
      allowedLevelIds: [],
      allowedClassIds: null,
      rawScopes: [],
    };
  }

  const allowedCycles = Array.from(
    new Set(
      rawScopes
        .filter((s) => s.scopeType === 'CYCLE')
        .map((s) => s.scopeValue.trim().toUpperCase())
        .filter(Boolean)
    )
  );

  const directLevelIds = Array.from(
    new Set(
      rawScopes
        .filter((s) => s.scopeType === 'LEVEL')
        .map((s) => Number(s.scopeValue))
        .filter((n) => Number.isInteger(n) && n > 0)
    )
  );

  const directClassIds = Array.from(
    new Set(
      rawScopes
        .filter((s) => s.scopeType === 'CLASS')
        .map((s) => Number(s.scopeValue))
        .filter((n) => Number.isInteger(n) && n > 0)
    )
  );

  const allLevels = await db.select({ id: levels.id, cycle: levels.cycle }).from(levels);
  const matchingLevelIds = new Set<number>(directLevelIds);
  for (const lvl of allLevels) {
    if (allowedCycles.includes(String(lvl.cycle || '').toUpperCase())) {
      matchingLevelIds.add(lvl.id);
    }
  }

  const allowedClassIdSet = new Set<number>(directClassIds);
  if (matchingLevelIds.size > 0) {
    const classRows = await db
      .select({ id: classes.id })
      .from(classes)
      .where(inArray(classes.levelId, Array.from(matchingLevelIds)));
    for (const c of classRows) {
      allowedClassIdSet.add(c.id);
    }
  }

  return {
    unrestricted: false,
    allowedCycles,
    allowedLevelIds: Array.from(matchingLevelIds),
    allowedClassIds: Array.from(allowedClassIdSet),
    rawScopes,
  };
}

export async function getAllowedStudentIdsForScope(
  scope: ResolvedAccessScope
): Promise<number[] | null> {
  if (scope.unrestricted || scope.allowedClassIds === null) return null;
  if (scope.allowedClassIds.length === 0) return [];
  const rows = await db
    .select({ studentId: enrollments.studentId })
    .from(enrollments)
    .where(inArray(enrollments.classId, scope.allowedClassIds));
  return Array.from(new Set(rows.map((r) => r.studentId)));
}

export async function getAllowedGuardianIdsForScope(
  scope: ResolvedAccessScope
): Promise<number[] | null> {
  if (scope.unrestricted || scope.allowedClassIds === null) return null;
  const studentIds = await getAllowedStudentIdsForScope(scope);
  if (!studentIds || studentIds.length === 0) return [];
  const rows = await db
    .select({ guardianId: studentGuardians.guardianId })
    .from(studentGuardians)
    .where(inArray(studentGuardians.studentId, studentIds));
  return Array.from(new Set(rows.map((r) => r.guardianId)));
}

export async function assertClassInScope(user: UserWithRoles, classId: number): Promise<void> {
  const scope = await resolveUserAccessScope(user);
  if (scope.unrestricted || scope.allowedClassIds === null) return;
  if (!scope.allowedClassIds.includes(classId)) {
    throw new ForbiddenError(
      'Accès refusé : cette classe ne fait pas partie de votre périmètre autorisé.'
    );
  }
}

export async function assertStudentInScope(user: UserWithRoles, studentId: number): Promise<void> {
  const scope = await resolveUserAccessScope(user);
  if (scope.unrestricted || scope.allowedClassIds === null) return;
  const allowedStudents = await getAllowedStudentIdsForScope(scope);
  if (!allowedStudents || !allowedStudents.includes(studentId)) {
    throw new ForbiddenError(
      'Accès refusé : cet élève ne fait pas partie de votre périmètre autorisé.'
    );
  }
}

export async function assertGuardianInScope(user: UserWithRoles, guardianId: number): Promise<void> {
  const scope = await resolveUserAccessScope(user);
  if (scope.unrestricted || scope.allowedClassIds === null) return;
  const allowedGuardians = await getAllowedGuardianIdsForScope(scope);
  if (!allowedGuardians || !allowedGuardians.includes(guardianId)) {
    throw new ForbiddenError(
      'Accès refusé : ce responsable légal ne fait pas partie de votre périmètre autorisé.'
    );
  }
}

export async function assertLevelInScope(user: UserWithRoles, levelId: number): Promise<void> {
  const scope = await resolveUserAccessScope(user);
  if (scope.unrestricted) return;
  if (!scope.allowedLevelIds.includes(levelId)) {
    throw new ForbiddenError(
      'Accès refusé : ce niveau ne fait pas partie de votre périmètre autorisé.'
    );
  }
}
