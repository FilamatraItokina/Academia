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
    expect(() => assertStaffAnalyticsRole(['TEACHER'])).not.toThrow();
    expect(() => assertStaffAnalyticsRole(['ADMIN'])).not.toThrow();
    expect(() => assertStaffAnalyticsRole(['SECRETARY'])).not.toThrow();
    expect(() => assertStaffAnalyticsRole(['STUDENT'])).toThrow(ForbiddenError);
    expect(() => assertStaffAnalyticsRole(['PARENT'])).toThrow(ForbiddenError);

    expect(() => assertStaffGradesAnalyticsRole(['PRINCIPAL'])).not.toThrow();
    expect(() => assertStaffGradesAnalyticsRole(['SECRETARY'])).not.toThrow();
    expect(() => assertStaffGradesAnalyticsRole(['STUDENT'])).toThrow(ForbiddenError);
    expect(() => assertStaffGradesAnalyticsRole(['PARENT'])).toThrow(ForbiddenError);
    expect(isPrivilegedGradeStaffRole(['SECRETARY'], true)).toBe(true);
    expect(isPrivilegedGradeStaffRole(['SECRETARY'], false)).toBe(false);
    expect(isPrivilegedGradeStaffRole(['TEACHER'])).toBe(false);
  });

  describe('Express API middleware & route protections', () => {
    let server: http.Server;
    let baseUrl: string;
    const previousCorsAllowedOrigins = process.env.CORS_ALLOWED_ORIGINS;

    beforeAll(async () => {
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
      expect(res.headers.get('access-control-allow-headers')).toBe('Authorization, Content-Type');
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
  });
});
