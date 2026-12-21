import express, { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requirePermission } from '../../middleware/auth.ts';
import { ValidationError } from '../../shared/errors.ts';
import { recordAuditEvent } from '../audit/audit.service.ts';
import {
  applyFullSnapshotReplace,
  applySelectiveGroupMerge,
  buildLocalManifest,
  compareManifests,
  createSafetyBackup,
  exportSqliteSnapshotBuffer,
  listSafetyBackups,
  MAX_SNAPSHOT_BYTES,
  restoreSafetyBackup,
  SYNC_GROUPS,
  validateRemoteServerUrl,
  type DatabaseManifest,
} from './sync.service.ts';

export const syncRouter = Router();

const remoteAuthSchema = z.object({
  remoteUrl: z.string().min(1),
  remoteToken: z.string().min(1).optional(),
});

const remoteSyncActionSchema = z.object({
  remoteUrl: z.string().min(1),
  remoteToken: z.string().min(1),
  mode: z.enum(['replace', 'merge']).default('merge'),
  groups: z.array(z.string()).optional(),
});

const remoteLoginSchema = z.object({
  remoteUrl: z.string().min(1),
  email: z.string().email('Adresse e-mail invalide.'),
  password: z.string().min(1, 'Mot de passe requis.'),
  schoolId: z.number().int().positive().optional(),
});

async function fetchRemoteWithTimeout(url: string, init?: RequestInit, timeoutMs = 15_000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ValidationError('Délai d’attente dépassé : serveur distant injoignable.');
    }
    throw new ValidationError('Impossible de joindre le serveur distant. Vérifiez l’adresse et le réseau.');
  } finally {
    clearTimeout(timer);
  }
}

// ==========================================
// Endpoints locaux (également appelés par un PC distant)
// ==========================================

syncRouter.get('/groups', requireAuth, requirePermission('settings:manage'), (_req, res) => {
  res.json({ groups: SYNC_GROUPS });
});

syncRouter.get('/manifest', requireAuth, requirePermission('settings:manage'), async (_req, res, next) => {
  try {
    const manifest = await buildLocalManifest();
    res.json(manifest);
  } catch (error) {
    next(error);
  }
});

syncRouter.get('/snapshot', requireAuth, requirePermission('settings:manage'), async (req, res, next) => {
  try {
    const buffer = await exportSqliteSnapshotBuffer();
    await recordAuditEvent({
      actorUserId: req.currentUser!.id,
      actorEmail: req.currentUser!.email,
      action: 'SYNC_SNAPSHOT_EXPORTED',
      entityType: 'system',
      details: { sizeBytes: buffer.length },
      ipAddress: req.ip,
    });
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    res.send(buffer);
  } catch (error) {
    next(error);
  }
});

syncRouter.post(
  '/apply-snapshot',
  requireAuth,
  requirePermission('settings:manage'),
  express.raw({ type: 'application/octet-stream', limit: '64mb' }),
  async (req, res, next) => {
    try {
      const mode = req.query.mode === 'replace' ? 'replace' : 'merge';
      const rawGroups = typeof req.query.groups === 'string' ? req.query.groups : '';
      const groups = rawGroups
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      const bodyBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (bodyBuf.length === 0 || bodyBuf.length > MAX_SNAPSHOT_BYTES) {
        throw new ValidationError('Instantané SQLite manquant ou trop volumineux (max 64 Mo).');
      }

      if (mode === 'replace') {
        const result = await applyFullSnapshotReplace(bodyBuf, 'remote-push');
        await recordAuditEvent({
          actorUserId: req.currentUser!.id,
          actorEmail: req.currentUser!.email,
          action: 'SYNC_SNAPSHOT_APPLIED_REPLACE',
          entityType: 'system',
          details: { backupFilename: result.backup.filename, sizeBytes: bodyBuf.length },
          ipAddress: req.ip,
        });
        res.json({ ok: true, mode: 'replace', backup: result.backup });
      } else {
        const result = await applySelectiveGroupMerge(bodyBuf, groups, 'remote-merge');
        await recordAuditEvent({
          actorUserId: req.currentUser!.id,
          actorEmail: req.currentUser!.email,
          action: 'SYNC_SNAPSHOT_APPLIED_MERGE',
          entityType: 'system',
          details: {
            backupFilename: result.backup.filename,
            updatedGroups: result.updatedGroups,
            updatedRows: result.updatedRows,
          },
          ipAddress: req.ip,
        });
        res.json({
          ok: true,
          mode: 'merge',
          backup: result.backup,
          updatedGroups: result.updatedGroups,
          updatedRows: result.updatedRows,
        });
      }
    } catch (error) {
      next(error);
    }
  },
);

