import { eq } from 'drizzle-orm';
import { Router } from 'express';
import { db } from '../../../db/index.ts';
import { userAccessScopes, users } from '../../../db/schema.ts';
import { getUserRawAccessScopes } from '../../middleware/accessScope.ts';
import { requireAuth, requirePermission } from '../../middleware/auth.ts';
import { ForbiddenError, NotFoundError, ValidationError } from '../../shared/errors.ts';
import { recordAuditEvent } from '../audit/audit.service.ts';
import {
  createUserSchema,
  listUsersQuerySchema,
  setUserLocalPasswordSchema,
  updateRolePermissionsSchema,
  updateUserAvatarSchema,
  updateUserSchema,
  updateUserScopesSchema,
} from './user.schema.ts';
import * as userService from './user.service.ts';

export const usersRouter = Router();
export const rolesRouter = Router();

usersRouter.get(
  '/',
  requireAuth,
  requirePermission('users:read'),
  async (req, res, next) => {
    try {
      const parsed = listUsersQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new ValidationError('Paramètres de recherche invalides.', parsed.error.flatten());
      }
      const result = await userService.listUsers(parsed.data);
      res.json(result);
    } catch (error) {
      next(error);
    }
  }
);

usersRouter.post(
  '/',
  requireAuth,
  requirePermission('users:write'),
  async (req, res, next) => {
    try {
      const parsed = createUserSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Données utilisateur invalides.', parsed.error.flatten());
      }
      const created = await userService.createUser(parsed.data, {
        id: req.currentUser!.id,
        email: req.currentUser!.email,
        roleCodes: req.currentUser!.roles.map((r) => r.code),
        ipAddress: req.ip,
      });
      res.status(201).json(created);
    } catch (error) {
      next(error);
    }
  }
);

usersRouter.get(
  '/:id',
  requireAuth,
  requirePermission('users:read'),
  async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        throw new ValidationError('Identifiant utilisateur invalide.');
      }
      const user = await userService.getUserById(id);
      res.json(user);
    } catch (error) {
      next(error);
    }
  }
);

usersRouter.patch(
  '/:id',
  requireAuth,
  requirePermission('users:write'),
  async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        throw new ValidationError('Identifiant utilisateur invalide.');
      }
      const parsed = updateUserSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Données de mise à jour invalides.', parsed.error.flatten());
      }
      const updated = await userService.updateUser(id, parsed.data, {
        id: req.currentUser!.id,
        email: req.currentUser!.email,
        roleCodes: req.currentUser!.roles.map((r) => r.code),
        ipAddress: req.ip,
      });
      res.json(updated);
    } catch (error) {
      next(error);
    }
  }
);

usersRouter.delete(
  '/:id',
  requireAuth,
  requirePermission('users:write'),
  async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        throw new ValidationError('Identifiant utilisateur invalide.');
      }
      await userService.deleteUser(id, {
        id: req.currentUser!.id,
        email: req.currentUser!.email,
        roleCodes: req.currentUser!.roles.map((r) => r.code),
        ipAddress: req.ip,
      });
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  }
);

usersRouter.put(
  '/:id/local-password',
  requireAuth,
  requirePermission('users:write'),
  async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        throw new ValidationError('Identifiant utilisateur invalide.');
      }
      const parsed = setUserLocalPasswordSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Mot de passe local invalide.', parsed.error.flatten());
      }
      await userService.setUserLocalPassword(id, parsed.data.password, {
        id: req.currentUser!.id,
        email: req.currentUser!.email,
        roleCodes: req.currentUser!.roles.map((r) => r.code),
        ipAddress: req.ip,
      });
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  }
);

// Upload/update user profile photo (self or users:write)
usersRouter.patch('/:id/avatar', requireAuth, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new ValidationError('Identifiant utilisateur invalide.');
    const isSelf = req.currentUser!.id === id;
    const canManage = req.currentUser!.permissions.includes('users:write');
    if (!isSelf && !canManage) {
      throw new ForbiddenError('Vous ne pouvez modifier que votre propre photo de profil.');
    }
    const parsed = updateUserAvatarSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError('Photo invalide.', parsed.error.flatten());
    }
    const [updated] = await db
      .update(users)
      .set({ avatarUrl: parsed.data.avatarUrl, updatedAt: new Date() })
      .where(eq(users.id, id))
      .returning({ id: users.id, avatarUrl: users.avatarUrl });
    if (!updated) throw new NotFoundError('Utilisateur introuvable.');
    await recordAuditEvent({
      actorUserId: req.currentUser!.id,
      actorEmail: req.currentUser!.email,
      action: 'USER_AVATAR_UPDATED',
      entityType: 'user',
      entityId: String(id),
      ipAddress: req.ip,
    });
    res.json(updated);
  } catch (error) {
    next(error);
  }
});

