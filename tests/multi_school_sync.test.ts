import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

describe('Multi-School Isolation, Exact-Name Login & Idempotent Sync', () => {
  let tempDir: string;
  let server: http.Server;
  let baseUrl: string;
  let closeDbFn: (() => Promise<void>) | undefined;
  const previousEnv = {
    SQLITE_DB_PATH: process.env.SQLITE_DB_PATH,
    LOCAL_SINGLE_PC_MODE: process.env.LOCAL_SINGLE_PC_MODE,
    ACADEMIA_DESKTOP_ELECTRON: process.env.ACADEMIA_DESKTOP_ELECTRON,
  };

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'academia-multischool-test-'));
    process.env.SQLITE_DB_PATH = path.join(tempDir, `registry-${crypto.randomUUID()}.db`);
    process.env.LOCAL_SINGLE_PC_MODE = 'false';
    process.env.ACADEMIA_DESKTOP_ELECTRON = 'false';

    const { initializeSqliteDatabase, closeDatabase } = await import('../src/db/index.ts');
    const { ensureFoundationSeeded } = await import('../src/server/config/rbac.ts');
    const { createApiApp } = await import('../src/server/app.ts');

    closeDbFn = closeDatabase;
    await initializeSqliteDatabase();
    await ensureFoundationSeeded();

    const app = createApiApp();
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Failed to bind multi-school test HTTP server');
    }
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
    }
    if (closeDbFn) {
      await closeDbFn();
    }
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
    for (const [k, v] of Object.entries(previousEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it('registers multiple schools, isolates records, enforces exact-name login, and deduplicates offline sync writes', async () => {
    // 1. Register School A with custom app branding
    const validPngIcon =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const regARes = await fetch(`${baseUrl}/api/v1/schools/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Lycée Alpha',
        appName: 'Alpha Campus',
        appIconUrl: validPngIcon,
        schoolType: 'LYCEE',
        academicSystem: 'TRIMESTER',
        gradingScale: 20,
        currency: 'EUR',
        address: '12 Rue des Sciences',
        phone: '+33123456789',
        email: 'contact@alpha.test',
        adminFirstName: 'Alice',
        adminLastName: 'Martin',
        adminEmail: 'alice@alpha.test',
        password: 'AlphaPassword!2026',
      }),
    });
    expect(regARes.status).toBe(201);
    const regA = (await regARes.json()) as {
      token: string;
      school: { id: number; name: string; appName: string; appIconUrl: string };
      user: { email: string };
    };
    expect(regA.token.startsWith('school.')).toBe(true);
    expect(regA.school.name).toBe('Lycée Alpha');
    expect(regA.school.appName).toBe('Alpha Campus');
    expect(regA.school.appIconUrl).toBe(validPngIcon);

    // Duplicate normalized name rejected with 409
    const dupRes = await fetch(`${baseUrl}/api/v1/schools/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: '  lycée   ALPHA ',
        adminFirstName: 'Dup',
        adminLastName: 'Test',
        adminEmail: 'dup@alpha.test',
        password: 'AnotherPassword!2026',
      }),
    });
    expect(dupRes.status).toBe(409);

    // 2. Register School B
    const regBRes = await fetch(`${baseUrl}/api/v1/schools/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Collège Beta',
        schoolType: 'COLLEGE',
        academicSystem: 'SEMESTER',
        gradingScale: 20,
        currency: 'XOF',
        adminFirstName: 'Benoit',
        adminLastName: 'Diop',
        adminEmail: 'benoit@beta.test',
        password: 'BetaPassword!2026',
      }),
    });
    expect(regBRes.status).toBe(201);
    const regB = (await regBRes.json()) as {
      token: string;
      school: { id: number; name: string };
    };
    expect(regB.school.id).not.toBe(regA.school.id);

    // 3. Create a student in School A with X-Idempotency-Key
    const idemKey = `sync-test-${crypto.randomUUID()}`;
    const createStudentBody = JSON.stringify({
      firstName: 'Kofi',
      lastName: 'Mensah',
      gender: 'M',
      dateOfBirth: '2010-05-14',
      placeOfBirth: 'Lomé',
      nationality: 'Togolaise',
      address: 'Quartier Nord',
      phone: '',
      email: '',
      medicalNotes: '',
    });

    const stRes1 = await fetch(`${baseUrl}/api/v1/students`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${regA.token}`,
        'Content-Type': 'application/json',
        'X-Idempotency-Key': idemKey,
      },
      body: createStudentBody,
    });
    expect(stRes1.status).toBe(201);
    const st1 = (await stRes1.json()) as { id: number; firstName: string; matricule: string };

    // Replay same request with same X-Idempotency-Key -> deduplicated!
    const stResReplay = await fetch(`${baseUrl}/api/v1/students`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${regA.token}`,
        'Content-Type': 'application/json',
        'X-Idempotency-Key': idemKey,
      },
      body: createStudentBody,
    });
    expect(stResReplay.status).toBe(201);
    expect(stResReplay.headers.get('x-idempotency-replayed')).toBe('true');
    const stReplay = (await stResReplay.json()) as { id: number; matricule: string };
    expect(stReplay.id).toBe(st1.id);

    // School A sees exactly 1 student
    const listARes = await fetch(`${baseUrl}/api/v1/students`, {
      headers: { Authorization: `Bearer ${regA.token}` },
    });
    expect(listARes.status).toBe(200);
    const listA = (await listARes.json()) as { items: Array<{ id: number }>; pagination: { total: number } };
    expect(listA.pagination.total).toBe(1);
    expect(listA.items[0].id).toBe(st1.id);

    // School B MUST see 0 students (strict isolation!)
    const listBRes = await fetch(`${baseUrl}/api/v1/students`, {
      headers: { Authorization: `Bearer ${regB.token}` },
    });
    expect(listBRes.status).toBe(200);
    const listB = (await listBRes.json()) as { items: Array<{ id: number }>; pagination: { total: number } };
    expect(listB.pagination.total).toBe(0);

    // 4. Exact-name login (case/whitespace normalized) + generic 401 checks
    const loginOk = await fetch(`${baseUrl}/api/v1/schools/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '  lycée alpha  ', password: 'AlphaPassword!2026' }),
    });
    expect(loginOk.status).toBe(200);
    const loginOkBody = (await loginOk.json()) as {
      token: string;
      school: { id: number; appName: string; appIconUrl: string };
    };
    expect(loginOkBody.school.id).toBe(regA.school.id);
    expect(loginOkBody.school.appName).toBe('Alpha Campus');
    expect(loginOkBody.school.appIconUrl).toBe(validPngIcon);

    // 4b. GET /schools/current returns custom branding and PATCH updates it
    const currentRes = await fetch(`${baseUrl}/api/v1/schools/current`, {
      headers: { Authorization: `Bearer ${loginOkBody.token}` },
    });
    expect(currentRes.status).toBe(200);
    const currentBody = (await currentRes.json()) as {
      school: { appName: string; appIconUrl: string };
    };
    expect(currentBody.school.appName).toBe('Alpha Campus');
    expect(currentBody.school.appIconUrl).toBe(validPngIcon);

    const svgRejectRes = await fetch(`${baseUrl}/api/v1/schools/branding`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${loginOkBody.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        appName: 'Alpha XSS',
        appIconUrl: 'data:image/svg+xml;base64,PHN2Zy8+',
      }),
    });
    expect(svgRejectRes.status).toBe(400);

    const brandUpdateRes = await fetch(`${baseUrl}/api/v1/schools/branding`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${loginOkBody.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        appName: 'Alpha Portail',
        appIconUrl: '',
      }),
    });
    expect(brandUpdateRes.status).toBe(200);
    const brandUpdated = (await brandUpdateRes.json()) as {
      school: { appName: string; appIconUrl: string };
    };
    expect(brandUpdated.school.appName).toBe('Alpha Portail');
    expect(brandUpdated.school.appIconUrl).toBe('');

    // Verify School B keeps default appName = school name and empty icon
    const currentBRes = await fetch(`${baseUrl}/api/v1/schools/current`, {
      headers: { Authorization: `Bearer ${regB.token}` },
    });
    expect(currentBRes.status).toBe(200);
    const currentB = (await currentBRes.json()) as {
      school: { appName: string; appIconUrl: string };
    };
    expect(currentB.school.appName).toBe('Collège Beta');
    expect(currentB.school.appIconUrl).toBe('');

    // 4c. Absences & retards bulk roll-call route is active and validates payloads strictly
    const rollGetRes = await fetch(`${baseUrl}/api/v1/attendance/class-roll?classId=1&date=2026-10-01`, {
      headers: { Authorization: `Bearer ${loginOkBody.token}` },
    });
    expect(rollGetRes.status).toBe(404);

    const rollPostRes = await fetch(`${baseUrl}/api/v1/attendance/bulk`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${loginOkBody.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ classId: 1, date: '2026-10-01', entries: [] }),
    });
    expect(rollPostRes.status).toBe(400);

    const badPass = await fetch(`${baseUrl}/api/v1/schools/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Lycée Alpha', password: 'WrongPassword!' }),
    });
    const unknownSchool = await fetch(`${baseUrl}/api/v1/schools/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'École Inconnue', password: 'WrongPassword!' }),
    });
    expect(badPass.status).toBe(401);
    expect(unknownSchool.status).toBe(401);
    expect((await badPass.json()).error.message).toBe((await unknownSchool.json()).error.message);

    // 5. Dynamic loopback CORS preflight on custom port
    const corsRes = await fetch(`${baseUrl}/api/v1/students`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'http://127.0.0.1:4567',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'authorization, content-type, x-idempotency-key',
      },
    });
    expect(corsRes.status).toBe(204);
    expect(corsRes.headers.get('access-control-allow-origin')).toBe('http://127.0.0.1:4567');
    expect(corsRes.headers.get('access-control-allow-headers')).toContain('X-Idempotency-Key');

    // 6. Password rotation invalidates old password
    const pwdChange = await fetch(`${baseUrl}/api/v1/schools/password`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${loginOkBody.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        currentPassword: 'AlphaPassword!2026',
        newPassword: 'AlphaNewPassword!2027',
      }),
    });
    expect(pwdChange.status).toBe(204);

    const oldLogin = await fetch(`${baseUrl}/api/v1/schools/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Lycée Alpha', password: 'AlphaPassword!2026' }),
    });
    expect(oldLogin.status).toBe(401);

    const newLogin = await fetch(`${baseUrl}/api/v1/schools/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Lycée Alpha', password: 'AlphaNewPassword!2027' }),
    });
    expect(newLogin.status).toBe(200);

    // 7. Public local-status exposes only non-sensitive school info (no hashes or emails)
    const statusRes = await fetch(`${baseUrl}/api/v1/schools/local-status`);
    expect(statusRes.status).toBe(200);
    const statusBody = (await statusRes.json()) as {
      hasSchool: boolean;
      schools: Array<Record<string, unknown>>;
    };
    expect(statusBody.hasSchool).toBe(true);
    expect(statusBody.schools.length).toBe(2);
    const schoolAPublic = statusBody.schools.find((s) => s.id === regA.school.id);
    expect(schoolAPublic?.name).toBe('Lycée Alpha');
    expect(schoolAPublic).not.toHaveProperty('passwordHash');
    expect(schoolAPublic).not.toHaveProperty('email');
    expect(schoolAPublic).not.toHaveProperty('adminEmail');

    // 8. Staff login on already-registered school requires only email + password (no school password)
    const staffBadRes = await fetch(`${baseUrl}/api/v1/schools/login-user`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        schoolId: regA.school.id,
        email: 'alice@alpha.test',
        password: 'WrongPassword!',
      }),
    });
    expect(staffBadRes.status).toBe(401);

    const staffOkRes = await fetch(`${baseUrl}/api/v1/schools/login-user`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        schoolId: regA.school.id,
        email: 'alice@alpha.test',
        password: 'AlphaPassword!2026',
      }),
    });
    expect(staffOkRes.status).toBe(200);
    const staffOkBody = (await staffOkRes.json()) as {
      token: string;
      school: { id: number; name: string };
      user: { email: string };
    };
    expect(staffOkBody.token.startsWith('school.')).toBe(true);
    expect(staffOkBody.school.id).toBe(regA.school.id);
    expect(staffOkBody.user.email).toBe('alice@alpha.test');
  });
});
