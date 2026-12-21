import { Router } from 'express';
import { ensureFoundationSeeded } from '../../config/rbac.ts';
import { requireAuth } from '../../middleware/auth.ts';
import { ForbiddenError, UnauthorizedError, ValidationError } from '../../shared/errors.ts';
import { recordAuditEvent } from '../audit/audit.service.ts';
import * as userRepo from '../users/user.repository.ts';
import {
  localLoginSchema,
  localPasswordSchema,
  localSetupSchema,
  sessionAuditSchema,
  updateProfileSchema,
} from './auth.schema.ts';
import * as authService from './auth.service.ts';
import {
  hashLocalPassword,
  issueLocalSessionToken,
  verifyLocalPassword,
} from './local-auth.ts';

export const authRouter = Router();

authRouter.get('/mode', (_req, res) => {
  res.json({
    openTestAccess: process.env.OPEN_TEST_ACCESS === 'true',
    localSinglePcMode: process.env.LOCAL_SINGLE_PC_MODE === 'true',
    multiSchoolEnabled: false,
  });
});

authRouter.get('/local-status', async (_req, res, next) => {
  try {
    const localSinglePcMode = process.env.LOCAL_SINGLE_PC_MODE === 'true';
    if (!localSinglePcMode) {
      res.json({ localSinglePcMode: false, needsSetup: false });
      return;
    }
    await ensureFoundationSeeded();
    const credentialCount = await userRepo.countLocalCredentials();
    res.json({
      localSinglePcMode: true,
      needsSetup: credentialCount === 0,
    });
  } catch (error) {
    next(error);
  }
});

authRouter.post('/local-setup', async (req, res, next) => {
  try {
    if (process.env.LOCAL_SINGLE_PC_MODE !== 'true') {
      throw new ForbiddenError('L’authentification locale est désactivée sur cette instance.');
    }

    const parsed = localSetupSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError('Données de configuration invalides.', parsed.error.flatten());
    }

    const passwordHash = hashLocalPassword(parsed.data.password);
    const user = await userRepo.createLocalAdminWithCredentials({
      email: parsed.data.email,
      firstName: parsed.data.firstName,
      lastName: parsed.data.lastName,
      passwordHash,
    });

    await recordAuditEvent({
      actorUserId: user.id,
      actorEmail: user.email,
      action: 'BOOTSTRAP_ROLE_ASSIGNED',
      entityType: 'user',
      entityId: user.id,
      details: { email: user.email, roleCodes: user.roles.map((r) => r.code), mode: 'local' },
      ipAddress: req.ip,
    });
    await authService.logSessionEvent(user, 'AUTH_LOGIN', req.ip);

    const token = issueLocalSessionToken(user.id, user.email);
    res.status(201).json({ token, user });
  } catch (error) {
    next(error);
  }
});

authRouter.post('/local-login', async (req, res, next) => {
  try {
    if (process.env.LOCAL_SINGLE_PC_MODE !== 'true') {
      throw new ForbiddenError('L’authentification locale est désactivée sur cette instance.');
    }

    const parsed = localLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError('Identifiants invalides.', parsed.error.flatten());
    }

    await ensureFoundationSeeded();
    const record = await userRepo.findLocalCredentialByEmail(parsed.data.email);
    if (!record || !verifyLocalPassword(parsed.data.password, record.passwordHash)) {
      throw new UnauthorizedError('Adresse e-mail ou mot de passe incorrect.');
    }

    if (!record.user.isActive) {
      throw new ForbiddenError(
        'Ce compte est désactivé ou en attente d’activation par un administrateur.'
      );
    }

    await userRepo.recordUserLoginTimestamp(record.user.id);
    await authService.logSessionEvent(record.user, 'AUTH_LOGIN', req.ip);

    const refreshed = (await userRepo.findUserById(record.user.id)) ?? record.user;
    const token = issueLocalSessionToken(refreshed.id, refreshed.email);
    res.json({ token, user: refreshed });
  } catch (error) {
    next(error);
  }
});

authRouter.post('/local-password', requireAuth, async (req, res, next) => {
  try {
    if (process.env.LOCAL_SINGLE_PC_MODE !== 'true') {
      throw new ForbiddenError('L’authentification locale est désactivée sur cette instance.');
    }

    const parsed = localPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError('Mot de passe invalide.', parsed.error.flatten());
    }

    const currentUser = req.currentUser!;
    const existingCred = await userRepo.findLocalCredentialByEmail(currentUser.email);
    if (existingCred) {
      if (
        !parsed.data.currentPassword ||
        !verifyLocalPassword(parsed.data.currentPassword, existingCred.passwordHash)
      ) {
        throw new UnauthorizedError('Mot de passe actuel incorrect.');
      }
    }

    const nextHash = hashLocalPassword(parsed.data.newPassword);
    await userRepo.upsertLocalCredential(currentUser.id, nextHash);
    await recordAuditEvent({
      actorUserId: currentUser.id,
      actorEmail: currentUser.email,
      action: 'LOCAL_PASSWORD_CHANGED',
      entityType: 'user',
      entityId: currentUser.id,
      ipAddress: req.ip,
    });

    res.status(204).send();
  } catch (error) {
    next(error);
  }
});

authRouter.get('/me', requireAuth, async (req, res) => {
  res.json({ user: req.currentUser });
});

authRouter.patch('/me', requireAuth, async (req, res, next) => {
  try {
    const parsed = updateProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError('Données de profil invalides.', parsed.error.flatten());
    }
    const updated = await authService.updateOwnProfile(
      req.currentUser!.id,
      parsed.data,
      req.ip
    );
    res.json({ user: updated });
  } catch (error) {
    next(error);
  }
});

authRouter.post('/session-audit', requireAuth, async (req, res, next) => {
  try {
    const parsed = sessionAuditSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError('Événement d’audit de session invalide.', parsed.error.flatten());
    }
    await authService.logSessionEvent(req.currentUser!, parsed.data.event, req.ip);
    res.status(204).send();
  } catch (error) {
    next(error);
  }
});
