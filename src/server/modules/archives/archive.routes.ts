import { eq } from 'drizzle-orm';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { db } from '../../../db/index.ts';
import { schools } from '../../../db/schema.ts';
import { requireAuth } from '../../middleware/auth.ts';
import { ForbiddenError, ValidationError } from '../../shared/errors.ts';
import { recordAuditEvent } from '../audit/audit.service.ts';
import * as settingsService from '../settings/settings.service.ts';
import {
  describeArchiveScope,
  extractArchiveModule,
  getArchiveModuleCountsFast,
} from './archive.extractors.ts';
import { renderArchiveDocx, renderArchivePdf } from './archive.renderers.ts';
import {
  ARCHIVE_MODULE_MAP,
  ARCHIVE_MODULES,
  isArchiveModuleKey,
  type ArchiveModuleKey,
  type ArchiveSchoolHeader,
  type ArchiveScope,
} from './archive.types.ts';
import { buildZipArchive, type ZipEntryInput } from './archive.zip.ts';

export const archivesRouter = Router();

function parseOptionalPositiveInt(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) return null;
  return n;
}

function userHasPermission(req: Request, permission: string): boolean {
  return Boolean(req.currentUser?.permissions.includes(permission));
}

async function buildSchoolHeader(
  req: Request,
  scope: ArchiveScope,
): Promise<ArchiveSchoolHeader> {
  const [settings, schoolRows] = await Promise.all([
    settingsService.getSchoolSettings(),
    db
      .select({
        name: schools.name,
        address: schools.address,
        phone: schools.phone,
        email: schools.email,
        appIconUrl: schools.appIconUrl,
      })
      .from(schools)
      .where(eq(schools.id, 1))
      .limit(1),
  ]);
  const currentSchool = schoolRows[0];
  const scopeLabel = await describeArchiveScope(scope);
  const now = new Date();
  const generatedAtLabel = `${now.toISOString().slice(0, 10)} à ${now.toISOString().slice(11, 16)}`;
  const generatedBy =
    `${req.currentUser?.firstName ?? ''} ${req.currentUser?.lastName ?? ''}`.trim() ||
    req.currentUser?.email ||
    'Administrateur';

  return {
    schoolName: settings.schoolName || currentSchool?.name || 'Académia',
    address: settings.address || currentSchool?.address || '',
    phone: settings.phone || currentSchool?.phone || '',
    email: settings.email || currentSchool?.email || '',
    appIconUrl: currentSchool?.appIconUrl || undefined,
    scopeLabel,
    generatedAtLabel,
    generatedBy,
  };
}

const bundleSchema = z.object({
  modules: z
    .array(z.string())
    .min(1, 'Sélectionnez au moins un module à archiver.')
    .max(20, 'Maximum 20 modules par archive.'),
  academicYearId: z.number().int().positive().nullable().optional(),
  termId: z.number().int().positive().nullable().optional(),
  classId: z.number().int().positive().nullable().optional(),
  mode: z.enum(['zip', 'single']).default('zip'),
  format: z.enum(['pdf', 'docx', 'both']).default('pdf'),
});

// List allowed modules and live counts for the chosen scope
archivesRouter.get('/catalog', requireAuth, async (req, res, next) => {
  try {
    const scope: ArchiveScope = {
      academicYearId: parseOptionalPositiveInt(req.query.academicYearId),
      termId: parseOptionalPositiveInt(req.query.termId),
      classId: parseOptionalPositiveInt(req.query.classId),
    };
    const allowedModules = ARCHIVE_MODULES.filter((m) => userHasPermission(req, m.permission));
    const counts = await getArchiveModuleCountsFast(
      allowedModules.map((m) => m.key),
      scope,
    );
    const scopeLabel = await describeArchiveScope(scope);

    res.json({
      scope,
      scopeLabel,
      modules: allowedModules.map((m) => ({
        key: m.key,
        label: m.label,
        shortLabel: m.shortLabel,
        description: m.description,
        supportsYearFilter: m.supportsYearFilter,
        supportsTermFilter: m.supportsTermFilter,
        supportsClassFilter: m.supportsClassFilter,
        count: counts[m.key] ?? 0,
      })),
    });
  } catch (error) {
    next(error);
  }
});

