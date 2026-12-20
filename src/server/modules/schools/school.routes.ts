import { eq } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { db, registryDb, runWithSchoolDatabase } from '../../../db/index.ts';
import { roles, schools, schoolSettings, userRoles, users } from '../../../db/schema.ts';
import { ensureFoundationSeeded, ROLE_CODES } from '../../config/rbac.ts';
import { requireAuth, requirePermission } from '../../middleware/auth.ts';
import {
  AppError,
  ConflictError,
  ForbiddenError,
  UnauthorizedError,
  ValidationError,
} from '../../shared/errors.ts';
import { recordAuditEvent } from '../audit/audit.service.ts';
import {
  hashLocalPassword,
  issueSchoolDeviceToken,
  issueSchoolSessionToken,
  readSchoolDeviceToken,
  schoolDeviceTokenMatchesPassword,
  verifyLocalPassword,
} from '../auth/local-auth.ts';
import * as userRepo from '../users/user.repository.ts';

export function normalizeSchoolName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

const DATA_IMAGE_ICON_REGEX = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const MAX_APP_ICON_URL_LENGTH = 350_000;

export function isValidAppIconUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (trimmed.length > MAX_APP_ICON_URL_LENGTH) return false;
  if (DATA_IMAGE_ICON_REGEX.test(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export interface SchoolSummary {
  id: number;
  name: string;
  appName: string;
  appIconUrl: string;
  schoolType: string;
  academicSystem: string;
  gradingScale: number;
  currency: string;
  address: string;
  phone: string;
  email: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

function toSchoolSummary(row: typeof schools.$inferSelect): SchoolSummary {
  return {
    id: row.id,
    name: row.name,
    appName: row.appName || row.name,
    appIconUrl: row.appIconUrl || '',
    schoolType: row.schoolType,
    academicSystem: row.academicSystem,
    gradingScale: row.gradingScale,
    currency: row.currency,
    address: row.address,
    phone: row.phone,
    email: row.email,
    isActive: row.isActive,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

const appIconUrlSchema = z
  .string()
  .trim()
  .default('')
  .refine(isValidAppIconUrl, {
    message:
      'Icône invalide : utilisez une image PNG, JPEG, WebP ou GIF (max. ~250 Ko) ou une URL HTTPS.',
  });

const registerSchoolSchema = z.object({
  name: z.string().trim().min(2, 'Nom de l’établissement requis (min. 2 caractères).').max(140),
  appName: z.string().trim().max(60, 'Le nom de l’application doit faire au maximum 60 caractères.').default(''),
  appIconUrl: appIconUrlSchema,
  schoolType: z.enum(['COLLEGE', 'LYCEE', 'LYCEE_COLLEGE']).default('LYCEE_COLLEGE'),
  academicSystem: z.enum(['TRIMESTER', 'SEMESTER']).default('TRIMESTER'),
  gradingScale: z.coerce.number().int().min(10).max(100).default(20),
  currency: z.string().trim().min(3).max(6).default('EUR'),
  address: z.string().trim().max(250).default(''),
  phone: z.string().trim().max(40).default(''),
  email: z.union([z.string().trim().email('Adresse e-mail de l’école invalide.'), z.literal('')]).default(''),
  adminFirstName: z.string().trim().min(1, 'Prénom du responsable requis.').max(80).default('Admin'),
  adminLastName: z.string().trim().min(1, 'Nom du responsable requis.').max(80).default('Établissement'),
  adminEmail: z.string().trim().email('Adresse e-mail du responsable invalide.').max(160),
  password: z.string().min(8, 'Le mot de passe doit contenir au moins 8 caractères.').max(128),
});

const updateBrandingSchema = z.object({
  appName: z.string().trim().max(60, 'Le nom de l’application doit faire au maximum 60 caractères.').default(''),
  appIconUrl: appIconUrlSchema,
});

const loginSchoolSchema = z.object({
  name: z.string().trim().min(1, 'Nom exact de l’école requis.').max(140),
  password: z.string().min(1, 'Mot de passe requis.').max(128),
});

const roleLoginSchema = z.object({
  deviceToken: z.string().min(1, 'Ce poste n’est lié à aucune école.').max(2048),
  email: z.string().trim().email('Adresse e-mail invalide.').max(254),
  password: z.string().min(1, 'Mot de passe requis.').max(128),
});

const SCHOOL_DEVICE_REVOKED_CODE = 'SCHOOL_DEVICE_REVOKED';

const changeSchoolPasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Mot de passe actuel requis.').max(128),
  newPassword: z.string().min(8, 'Le nouveau mot de passe doit contenir au moins 8 caractères.').max(128),
});

export const schoolsRouter = Router();

schoolsRouter.post('/register', async (req, res, next) => {
  try {
    const parsed = registerSchoolSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError('Informations d’inscription invalides.', parsed.error.flatten());
    }

    const data = parsed.data;
    const displayName = data.name.trim().replace(/\s+/g, ' ');
    const normalizedName = normalizeSchoolName(displayName);

    const existing = await registryDb
      .select({ id: schools.id })
      .from(schools)
      .where(eq(schools.normalizedName, normalizedName))
      .limit(1);

    if (existing.length > 0) {
      throw new ConflictError(
        'Une école portant ce nom est déjà inscrite. Utilisez l’onglet « Accéder à mon école » avec votre mot de passe.'
      );
    }

    const passwordHash = hashLocalPassword(data.password);
    const resolvedAppName = data.appName.trim().replace(/\s+/g, ' ') || displayName;
    const [schoolRow] = await registryDb
      .insert(schools)
      .values({
        name: displayName,
        normalizedName,
        passwordHash,
        appName: resolvedAppName,
        appIconUrl: data.appIconUrl.trim(),
        schoolType: data.schoolType,
        academicSystem: data.academicSystem,
        gradingScale: data.gradingScale,
        currency: data.currency.toUpperCase(),
        address: data.address,
        phone: data.phone,
        email: data.email,
        isActive: true,
      })
      .returning();

    const { user } = await runWithSchoolDatabase(schoolRow.id, async () => {
      await ensureFoundationSeeded();

      const existingSettings = await db.select().from(schoolSettings).limit(1);
      if (existingSettings.length > 0) {
        await db
          .update(schoolSettings)
          .set({
            schoolName: displayName,
            schoolType: data.schoolType,
            academicSystem: data.academicSystem,
            gradingScale: data.gradingScale,
            currency: data.currency.toUpperCase(),
            address: data.address,
            phone: data.phone,
            email: data.email,
            updatedAt: new Date(),
          })
          .where(eq(schoolSettings.id, existingSettings[0].id));
      } else {
        await db.insert(schoolSettings).values({
          schoolName: displayName,
          schoolType: data.schoolType,
          academicSystem: data.academicSystem,
          gradingScale: data.gradingScale,
          currency: data.currency.toUpperCase(),
          address: data.address,
          phone: data.phone,
          email: data.email,
        });
      }

      const createdUser = await userRepo.createLocalAdminWithCredentials({
        email: data.adminEmail,
        firstName: data.adminFirstName,
        lastName: data.adminLastName,
        passwordHash,
      });

      await recordAuditEvent({
        actorUserId: createdUser.id,
        actorEmail: createdUser.email,
        action: 'SCHOOL_REGISTERED',
        entityType: 'school',
        entityId: schoolRow.id,
        details: { schoolName: displayName, schoolId: schoolRow.id },
        ipAddress: req.ip,
      });

      return { user: createdUser };
    });

    const token = issueSchoolSessionToken({
      userId: user.id,
      email: user.email,
      schoolId: schoolRow.id,
      schoolName: schoolRow.name,
    });

    res.status(201).json({
      token,
      deviceToken: issueSchoolDeviceToken(schoolRow.id, schoolRow.passwordHash),
      user,
      school: toSchoolSummary(schoolRow),
    });
  } catch (error) {
    next(error);
  }
});

schoolsRouter.post('/login', async (req, res, next) => {
  try {
    const parsed = loginSchoolSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError('Identifiants invalides.', parsed.error.flatten());
    }

    const normalizedName = normalizeSchoolName(parsed.data.name);
    const [schoolRow] = await registryDb
      .select()
      .from(schools)
      .where(eq(schools.normalizedName, normalizedName))
      .limit(1);

    if (!schoolRow || !verifyLocalPassword(parsed.data.password, schoolRow.passwordHash)) {
      throw new UnauthorizedError('Nom d’école ou mot de passe incorrect.');
    }

    if (!schoolRow.isActive) {
      throw new ForbiddenError('Cet établissement est temporairement désactivé.');
    }

    const user = await runWithSchoolDatabase(schoolRow.id, async () => {
      await ensureFoundationSeeded();

      const adminRoleRows = await db
        .select({ id: roles.id })
        .from(roles)
        .where(eq(roles.code, ROLE_CODES.ADMIN))
        .limit(1);

      let targetUserId: number | null = null;
      if (adminRoleRows.length > 0) {
        const adminMappings = await db
          .select({ userId: userRoles.userId })
          .from(userRoles)
          .innerJoin(users, eq(userRoles.userId, users.id))
          .where(eq(userRoles.roleId, adminRoleRows[0].id))
          .limit(5);
        for (const mapping of adminMappings) {
          const candidate = await userRepo.findUserById(mapping.userId);
          if (candidate?.isActive) {
            targetUserId = candidate.id;
            break;
          }
        }
      }

      if (!targetUserId) {
        const fallbackRows = await db.select().from(users).limit(1);
        targetUserId = fallbackRows[0]?.id ?? null;
      }

      if (!targetUserId) {
        throw new UnauthorizedError('Aucun compte administrateur actif pour cet établissement.');
      }

      await userRepo.recordUserLoginTimestamp(targetUserId);
      const hydrated = await userRepo.findUserById(targetUserId);
      if (!hydrated) {
        throw new UnauthorizedError('Compte utilisateur introuvable.');
      }

      await recordAuditEvent({
        actorUserId: hydrated.id,
        actorEmail: hydrated.email,
        action: 'AUTH_LOGIN',
        entityType: 'school',
        entityId: schoolRow.id,
        details: { schoolName: schoolRow.name, mode: 'school_password' },
        ipAddress: req.ip,
      });

      return hydrated;
    });

    const token = issueSchoolSessionToken({
      userId: user.id,
      email: user.email,
      schoolId: schoolRow.id,
      schoolName: schoolRow.name,
    });

    res.json({
      token,
      deviceToken: issueSchoolDeviceToken(schoolRow.id, schoolRow.passwordHash),
      user,
      school: toSchoolSummary(schoolRow),
    });
  } catch (error) {
    next(error);
  }
});

schoolsRouter.post('/role-login', async (req, res, next) => {
  try {
    const parsed = roleLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError('Identifiants invalides.', parsed.error.flatten());
    }

    const device = readSchoolDeviceToken(parsed.data.deviceToken);
    const [schoolRow] = device
      ? await registryDb.select().from(schools).where(eq(schools.id, device.schoolId)).limit(1)
      : [];
    if (
      !device ||
      !schoolRow ||
      !schoolDeviceTokenMatchesPassword(device.fingerprint, schoolRow.passwordHash)
    ) {
      throw new AppError(
        'Ce poste n’est plus autorisé pour cette école. Reconnectez l’école avec son mot de passe.',
        401,
        SCHOOL_DEVICE_REVOKED_CODE
      );
    }
    if (!schoolRow.isActive) {
      throw new ForbiddenError('Cet établissement est temporairement désactivé.');
    }

    const user = await runWithSchoolDatabase(schoolRow.id, async () => {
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
      await recordAuditEvent({
        actorUserId: record.user.id,
        actorEmail: record.user.email,
        action: 'AUTH_LOGIN',
        entityType: 'school',
        entityId: schoolRow.id,
        details: { schoolName: schoolRow.name, mode: 'school_role_password' },
        ipAddress: req.ip,
      });
      return (await userRepo.findUserById(record.user.id)) ?? record.user;
    });

    const token = issueSchoolSessionToken({
      userId: user.id,
      email: user.email,
      schoolId: schoolRow.id,
      schoolName: schoolRow.name,
    });

    res.json({
      token,
      user,
      school: toSchoolSummary(schoolRow),
    });
  } catch (error) {
    next(error);
  }
});

