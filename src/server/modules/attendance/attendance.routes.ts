import { Router } from 'express';
import { requireAuth, requirePermission } from '../../middleware/auth.ts';
import { ValidationError } from '../../shared/errors.ts';
import { onAttendanceChanged } from './attendance.events.ts';
import {
  attendanceRecordsQuerySchema,
  bulkMarkAttendanceSchema,
  classAnalyticsQuerySchema,
  classRollQuerySchema,
  dailySummaryQuerySchema,
  updateAttendanceSchema,
} from './attendance.schema.ts';
import * as service from './attendance.service.ts';

export const attendanceRouter = Router();

const MAX_SSE_STREAMS_GLOBAL = 200;
const MAX_SSE_STREAMS_PER_USER = 5;
let activeSseStreamsTotal = 0;
const activeSseStreamsByUser = new Map<number, number>();

attendanceRouter.get(
  '/stream',
  requireAuth,
  requirePermission('attendance:read'),
  requirePermission('students:read'),
  (req, res) => {
    const userId = req.currentUser!.id;
    const currentUserStreams = activeSseStreamsByUser.get(userId) ?? 0;

    if (
      activeSseStreamsTotal >= MAX_SSE_STREAMS_GLOBAL ||
      currentUserStreams >= MAX_SSE_STREAMS_PER_USER
    ) {
      res.status(429).json({
        error: {
          code: 'TOO_MANY_STREAMS',
          message: 'Nombre maximal de connexions temps réel atteint.',
        },
      });
      return;
    }

    activeSseStreamsTotal += 1;
    activeSseStreamsByUser.set(userId, currentUserStreams + 1);

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    res.write(`data: ${JSON.stringify({ type: 'connected', timestamp: new Date().toISOString() })}\n\n`);

    const unsubscribe = onAttendanceChanged((event) => {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    });

    const heartbeat = setInterval(() => {
      res.write(': ping\n\n');
    }, 25_000);

    let cleanedUp = false;
    const cleanup = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      clearInterval(heartbeat);
      unsubscribe();
      activeSseStreamsTotal = Math.max(0, activeSseStreamsTotal - 1);
      const remaining = (activeSseStreamsByUser.get(userId) ?? 1) - 1;
      if (remaining <= 0) {
        activeSseStreamsByUser.delete(userId);
      } else {
        activeSseStreamsByUser.set(userId, remaining);
      }
      res.end();
    };

    req.on('close', cleanup);
    res.on('close', cleanup);
  }
);

attendanceRouter.get(
  '/daily-summary',
  requireAuth,
  requirePermission('attendance:read'),
  requirePermission('students:read'),
  async (req, res, next) => {
    try {
      const parsed = dailySummaryQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new ValidationError('Paramètres de suivi invalides.', parsed.error.flatten());
      }
      const summary = await service.getDailySummary(parsed.data);
      res.json(summary);
    } catch (error) {
      next(error);
    }
  }
);

attendanceRouter.get(
  '/class-analytics',
  requireAuth,
  requirePermission('attendance:read'),
  requirePermission('classes:read'),
  async (req, res, next) => {
    try {
      const parsed = classAnalyticsQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new ValidationError('Paramètres d’analyse invalides.', parsed.error.flatten());
      }
      const analytics = await service.getClassAnalytics(
        parsed.data,
        req.currentUser!.roles.map((r) => r.code)
      );
      res.json(analytics);
    } catch (error) {
      next(error);
    }
  }
);

attendanceRouter.get(
  '/roll',
  requireAuth,
  requirePermission('attendance:read'),
  requirePermission('students:read'),
  async (req, res, next) => {
    try {
      const parsed = classRollQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new ValidationError('Paramètres de feuille d’appel invalides.', parsed.error.flatten());
      }
      const roll = await service.getClassRoll(parsed.data);
      res.json(roll);
    } catch (error) {
      next(error);
    }
  }
);

attendanceRouter.post(
  '/bulk',
  requireAuth,
  requirePermission('attendance:write'),
  requirePermission('students:read'),
  async (req, res, next) => {
    try {
      const parsed = bulkMarkAttendanceSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Données d’appel invalides.', parsed.error.flatten());
      }
      const result = await service.saveBulkAttendance(parsed.data, {
        id: req.currentUser!.id,
        email: req.currentUser!.email,
        ipAddress: req.ip,
      });
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }
);

attendanceRouter.get(
  '/records',
  requireAuth,
  requirePermission('attendance:read'),
  requirePermission('students:read'),
  async (req, res, next) => {
    try {
      const parsed = attendanceRecordsQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new ValidationError('Filtres d’historique invalides.', parsed.error.flatten());
      }
      const records = await service.listAttendanceRecords(parsed.data);
      res.json(records);
    } catch (error) {
      next(error);
    }
  }
);

attendanceRouter.patch(
  '/:id',
  requireAuth,
  requirePermission('attendance:write'),
  requirePermission('students:read'),
  async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        throw new ValidationError('Identifiant de présence invalide.');
      }
      const parsed = updateAttendanceSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Mise à jour invalide.', parsed.error.flatten());
      }
      const updated = await service.updateAttendance(id, parsed.data, {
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

attendanceRouter.delete(
  '/:id',
  requireAuth,
  requirePermission('attendance:write'),
  requirePermission('students:read'),
  async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        throw new ValidationError('Identifiant de présence invalide.');
      }
      await service.deleteAttendance(id, {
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

