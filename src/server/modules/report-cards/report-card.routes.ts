import { and, eq, inArray } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../../db/index.ts';
import { classes, reportCards, schoolSettings } from '../../../db/schema.ts';
import { assertClassInScope } from '../../middleware/accessScope.ts';
import { requireAuth, requirePermission } from '../../middleware/auth.ts';
import { NotFoundError, ValidationError } from '../../shared/errors.ts';
import { renderClassReportCardsTwoUpPdf, type TwoUpCardPayload } from './report-card-2up.pdf.ts';
import {
  classReportCardsQuerySchema,
  generateReportCardsSchema,
  updateReportCardSchema,
  verifyReportCardCodeSchema,
} from './report-card.schema.ts';
import * as service from './report-card.service.ts';

export const reportCardsRouter = Router();

const promotionDecisionSchema = z.object({
  promotionDecision: z.enum(['ADMIS', 'REDOUBLE', 'ORIENTE', 'EXCLU', 'A_DELIBERER']),
  councilRemark: z.string().trim().max(1000).optional(),
});

async function recomputeLevelRanksForClassTerm(classId: number, termId: number) {
  const [cls] = await db.select().from(classes).where(eq(classes.id, classId)).limit(1);
  if (!cls) return { updated: 0, cohortTotal: 0 };

  // Find all classes in the same level + academic year (+ same series if specified)
  const cohortClasses = await db
    .select({ id: classes.id, seriesId: classes.seriesId })
    .from(classes)
    .where(and(eq(classes.academicYearId, cls.academicYearId), eq(classes.levelId, cls.levelId)));

  const cohortIds = cohortClasses
    .filter((c) => (cls.seriesId ? c.seriesId === cls.seriesId : true))
    .map((c) => c.id);

  if (cohortIds.length === 0) return { updated: 0, cohortTotal: 0 };

  const cards = await db
    .select({ id: reportCards.id, generalAverage: reportCards.generalAverage })
    .from(reportCards)
    .where(and(inArray(reportCards.classId, cohortIds), eq(reportCards.termId, termId)));

  const evaluated = cards
    .filter((c) => c.generalAverage !== null && c.generalAverage !== '' && Number.isFinite(Number(c.generalAverage)))
    .map((c) => ({ id: c.id, avg: Number(c.generalAverage) }))
    .sort((a, b) => b.avg - a.avg);

  const cohortTotal = cards.length;
  let prevAvg: number | null = null;
  let rank = 0;
  for (let i = 0; i < evaluated.length; i += 1) {
    if (prevAvg === null || evaluated[i].avg !== prevAvg) {
      rank = i + 1;
      prevAvg = evaluated[i].avg;
    }
    await db
      .update(reportCards)
      .set({ levelRank: rank, levelTotalStudents: cohortTotal, updatedAt: new Date() })
      .where(eq(reportCards.id, evaluated[i].id));
  }
  return { updated: evaluated.length, cohortTotal };
}

function buildActor(req: Parameters<typeof requireAuth>[0]) {
  return {
    id: req.currentUser!.id,
    email: req.currentUser!.email,
    roleCodes: req.currentUser!.roles.map((r) => r.code),
    permissions: req.currentUser!.permissions,
    ipAddress: req.ip,
  };
}

reportCardsRouter.get(
  '/class',
  requireAuth,
  requirePermission('report_cards:read'),
  async (req, res, next) => {
    try {
      const parsed = classReportCardsQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new ValidationError('Paramètres de recherche invalides.', parsed.error.flatten());
      }
      await assertClassInScope(req.currentUser!, parsed.data.classId);
      const data = await service.listClassReportCards(parsed.data, buildActor(req));
      const extras = await db
        .select({
          id: reportCards.id,
          levelRank: reportCards.levelRank,
          levelTotalStudents: reportCards.levelTotalStudents,
          promotionDecision: reportCards.promotionDecision,
        })
        .from(reportCards)
        .where(and(eq(reportCards.classId, parsed.data.classId), eq(reportCards.termId, parsed.data.termId)));
      const extraMap = new Map(extras.map((e) => [e.id, e]));
      res.json({
        ...data,
        items: data.items.map((item) => ({
          ...item,
          levelRank: extraMap.get(item.id)?.levelRank ?? null,
          levelTotalStudents: extraMap.get(item.id)?.levelTotalStudents ?? 0,
          promotionDecision: extraMap.get(item.id)?.promotionDecision ?? 'A_DELIBERER',
        })),
      });
    } catch (error) {
      next(error);
    }
  }
);

reportCardsRouter.post(
  '/class/compute-level-ranks',
  requireAuth,
  requirePermission('report_cards:manage'),
  async (req, res, next) => {
    try {
      const parsed = generateReportCardsSchema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError('Paramètres invalides.', parsed.error.flatten());
      await assertClassInScope(req.currentUser!, parsed.data.classId);
      const result = await recomputeLevelRanksForClassTerm(parsed.data.classId, parsed.data.termId);
      res.json(result);
    } catch (error) {
      next(error);
    }
  }
);

