import { Router } from 'express';
import { requireAuth, requirePermission } from '../../middleware/auth.ts';
import { ValidationError } from '../../shared/errors.ts';
import {
  classReportCardsQuerySchema,
  generateReportCardsSchema,
  updateReportCardSchema,
  verifyReportCardCodeSchema,
} from './report-card.schema.ts';
import * as service from './report-card.service.ts';

export const reportCardsRouter = Router();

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
      const data = await service.listClassReportCards(parsed.data, buildActor(req));
      res.json(data);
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