schoolsRouter.get('/current', requireAuth, async (req, res, next) => {
  try {
    if (!req.currentSchool) {
      res.json({ school: null });
      return;
    }
    res.json({ school: req.currentSchool });
  } catch (error) {
    next(error);
  }
});

schoolsRouter.patch(
  '/branding',
  requireAuth,
  requirePermission('settings:manage'),
  async (req, res, next) => {
    try {
      if (!req.schoolId) {
        throw new ValidationError('Aucune session multi-écoles active.');
      }
      const parsed = updateBrandingSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Identité visuelle invalide.', parsed.error.flatten());
      }

      const [existing] = await registryDb
        .select()
        .from(schools)
        .where(eq(schools.id, req.schoolId))
        .limit(1);

      if (!existing) {
        throw new UnauthorizedError('Établissement introuvable.');
      }

      const nextAppName =
        parsed.data.appName.trim().replace(/\s+/g, ' ') || existing.name;
      const nextAppIconUrl = parsed.data.appIconUrl.trim();

      const [updated] = await registryDb
        .update(schools)
        .set({
          appName: nextAppName,
          appIconUrl: nextAppIconUrl,
          updatedAt: new Date(),
        })
        .where(eq(schools.id, existing.id))
        .returning();

      await recordAuditEvent({
        actorUserId: req.currentUser!.id,
        actorEmail: req.currentUser!.email,
        action: 'SCHOOL_BRANDING_UPDATED',
        entityType: 'school',
        entityId: existing.id,
        details: { appName: nextAppName, hasCustomIcon: Boolean(nextAppIconUrl) },
        ipAddress: req.ip,
      });

      res.json({ school: toSchoolSummary(updated) });
    } catch (error) {
      next(error);
    }
  }
);

