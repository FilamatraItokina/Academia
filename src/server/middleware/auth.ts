import type { NextFunction, Request, Response } from 'express';
import {
  isLocalSessionToken,
  verifyLocalSessionToken,
} from '../modules/auth/local-auth.ts';
import * as userRepo from '../modules/users/user.repository.ts';
import type { UserWithRoles } from '../modules/users/user.types.ts';
import { ForbiddenError, UnauthorizedError } from '../shared/errors.ts';
import { handleIdempotency } from './idempotency.ts';

declare global {
  namespace Express {
    interface Request {
      currentUser?: UserWithRoles;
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
    if (!token || !isLocalSessionToken(token)) {
      throw new UnauthorizedError('Session invalide. Connectez-vous avec votre compte utilisateur.');
    }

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
