import { and, asc, eq, lt } from 'drizzle-orm';
import { createHmac, randomBytes } from 'node:crypto';
import { ipKeyGenerator } from 'express-rate-limit';
import { Router } from 'express';
import { z } from 'zod';
import { db, initializeSqliteDatabase } from '../../../db/index.ts';
import { auditLogs, loginAttempts, schools, schoolSettings } from '../../../db/schema.ts';
import { ensureFoundationSeeded, ROLE_CODES } from '../../config/rbac.ts';
import { requireAuth, requirePermission } from '../../middleware/auth.ts';
import {
  ConflictError,
  ForbiddenError,
  UnauthorizedError,
  ValidationError,
} from '../../shared/errors.ts';
import { recordAuditEvent } from '../audit/audit.service.ts';
import {
  hashLocalPassword,
  issueLocalSessionToken,
  validatePasswordStrength,
  verifyLocalPassword,
} from '../auth/local-auth.ts';
import * as userRepo from '../users/user.repository.ts';

const LOGIN_MAX_FAILURES = 5;
const LOGIN_ATTEMPT_RETENTION_MS = 24 * 60 * 60 * 1000;
const PROGRESSIVE_BACKOFF_MS = [60_000, 120_000, 300_000, 900_000] as const;
let lastAttemptPruneMs = 0;

function computeLockoutDurationMs(failures: number): number {
  if (failures < LOGIN_MAX_FAILURES) return 0;
  const step = Math.min(failures - LOGIN_MAX_FAILURES, PROGRESSIVE_BACKOFF_MS.length - 1);
  return PROGRESSIVE_BACKOFF_MS[step];
}

function getLoginAttemptKey(email: string, ip: string | undefined): string {
  const secret =
    process.env.AUTH_RATE_LIMIT_SECRET?.trim() ||
    process.env.LOCAL_SESSION_SECRET?.trim() ||
    'academia-development-auth-rate-limit-secret';
  const normalizedEmail = email.trim().toLowerCase();
  const normalizedIp = ipKeyGenerator((ip ?? 'unknown').trim(), 64);
  const emailDigest = createHmac('sha256', secret).update(normalizedEmail, 'utf8').digest('hex');
  return `${emailDigest}|${normalizedIp}`;
}

async function maybePruneLoginAttempts(now: number): Promise<void> {
  if (now - lastAttemptPruneMs < 10 * 60 * 1000) return;
  lastAttemptPruneMs = now;
  const staleCutoff = now - LOGIN_ATTEMPT_RETENTION_MS;
  await db
    .delete(loginAttempts)
    .where(and(lt(loginAttempts.lockedUntil, now), lt(loginAttempts.lastSeenAt, staleCutoff)))
    .catch(() => undefined);
}

export async function clearLoginAttemptsForTest(): Promise<void> {
  lastAttemptPruneMs = 0;
  await db.delete(loginAttempts).catch(() => undefined);
}

function isSqliteUniqueConstraintError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const e = error as { code?: unknown; message?: unknown; cause?: unknown };
  if (
    typeof e.code === 'string' &&
    /SQLITE_CONSTRAINT_UNIQUE|SQLITE_CONSTRAINT_PRIMARYKEY/i.test(e.code)
  ) {
    return true;
  }
  if (
    typeof e.message === 'string' &&
    /UNIQUE constraint failed|PRIMARY KEY constraint failed|SQLITE_CONSTRAINT_UNIQUE|SQLITE_CONSTRAINT_PRIMARYKEY/i.test(
      e.message
    )
  ) {
    return true;
  }
  if (e.cause) return isSqliteUniqueConstraintError(e.cause);
  return false;
}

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
  academicSystem: z.enum(['TRIMESTER', 'SEMESTER', 'BIMESTER']).default('TRIMESTER'),
  gradingScale: z.coerce.number().int().min(10).max(100).default(20),
  currency: z.string().trim().min(3).max(6).default('MGA'),
  address: z.string().trim().max(250).default(''),
  phone: z.string().trim().max(40).default(''),
  email: z.union([z.string().trim().email('Adresse e-mail de l’école invalide.'), z.literal('')]).default(''),
  adminFirstName: z.string().trim().min(1, 'Prénom du responsable requis.').max(80).default('Admin'),
  adminLastName: z.string().trim().min(1, 'Nom du responsable requis.').max(80).default('Établissement'),
  adminEmail: z.string().trim().email('Adresse e-mail du responsable invalide.').max(160),
  password: z.string().min(10, 'Le mot de passe doit contenir au moins 10 caractères.').max(128),
});

const updateBrandingSchema = z.object({
  appName: z.string().trim().max(60, 'Le nom de l’application doit faire au maximum 60 caractères.').default(''),
  appIconUrl: appIconUrlSchema,
});