schoolsRouter.post(
  '/password',
  requireAuth,
  requirePermission('settings:manage'),
  async (req, res, next) => {
    try {
      if (!req.schoolId) {
        throw new ValidationError('Aucune session multi-écoles active.');
      }
      const parsed = changeSchoolPasswordSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Mot de passe invalide.', parsed.error.flatten());
      }

      const [schoolRow] = await registryDb
        .select()
        .from(schools)
        .where(eq(schools.id, req.schoolId))
        .limit(1);

      if (!schoolRow || !verifyLocalPassword(parsed.data.currentPassword, schoolRow.passwordHash)) {
        throw new UnauthorizedError('Mot de passe actuel incorrect.');
      }

      const nextHash = hashLocalPassword(parsed.data.newPassword);
      await registryDb
        .update(schools)
        .set({ passwordHash: nextHash, updatedAt: new Date() })
        .where(eq(schools.id, schoolRow.id));

      // Accounts still using the school password (e.g. the founding administrator) follow the rotation.
      await runWithSchoolDatabase(schoolRow.id, async () => {
        for (const credential of await userRepo.listLocalCredentials()) {
          if (verifyLocalPassword(parsed.data.currentPassword, credential.passwordHash)) {
            await userRepo.upsertLocalCredential(credential.userId, nextHash);
          }
        }
      });

      await recordAuditEvent({
        actorUserId: req.currentUser!.id,
        actorEmail: req.currentUser!.email,
        action: 'SCHOOL_PASSWORD_CHANGED',
        entityType: 'school',
        entityId: schoolRow.id,
        ipAddress: req.ip,
      });

      res.status(204).send();
    } catch (error) {
      next(error);
    }
  }
);