syncRouter.get('/backups', requireAuth, requirePermission('settings:manage'), async (_req, res, next) => {
  try {
    const items = await listSafetyBackups();
    res.json({ items });
  } catch (error) {
    next(error);
  }
});

syncRouter.post('/backups', requireAuth, requirePermission('settings:manage'), async (req, res, next) => {
  try {
    const backup = await createSafetyBackup('manual');
    await recordAuditEvent({
      actorUserId: req.currentUser!.id,
      actorEmail: req.currentUser!.email,
      action: 'SAFETY_BACKUP_CREATED',
      entityType: 'system',
      details: { filename: backup.filename, sizeBytes: backup.sizeBytes },
      ipAddress: req.ip,
    });
    res.status(201).json(backup);
  } catch (error) {
    next(error);
  }
});

syncRouter.post(
  '/backups/:filename/restore',
  requireAuth,
  requirePermission('settings:manage'),
  async (req, res, next) => {
    try {
      const filename = String(req.params.filename ?? '').trim();
      const result = await restoreSafetyBackup(filename);
      await recordAuditEvent({
        actorUserId: req.currentUser!.id,
        actorEmail: req.currentUser!.email,
        action: 'SAFETY_BACKUP_RESTORED',
        entityType: 'system',
        details: { restored: result.restored, safetyBackup: result.safetyBackup.filename },
        ipAddress: req.ip,
      });
      res.json({ ok: true, ...result });
    } catch (error) {
      next(error);
    }
  },
);

// ==========================================
// Orchestration PC ↔ Serveur distant (LAN / HTTPS)
// ==========================================

syncRouter.post('/remote/test', requireAuth, requirePermission('settings:manage'), async (req, res, next) => {
  try {
    const parsed = remoteAuthSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError('Adresse de serveur invalide.');
    }
    const baseUrl = validateRemoteServerUrl(parsed.data.remoteUrl);
    const resp = await fetchRemoteWithTimeout(`${baseUrl}/healthz`, undefined, 10_000);
    if (!resp.ok) {
      throw new ValidationError(`Le serveur distant a répondu avec le statut ${resp.status}.`);
    }
    const data = (await resp.json().catch(() => null)) as { status?: string; engine?: string } | null;
    if (!data || data.status !== 'ok' || data.engine !== 'sqlite') {
      throw new ValidationError('Ce serveur ne semble pas être une instance Académia compatible.');
    }
    res.json({ ok: true, baseUrl, engine: data.engine });
  } catch (error) {
    next(error);
  }
});

syncRouter.post('/remote/login', requireAuth, requirePermission('settings:manage'), async (req, res, next) => {
  try {
    const parsed = remoteLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError('Identifiants distants invalides.', parsed.error.flatten());
    }
    const baseUrl = validateRemoteServerUrl(parsed.data.remoteUrl);
    const resp = await fetchRemoteWithTimeout(`${baseUrl}/api/v1/schools/login-user`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: parsed.data.email,
        password: parsed.data.password,
        ...(parsed.data.schoolId ? { schoolId: parsed.data.schoolId } : {}),
      }),
    });
    const data = (await resp.json().catch(() => ({}))) as {
      token?: string;
      school?: { id: number; name: string };
      user?: { firstName: string; lastName: string; email: string };
      error?: { message?: string };
    };
    if (!resp.ok || !data.token) {
      throw new ValidationError(data.error?.message || 'Authentification refusée par le serveur distant.');
    }
    res.json({
      token: data.token,
      school: data.school ?? null,
      user: data.user ?? null,
    });
  } catch (error) {
    next(error);
  }
});

syncRouter.post('/remote/diff', requireAuth, requirePermission('settings:manage'), async (req, res, next) => {
  try {
    const parsed = remoteAuthSchema.extend({ remoteToken: z.string().min(1) }).safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError('URL et jeton de session distants requis.');
    }
    const baseUrl = validateRemoteServerUrl(parsed.data.remoteUrl);
    const [localManifest, remoteResp] = await Promise.all([
      buildLocalManifest(),
      fetchRemoteWithTimeout(`${baseUrl}/api/v1/sync/manifest`, {
        headers: { Authorization: `Bearer ${parsed.data.remoteToken}` },
      }),
    ]);

    if (!remoteResp.ok) {
      const errBody = (await remoteResp.json().catch(() => ({}))) as { error?: { message?: string } };
      throw new ValidationError(
        errBody.error?.message || `Impossible de lire le manifeste distant (HTTP ${remoteResp.status}).`,
      );
    }

    const remoteManifest = (await remoteResp.json()) as DatabaseManifest;
    const diff = compareManifests(localManifest, remoteManifest);
    res.json({ diff, localManifest, remoteManifest });
  } catch (error) {
    next(error);
  }
});

