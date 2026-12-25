import { asc, eq } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../../db/index.ts';
import { timetableBreaks } from '../../../db/schema.ts';
import { requireAuth, requirePermission } from '../../middleware/auth.ts';
import { NotFoundError, ValidationError } from '../../shared/errors.ts';
import {
  classroomTimetableQuerySchema,
  copyTimetableSchema,
  createTimetableSlotSchema,
  myTimetableQuerySchema,
  teacherTimetableQuerySchema,
  updateTimetableSlotSchema,
} from './timetable.schema.ts';
import * as service from './timetable.service.ts';

export const timetableRouter = Router();

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const timetableBreakSchema = z
  .object({
    academicYearId: z.coerce.number().int().positive(),
    label: z.string().trim().min(2).max(80),
    breakType: z.enum(['RECESS', 'LUNCH', 'OTHER']).default('RECESS'),
    dayOfWeek: z.coerce.number().int().min(1).max(6).nullable().optional(),
    startTime: z.string().regex(TIME_RE, 'Format HH:MM requis.'),
    endTime: z.string().regex(TIME_RE, 'Format HH:MM requis.'),
    sortOrder: z.coerce.number().int().min(1).max(50).default(1),
    isActive: z.boolean().default(true),
  })
  .refine((d) => d.endTime > d.startTime, {
    message: 'L’heure de fin doit être postérieure à l’heure de début.',
    path: ['endTime'],
  });

timetableRouter.get('/breaks', requireAuth, requirePermission('timetables:read'), async (req, res, next) => {
  try {
    const yearId = req.query.academicYearId ? Number(req.query.academicYearId) : null;
    const rows = await db
      .select()
      .from(timetableBreaks)
      .where(yearId && Number.isInteger(yearId) ? eq(timetableBreaks.academicYearId, yearId) : undefined)
      .orderBy(asc(timetableBreaks.startTime), asc(timetableBreaks.sortOrder));
    res.json({ items: rows });
  } catch (error) {
    next(error);
  }
});

timetableRouter.post('/breaks', requireAuth, requirePermission('timetables:manage'), async (req, res, next) => {
  try {
    const parsed = timetableBreakSchema.safeParse(req.body);
    if (!parsed.success) throw new ValidationError('Pause invalide.', parsed.error.flatten());
    const [created] = await db
      .insert(timetableBreaks)
      .values({ ...parsed.data, dayOfWeek: parsed.data.dayOfWeek ?? null })
      .returning();
    res.status(201).json(created);
  } catch (error) {
    next(error);
  }
});

timetableRouter.patch('/breaks/:id', requireAuth, requirePermission('timetables:manage'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new ValidationError('Identifiant invalide.');
    const parsed = timetableBreakSchema.partial().safeParse(req.body);
    if (!parsed.success) throw new ValidationError('Pause invalide.', parsed.error.flatten());
    const [updated] = await db
      .update(timetableBreaks)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(timetableBreaks.id, id))
      .returning();
    if (!updated) throw new NotFoundError('Pause introuvable.');
    res.json(updated);
  } catch (error) {
    next(error);
  }
});

timetableRouter.delete('/breaks/:id', requireAuth, requirePermission('timetables:manage'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new ValidationError('Identifiant invalide.');
    await db.delete(timetableBreaks).where(eq(timetableBreaks.id, id));
    res.status(204).send();
  } catch (error) {
    next(error);
  }
});

timetableRouter.get(
  '/my-schedule',
  requireAuth,
  requirePermission('timetables:read'),
  async (req, res, next) => {
    try {
      const parsed = myTimetableQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new ValidationError('Paramètres invalides.', parsed.error.flatten());
      }
      const data = await service.getMyTimetable(parsed.data, {
        id: req.currentUser!.id,
        email: req.currentUser!.email,
        roleCodes: req.currentUser!.roles.map((r) => r.code),
      });
      res.json(data);
    } catch (error) {
      next(error);
    }
  }
);

timetableRouter.get(
  '/classes/:classId',
  requireAuth,
  requirePermission('timetables:read'),
  async (req, res, next) => {
    try {
      const classId = Number(req.params.classId);
      if (!Number.isInteger(classId) || classId <= 0) {
        throw new ValidationError('Identifiant de classe invalide.');
      }
      const data = await service.getClassTimetable(classId, {
        id: req.currentUser!.id,
        email: req.currentUser!.email,
        roleCodes: req.currentUser!.roles.map((r) => r.code),
      });
      res.json(data);
    } catch (error) {
      next(error);
    }
  }
);

