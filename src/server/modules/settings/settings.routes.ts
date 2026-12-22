import { eq } from 'drizzle-orm';
import express, { Router } from 'express';
import { z } from 'zod';
import { db } from '../../../db/index.ts';
import { schools } from '../../../db/schema.ts';
import { requireAuth, requirePermission, requireRole } from '../../middleware/auth.ts';
import { ValidationError } from '../../shared/errors.ts';
import { recordAuditEvent } from '../audit/audit.service.ts';
import {
  createVerifiedSqliteBackupBuffer,
  encryptBackupBuffer,
  restoreDatabaseFromBackupBuffer,
  sha256Hex,
} from './backup.service.ts';
import { updateSettingsSchema } from './settings.schema.ts';
import * as settingsService from './settings.service.ts';

const encryptedBackupSchema = z.object({
  passphrase: z
    .string()
    .min(12, 'La phrase de chiffrement doit contenir au moins 12 caractères.')
    .max(256, 'La phrase de chiffrement ne doit pas dépasser 256 caractères.')
    .refine(
      (val) => new Set(val).size >= 4 && !/(.)\1{4,}/.test(val),
      'La phrase de chiffrement est trop simple ou trop répétitive.'
    ),
});

const rawBackupParser = express.raw({
  type: ['application/octet-stream', 'application/vnd.sqlite3'],
  limit: '50mb',
});

export const settingsRouter = Router();

settingsRouter.get(
  '/',
  requireAuth,
  requirePermission('settings:read'),
  async (_req, res, next) => {
    try {
      const settings = await settingsService.getSchoolSettings();
      res.json(settings);
    } catch (error) {
      next(error);
    }
  }
);

settingsRouter.get(
  '/runtime-info',
  requireAuth,
  requirePermission('settings:read'),
  async (_req, res, next) => {
    try {
      const [schoolRow] = await db
        .select({ id: schools.id, name: schools.name })
        .from(schools)
        .where(eq(schools.id, 1))
        .limit(1);
      res.json({
        engine: 'sqlite',
        isDesktopElectron: process.env.ACADEMIA_DESKTOP_ELECTRON === 'true',
        localSinglePcMode: false,
        multiSchoolEnabled: false,
        encryptionAtRest: false,
        walMode: true,
        foreignKeysEnabled: true,
        secureDeleteEnabled: true,
        tlsEnabled: Boolean(
          process.env.ACADEMIA_TLS_CERT_PATH?.trim() &&
            process.env.ACADEMIA_TLS_KEY_PATH?.trim()
        ),
        schoolId: schoolRow?.id ?? null,
        schoolName: schoolRow?.name ?? null,
      });
    } catch (error) {
      next(error);
    }
  }
);

settingsRouter.get(
  '/database-backup',
  requireAuth,
  requireRole('ADMIN'),
  async (req, res, next) => {
    try {
      const { buffer, sha256 } = await createVerifiedSqliteBackupBuffer();

      await recordAuditEvent({
        actorUserId: req.currentUser!.id,
        actorEmail: req.currentUser!.email,
        action: 'DATABASE_BACKUP_EXPORTED',
        entityType: 'system',
        details: { encrypted: false, sha256, sizeBytes: buffer.byteLength },
        ipAddress: req.ip,
      });

      const dateTag = new Date().toISOString().slice(0, 10);
      res.setHeader('Content-Type', 'application/vnd.sqlite3');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="academia-backup-${dateTag}.db"`
      );
      res.setHeader('X-Backup-Sha256', sha256);
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      res.send(buffer);
    } catch (error) {
      next(error);
    }
  }
);

settingsRouter.post(
  '/database-backup/encrypted',
  requireAuth,
  requireRole('ADMIN'),
  async (req, res, next) => {
    try {
      const parsed = encryptedBackupSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Phrase de chiffrement invalide.', parsed.error.flatten());
      }

      const { buffer: plainBuffer, sha256: plainSha256 } =
        await createVerifiedSqliteBackupBuffer();
      const encryptedBuffer = encryptBackupBuffer(plainBuffer, parsed.data.passphrase);
      const encryptedSha256 = sha256Hex(encryptedBuffer);

      await recordAuditEvent({
        actorUserId: req.currentUser!.id,
        actorEmail: req.currentUser!.email,
        action: 'DATABASE_BACKUP_EXPORTED',
        entityType: 'system',
        details: {
          encrypted: true,
          cipher: 'aes-256-gcm',
          sha256: encryptedSha256,
          sizeBytes: encryptedBuffer.byteLength,
        },
        ipAddress: req.ip,
      });

      const dateTag = new Date().toISOString().slice(0, 10);
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="academia-backup-${dateTag}.db.enc"`
      );
      res.setHeader('X-Backup-Sha256', encryptedSha256);
      res.setHeader('X-Backup-Plain-Sha256', plainSha256);
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      res.send(encryptedBuffer);
    } catch (error) {
      next(error);
    }
  }
);

settingsRouter.post(
  '/database-restore',
  requireAuth,
  requireRole('ADMIN'),
  rawBackupParser,
  async (req, res, next) => {
    try {
      const confirm = req.get('X-Confirm-Restore')?.trim();
      if (confirm !== 'RESTORE_DATABASE') {
        throw new ValidationError(
          'Confirmation explicite requise : définissez l’en-tête X-Confirm-Restore: RESTORE_DATABASE.'
        );
      }

      const rawBody = req.body;
      if (!Buffer.isBuffer(rawBody) || rawBody.length === 0) {
        throw new ValidationError(
          'Envoyez le fichier de sauvegarde en binaire (Content-Type: application/octet-stream ou application/vnd.sqlite3).'
        );
      }

      const passphrase = req.get('X-Backup-Passphrase') ?? undefined;
      const expectedSha256 = req.get('X-Backup-Sha256')?.trim() || undefined;

      const result = await restoreDatabaseFromBackupBuffer(rawBody, {
        passphrase,
        expectedSha256,
      });

      await recordAuditEvent({
        actorUserId: req.currentUser!.id,
        actorEmail: req.currentUser!.email,
        action: 'DATABASE_RESTORED',
        entityType: 'system',
        details: {
          wasEncrypted: result.wasEncrypted,
          sha256: result.sha256,
          safetyBackupFile: result.safetyBackupFile,
        },
        ipAddress: req.ip,
      });

      res.status(200).json({
        ok: true,
        wasEncrypted: result.wasEncrypted,
        sha256: result.sha256,
        safetyBackupFile: result.safetyBackupFile,
      });
    } catch (error) {
      next(error);
    }
  }
);

settingsRouter.patch(
  '/',
  requireAuth,
  requirePermission('settings:manage'),
  async (req, res, next) => {
    try {
      const parsed = updateSettingsSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Paramètres invalides.', parsed.error.flatten());
      }
      const updated = await settingsService.updateSchoolSettings(parsed.data, {
        id: req.currentUser!.id,
        email: req.currentUser!.email,
        ipAddress: req.ip,
      });
      res.json(updated);
    } catch (error) {
      next(error);
    }
  }
);