// Delete user profile photo (self or users:write)
usersRouter.delete('/:id/avatar', requireAuth, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new ValidationError('Identifiant utilisateur invalide.');
    const isSelf = req.currentUser!.id === id;
    const canManage = req.currentUser!.permissions.includes('users:write');
    if (!isSelf && !canManage) {
      throw new ForbiddenError('Vous ne pouvez supprimer que votre propre photo de profil.');
    }
    const [updated] = await db
      .update(users)
      .set({ avatarUrl: null, updatedAt: new Date() })
      .where(eq(users.id, id))
      .returning({ id: users.id, avatarUrl: users.avatarUrl });
    if (!updated) throw new NotFoundError('Utilisateur introuvable.');
    res.json(updated);
  } catch (error) {
    next(error);
  }
});

// Scoped RBAC access scopes (CYCLE | LEVEL | CLASS)
usersRouter.get('/:id/scopes', requireAuth, requirePermission('users:read'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new ValidationError('Identifiant utilisateur invalide.');
    const scopes = await getUserRawAccessScopes(id);
    res.json({ userId: id, scopes });
  } catch (error) {
    next(error);
  }
});

usersRouter.put('/:id/scopes', requireAuth, requirePermission('roles:manage'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new ValidationError('Identifiant utilisateur invalide.');
    const parsed = updateUserScopesSchema.safeParse(req.body);
    if (!parsed.success) throw new ValidationError('Périmètres invalides.', parsed.error.flatten());

    const [target] = await db.select({ id: users.id }).from(users).where(eq(users.id, id)).limit(1);
    if (!target) throw new NotFoundError('Utilisateur introuvable.');

    await db.delete(userAccessScopes).where(eq(userAccessScopes.userId, id));
    const unique = new Map<string, { scopeType: string; scopeValue: string }>();
    for (const s of parsed.data.scopes) {
      const normalizedVal = s.scopeType === 'CYCLE' ? s.scopeValue.toUpperCase() : s.scopeValue;
      unique.set(`${s.scopeType}:${normalizedVal}`, { scopeType: s.scopeType, scopeValue: normalizedVal });
    }
    if (unique.size > 0) {
      await db.insert(userAccessScopes).values(
        Array.from(unique.values()).map((s) => ({
          userId: id,
          scopeType: s.scopeType,
          scopeValue: s.scopeValue,
        }))
      );
    }

    await recordAuditEvent({
      actorUserId: req.currentUser!.id,
      actorEmail: req.currentUser!.email,
      action: 'USER_ACCESS_SCOPES_UPDATED',
      entityType: 'user',
      entityId: String(id),
      details: { scopesCount: unique.size, scopes: Array.from(unique.values()) },
      ipAddress: req.ip,
    });

    const saved = await getUserRawAccessScopes(id);
    res.json({ userId: id, scopes: saved });
  } catch (error) {
    next(error);
  }
});

rolesRouter.get(
  '/',
  requireAuth,
  requirePermission('roles:read'),
  async (_req, res, next) => {
    try {
      const roles = await userService.listRoles();
      res.json({ items: roles });
    } catch (error) {
      next(error);
    }
  }
);

rolesRouter.get(
  '/permissions',
  requireAuth,
  requirePermission('roles:read'),
  async (_req, res, next) => {
    try {
      const perms = await userService.listPermissions();
      res.json({ items: perms });
    } catch (error) {
      next(error);
    }
  }
);

rolesRouter.put(
  '/:id/permissions',
  requireAuth,
  requirePermission('roles:manage'),
  async (req, res, next) => {
    try {
      const roleId = Number(req.params.id);
      if (!Number.isInteger(roleId) || roleId <= 0) {
        throw new ValidationError('Identifiant de rôle invalide.');
      }
      const parsed = updateRolePermissionsSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Liste de permissions invalide.', parsed.error.flatten());
      }
      const permissions = await userService.updateRolePermissions(roleId, parsed.data, {
        id: req.currentUser!.id,
        email: req.currentUser!.email,
        roleCodes: req.currentUser!.roles.map((r) => r.code),
        ipAddress: req.ip,
      });
      res.json({ roleId, permissionCodes: permissions });
    } catch (error) {
      next(error);
    }
  }
);
