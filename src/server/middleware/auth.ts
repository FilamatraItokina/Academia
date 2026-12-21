import { eq } from 'drizzle-orm';
import type { NextFunction, Request, Response } from 'express';
import { db } from '../../db/index.ts';
import { schools } from '../../db/schema.ts';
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
import { handleIdempotency } from './idempotency.ts';

declare global {
  namespace Express {
    interface Request {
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

    // Les anciennes sessions school.* restent temporairement lisibles, mais
    // toutes les données sont désormais dans l'unique base SQLite locale.
    if (isSchoolSessionToken(token)) {
      const payload = verifySchoolSessionToken(token);
      if (!payload) {
        throw new UnauthorizedError('Session expirée ou jeton invalide.');
      }

      const [schoolRow] = await db
        .select()
        .from(schools)
        .where(eq(schools.id, payload.schoolId))
        .limit(1);

      if (!schoolRow || !schoolRow.isActive) {
        throw new ForbiddenError('Établissement introuvable ou désactivé.');
      }

      const user = await userRepo.findUserById(payload.userId);
      if (!user || user.email.toLowerCase() !== payload.email) {
        throw new UnauthorizedError('Compte utilisateur introuvable.');
      }
      if (!user.isActive) {
        throw new ForbiddenError('Ce compte utilisateur est désactivé.');
      }

      req.schoolId = schoolRow.id;
      req.currentSchool = {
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
      req.currentUser = user;
    } else if (isLocalSessionToken(token)) {
      // L'authentification locale est le mécanisme standard, pas un mode optionnel.
      const payload = verifyLocalSessionToken(token);
      if (!payload) {
        throw new UnauthorizedError('Session expirée ou jeton invalide.');
      }

      const user = await userRepo.findUserById(payload.userId);
      if (!user || user.email.toLowerCase() !== payload.email) {
        throw new UnauthorizedError('Compte utilisateur introuvable ou invalide.');
      }
      if (!user.isActive) {
        throw new ForbiddenError('Ce compte utilisateur est désactivé.');
      }
      req.currentUser = user;
    } else {
      throw new UnauthorizedError(
        'Jeton invalide. Academia utilise exclusivement les comptes locaux de cette installation.'
      );
    }

    const replayed = await handleIdempotency(req, res, next);
    if (!replayed) next();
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
