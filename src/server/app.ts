import express, { type NextFunction, type Request, type Response } from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { createHmac } from 'node:crypto';
import { checkDatabaseHealth } from '../db/index.ts';
import { errorHandler } from './middleware/errorHandler.ts';
import { SqliteRateLimitStore } from './middleware/sqliteRateLimitStore.ts';
import { academicYearsRouter } from './modules/academic-years/academic-year.routes.ts';
import { archivesRouter } from './modules/archives/archive.routes.ts';
import { archiveSnapshotsRouter } from './modules/archives/snapshot.routes.ts';
import { attendanceRouter } from './modules/attendance/attendance.routes.ts';
import { auditRouter } from './modules/audit/audit.routes.ts';
import { authRouter } from './modules/auth/auth.routes.ts';
import { calendarRouter } from './modules/calendar/calendar.routes.ts';
import { classesRouter } from './modules/classes/class.routes.ts';
import { docsRouter } from './modules/docs/openapi.ts';
import { eventsRouter } from './modules/events/event.routes.ts';
import { deliberationsRouter } from './modules/deliberations/deliberation.routes.ts';
import { gradesRouter } from './modules/grades/grade.routes.ts';
import { guardiansRouter } from './modules/guardians/guardian.routes.ts';
import { reportCardsRouter } from './modules/report-cards/report-card.routes.ts';
import { schoolsRouter } from './modules/schools/school.routes.ts';
import { settingsRouter } from './modules/settings/settings.routes.ts';
import { statisticsRouter } from './modules/statistics/statistics.routes.ts';
import { studentsRouter } from './modules/students/student.routes.ts';
import { subjectsRouter } from './modules/subjects/subject.routes.ts';
import { tasksRouter } from './modules/tasks/task.routes.ts';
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
    res.setHeader('X-Frame-Options', 'DENY');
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

function resolveTrustProxy(): boolean | number | string {
  const raw = process.env.TRUST_PROXY?.trim();
  if (!raw || raw.toLowerCase() === 'false' || raw === '0') {
    return false;
  }
  if (raw.toLowerCase() === 'true') {
    return true;
  }
  const asNum = Number(raw);
  if (Number.isInteger(asNum) && asNum > 0) {
    return asNum;
  }
  return raw;
}

function getRateLimitIp(req: Request): string {
  return ipKeyGenerator(req.ip || req.socket.remoteAddress || 'unknown', 64);
}

function getAuthAccountKey(email: string, ip: string): string {
  const secret =
    process.env.AUTH_RATE_LIMIT_SECRET?.trim() ||
    process.env.LOCAL_SESSION_SECRET?.trim() ||
    'academia-development-auth-rate-limit-secret';
  const emailDigest = createHmac('sha256', secret).update(email, 'utf8').digest('hex');
  return `${ip}|${emailDigest}`;
}