timetableRouter.get(
  '/teacher',
  requireAuth,
  requirePermission('timetables:read'),
  async (req, res, next) => {
    try {
      const parsed = teacherTimetableQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new ValidationError('Paramètres enseignant invalides.', parsed.error.flatten());
      }
      const data = await service.getTeacherTimetable(parsed.data, {
        id: req.currentUser!.id,
        email: req.currentUser!.email,
        roleCodes: req.currentUser!.roles.map((r) => r.code),
      });
      res.json(data);
    } catch (error) {
      next(error);
    }
  }
);

timetableRouter.get(
  '/classroom',
  requireAuth,
  requirePermission('timetables:read'),
  async (req, res, next) => {
    try {
      const parsed = classroomTimetableQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new ValidationError('Paramètres de salle invalides.', parsed.error.flatten());
      }
      const data = await service.getClassroomTimetable(parsed.data, {
        id: req.currentUser!.id,
        email: req.currentUser!.email,
        roleCodes: req.currentUser!.roles.map((r) => r.code),
      });
      res.json(data);
    } catch (error) {
      next(error);
    }
  }
);

timetableRouter.post(
  '/slots',
  requireAuth,
  requirePermission('timetables:manage'),
  async (req, res, next) => {
    try {
      const parsed = createTimetableSlotSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Données du créneau horaire invalides.', parsed.error.flatten());
      }
      const created = await service.createTimetableSlot(parsed.data, {
        id: req.currentUser!.id,
        email: req.currentUser!.email,
        roleCodes: req.currentUser!.roles.map((r) => r.code),
        ipAddress: req.ip,
      });
      res.status(201).json(created);
    } catch (error) {
      next(error);
    }
  }
);

timetableRouter.patch(
  '/slots/:id',
  requireAuth,
  requirePermission('timetables:manage'),
  async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        throw new ValidationError('Identifiant de créneau invalide.');
      }
      const parsed = updateTimetableSlotSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Données de mise à jour invalides.', parsed.error.flatten());
      }
      const updated = await service.updateTimetableSlot(id, parsed.data, {
        id: req.currentUser!.id,
        email: req.currentUser!.email,
        roleCodes: req.currentUser!.roles.map((r) => r.code),
        ipAddress: req.ip,
      });
      res.json(updated);
    } catch (error) {
      next(error);
    }
  }
);

timetableRouter.delete(
  '/slots/:id',
  requireAuth,
  requirePermission('timetables:manage'),
  async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        throw new ValidationError('Identifiant de créneau invalide.');
      }
      await service.deleteTimetableSlot(id, {
        id: req.currentUser!.id,
        email: req.currentUser!.email,
        roleCodes: req.currentUser!.roles.map((r) => r.code),
        ipAddress: req.ip,
      });
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  }
);

timetableRouter.post(
  '/classes/:classId/copy-from',
  requireAuth,
  requirePermission('timetables:manage'),
  async (req, res, next) => {
    try {
      const classId = Number(req.params.classId);
      if (!Number.isInteger(classId) || classId <= 0) {
        throw new ValidationError('Identifiant de classe cible invalide.');
      }
      const parsed = copyTimetableSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Paramètres de copie invalides.', parsed.error.flatten());
      }
      const result = await service.copyClassTimetable(classId, parsed.data, {
        id: req.currentUser!.id,
        email: req.currentUser!.email,
        roleCodes: req.currentUser!.roles.map((r) => r.code),
        ipAddress: req.ip,
      });
      res.json(result);
    } catch (error) {
      next(error);
    }
  }
);

timetableRouter.delete(
  '/classes/:classId/slots',
  requireAuth,
  requirePermission('timetables:manage'),
  async (req, res, next) => {
    try {
      const classId = Number(req.params.classId);
      if (!Number.isInteger(classId) || classId <= 0) {
        throw new ValidationError('Identifiant de classe invalide.');
      }
      const result = await service.clearClassTimetable(classId, {
        id: req.currentUser!.id,
        email: req.currentUser!.email,
        roleCodes: req.currentUser!.roles.map((r) => r.code),
        ipAddress: req.ip,
      });
      res.json(result);
    } catch (error) {
      next(error);
    }
  }
);
