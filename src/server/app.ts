import express, { type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { checkDatabaseHealth } from '../db/index.ts';
import { errorHandler } from './middleware/errorHandler.ts';
import { academicYearsRouter } from './modules/academic-years/academic-year.routes.ts';
import { archivesRouter } from './modules/archives/archive.routes.ts';
import { attendanceRouter } from './modules/attendance/attendance.routes.ts';
import { auditRouter } from './modules/audit/audit.routes.ts';
import { authRouter } from './modules/auth/auth.routes.ts';
import { classesRouter } from './modules/classes/class.routes.ts';
import { docsRouter } from './modules/docs/openapi.ts';
import { eventsRouter } from './modules/events/event.routes.ts';
import { gradesRouter } from './modules/grades/grade.routes.ts';
import { guardiansRouter } from './modules/guardians/guardian.routes.ts';
import { reportCardsRouter } from './modules/report-cards/report-card.routes.ts';
import { schoolsRouter } from './modules/schools/school.routes.ts';
import { settingsRouter } from './modules/settings/settings.routes.ts';
import { studentsRouter } from './modules/students/student.routes.ts';
import { subjectsRouter } from './modules/subjects/subject.routes.ts';
import { syncRouter } from './modules/sync/sync.routes.ts';
import { teachersRouter } from './modules/teachers/teacher.routes.ts';
import { timetableRouter } from './modules/timetable/timetable.routes.ts';
import { rolesRouter, usersRouter } from './modules/users/user.routes.ts';

function securityHeadersMiddleware(req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');

  if (req.path.startsWith('/api/')) {
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  }
  if (req.secure) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
}

function noStoreCacheMiddleware(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  next();
}

export function createApiApp() {
  const app = express();
  const allowedOrigins = new Set(
    (process.env.CORS_ALLOWED_ORIGINS ?? '')
      .split(',')
      .map((origin) => origin.trim().replace(/\/+$/, ''))
      .filter(Boolean)
  );
  const isAllowedOrigin = (origin: string): boolean => {
    if (allowedOrigins.has(origin)) {
      return true;
    }
    try {
      const parsed = new URL(origin);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return false;
      }
      if (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') {
        return false;
      }
      if (!parsed.port) {
        return true;
      }
      const port = Number(parsed.port);
      return Number.isInteger(port) && port >= 1 && port <= 65535;
    } catch {
      return false;
    }
  };

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(securityHeadersMiddleware);
  app.use((req, res, next) => {
    const origin = req.get('Origin');
    if (!origin || !isAllowedOrigin(origin)) {
      next();
      return;
    }
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Authorization, Content-Type, X-Idempotency-Key'
    );
    res.setHeader('Access-Control-Expose-Headers', 'X-Idempotency-Replayed');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });
  app.use(express.json({ limit: '2mb' }));

  app.get('/healthz', (_req, res) => {
    void checkDatabaseHealth()
      .then(() => res.status(200).json({ status: 'ok', database: 'ok', engine: 'sqlite' }))
      .catch(() => res.status(503).json({ status: 'error', database: 'unavailable', engine: 'sqlite' }));
  });

  const rateLimitMessage = {
    error: {
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Trop de requêtes effectuées. Veuillez patienter un instant.',
    },
  };

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 180,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: rateLimitMessage,
  });

  const sensitiveLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 30,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: rateLimitMessage,
  });

  const importLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: rateLimitMessage,
  });

  app.use('/api/v1', noStoreCacheMiddleware, apiLimiter);

  app.use('/api/v1/docs', noStoreCacheMiddleware, docsRouter);
  app.use('/api/v1/auth', sensitiveLimiter, noStoreCacheMiddleware, authRouter);
  app.use('/api/v1/schools', sensitiveLimiter, noStoreCacheMiddleware, schoolsRouter);
  app.use('/api/v1/users', sensitiveLimiter, noStoreCacheMiddleware, usersRouter);
  app.use('/api/v1/roles', sensitiveLimiter, noStoreCacheMiddleware, rolesRouter);
  app.use('/api/v1/settings', sensitiveLimiter, settingsRouter);
  app.use('/api/v1/audit-logs', noStoreCacheMiddleware, auditRouter);
  app.use('/api/v1/academic-years', academicYearsRouter);
  app.use('/api/v1/classes', classesRouter);
  app.use('/api/v1/students/import', importLimiter);
  app.use('/api/v1/students/export', noStoreCacheMiddleware);
  app.use('/api/v1/students', studentsRouter);
  app.use('/api/v1/teachers', teachersRouter);
  app.use('/api/v1/guardians', guardiansRouter);
  app.use('/api/v1/attendance', attendanceRouter);
  app.use('/api/v1/events', eventsRouter);
  app.use('/api/v1/subjects', subjectsRouter);
  app.use('/api/v1/grades', gradesRouter);
  app.use('/api/v1/report-cards', reportCardsRouter);
  app.use('/api/v1/timetable', timetableRouter);
  app.use('/api/v1/archives', noStoreCacheMiddleware, archivesRouter);
  app.use('/api/v1/sync', sensitiveLimiter, noStoreCacheMiddleware, syncRouter);

  app.use('/api/v1', (_req, res) => {
    res.status(404).json({
      error: {
        code: 'ENDPOINT_NOT_FOUND',
        message: 'Point de terminaison API introuvable.',
      },
    });
  });

  app.use(errorHandler);
  return app;
}
