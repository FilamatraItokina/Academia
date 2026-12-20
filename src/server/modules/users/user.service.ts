import { getActiveSchoolId } from '../../../db/index.ts';
import { ROLE_CODES, resolveDefaultRolePermissions } from '../../config/rbac.ts';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../shared/errors.ts';
import { buildPaginatedResult, type PaginatedResult } from '../../shared/pagination.ts';
import { recordAuditEvent } from '../audit/audit.service.ts';
import { hashLocalPassword } from '../auth/local-auth.ts';
import * as userRepo from './user.repository.ts';
import type {
  CreateUserInput,
  ListUsersQuery,
  UpdateRolePermissionsInput,
  UpdateUserInput,
} from './user.schema.ts';
import type {
  PermissionItem,
  RoleWithPermissions,
  UserWithRoles,
} from './user.types.ts';

function localPasswordsEnabled(): boolean {
  return process.env.LOCAL_SINGLE_PC_MODE === 'true' || getActiveSchoolId() !== null;
}

export async function listUsers(
  query: ListUsersQuery
): Promise<PaginatedResult<UserWithRoles>> {
  const { items, total } = await userRepo.findUsers(query);
  return buildPaginatedResult(items, total, query.page, query.limit);
}

export async function getUserById(userId: number): Promise<UserWithRoles> {
  const user = await userRepo.findUserById(userId);
  if (!user) {
    throw new NotFoundError('Utilisateur introuvable.');
  }
  return user;
}

export async function createUser(
  input: CreateUserInput,
  actor: { id: number; email: string; ipAddress?: string | null }
): Promise<UserWithRoles> {
  const existing = await userRepo.findUserByEmail(input.email);
  if (existing) {
    throw new ConflictError('Un compte existe déjà avec cette adresse e-mail.');
  }

  const matchedRoles = await userRepo.findRolesByCodes(input.roleCodes);
  if (matchedRoles.length !== new Set(input.roleCodes).size) {
    throw new ValidationError('Un ou plusieurs codes de rôle sont invalides.');
  }

  const created = await userRepo.createUserWithRoles({
    email: input.email,
    firstName: input.firstName,
    lastName: input.lastName,
    phone: input.phone ?? null,
    isActive: input.isActive,
    roleIds: matchedRoles.map((r) => r.id),
  });

  if (localPasswordsEnabled() && input.localPassword) {
    await userRepo.upsertLocalCredential(created.id, hashLocalPassword(input.localPassword));
  }

  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: 'USER_CREATED',
    entityType: 'user',
    entityId: created.id,
    details: {
      email: created.email,
      roles: created.roles.map((r) => r.code),
      isActive: created.isActive,
    },
    ipAddress: actor.ipAddress,
  });

  return created;
}

export async function setUserLocalPassword(
  targetUserId: number,
  password: string,
  actor: { id: number; email: string; ipAddress?: string | null }
): Promise<void> {
  if (!localPasswordsEnabled()) {
    throw new ForbiddenError(
      'Les mots de passe de connexion ne sont actifs qu’en mode poste local ou dans une école.'
    );
  }
  const target = await userRepo.findUserById(targetUserId);
  if (!target) {
    throw new NotFoundError('Utilisateur introuvable.');
  }
  await userRepo.upsertLocalCredential(targetUserId, hashLocalPassword(password));
  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: 'USER_LOCAL_PASSWORD_SET',
    entityType: 'user',
    entityId: targetUserId,
    details: { email: target.email },
    ipAddress: actor.ipAddress,
  });
}