syncRouter.post('/remote/push', requireAuth, requirePermission('settings:manage'), async (req, res, next) => {
  try {
    const parsed = remoteSyncActionSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError('Paramètres d’envoi invalides.');
    }
    const baseUrl = validateRemoteServerUrl(parsed.data.remoteUrl);
    const { remoteToken, mode, groups = [] } = parsed.data;
    if (mode === 'merge' && groups.length === 0) {
      throw new ValidationError('Sélectionnez au moins un module à envoyer.');
    }

    // Create local backup as well before cross-machine push
    await createSafetyBackup('pre-push').catch(() => undefined);
    const snapshot = await exportSqliteSnapshotBuffer();

    const qs = new URLSearchParams({ mode });
    if (mode === 'merge') qs.set('groups', groups.join(','));

    const resp = await fetchRemoteWithTimeout(
      `${baseUrl}/api/v1/sync/apply-snapshot?${qs.toString()}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${remoteToken}`,
          'Content-Type': 'application/octet-stream',
        },
        body: new Uint8Array(snapshot),
      },
      60_000,
    );

    const data = (await resp.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: { message?: string };
      updatedGroups?: string[];
      updatedRows?: number;
      backup?: { filename: string };
    };
    if (!resp.ok || !data.ok) {
      throw new ValidationError(data.error?.message || `Échec de l’envoi vers le serveur (HTTP ${resp.status}).`);
    }

    await recordAuditEvent({
      actorUserId: req.currentUser!.id,
      actorEmail: req.currentUser!.email,
      action: 'SYNC_PUSH_COMPLETED',
      entityType: 'system',
      details: { baseUrl, mode, groups, remoteBackup: data.backup?.filename },
      ipAddress: req.ip,
    });

    res.json({ ok: true, mode, updatedGroups: data.updatedGroups, updatedRows: data.updatedRows, remoteBackup: data.backup });
  } catch (error) {
    next(error);
  }
});

syncRouter.post('/remote/pull', requireAuth, requirePermission('settings:manage'), async (req, res, next) => {
  try {
    const parsed = remoteSyncActionSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError('Paramètres de récupération invalides.');
    }
    const baseUrl = validateRemoteServerUrl(parsed.data.remoteUrl);
    const { remoteToken, mode, groups = [] } = parsed.data;
    if (mode === 'merge' && groups.length === 0) {
      throw new ValidationError('Sélectionnez au moins un module à récupérer.');
    }

    const resp = await fetchRemoteWithTimeout(
      `${baseUrl}/api/v1/sync/snapshot`,
      {
        headers: { Authorization: `Bearer ${remoteToken}` },
      },
      60_000,
    );
    if (!resp.ok) {
      const errBody = (await resp.json().catch(() => ({}))) as { error?: { message?: string } };
      throw new ValidationError(
        errBody.error?.message || `Échec du téléchargement depuis le serveur (HTTP ${resp.status}).`,
      );
    }

    const snapshotBuffer = Buffer.from(await resp.arrayBuffer());
    if (mode === 'replace') {
      const result = await applyFullSnapshotReplace(snapshotBuffer, 'pre-pull');
      await recordAuditEvent({
        actorUserId: req.currentUser!.id,
        actorEmail: req.currentUser!.email,
        action: 'SYNC_PULL_COMPLETED',
        entityType: 'system',
        details: { baseUrl, mode, localBackup: result.backup.filename },
        ipAddress: req.ip,
      });
      res.json({ ok: true, mode, localBackup: result.backup });
    } else {
      const result = await applySelectiveGroupMerge(snapshotBuffer, groups, 'pre-pull-merge');
      await recordAuditEvent({
        actorUserId: req.currentUser!.id,
        actorEmail: req.currentUser!.email,
        action: 'SYNC_PULL_COMPLETED',
        entityType: 'system',
        details: {
          baseUrl,
          mode,
          groups: result.updatedGroups,
          updatedRows: result.updatedRows,
          localBackup: result.backup.filename,
        },
        ipAddress: req.ip,
      });
      res.json({
        ok: true,
        mode,
        localBackup: result.backup,
        updatedGroups: result.updatedGroups,
        updatedRows: result.updatedRows,
      });
    }
  } catch (error) {
    next(error);
  }
});
