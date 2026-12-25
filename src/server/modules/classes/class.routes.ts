import { asc, eq } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../../db/index.ts';
import { technicalCategories } from '../../../db/schema.ts';
import { assertClassInScope, resolveUserAccessScope } from '../../middleware/accessScope.ts';
import { requireAuth, requirePermission } from '../../middleware/auth.ts';
import { ConflictError, NotFoundError, ValidationError } from '../../shared/errors.ts';
import { findStudentsInClass } from '../students/student.repository.ts';
import {
  createClassSchema,
  createClassroomSchema,
  createLevelSchema,
  createSeriesSchema,
  listClassesQuerySchema,
  updateClassSchema,
  updateClassroomSchema,
  updateLevelSchema,
  updateSeriesSchema,
} from './class.schema.ts';
import * as service from './class.service.ts';

export const classesRouter = Router();

const technicalCategorySchema = z.object({
  code: z.string().trim().min(2).max(16).regex(/^[A-Za-z0-9_-]+$/).transform((v) => v.toUpperCase()),
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(300).default(''),
  isActive: z.boolean().default(true),
});

// --- Catégories Cycle Technique (FM, EN, GN & personnalisées) ---
classesRouter.get('/technical-categories', requireAuth, requirePermission('classes:read'), async (_req, res, next) => {
  try {
    const items = await db.select().from(technicalCategories).orderBy(asc(technicalCategories.code));
    res.json({ items });
  } catch (error) {
    next(error);
  }
});

classesRouter.post('/technical-categories', requireAuth, requirePermission('classes:manage'), async (req, res, next) => {
  try {
    const parsed = technicalCategorySchema.safeParse(req.body);
    if (!parsed.success) throw new ValidationError('Catégorie technique invalide.', parsed.error.flatten());
    const [existing] = await db.select().from(technicalCategories).where(eq(technicalCategories.code, parsed.data.code)).limit(1);
    if (existing) throw new ConflictError(`La catégorie « ${parsed.data.code} » existe déjà.`);
    const [created] = await db.insert(technicalCategories).values(parsed.data).returning();
    res.status(201).json(created);
  } catch (error) {
    next(error);
  }
});

classesRouter.patch('/technical-categories/:id', requireAuth, requirePermission('classes:manage'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new ValidationError('Identifiant invalide.');
    const parsed = technicalCategorySchema.partial().safeParse(req.body);
    if (!parsed.success) throw new ValidationError('Catégorie technique invalide.', parsed.error.flatten());
    const [updated] = await db
      .update(technicalCategories)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(technicalCategories.id, id))
      .returning();
    if (!updated) throw new NotFoundError('Catégorie technique introuvable.');
    res.json(updated);
  } catch (error) {
    next(error);
  }
});

classesRouter.delete('/technical-categories/:id', requireAuth, requirePermission('classes:manage'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new ValidationError('Identifiant invalide.');
    await db.delete(technicalCategories).where(eq(technicalCategories.id, id));
    res.status(204).send();
  } catch (error) {
    next(error);
  }
});

// --- Niveaux ---
classesRouter.get(
  '/levels',
  requireAuth,
  requirePermission('classes:read'),
  async (_req, res, next) => {
    try {
      const items = await service.listLevels();
      res.json({ items });
    } catch (error) {
      next(error);
    }
  }
);

classesRouter.post(
  '/levels',
  requireAuth,
  requirePermission('classes:manage'),
  async (req, res, next) => {
    try {
      const parsed = createLevelSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Données de niveau invalides.', parsed.error.flatten());
      }
      const created = await service.createLevel(parsed.data, {
        id: req.currentUser!.id,
        email: req.currentUser!.email,
        ipAddress: req.ip,
      });
      res.status(201).json(created);
    } catch (error) {
      next(error);
    }
  }
);

classesRouter.post(
  '/levels/seed-defaults',
  requireAuth,
  requirePermission('classes:manage'),
  async (req, res, next) => {
    try {
      const items = await service.initializeDefaultLevels({
        id: req.currentUser!.id,
        email: req.currentUser!.email,
        ipAddress: req.ip,
      });
      res.json({ items });
    } catch (error) {
      next(error);
    }
  }
);

classesRouter.patch(
  '/levels/:id',
  requireAuth,
  requirePermission('classes:manage'),
  async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) throw new ValidationError('Identifiant invalide.');
      const parsed = updateLevelSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Données invalides.', parsed.error.flatten());
      }
      const updated = await service.updateLevel(id, parsed.data, {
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

classesRouter.delete(
  '/levels/:id',
  requireAuth,
  requirePermission('classes:manage'),
  async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) throw new ValidationError('Identifiant invalide.');
      await service.deleteLevel(id, {
        id: req.currentUser!.id,
        email: req.currentUser!.email,
        ipAddress: req.ip,
      });
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  }
);

// --- Séries ---
classesRouter.get(
  '/series',
  requireAuth,
  requirePermission('classes:read'),
  async (_req, res, next) => {
    try {
      const items = await service.listSeries();
      res.json({ items });
    } catch (error) {
      next(error);
    }
  }
);

classesRouter.post(
  '/series',
  requireAuth,
  requirePermission('classes:manage'),
  async (req, res, next) => {
    try {
      const parsed = createSeriesSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Données de série invalides.', parsed.error.flatten());
      }
      const created = await service.createSeries(parsed.data, {
        id: req.currentUser!.id,
        email: req.currentUser!.email,
        ipAddress: req.ip,
      });
      res.status(201).json(created);
    } catch (error) {
      next(error);
    }
  }
);