export async function updateUser(
  targetUserId: number,
  input: UpdateUserInput,
  actor: { id: number; email: string; ipAddress?: string | null }
): Promise<UserWithRoles> {
  const target = await userRepo.findUserById(targetUserId);
  if (!target) {
    throw new NotFoundError('Utilisateur introuvable.');
  }

  if (actor.id === targetUserId && input.isActive === false) {
    throw new ForbiddenError('Vous ne pouvez pas désactiver votre propre compte.');
  }

  const targetWasAdmin = target.roles.some((r) => r.code === ROLE_CODES.ADMIN);
  const willStillBeAdmin =
    input.roleCodes === undefined
      ? targetWasAdmin
      : input.roleCodes.includes(ROLE_CODES.ADMIN);
  const willStillBeActive =
    input.isActive === undefined ? target.isActive : input.isActive;

  if (targetWasAdmin && target.isActive && (!willStillBeAdmin || !willStillBeActive)) {
    const remainingAdmins = await userRepo.countActiveAdmins(targetUserId);
    if (remainingAdmins === 0) {
      throw new ForbiddenError(
        'Impossible de retirer ou désactiver le dernier administrateur actif.'
      );
    }
  }

  let roleIds: number[] | undefined;
  if (input.roleCodes !== undefined) {
    const matchedRoles = await userRepo.findRolesByCodes(input.roleCodes);
    if (matchedRoles.length !== new Set(input.roleCodes).size) {
      throw new ValidationError('Un ou plusieurs codes de rôle sont invalides.');
    }
    roleIds = matchedRoles.map((r) => r.id);
  }

  const updated = await userRepo.updateUserWithRoles(targetUserId, {
    firstName: input.firstName,
    lastName: input.lastName,
    phone: input.phone,
    isActive: input.isActive,
    roleIds,
  });

  const action =
    input.isActive !== undefined && input.isActive !== target.isActive
      ? 'USER_STATUS_CHANGED'
      : 'USER_UPDATED';

  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action,
    entityType: 'user',
    entityId: updated.id,
    details: {
      email: updated.email,
      isActive: updated.isActive,
      roles: updated.roles.map((r) => r.code),
    },
    ipAddress: actor.ipAddress,
  });

  return updated;
}

export async function deleteUser(
  targetUserId: number,
  actor: { id: number; email: string; ipAddress?: string | null }
): Promise<void> {
  if (actor.id === targetUserId) {
    throw new ForbiddenError('Vous ne pouvez pas supprimer votre propre compte.');
  }

  const target = await userRepo.findUserById(targetUserId);
  if (!target) {
    throw new NotFoundError('Utilisateur introuvable.');
  }

  const isActiveAdmin =
    target.isActive && target.roles.some((r) => r.code === ROLE_CODES.ADMIN);
  if (isActiveAdmin) {
    const remainingAdmins = await userRepo.countActiveAdmins(targetUserId);
    if (remainingAdmins === 0) {
      throw new ForbiddenError(
        'Impossible de supprimer le dernier administrateur actif.'
      );
    }
  }

  await userRepo.deleteUserRecord(targetUserId);

  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: 'USER_DELETED',
    entityType: 'user',
    entityId: targetUserId,
    details: {
      email: target.email,
      fullName: `${target.firstName} ${target.lastName}`,
      roles: target.roles.map((r) => r.code),
    },
    ipAddress: actor.ipAddress,
  });
}

export async function listRoles(): Promise<RoleWithPermissions[]> {
  return await userRepo.findAllRoles();
}

export async function listPermissions(): Promise<PermissionItem[]> {
  return await userRepo.findAllPermissions();
}

export async function updateRolePermissions(
  roleId: number,
  input: UpdateRolePermissionsInput,
  actor: { id: number; email: string; ipAddress?: string | null }
): Promise<string[]> {
  const role = await userRepo.findRoleById(roleId);
  if (!role) {
    throw new NotFoundError('Rôle introuvable.');
  }

  const allPerms = await userRepo.findAllPermissions();
  const permByCode = new Map(allPerms.map((p) => [p.code, p.id]));

  const requestedCodes = Array.from(new Set(input.permissionCodes));
  if (
    process.env.LOCAL_SINGLE_PC_MODE === 'true' &&
    role.code === ROLE_CODES.SECRETARY &&
    !resolveDefaultRolePermissions(true).SECRETARY.every((code) => requestedCodes.includes(code))
  ) {
    throw new ForbiddenError(
      'En mode mono-PC, le rôle Secrétaire doit conserver toutes les permissions système.'
    );
  }
  if (role.code === ROLE_CODES.ADMIN && !requestedCodes.includes('roles:manage')) {
    throw new ForbiddenError(
      'Le rôle Administrateur doit conserver la permission roles:manage.'
    );
  }

  const permissionIds: number[] = [];
  for (const code of requestedCodes) {
    const id = permByCode.get(code);
    if (!id) {
      throw new ValidationError(`Permission inconnue : ${code}`);
    }
    permissionIds.push(id);
  }

  const updatedPerms = await userRepo.replaceRolePermissions(roleId, permissionIds);

  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: 'ROLE_PERMISSIONS_UPDATED',
    entityType: 'role',
    entityId: role.id,
    details: {
      roleCode: role.code,
      permissionCount: updatedPerms.length,
    },
    ipAddress: actor.ipAddress,
  });

  return updatedPerms;
}
