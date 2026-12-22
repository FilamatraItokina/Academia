import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { Router } from 'express';
import { db, resolveActiveDatabasePath, sqliteClient } from '../../../db/index.ts';
import { schools } from '../../../db/schema.ts';
import { requireAuth, requirePermission, requireRole } from '../../middleware/auth.ts';
import { ValidationError } from '../../shared/errors.ts';
import { recordAuditEvent } from '../audit/audit.service.ts';
import { updateSettingsSchema } from './settings.schema.ts';
import * as settingsService from './settings.service.ts';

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
    const dbPath = resolveActiveDatabasePath();
    if (dbPath === ':memory:') {
      next(new ValidationError('Sauvegarde indisponible sur une base en mémoire.'));
      return;
    }

    const tmpFile = path.join(os.tmpdir(), `academia-backup-${crypto.randomUUID()}.db`);
    try {
      await sqliteClient.execute({ sql: 'VACUUM INTO ?', args: [tmpFile] });
      const buffer = await fs.readFile(tmpFile);

      await recordAuditEvent({
        actorUserId: req.currentUser!.id,
        actorEmail: req.currentUser!.email,
        action: 'DATABASE_BACKUP_EXPORTED',
        entityType: 'system',
        ipAddress: req.ip,
      });

      const dateTag = new Date().toISOString().slice(0, 10);
      res.setHeader('Content-Type', 'application/vnd.sqlite3');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="academia-backup-${dateTag}.db"`
      );
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      res.send(buffer);
    } catch (error) {
      next(error);
    } finally {
      await fs.unlink(tmpFile).catch(() => undefined);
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