// Export or preview PDF/Word for a single module
archivesRouter.get('/module/:moduleKey', requireAuth, async (req, res, next) => {
  try {
    const rawKey = String(req.params.moduleKey ?? '').trim();
    if (!isArchiveModuleKey(rawKey)) {
      throw new ValidationError('Module d’archive inconnu.');
    }
    const meta = ARCHIVE_MODULE_MAP.get(rawKey)!;
    if (!userHasPermission(req, meta.permission)) {
      throw new ForbiddenError('Vous n’avez pas la permission d’archiver ce module.');
    }

    const format = req.query.format === 'docx' ? 'docx' : 'pdf';
    const disposition = req.query.disposition === 'inline' && format === 'pdf' ? 'inline' : 'attachment';
    const scope: ArchiveScope = {
      academicYearId: parseOptionalPositiveInt(req.query.academicYearId),
      termId: parseOptionalPositiveInt(req.query.termId),
      classId: parseOptionalPositiveInt(req.query.classId),
    };

    const [payload, header] = await Promise.all([
      extractArchiveModule(rawKey, scope),
      buildSchoolHeader(req, scope),
    ]);

    const dateTag = new Date().toISOString().slice(0, 10);
    if (format === 'docx') {
      const buffer = await renderArchiveDocx([payload], header, { title: payload.title });
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="archive-${payload.slug}-${dateTag}.docx"`,
      );
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      res.send(buffer);
    } else {
      const buffer = await renderArchivePdf([payload], header, { title: payload.title });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `${disposition}; filename="archive-${payload.slug}-${dateTag}.pdf"`,
      );
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      res.send(buffer);
    }

    await recordAuditEvent({
      actorUserId: req.currentUser!.id,
      actorEmail: req.currentUser!.email,
      action: 'MODULE_ARCHIVE_EXPORTED',
      entityType: 'archive',
      entityId: rawKey,
      details: { format, disposition, scope, recordCount: payload.recordCount },
      ipAddress: req.ip,
    });
  } catch (error) {
    next(error);
  }
});

// One-click global archive bundle (ZIP by module OR single consolidated PDF/Word)
archivesRouter.post('/bundle', requireAuth, async (req, res, next) => {
  try {
    const parsed = bundleSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError('Paramètres d’archivage invalides.', parsed.error.flatten());
    }

    const { modules: rawModules, mode, format } = parsed.data;
    const uniqueKeys: ArchiveModuleKey[] = [];
    for (const k of rawModules) {
      if (!isArchiveModuleKey(k)) {
        throw new ValidationError(`Module inconnu : ${k}`);
      }
      const meta = ARCHIVE_MODULE_MAP.get(k)!;
      if (!userHasPermission(req, meta.permission)) {
        throw new ForbiddenError(`Permission refusée pour archiver : ${meta.label}`);
      }
      if (!uniqueKeys.includes(k)) uniqueKeys.push(k);
    }

    const scope: ArchiveScope = {
      academicYearId: parsed.data.academicYearId ?? null,
      termId: parsed.data.termId ?? null,
      classId: parsed.data.classId ?? null,
    };

    const header = await buildSchoolHeader(req, scope);
    const payloads = [];
    for (const key of uniqueKeys) {
      payloads.push(await extractArchiveModule(key, scope));
    }

    const dateTag = new Date().toISOString().slice(0, 10);

    if (mode === 'single') {
      const effectiveFormat = format === 'docx' ? 'docx' : 'pdf';
      const bundleTitle = `Archive complète — ${header.schoolName}`;
      if (effectiveFormat === 'docx') {
        const buffer = await renderArchiveDocx(payloads, header, {
          title: bundleTitle,
          includeCover: true,
        });
        res.setHeader(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        );
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="academia-archive-complete-${dateTag}.docx"`,
        );
        res.setHeader('Cache-Control', 'private, no-store, max-age=0');
        res.send(buffer);
      } else {
        const buffer = await renderArchivePdf(payloads, header, {
          title: bundleTitle,
          includeCover: true,
        });
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="academia-archive-complete-${dateTag}.pdf"`,
        );
        res.setHeader('Cache-Control', 'private, no-store, max-age=0');
        res.send(buffer);
      }
    } else {
      const entries: ZipEntryInput[] = [];
      const summaryText = [
        `Archive Académia — ${header.schoolName}`,
        `Périmètre : ${header.scopeLabel}`,
        `Généré le : ${header.generatedAtLabel} par ${header.generatedBy}`,
        '',
        'Contenu :',
        ...payloads.map((p, i) => `${i + 1}. ${p.title} (${p.recordCount} enregistrement(s))`),
      ].join('\n');
      entries.push({ name: 'LISEZ-MOI.txt', data: Buffer.from(summaryText, 'utf8') });

      for (const payload of payloads) {
        if (format === 'pdf' || format === 'both') {
          const pdfBuf = await renderArchivePdf([payload], header, { title: payload.title });
          entries.push({ name: `pdf/${payload.slug}-${dateTag}.pdf`, data: pdfBuf });
        }
        if (format === 'docx' || format === 'both') {
          const docxBuf = await renderArchiveDocx([payload], header, { title: payload.title });
          entries.push({ name: `word/${payload.slug}-${dateTag}.docx`, data: docxBuf });
        }
      }

      const zipBuf = buildZipArchive(entries);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="academia-archive-modules-${dateTag}.zip"`,
      );
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      res.send(zipBuf);
    }

    await recordAuditEvent({
      actorUserId: req.currentUser!.id,
      actorEmail: req.currentUser!.email,
      action: 'ARCHIVE_BUNDLE_EXPORTED',
      entityType: 'archive',
      details: { mode, format, modules: uniqueKeys, scope },
      ipAddress: req.ip,
    });
  } catch (error) {
    next(error);
  }
});