classesRouter.post(
  '/series/seed-defaults',
  requireAuth,
  requirePermission('classes:manage'),
  async (req, res, next) => {
    try {
      const items = await service.initializeDefaultSeries({
        id: req.currentUser!.id,
        email: req.currentUser!.email,
        ipAddress: req.ip,
      });
      res.json({ items });
    } catch (error) {
      next(error);
    }
  }
);

classesRouter.patch(
  '/series/:id',
  requireAuth,
  requirePermission('classes:manage'),
  async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) throw new ValidationError('Identifiant invalide.');
      const parsed = updateSeriesSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Données invalides.', parsed.error.flatten());
      }
      const updated = await service.updateSeries(id, parsed.data, {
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

classesRouter.delete(
  '/series/:id',
  requireAuth,
  requirePermission('classes:manage'),
  async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) throw new ValidationError('Identifiant invalide.');
      await service.deleteSeries(id, {
        id: req.currentUser!.id,
        email: req.currentUser!.email,
        ipAddress: req.ip,
      });
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  }
);

// --- Salles ---
classesRouter.get(
  '/classrooms',
  requireAuth,
  requirePermission('classes:read'),
  async (_req, res, next) => {
    try {
      const items = await service.listClassrooms();
      res.json({ items });
    } catch (error) {
      next(error);
    }
  }
);

classesRouter.post(
  '/classrooms',
  requireAuth,
  requirePermission('classes:manage'),
  async (req, res, next) => {
    try {
      const parsed = createClassroomSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Données de salle invalides.', parsed.error.flatten());
      }
      const created = await service.createClassroom(parsed.data, {
        id: req.currentUser!.id,
        email: req.currentUser!.email,
        ipAddress: req.ip,
      });
      res.status(201).json(created);
    } catch (error) {
      next(error);
    }
  }
);

classesRouter.patch(
  '/classrooms/:id',
  requireAuth,
  requirePermission('classes:manage'),
  async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) throw new ValidationError('Identifiant invalide.');
      const parsed = updateClassroomSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Données invalides.', parsed.error.flatten());
      }
      const updated = await service.updateClassroom(id, parsed.data, {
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

classesRouter.delete(
  '/classrooms/:id',
  requireAuth,
  requirePermission('classes:manage'),
  async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) throw new ValidationError('Identifiant invalide.');
      await service.deleteClassroom(id, {
        id: req.currentUser!.id,
        email: req.currentUser!.email,
        ipAddress: req.ip,
      });
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  }
);

// --- Classes ---
classesRouter.get(
  '/',
  requireAuth,
  requirePermission('classes:read'),
  async (req, res, next) => {
    try {
      const parsed = listClassesQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new ValidationError('Filtres invalides.', parsed.error.flatten());
      }
      const result = await service.listClasses(parsed.data);
      const scope = await resolveUserAccessScope(req.currentUser!);
      if (!scope.unrestricted && scope.allowedClassIds !== null) {
        const filtered = result.items.filter((c) => scope.allowedClassIds!.includes(c.id));
        res.json({
          items: filtered,
          pagination: {
            ...result.pagination,
            total: filtered.length,
            totalPages: Math.max(1, Math.ceil(filtered.length / result.pagination.limit)),
          },
        });
        return;
      }
      res.json(result);
    } catch (error) {
      next(error);
    }
  }
);

classesRouter.post(
  '/',
  requireAuth,
  requirePermission('classes:manage'),
  async (req, res, next) => {
    try {
      const parsed = createClassSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Données de classe invalides.', parsed.error.flatten());
      }
      const created = await service.createClass(parsed.data, {
        id: req.currentUser!.id,
        email: req.currentUser!.email,
        ipAddress: req.ip,
      });
      res.status(201).json(created);
    } catch (error) {
      next(error);
    }
  }
);

classesRouter.get(
  '/:id',
  requireAuth,
  requirePermission('classes:read'),
  async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) throw new ValidationError('Identifiant invalide.');
      await assertClassInScope(req.currentUser!, id);
      const cls = await service.getClassById(id);
      res.json(cls);
    } catch (error) {
      next(error);
    }
  }
);

classesRouter.patch(
  '/:id',
  requireAuth,
  requirePermission('classes:manage'),
  async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) throw new ValidationError('Identifiant invalide.');
      const parsed = updateClassSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Données de mise à jour invalides.', parsed.error.flatten());
      }
      const updated = await service.updateClass(id, parsed.data, {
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

classesRouter.delete(
  '/:id',
  requireAuth,
  requirePermission('classes:manage'),
  async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) throw new ValidationError('Identifiant invalide.');
      const force = req.query.force === 'true';
      await service.deleteClass(id, force, {
        id: req.currentUser!.id,
        email: req.currentUser!.email,
        ipAddress: req.ip,
      });
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  }
);

classesRouter.get(
  '/:id/students',
  requireAuth,
  requirePermission('classes:read'),
  requirePermission('students:read'),
  async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) throw new ValidationError('Identifiant invalide.');
      await assertClassInScope(req.currentUser!, id);
      const [classInfo, students] = await Promise.all([
        service.getClassById(id),
        findStudentsInClass(id),
      ]);
      // Alphabetical numbering within class roster
      const sorted = [...students]
        .sort((a, b) =>
          `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`, 'fr')
        )
        .map((s, idx) => ({ ...s, classOrderNumber: idx + 1 }));
      res.json({
        classInfo,
        students: sorted,
      });
    } catch (error) {
      next(error);
    }
  }
);
