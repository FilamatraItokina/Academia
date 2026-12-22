import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sanitizeImageSrc } from '../src/client/utils/safeUrl.ts';
import { createApiApp } from '../src/server/app.ts';
import { assertStaffAnalyticsRole } from '../src/server/modules/attendance/attendance.service.ts';
import { sessionAuditSchema } from '../src/server/modules/auth/auth.schema.ts';
import {
  assertCanViewClassTermSummary,
  assertStaffGradesAnalyticsRole,
  isPrivilegedGradeStaffRole,
} from '../src/server/modules/grades/grade.service.ts';
import { safePhotoUrlSchema } from '../src/server/modules/students/student.schema.ts';
import {
  importStudentsFromCsv,
  MAX_CSV_IMPORT_ROWS,
} from '../src/server/modules/students/student.service.ts';
import { ForbiddenError, ValidationError } from '../src/server/shared/errors.ts';
import { redactAuditDetails } from '../src/server/modules/audit/audit.service.ts';
import {
  clearRevokedJtisForTest,
  issueLocalSessionToken,
  revokeSessionTokenJti,
  validatePasswordStrength,
  verifyLocalSessionToken,
} from '../src/server/modules/auth/local-auth.ts';
import { escapeLikePattern, isSafeHttpsImageUrl } from '../src/server/shared/sanitize.ts';