export function createApiApp() {
  const app = express();
  const isProduction = process.env.NODE_ENV === 'production';
  const allowedOrigins = new Set(
    (process.env.CORS_ALLOWED_ORIGINS ?? '')
      .split(',')
      .map((origin) => origin.trim().replace(/\/+$/, ''))
      .filter(Boolean)
  );
  const isAllowedOrigin = (origin: string): boolean => {
    const normalized = origin.trim().replace(/\/+$/, '');
    if (allowedOrigins.has(normalized)) {
      return true;
    }
    if (isProduction) {
      return false;
    }
    try {
      const parsed = new URL(normalized);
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
  app.set('trust proxy', resolveTrustProxy());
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

  // Keep Express trust proxy opt-in (default false for LAN security) while silencing proxy-header validation noise behind managed reverse proxies.
  const rateLimitValidate = {
    xForwardedForHeader: false,
    forwardedHeader: false,
  };

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 180,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    validate: rateLimitValidate,
    store: new SqliteRateLimitStore('api'),
    message: rateLimitMessage,
  });

  const sensitiveLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 30,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    validate: rateLimitValidate,
    store: new SqliteRateLimitStore('sensitive'),
    message: rateLimitMessage,
  });

  const authRateLimitMessage = {
    error: {
      code: 'AUTH_RATE_LIMIT_EXCEEDED',
      message: 'Trop de tentatives d’authentification. Veuillez patienter avant de réessayer.',
    },
  };

  // Per-account + IP rate limit prevents one abusive client behind a school NAT from locking out other staff.
  const authAccountLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    skipSuccessfulRequests: true,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    validate: rateLimitValidate,
    store: new SqliteRateLimitStore('auth-acct'),
    keyGenerator: (req) => {
      const ip = getRateLimitIp(req);
      const body = req.body as { email?: unknown; adminEmail?: unknown } | undefined;
      const rawEmail =
        typeof body?.email === 'string'
          ? body.email
          : typeof body?.adminEmail === 'string'
            ? body.adminEmail
            : '';
      const email = rawEmail.trim().toLowerCase().slice(0, 128);
      return email ? getAuthAccountKey(email, ip) : ip;
    },
    message: authRateLimitMessage,
  });

  // Higher per-IP ceiling blocks credential spraying across many accounts from one IP.
  const authIpCeilingLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 40,
    skipSuccessfulRequests: true,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    validate: rateLimitValidate,
    store: new SqliteRateLimitStore('auth-ip'),
    message: authRateLimitMessage,
  });

  const importLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    validate: rateLimitValidate,
    store: new SqliteRateLimitStore('import'),
    message: rateLimitMessage,
  });

  const exportLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 20,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    validate: rateLimitValidate,
    store: new SqliteRateLimitStore('export'),
    message: rateLimitMessage,
  });

  app.use('/api/v1', noStoreCacheMiddleware, apiLimiter);

  app.use('/api/v1/docs', noStoreCacheMiddleware, docsRouter);
  app.use('/api/v1/auth/change-password', authIpCeilingLimiter, authAccountLimiter);
  app.use('/api/v1/auth', sensitiveLimiter, noStoreCacheMiddleware, authRouter);
  app.use('/api/v1/schools/login-user', authIpCeilingLimiter, authAccountLimiter);
  app.use('/api/v1/schools/register', authIpCeilingLimiter, authAccountLimiter);
  app.use('/api/v1/schools', sensitiveLimiter, noStoreCacheMiddleware, schoolsRouter);
  app.use('/api/v1/users', sensitiveLimiter, noStoreCacheMiddleware, usersRouter);
  app.use('/api/v1/roles', sensitiveLimiter, noStoreCacheMiddleware, rolesRouter);
  app.use('/api/v1/settings/database-backup', exportLimiter);
  app.use('/api/v1/settings', sensitiveLimiter, settingsRouter);
  app.use('/api/v1/audit-logs', noStoreCacheMiddleware, auditRouter);
  app.use('/api/v1/academic-years', academicYearsRouter);
  app.use('/api/v1/classes', classesRouter);
  app.use('/api/v1/students/import', importLimiter);
  app.use('/api/v1/students/export', exportLimiter, noStoreCacheMiddleware);
  app.use('/api/v1/students', studentsRouter);
  app.use('/api/v1/teachers', teachersRouter);
  app.use('/api/v1/guardians', guardiansRouter);
  app.use('/api/v1/attendance', attendanceRouter);
  app.use('/api/v1/events', eventsRouter);
  app.use('/api/v1/subjects', subjectsRouter);
  app.use('/api/v1/grades', gradesRouter);
  app.use('/api/v1/report-cards/public/verify', exportLimiter, noStoreCacheMiddleware);
  app.use('/api/v1/report-cards/class/pdf', exportLimiter);
  app.get('/api/v1/report-cards/:id/pdf', exportLimiter);
  app.get('/api/v1/report-cards/:id/docx', exportLimiter);
  app.use('/api/v1/report-cards', reportCardsRouter);
  app.use('/api/v1/timetable', timetableRouter);
  app.use('/api/v1/deliberations', deliberationsRouter);
  app.use('/api/v1/tasks', tasksRouter);
  app.use('/api/v1/calendar', calendarRouter);
  app.use('/api/v1/statistics', statisticsRouter);
  app.use('/api/v1/archives', exportLimiter, noStoreCacheMiddleware, archiveSnapshotsRouter);
  app.use('/api/v1/archives', exportLimiter, noStoreCacheMiddleware, archivesRouter);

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