const loginSchoolUserSchema = z.object({
  email: z.string().trim().email('Adresse e-mail invalide.').max(160),
  password: z.string().min(1, 'Mot de passe requis.').max(128),
});

export const schoolsRouter = Router();

schoolsRouter.get('/local-status', async (_req, res, next) => {
  try {
    const rows = await db
      .select({
        id: schools.id,
        name: schools.name,
        appName: schools.appName,
        appIconUrl: schools.appIconUrl,
        schoolType: schools.schoolType,
        isActive: schools.isActive,
      })
      .from(schools)
      .orderBy(asc(schools.id));

    const publicSchools = rows.map((row) => ({
      id: row.id,
      name: row.name,
      appName: row.appName || row.name,
      appIconUrl: row.appIconUrl || '',
      schoolType: row.schoolType,
    }));

    res.json({
      hasSchool: publicSchools.length > 0,
      schools: publicSchools,
    });
  } catch (error) {
    next(error);
  }
});

schoolsRouter.post('/register', async (req, res, next) => {
  try {
    const parsed = registerSchoolSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError('Informations d’inscription invalides.', parsed.error.flatten());
    }

    const data = parsed.data;
    const strengthError = validatePasswordStrength(data.password);
    if (strengthError) {
      throw new ValidationError(strengthError);
    }
    const displayName = data.name.trim().replace(/\s+/g, ' ');
    const normalizedName = normalizeSchoolName(displayName);

    await initializeSqliteDatabase();
    await ensureFoundationSeeded();

    // Le schéma historique exige encore password_hash ; il reçoit un secret aléatoire
    // inutilisable comme mot de passe partagé et qui n'est jamais exposé à l'API.
    // Hachage effectué hors transaction pour ne pas bloquer le verrou d'écriture SQLite.
    const passwordHash = hashLocalPassword(randomBytes(32).toString('hex'));
    const adminPasswordHash = hashLocalPassword(data.password);
    const resolvedAppName = data.appName.trim().replace(/\s+/g, ' ') || displayName;

    let registrationResult: {
      schoolRow: typeof schools.$inferSelect;
      adminUserId: number;
    };
    try {
      registrationResult = await db.transaction(
        async (tx) => {
          const existing = await tx
            .select({ id: schools.id })
            .from(schools)
            .limit(1);

          if (existing.length > 0) {
            throw new ConflictError(
              'Cette installation Academia est déjà initialisée. Connectez-vous avec votre compte utilisateur.'
            );
          }

          const inserted = await tx
            .insert(schools)
            .values({
              id: 1,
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
          const schoolRow = inserted[0];

          const existingSettings = await tx.select().from(schoolSettings).limit(1);
          if (existingSettings.length > 0) {
            await tx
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
            await tx.insert(schoolSettings).values({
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

          const adminUserId = await userRepo.createLocalAdminInTransaction(tx, {
            email: data.adminEmail,
            firstName: data.adminFirstName,
            lastName: data.adminLastName,
            passwordHash: adminPasswordHash,
          });

          await tx.insert(auditLogs).values({
            actorUserId: adminUserId,
            actorEmail: data.adminEmail.trim().toLowerCase(),
            action: 'SCHOOL_REGISTERED',
            entityType: 'school',
            entityId: String(schoolRow.id),
            details: { schoolName: displayName, schoolId: schoolRow.id },
            ipAddress: req.ip ?? null,
          });

          return { schoolRow, adminUserId };
        },
        { behavior: 'immediate' }
      );
    } catch (txError) {
      if (txError instanceof ConflictError) {
        throw txError;
      }
      if (isSqliteUniqueConstraintError(txError)) {
        throw new ConflictError(
          'Cette installation Academia est déjà initialisée. Connectez-vous avec votre compte utilisateur.'
        );
      }
      throw txError;
    }

    const createdUser = await userRepo.findUserById(registrationResult.adminUserId);
    if (!createdUser) {
      throw new Error('Compte administrateur local introuvable après initialisation.');
    }
    const tokenVersion = (await userRepo.getUserTokenVersion(createdUser.id)) ?? 1;
    const token = issueLocalSessionToken(createdUser.id, createdUser.email, tokenVersion);

    res.status(201).json({
      token,
      user: createdUser,
      school: toSchoolSummary(registrationResult.schoolRow),
    });
  } catch (error) {
    next(error);
  }
});

schoolsRouter.post('/login-user', async (req, res, next) => {
  try {
    const parsed = loginSchoolUserSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError('Identifiants invalides.', parsed.error.flatten());
    }

    const now = Date.now();
    await maybePruneLoginAttempts(now);
    const normalizedEmail = parsed.data.email.trim().toLowerCase();
    const clientIp = (req.ip ?? 'unknown').trim();
    const attemptKey = getLoginAttemptKey(normalizedEmail, clientIp);
    const attemptRows = await db
      .select()
      .from(loginAttempts)
      .where(eq(loginAttempts.attemptKey, attemptKey))
      .limit(1);
    const attempt = attemptRows[0];
    if (attempt && attempt.lockedUntil > now) {
      const remainingMinutes = Math.max(1, Math.ceil((attempt.lockedUntil - now) / 60000));
      res.status(429).json({
        error: {
          code: 'TOO_MANY_LOGIN_ATTEMPTS',
          message: `Trop de tentatives échouées. Réessayez dans ${remainingMinutes} minute(s).`,
        },
      });
      return;
    }

    const [schoolRow] = await db.select().from(schools).where(eq(schools.id, 1)).limit(1);
    if (!schoolRow || !schoolRow.isActive) {
      throw new UnauthorizedError('Installation Academia non initialisée.');
    }
    await ensureFoundationSeeded();
    const match = await userRepo.findLocalCredentialByEmail(normalizedEmail);
    if (!match || !verifyLocalPassword(parsed.data.password, match.passwordHash)) {
      const nextFailures =
        (attempt && (attempt.lastSeenAt > now - LOGIN_ATTEMPT_RETENTION_MS)
          ? attempt.failures
          : 0) + 1;
      const lockoutMs = computeLockoutDurationMs(nextFailures);
      const lockedUntil = lockoutMs > 0 ? now + lockoutMs : 0;
      await db
        .insert(loginAttempts)
        .values({
          attemptKey,
          email: normalizedEmail,
          ipAddress: clientIp,
          failures: nextFailures,
          lockedUntil,
          lastSeenAt: now,
        })
        .onConflictDoUpdate({
          target: loginAttempts.attemptKey,
          set: {
            failures: nextFailures,
            lockedUntil,
            lastSeenAt: now,
          },
        });
      await recordAuditEvent({
        actorEmail: normalizedEmail,
        action: lockedUntil > 0 ? 'AUTH_LOGIN_LOCKED' : 'AUTH_LOGIN_FAILED',
        entityType: 'session',
        details: { failures: nextFailures, locked: lockedUntil > 0, backoffSeconds: Math.round(lockoutMs / 1000) },
        ipAddress: req.ip,
      });
      throw new UnauthorizedError('Adresse e-mail ou mot de passe incorrect.');
    }
    if (!match.user.isActive) {
      throw new UnauthorizedError('Adresse e-mail ou mot de passe incorrect.');
    }
    const staffRoleCodes = new Set<string>(Object.values(ROLE_CODES));
    if (!match.user.roles.some((role) => staffRoleCodes.has(role.code))) {
      throw new UnauthorizedError('Adresse e-mail ou mot de passe incorrect.');
    }

    await db.delete(loginAttempts).where(eq(loginAttempts.attemptKey, attemptKey));
    await userRepo.recordUserLoginTimestamp(match.user.id);
    const [user, tokenVersion] = await Promise.all([
      userRepo.findUserById(match.user.id),
      userRepo.getUserTokenVersion(match.user.id),
    ]);
    const finalUser = user ?? match.user;
    await recordAuditEvent({
      actorUserId: finalUser.id,
      actorEmail: finalUser.email,
      action: 'AUTH_LOGIN',
      entityType: 'user',
      entityId: finalUser.id,
      details: { mode: 'local_user_password', roles: finalUser.roles.map((role) => role.code) },
      ipAddress: req.ip,
    });
    res.json({
      token: issueLocalSessionToken(finalUser.id, finalUser.email, tokenVersion ?? 1),
      user: finalUser,
      school: toSchoolSummary(schoolRow),
    });
  } catch (error) {
    next(error);
  }
});

schoolsRouter.get('/current', requireAuth, async (_req, res, next) => {
  try {
    const [schoolRow] = await db.select().from(schools).where(eq(schools.id, 1)).limit(1);
    res.json({ school: schoolRow ? toSchoolSummary(schoolRow) : null });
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
      const parsed = updateBrandingSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Identité visuelle invalide.', parsed.error.flatten());
      }

      const [existing] = await db
        .select()
        .from(schools)
        .where(eq(schools.id, 1))
        .limit(1);

      if (!existing) {
        throw new UnauthorizedError('Établissement introuvable.');
      }

      const nextAppName =
        parsed.data.appName.trim().replace(/\s+/g, ' ') || existing.name;
      const nextAppIconUrl = parsed.data.appIconUrl.trim();

      const [updated] = await db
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