describe('Security Hardening & Access Control', () => {
  it('escapes LIKE/ILIKE wildcards and backslashes safely', () => {
    expect(escapeLikePattern('100%_test\\admin')).toBe('100\\%\\_test\\\\admin');
    expect(escapeLikePattern('Dupont')).toBe('Dupont');
  });

  it('allows only public HTTPS image URLs on server validation', () => {
    expect(isSafeHttpsImageUrl('https://cdn.example.edu/avatars/user.png')).toBe(true);
    expect(isSafeHttpsImageUrl('http://cdn.example.edu/avatars/user.png')).toBe(false);
    expect(isSafeHttpsImageUrl('http://127.0.0.1:8080/secret')).toBe(false);
    expect(isSafeHttpsImageUrl('https://169.254.169.254/latest/meta-data/')).toBe(false);
    expect(isSafeHttpsImageUrl('https://192.168.1.10/img.png')).toBe(false);
    expect(isSafeHttpsImageUrl('https://10.0.0.5/img.png')).toBe(false);
    expect(isSafeHttpsImageUrl('https://localhost/img.png')).toBe(false);
    expect(isSafeHttpsImageUrl('https://[::1]/img.png')).toBe(false);
    expect(isSafeHttpsImageUrl('https://user:pass@cdn.example.edu/img.png')).toBe(false);
    expect(isSafeHttpsImageUrl('javascript:alert(1)')).toBe(false);
  });

  it('validates student photoUrl schema against unsafe schemes and SVG payloads', () => {
    expect(safePhotoUrlSchema.safeParse('https://example.org/photo.jpg').success).toBe(true);
    expect(
      safePhotoUrlSchema.safeParse('data:image/jpeg;base64,/9j/4AAQSkZJRg==').success
    ).toBe(true);
    expect(safePhotoUrlSchema.safeParse('http://169.254.169.254/meta').success).toBe(false);
    expect(
      safePhotoUrlSchema.safeParse('data:image/svg+xml;base64,PHN2Zz4=').success
    ).toBe(false);
    expect(safePhotoUrlSchema.safeParse('javascript:alert(1)').success).toBe(false);
  });

  it('sanitizes image URLs on the client before rendering <img> elements', () => {
    expect(sanitizeImageSrc('https://lh3.googleusercontent.com/a/photo.jpg')).toBe(
      'https://lh3.googleusercontent.com/a/photo.jpg'
    );
    expect(sanitizeImageSrc('data:image/png;base64,iVBORw0KGgo=')).toBe(
      'data:image/png;base64,iVBORw0KGgo='
    );
    expect(sanitizeImageSrc('javascript:alert(document.cookie)')).toBeNull();
    expect(sanitizeImageSrc('http://example.com/avatar.png')).toBeNull();
    expect(sanitizeImageSrc('data:image/svg+xml;base64,PHN2Zz4=')).toBeNull();
    expect(sanitizeImageSrc('')).toBeNull();
  });

  it('validates session audit event payloads strictly', () => {
    expect(sessionAuditSchema.safeParse({ event: 'AUTH_LOGIN' }).success).toBe(true);
    expect(sessionAuditSchema.safeParse({ event: 'AUTH_LOGOUT' }).success).toBe(true);
    expect(sessionAuditSchema.safeParse({ event: 'ADMIN_ESCALATE' }).success).toBe(false);
    expect(sessionAuditSchema.safeParse({}).success).toBe(false);
  });

  it('rejects signed sessions with an implausible future issue time', () => {
    const realNow = Date.now;
    try {
      Date.now = () => realNow() + 5 * 60 * 1000;
      const futureToken = issueLocalSessionToken(1, 'future@academia.local');
      Date.now = realNow;
      expect(verifyLocalSessionToken(futureToken)).toBeNull();
    } finally {
      Date.now = realNow;
    }
  });

  it('enforces CSV import maximum batch size limit', async () => {
    const header = 'Nom;Prénom;Sexe;Date de naissance';
    const row = 'Martin;Léa;F;2011-05-12';
    const oversizedCsv = [header, ...Array(MAX_CSV_IMPORT_ROWS + 1).fill(row)].join('\n');

    await expect(
      importStudentsFromCsv(
        { csvContent: oversizedCsv },
        { id: 1, email: 'admin@academia.local', ipAddress: '127.0.0.1' }
      )
    ).rejects.toThrow(ValidationError);
  });

  it('blocks teachers from viewing class term summaries outside their assigned classes', () => {
    expect(() =>
      assertCanViewClassTermSummary({
        isStaffPrivileged: true,
        teacherId: null,
        classSubjectTeacherIds: [5, 6],
      })
    ).not.toThrow();

    expect(() =>
      assertCanViewClassTermSummary({
        isStaffPrivileged: false,
        teacherId: 5,
        classSubjectTeacherIds: [5, 8],
      })
    ).not.toThrow();

    expect(() =>
      assertCanViewClassTermSummary({
        isStaffPrivileged: false,
        teacherId: 9,
        classSubjectTeacherIds: [5, 8],
      })
    ).toThrow(ForbiddenError);
  });

  it('restricts cross-class attendance and grade analytics to school staff roles', () => {
    expect(() => assertStaffAnalyticsRole(['ADMIN'])).not.toThrow();
    expect(() => assertStaffAnalyticsRole(['SECRETARY'])).not.toThrow();
    expect(() => assertStaffAnalyticsRole(['SUPERVISOR'])).not.toThrow();
    expect(() => assertStaffAnalyticsRole(['TEACHER'])).toThrow(ForbiddenError);
    expect(() => assertStaffAnalyticsRole(['STUDENT'])).toThrow(ForbiddenError);
    expect(() => assertStaffAnalyticsRole(['PARENT'])).toThrow(ForbiddenError);

    expect(() => assertStaffGradesAnalyticsRole(['PRINCIPAL'])).not.toThrow();
    expect(() => assertStaffGradesAnalyticsRole(['SECRETARY'])).not.toThrow();
    expect(() => assertStaffGradesAnalyticsRole(['TEACHER'])).toThrow(ForbiddenError);
    expect(() => assertStaffGradesAnalyticsRole(['STUDENT'])).toThrow(ForbiddenError);
    expect(() => assertStaffGradesAnalyticsRole(['PARENT'])).toThrow(ForbiddenError);
    expect(isPrivilegedGradeStaffRole(['SECRETARY'], true)).toBe(true);
    expect(isPrivilegedGradeStaffRole(['SECRETARY'], false)).toBe(false);
    expect(isPrivilegedGradeStaffRole(['TEACHER'])).toBe(false);
  });

  describe('Express API middleware & route protections', () => {
    let server: http.Server;
    let baseUrl: string;
    let tempDir = '';
    let closeDbFn: (() => Promise<void>) | undefined;
    const previousCorsAllowedOrigins = process.env.CORS_ALLOWED_ORIGINS;
    const previousSqliteDbPath = process.env.SQLITE_DB_PATH;

    beforeAll(async () => {
      const fs = await import('node:fs');
      const os = await import('node:os');
      const path = await import('node:path');
      tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'academia-sec-test-'));
      process.env.SQLITE_DB_PATH = path.join(tempDir, 'academia.db');
      const dbMod = await import('../src/db/index.ts');
      closeDbFn = dbMod.closeDatabase;
      await dbMod.initializeSqliteDatabase();

      process.env.CORS_ALLOWED_ORIGINS = 'https://filamatraitokina.github.io';
      const app = createApiApp();
      server = http.createServer(app);
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        throw new Error('Failed to bind test HTTP server');
      }
      baseUrl = `http://127.0.0.1:${addr.port}`;
    });

    afterAll(async () => {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
      if (closeDbFn) {
        await closeDbFn();
      }
      if (tempDir) {
        const fs = await import('node:fs');
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
      if (previousSqliteDbPath === undefined) {
        delete process.env.SQLITE_DB_PATH;
      } else {
        process.env.SQLITE_DB_PATH = previousSqliteDbPath;
      }
      if (previousCorsAllowedOrigins === undefined) {
        delete process.env.CORS_ALLOWED_ORIGINS;
      } else {
        process.env.CORS_ALLOWED_ORIGINS = previousCorsAllowedOrigins;
      }
    });

    it('allows the exact GitHub Pages origin to preflight a bearer-token request', async () => {
      const res = await fetch(`${baseUrl}/api/v1/auth/session-audit`, {
        method: 'OPTIONS',
        headers: {
          Origin: 'https://filamatraitokina.github.io',
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'authorization,content-type',
        },
      });
      expect(res.status).toBe(204);
      expect(res.headers.get('access-control-allow-origin')).toBe(
        'https://filamatraitokina.github.io'
      );
      expect(res.headers.get('access-control-allow-headers')).toBe(
        'Authorization, Content-Type, X-Idempotency-Key'
      );
      expect(res.headers.get('access-control-allow-credentials')).toBeNull();
    });

    it('does not grant CORS access to other origins and disables HTTP caching for every API route', async () => {
      const res = await fetch(`${baseUrl}/api/v1/academic-years`, {
        headers: { Origin: 'https://attacker.example' },
      });
      expect(res.status).toBe(401);
      expect(res.headers.get('access-control-allow-origin')).toBeNull();
      expect(res.headers.get('cache-control')).toContain('no-store');
    });

    it('rejects unauthenticated requests to OpenAPI docs and sets security headers', async () => {
      const res = await fetch(`${baseUrl}/api/v1/docs/openapi.json`);
      expect(res.status).toBe(401);
      expect(res.headers.get('x-powered-by')).toBeNull();
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
      expect(res.headers.get('content-security-policy')).toBe(
        "default-src 'none'; frame-ancestors 'none'"
      );
      expect(res.headers.get('cache-control')).toContain('no-store');
    });

    it('returns 400 INVALID_JSON instead of 500 on malformed JSON request bodies', async () => {
      const res = await fetch(`${baseUrl}/api/v1/auth/session-audit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{"event": ',
      });
      expect(res.status).toBe(400);
      const body = (await res.json()) as { error?: { code?: string } };
      expect(body.error?.code).toBe('INVALID_JSON');
    });

    it('exposes only non-sensitive boolean flags at GET /api/v1/auth/mode', async () => {
      const res = await fetch(`${baseUrl}/api/v1/auth/mode`);
      expect(res.status).toBe(200);
      const body = (await res.json()) as Record<string, unknown>;
      expect(body).toEqual({
        openTestAccess: false,
        localSinglePcMode: false,
        multiSchoolEnabled: false,
      });
    });
  });

  it('redacts sensitive keys recursively in audit log details', () => {
    const sanitized = redactAuditDetails({
      email: 'admin@ecole.local',
      password: 'plain-password',
      nested: {
        passwordHash: 'scrypt$abc',
        accessToken: 'local.xyz',
        authorization: 'Bearer secret',
        note: 'keep-me',
      },
      items: [{ secret: 'top-secret', label: 'ok' }],
    }) as Record<string, unknown>;

    expect(sanitized.email).toBe('admin@ecole.local');
    expect(sanitized.password).toBe('[REDACTED]');
    const nested = sanitized.nested as Record<string, unknown>;
    expect(nested.passwordHash).toBe('[REDACTED]');
    expect(nested.accessToken).toBe('[REDACTED]');
    expect(nested.authorization).toBe('[REDACTED]');
    expect(nested.note).toBe('keep-me');
    const items = sanitized.items as Array<Record<string, unknown>>;
    expect(items[0].secret).toBe('[REDACTED]');
    expect(items[0].label).toBe('ok');
  });

  it('enforces strong password policy (length, complexity, common denylist) and supports jti token revocation', () => {
    expect(validatePasswordStrength('short1')).not.toBeNull();
    expect(validatePasswordStrength('Pass12345')).not.toBeNull(); // < 10 chars
    expect(validatePasswordStrength('onlyletters')).not.toBeNull();
    expect(validatePasswordStrength('1234567890')).not.toBeNull();
    expect(validatePasswordStrength('aaaaaaaaa1')).not.toBeNull();
    expect(validatePasswordStrength('MotDePasse2026')).not.toBeNull(); // common word
    expect(validatePasswordStrength('Password1234')).not.toBeNull(); // common word
    expect(validatePasswordStrength('Academia2026')).not.toBeNull(); // app name
    expect(validatePasswordStrength('CourDeMaths#2026')).toBeNull();

    clearRevokedJtisForTest();
    const token = issueLocalSessionToken(42, 'admin@ecole.local', 3);
    const verified = verifyLocalSessionToken(token);
    expect(verified).not.toBeNull();
    expect(verified?.ver).toBe(3);
    expect(verified?.jti.length).toBeGreaterThanOrEqual(16);
    expect(verified!.exp - verified!.iat).toBeLessThanOrEqual(12 * 60 * 60);

    revokeSessionTokenJti(verified!.jti, verified!.exp);
    expect(verifyLocalSessionToken(token)).toBeNull();
    clearRevokedJtisForTest();
  });

  it('validates production environment variables strictly in preflight checks', async () => {
    const { validateProductionEnv } = await import('../scripts/preflight-prod.mjs');

    const invalidResult = validateProductionEnv({
      NODE_ENV: 'production',
      OPEN_TEST_ACCESS: 'true',
      CORS_ALLOWED_ORIGINS: '*',
      SQLITE_DB_PATH: ':memory:',
      LOCAL_SESSION_SECRET: 'too-short',
      REPORT_CARD_SIGNING_SECRET: 'too-short',
    });
    expect(invalidResult.errors.length).toBeGreaterThanOrEqual(5);

    const validResult = validateProductionEnv({
      NODE_ENV: 'production',
      OPEN_TEST_ACCESS: 'false',
      CORS_ALLOWED_ORIGINS: 'https://academia.lycee-jean-moulin.fr',
      APP_DOMAIN: 'academia.lycee-jean-moulin.fr',
      SQLITE_DB_PATH: '/var/lib/academia/academia.db',
      LOCAL_SESSION_SECRET: 'a'.repeat(32),
      REPORT_CARD_SIGNING_SECRET: 'b'.repeat(32),
    });
    expect(validResult.errors).toEqual([]);
  });
});
