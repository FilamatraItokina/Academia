import { Router } from 'express';
import { requireAuth, requirePermission } from '../../middleware/auth.ts';
import { ValidationError } from '../../shared/errors.ts';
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