// Inline PDF preview for a consolidated multi-module archive (for in-app print dialog)
archivesRouter.get('/bundle-preview', requireAuth, async (req, res, next) => {
  try {
    const rawList = String(req.query.modules ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (rawList.length === 0) {
      throw new ValidationError('Sélectionnez au moins un module à prévisualiser.');
    }
    if (rawList.length > 20) {
      throw new ValidationError('Maximum 20 modules par aperçu.');
    }

    const uniqueKeys: ArchiveModuleKey[] = [];
    for (const k of rawList) {
      if (!isArchiveModuleKey(k)) {
        throw new ValidationError(`Module inconnu : ${k}`);
      }
      const meta = ARCHIVE_MODULE_MAP.get(k)!;
      if (!userHasPermission(req, meta.permission)) {
        throw new ForbiddenError(`Permission refusée pour archiver : ${meta.label}`);
      }
      if (!uniqueKeys.includes(k)) uniqueKeys.push(k);
    }

    const scope: ArchiveScope = {
      academicYearId: parseOptionalPositiveInt(req.query.academicYearId),
      termId: parseOptionalPositiveInt(req.query.termId),
      classId: parseOptionalPositiveInt(req.query.classId),
    };

    const header = await buildSchoolHeader(req, scope);
    const payloads = [];
    for (const key of uniqueKeys) {
      payloads.push(await extractArchiveModule(key, scope));
    }

    const dateTag = new Date().toISOString().slice(0, 10);
    const bundleTitle = `Archive complète — ${header.schoolName}`;
    const buffer = await renderArchivePdf(payloads, header, {
      title: bundleTitle,
      includeCover: payloads.length > 1,
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="academia-archive-complete-${dateTag}.pdf"`,
    );
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    res.send(buffer);
  } catch (error) {
    next(error);
  }
});

