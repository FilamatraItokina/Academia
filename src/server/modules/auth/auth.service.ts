import { UnauthorizedError, ValidationError } from '../../shared/errors.ts';
import { recordAuditEvent } from '../audit/audit.service.ts';
import * as userRepo from '../users/user.repository.ts';
import type { UserWithRoles } from '../users/user.types.ts';
import type { ChangePasswordInput, UpdateProfileInput } from './auth.schema.ts';
import {
  hashLocalPassword,
  issueLocalSessionToken,
  persistRevokedSessionJti,
  validatePasswordStrength,
  verifyLocalPassword,
} from './local-auth.ts';

export async function updateOwnProfile(
  userId: number,
  input: UpdateProfileInput,
  ipAddress?: string | null
): Promise<UserWithRoles> {
  const updated = await userRepo.updateUserWithRoles(userId, {
    firstName: input.firstName,
    lastName: input.lastName,
    phone: input.phone ?? null,
  });

  await recordAuditEvent({
    actorUserId: updated.id,
    actorEmail: updated.email,
    action: 'PROFILE_UPDATED',
    entityType: 'user',
    entityId: updated.id,
    details: { firstName: updated.firstName, lastName: updated.lastName },
    ipAddress,
  });

  return updated;
}

export async function changeOwnPassword(
  user: UserWithRoles,
  input: ChangePasswordInput,
  ipAddress?: string | null
): Promise<{ token: string; user: UserWithRoles }> {
  const currentHash = await userRepo.getLocalPasswordHashByUserId(user.id);
  if (!currentHash || !verifyLocalPassword(input.currentPassword, currentHash)) {
    throw new UnauthorizedError('Mot de passe actuel incorrect.');
  }

  const strengthError = validatePasswordStrength(input.newPassword);
  if (strengthError) {
    throw new ValidationError(strengthError);
  }
  if (input.currentPassword === input.newPassword) {
    throw new ValidationError('Le nouveau mot de passe doit être différent de l’actuel.');
  }

  const newHash = hashLocalPassword(input.newPassword);
  const nextVersion = await userRepo.updateLocalCredentialAndRevokeSessions(user.id, newHash);
  const token = issueLocalSessionToken(user.id, user.email, nextVersion);

  await recordAuditEvent({
    actorUserId: user.id,
    actorEmail: user.email,
    action: 'PASSWORD_CHANGED',
    entityType: 'user',
    entityId: user.id,
    details: { sessionsRevoked: true },
    ipAddress,
  });

  return { token, user };
}

export async function logoutSession(
  user: UserWithRoles,
  sessionJti?: string,
  sessionExp?: number,
  ipAddress?: string | null
): Promise<void> {
  if (sessionJti && sessionExp) {
    await persistRevokedSessionJti(sessionJti, sessionExp, user.id);
  }
  await recordAuditEvent({
    actorUserId: user.id,
    actorEmail: user.email,
    action: 'AUTH_LOGOUT',
    entityType: 'session',
    entityId: user.id,
    ipAddress,
  });
}

export async function logSessionEvent(
  user: UserWithRoles,
  action: 'AUTH_LOGIN' | 'AUTH_LOGOUT',
  ipAddress?: string | null
): Promise<void> {
  await recordAuditEvent({
    actorUserId: user.id,
    actorEmail: user.email,
    action,
    entityType: 'session',
    entityId: user.id,
    ipAddress,
  });
}
