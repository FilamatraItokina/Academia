import { eq } from 'drizzle-orm';
import type { NextFunction, Request, Response } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { registryDb, runWithSchoolDatabase } from '../../db/index.ts';
import { schools } from '../../db/schema.ts';
import { adminAuth } from '../../lib/firebase-admin.ts';
import { recordAuditEvent } from '../modules/audit/audit.service.ts';
import {
  isLocalSessionToken,
  isSchoolSessionToken,
  verifyLocalSessionToken,
  verifySchoolSessionToken,
} from '../modules/auth/local-auth.ts';
import type { SchoolSummary } from '../modules/schools/school.routes.ts';
import * as userRepo from '../modules/users/user.repository.ts';
import type { UserWithRoles } from '../modules/users/user.types.ts';
import { ForbiddenError, UnauthorizedError } from '../shared/errors.ts';
import { isSafeHttpsImageUrl } from '../shared/sanitize.ts';
import { handleIdempotency } from './idempotency.ts';

declare global {
  namespace Express {
    interface Request {
      firebaseUser?: DecodedIdToken;
      currentUser?: UserWithRoles;
      schoolId?: number;
      currentSchool?: SchoolSummary;
    }
  }
}

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedError('Jeton d’authentification manquant.');
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      throw new UnauthorizedError('Jeton d’authentification invalide.');
    }

    // Multi-school session token: strictly isolates the entire request into schoolId's DB
    if (isSchoolSessionToken(token)) {
      const schoolPayload = verifySchoolSessionToken(token);
      if (!schoolPayload) {
        throw new UnauthorizedError('Session expirée ou jeton invalide.');
      }

      const [schoolRow] = await registryDb
        .select()
        .from(schools)
        .where(eq(schools.id, schoolPayload.schoolId))
        .limit(1);

      if (!schoolRow || !schoolRow.isActive) {
        throw new ForbiddenError('Établissement introuvable ou désactivé.');
      }

      const schoolSummary: SchoolSummary = {
        id: schoolRow.id,
        name: schoolRow.name,
        appName: schoolRow.appName || schoolRow.name,
        appIconUrl: schoolRow.appIconUrl || '',
        schoolType: schoolRow.schoolType,
        academicSystem: schoolRow.academicSystem,
        gradingScale: schoolRow.gradingScale,
        currency: schoolRow.currency,
        address: schoolRow.address,
        phone: schoolRow.phone,
        email: schoolRow.email,
        isActive: schoolRow.isActive,
        createdAt: schoolRow.createdAt,
        updatedAt: schoolRow.updatedAt,
      };

      await runWithSchoolDatabase(schoolRow.id, async () => {
        const schoolUser = await userRepo.findUserById(schoolPayload.userId);
        if (!schoolUser || schoolUser.email.toLowerCase() !== schoolPayload.email) {
          next(new UnauthorizedError('Compte utilisateur introuvable pour cette école.'));
          return;
        }
        if (!schoolUser.isActive) {
          next(
            new ForbiddenError(
              'Ce compte est désactivé ou en attente d’activation par un administrateur.'
            )
          );
          return;
        }

        req.schoolId = schoolRow.id;
        req.currentSchool = schoolSummary;
        req.currentUser = schoolUser;

        const replayed = await handleIdempotency(req, res, next);
        if (!replayed) {
          next();
        }
      });
      return;
    }

    if (process.env.LOCAL_SINGLE_PC_MODE === 'true' && isLocalSessionToken(token)) {
      const localPayload = verifyLocalSessionToken(token);
      if (!localPayload) {
        throw new UnauthorizedError('Session locale expirée ou jeton invalide.');
      }

      const localUser = await userRepo.findUserById(localPayload.userId);
      if (!localUser || localUser.email.toLowerCase() !== localPayload.email) {
        throw new UnauthorizedError('Compte local introuvable ou invalide.');
      }
      if (!localUser.isActive) {
        throw new ForbiddenError(
          'Ce compte est désactivé ou en attente d’activation par un administrateur.'
        );
      }

      req.currentUser = localUser;
      const replayed = await handleIdempotency(req, res, next);
      if (!replayed) {
        next();
      }
      return;
    }

    if (!adminAuth) {
      throw new UnauthorizedError('Authentification distante indisponible en mode hors ligne.');
    }

    let decoded: DecodedIdToken;
    try {
      decoded = await adminAuth.verifyIdToken(token);
    } catch {
      throw new UnauthorizedError('Session expirée ou jeton invalide.');
    }

    if (!decoded.email || decoded.email_verified !== true) {
      throw new UnauthorizedError(
        'Le compte authentifié doit disposer d’une adresse e-mail vérifiée.'
      );
    }

    const safeAvatarUrl =
      decoded.picture && isSafeHttpsImageUrl(decoded.picture) ? decoded.picture : undefined;

    const { user, isNewBootstrapUser } = await userRepo.syncFirebaseUser({
      uid: decoded.uid,
      email: decoded.email,
      displayName: decoded.name,
      avatarUrl: safeAvatarUrl,
    });

    if (isNewBootstrapUser) {
      await recordAuditEvent({
        actorUserId: user.id,
        actorEmail: user.email,
        action: 'BOOTSTRAP_ROLE_ASSIGNED',
        entityType: 'user',
        entityId: user.id,
        details: { email: user.email, roleCodes: user.roles.map((role) => role.code) },
        ipAddress: req.ip,
      });
    }

    if (!user.isActive) {
      throw new ForbiddenError(
        'Ce compte est désactivé ou en attente d’activation par un administrateur.'
      );
    }

    req.firebaseUser = decoded;
    req.currentUser = user;
    const replayed = await handleIdempotency(req, res, next);
    if (!replayed) {
      next();
    }
  } catch (error) {
    next(error);
  }
}

export function hasPermission(user: UserWithRoles, permissionCode: string): boolean {
  return user.permissions.includes(permissionCode);
}

export function requirePermission(permissionCode: string) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.currentUser) {
      next(new UnauthorizedError());
      return;
    }
    if (!hasPermission(req.currentUser, permissionCode)) {
      next(
        new ForbiddenError(
          `Permission requise (${permissionCode}) pour effectuer cette action.`
        )
      );
      return;
    }
    next();
  };
}