reportCardsRouter.get(
  '/class/pdf-2up',
  requireAuth,
  requirePermission('report_cards:read'),
  async (req, res, next) => {
    try {
      const parsed = classReportCardsQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new ValidationError('Paramètres d’export invalides.', parsed.error.flatten());
      }
      await assertClassInScope(req.currentUser!, parsed.data.classId);
      await recomputeLevelRanksForClassTerm(parsed.data.classId, parsed.data.termId);
      const list = await service.listClassReportCards(parsed.data, buildActor(req));
      const [settings] = await db.select().from(schoolSettings).limit(1);
      const extraRows = await db
        .select({
          id: reportCards.id,
          levelRank: reportCards.levelRank,
          levelTotalStudents: reportCards.levelTotalStudents,
          promotionDecision: reportCards.promotionDecision,
        })
        .from(reportCards)
        .where(and(eq(reportCards.classId, parsed.data.classId), eq(reportCards.termId, parsed.data.termId)));
      const extraMap = new Map(extraRows.map((e) => [e.id, e]));

      const detailedCards: TwoUpCardPayload[] = [];
      for (const item of list.items) {
        const detail = await service.getReportCardDetail(item.id, buildActor(req));
        const extra = extraMap.get(item.id);
        detailedCards.push({
          ...detail,
          levelRank: extra?.levelRank ?? null,
          levelTotalStudents: extra?.levelTotalStudents ?? 0,
          promotionDecision: extra?.promotionDecision ?? 'A_DELIBERER',
        });
      }

      const buffer = await renderClassReportCardsTwoUpPdf(detailedCards, {
        schoolName: settings?.schoolName || 'Académia',
        schoolSlogan: settings?.schoolSlogan || '',
        headerSubtitle: settings?.headerSubtitle || '',
        address: settings?.address || '',
        phone: settings?.phone || '',
        email: settings?.email || '',
      });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="bulletins-2up-classe-${parsed.data.classId}.pdf"`);
      res.setHeader('Content-Length', String(buffer.length));
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      res.send(buffer);
    } catch (error) {
      next(error);
    }
  }
);

reportCardsRouter.patch(
  '/:id/decision',
  requireAuth,
  requirePermission('report_cards:manage'),
  async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) throw new ValidationError('Identifiant invalide.');
      const parsed = promotionDecisionSchema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError('Décision invalide.', parsed.error.flatten());
      const [existing] = await db.select({ id: reportCards.id, classId: reportCards.classId }).from(reportCards).where(eq(reportCards.id, id)).limit(1);
      if (!existing) throw new NotFoundError('Bulletin introuvable.');
      await assertClassInScope(req.currentUser!, existing.classId);

      const updateValues: { promotionDecision: string; councilRemark?: string; updatedAt: Date } = {
        promotionDecision: parsed.data.promotionDecision,
        updatedAt: new Date(),
      };
      if (parsed.data.councilRemark !== undefined) {
        updateValues.councilRemark = parsed.data.councilRemark;
      }
      const [updated] = await db
        .update(reportCards)
        .set(updateValues)
        .where(eq(reportCards.id, id))
        .returning();
      res.json(updated);
    } catch (error) {
      next(error);
    }
  }
);

reportCardsRouter.get(
  '/class/pdf',
  requireAuth,
  requirePermission('report_cards:read'),
  async (req, res, next) => {
    try {
      const parsed = classReportCardsQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new ValidationError('Paramètres d’export invalides.', parsed.error.flatten());
      }
      await assertClassInScope(req.currentUser!, parsed.data.classId);
      const { buffer, filename } = await service.generateClassReportCardsPdf(
        parsed.data,
        buildActor(req)
      );
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Length', String(buffer.length));
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      res.setHeader('Pragma', 'no-cache');
      res.send(buffer);
    } catch (error) {
      next(error);
    }
  }
);

reportCardsRouter.post(
  '/generate',
  requireAuth,
  requirePermission('report_cards:manage'),
  async (req, res, next) => {
    try {
      const parsed = generateReportCardsSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Données de génération invalides.', parsed.error.flatten());
      }
      const result = await service.generateClassReportCards(parsed.data, buildActor(req));
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  }
);

reportCardsRouter.post(
  '/class/validate-all',
  requireAuth,
  requirePermission('report_cards:manage'),
  async (req, res, next) => {
    try {
      const parsed = generateReportCardsSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Paramètres invalides.', parsed.error.flatten());
      }
      const result = await service.validateAllClassCards(parsed.data, buildActor(req));
      res.json(result);
    } catch (error) {
      next(error);
    }
  }
);

reportCardsRouter.get('/public/verify', async (req, res, next) => {
  try {
    const parsed = verifyReportCardCodeSchema.safeParse(req.query);
    if (!parsed.success) {
      throw new ValidationError(
        'Veuillez fournir un code de vérification valide.',
        parsed.error.flatten()
      );
    }
    const result = await service.verifyReportCardPublicly(
      parsed.data.code,
      parsed.data.seal,
      req.ip
    );
    res.json(result);
  } catch (error) {
    next(error);
  }
});

reportCardsRouter.get(
  '/verify',
  requireAuth,
  requirePermission('report_cards:read'),
  async (req, res, next) => {
    try {
      const parsed = verifyReportCardCodeSchema.safeParse(req.query);
      if (!parsed.success) {
        throw new ValidationError(
          'Veuillez fournir un code de vérification valide.',
          parsed.error.flatten()
        );
      }
      const result = await service.verifyReportCardByCode(
        parsed.data.code,
        buildActor(req),
        parsed.data.seal
      );
      res.json(result);
    } catch (error) {
      next(error);
    }
  }
);

reportCardsRouter.get(
  '/:id',
  requireAuth,
  requirePermission('report_cards:read'),
  async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        throw new ValidationError('Identifiant de bulletin invalide.');
      }
      const detail = await service.getReportCardDetail(id, {
        id: req.currentUser!.id,
        email: req.currentUser!.email,
        roleCodes: req.currentUser!.roles.map((r) => r.code),
        permissions: req.currentUser!.permissions,
      });
      res.json(detail);
    } catch (error) {
      next(error);
    }
  }
);

reportCardsRouter.patch(
  '/:id',
  requireAuth,
  requirePermission('report_cards:manage'),
  async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        throw new ValidationError('Identifiant de bulletin invalide.');
      }
      const parsed = updateReportCardSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Données de mise à jour invalides.', parsed.error.flatten());
      }
      const updated = await service.updateReportCard(id, parsed.data, {
        id: req.currentUser!.id,
        email: req.currentUser!.email,
        roleCodes: req.currentUser!.roles.map((r) => r.code),
        permissions: req.currentUser!.permissions,
        ipAddress: req.ip,
      });
      res.json(updated);
    } catch (error) {
      next(error);
    }
  }
);

reportCardsRouter.post(
  '/:id/validate',
  requireAuth,
  requirePermission('report_cards:manage'),
  async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        throw new ValidationError('Identifiant de bulletin invalide.');
      }
      const updated = await service.validateReportCard(id, {
        id: req.currentUser!.id,
        email: req.currentUser!.email,
        roleCodes: req.currentUser!.roles.map((r) => r.code),
        permissions: req.currentUser!.permissions,
        ipAddress: req.ip,
      });
      res.json(updated);
    } catch (error) {
      next(error);
    }
  }
);

reportCardsRouter.post(
  '/:id/reopen',
  requireAuth,
  requirePermission('report_cards:manage'),
  async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        throw new ValidationError('Identifiant de bulletin invalide.');
      }
      const updated = await service.reopenReportCard(id, {
        id: req.currentUser!.id,
        email: req.currentUser!.email,
        roleCodes: req.currentUser!.roles.map((r) => r.code),
        permissions: req.currentUser!.permissions,
        ipAddress: req.ip,
      });
      res.json(updated);
    } catch (error) {
      next(error);
    }
  }
);

reportCardsRouter.delete(
  '/:id',
  requireAuth,
  requirePermission('report_cards:manage'),
  async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        throw new ValidationError('Identifiant de bulletin invalide.');
      }
      await service.deleteReportCard(id, {
        id: req.currentUser!.id,
        email: req.currentUser!.email,
        roleCodes: req.currentUser!.roles.map((r) => r.code),
        permissions: req.currentUser!.permissions,
        ipAddress: req.ip,
      });
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  }
);

reportCardsRouter.get(
  '/:id/pdf',
  requireAuth,
  requirePermission('report_cards:read'),
  async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        throw new ValidationError('Identifiant de bulletin invalide.');
      }
      const { buffer, filename } = await service.generateReportCardPdf(id, buildActor(req));
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Length', String(buffer.length));
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      res.setHeader('Pragma', 'no-cache');
      res.send(buffer);
    } catch (error) {
      next(error);
    }
  }
);

reportCardsRouter.get(
  '/:id/docx',
  requireAuth,
  requirePermission('report_cards:read'),
  async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        throw new ValidationError('Identifiant de bulletin invalide.');
      }
      const { buffer, filename } = await service.generateReportCardDocx(id, buildActor(req));
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      );
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Length', String(buffer.length));
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      res.setHeader('Pragma', 'no-cache');
      res.send(buffer);
    } catch (error) {
      next(error);
    }
  }
);
