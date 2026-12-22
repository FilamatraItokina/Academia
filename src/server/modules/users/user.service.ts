import { ROLE_CODES } from '../../config/rbac.ts';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../shared/errors.ts';
import { buildPaginatedResult, type PaginatedResult } from '../../shared/pagination.ts';
import { recordAuditEvent } from '../audit/audit.service.ts';
import { hashLocalPassword, validatePasswordStrength } from '../auth/local-auth.ts';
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

interface UserActorContext {
  id: number;
  email: string;
  roleCodes?: string[];
  ipAddress?: string | null;
}

const PRIVILEGED_PERMISSION_CODES = new Set(['roles:manage', 'users:write']);

function isActorAdmin(actor: UserActorContext): boolean {
  return Boolean(actor.roleCodes?.includes(ROLE_CODES.ADMIN));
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
  actor: UserActorContext
): Promise<UserWithRoles> {
  if (input.roleCodes.includes(ROLE_CODES.ADMIN) && !isActorAdmin(actor)) {
    throw new ForbiddenError('Seul un administrateur peut attribuer le rôle ADMIN.');
  }

  if (input.localPassword) {
    const strengthError = validatePasswordStrength(input.localPassword);
    if (strengthError) {
      throw new ValidationError(strengthError);
    }
  }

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

  if (input.localPassword) {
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
      hasPassword: Boolean(input.localPassword),
    },
    ipAddress: actor.ipAddress,
  });

  return created;
}

export async function setUserLocalPassword(
  targetUserId: number,
  password: string,
  actor: UserActorContext
): Promise<void> {
  const target = await userRepo.findUserById(targetUserId);
  if (!target) {
    throw new NotFoundError('Utilisateur introuvable.');
  }

  const targetIsAdmin = target.roles.some((r) => r.code === ROLE_CODES.ADMIN);
  if (targetIsAdmin && !isActorAdmin(actor)) {
    throw new ForbiddenError(
      'Seul un administrateur peut modifier le mot de passe d’un compte ADMIN.'
    );
  }

  const strengthError = validatePasswordStrength(password);
  if (strengthError) {
    throw new ValidationError(strengthError);
  }

  await userRepo.updateLocalCredentialAndRevokeSessions(
    targetUserId,
    hashLocalPassword(password)
  );
  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: 'USER_LOCAL_PASSWORD_SET',
    entityType: 'user',
    entityId: targetUserId,
    details: { email: target.email, sessionsRevoked: true },
    ipAddress: actor.ipAddress,
  });
}

export async function updateUser(
  targetUserId: number,
  input: UpdateUserInput,
  actor: UserActorContext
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

  if ((targetWasAdmin || willStillBeAdmin) && !isActorAdmin(actor)) {
    throw new ForbiddenError(
      'Seul un administrateur peut modifier un compte ADMIN ou attribuer ce rôle.'
    );
  }

  if (targetWasAdmin && target.isActive && (!willStillBeAdmin || !willStillBeActive)) {
    const remainingAdmins = await userRepo.countActiveAdmins(targetUserId);
    if (remainingAdmins === 0) {
      throw new ForbiddenError(
        'Impossible de retirer ou désactiver le dernier administrateur actif.'
      );
    }
  }

  let roleIds: number[] | undefined;
  let rolesChanged = false;
  if (input.roleCodes !== undefined) {
    const matchedRoles = await userRepo.findRolesByCodes(input.roleCodes);
    if (matchedRoles.length !== new Set(input.roleCodes).size) {
      throw new ValidationError('Un ou plusieurs codes de rôle sont invalides.');
    }
    roleIds = matchedRoles.map((r) => r.id);
    const prevSet = new Set(target.roles.map((r) => r.code));
    const nextSet = new Set(input.roleCodes);
    rolesChanged =
      prevSet.size !== nextSet.size || [...prevSet].some((code) => !nextSet.has(code));
  }

  const updated = await userRepo.updateUserWithRoles(targetUserId, {
    firstName: input.firstName,
    lastName: input.lastName,
    phone: input.phone,
    isActive: input.isActive,
    roleIds,
  });

  const deactivated = input.isActive === false && target.isActive;
  if (rolesChanged || deactivated) {
    await userRepo.incrementUserTokenVersion(targetUserId);
  }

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
      sessionsRevoked: rolesChanged || deactivated,
    },
    ipAddress: actor.ipAddress,
  });

  return updated;
}

export async function deleteUser(
  targetUserId: number,
  actor: UserActorContext
): Promise<void> {
  if (actor.id === targetUserId) {
    throw new ForbiddenError('Vous ne pouvez pas supprimer votre propre compte.');
  }

  const target = await userRepo.findUserById(targetUserId);
  if (!target) {
    throw new NotFoundError('Utilisateur introuvable.');
  }

  const isAdmin = target.roles.some((r) => r.code === ROLE_CODES.ADMIN);
  if (isAdmin && !isActorAdmin(actor)) {
    throw new ForbiddenError('Seul un administrateur peut supprimer un compte ADMIN.');
  }

  if (target.isActive && isAdmin) {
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
  actor: UserActorContext
): Promise<string[]> {
  const role = await userRepo.findRoleById(roleId);
  if (!role) {
    throw new NotFoundError('Rôle introuvable.');
  }

  const requestedCodes = Array.from(new Set(input.permissionCodes));
  if (!isActorAdmin(actor)) {
    if (role.code === ROLE_CODES.ADMIN) {
      throw new ForbiddenError('Seul un administrateur peut modifier le rôle ADMIN.');
    }
    if (requestedCodes.some((code) => PRIVILEGED_PERMISSION_CODES.has(code))) {
      throw new ForbiddenError(
        'Seul un administrateur peut accorder les permissions sensibles (roles:manage, users:write).'
      );
    }
  }

  const allPerms = await userRepo.findAllPermissions();
  const permByCode = new Map(allPerms.map((p) => [p.code, p.id]));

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
