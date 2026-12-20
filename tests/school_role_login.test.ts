import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

describe('School device binding & role login', () => {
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
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'academia-role-login-test-'));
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

  const post = (urlPath: string, body: unknown, token?: string) =>
    fetch(`${baseUrl}/api/v1${urlPath}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });

  it('lets roles log in on a linked PC without the school password, and revokes the link on password change', async () => {
    const regRes = await post('/schools/register', {
      name: 'Lycée Gamma',
      adminFirstName: 'Gina',
      adminLastName: 'Rakoto',
      adminEmail: 'gina@gamma.test',
      password: 'GammaPassword!2026',
    });
    expect(regRes.status).toBe(201);
    const reg = (await regRes.json()) as {
      token: string;
      deviceToken: string;
      school: { id: number };
    };
    expect(reg.deviceToken.startsWith('device.')).toBe(true);

    // Admin can set a login password for a teacher account inside the school
    const teacherRes = await post(
      '/users',
      {
        email: 'teacher@gamma.test',
        firstName: 'Tiana',
        lastName: 'Rabe',
        roleCodes: ['TEACHER'],
        isActive: true,
        localPassword: 'TeacherPass!2026',
      },
      reg.token
    );
    expect(teacherRes.status).toBe(201);

    // Teacher logs in through the device binding
    const teacherLogin = await post('/schools/role-login', {
      deviceToken: reg.deviceToken,
      email: 'teacher@gamma.test',
      password: 'TeacherPass!2026',
    });
    expect(teacherLogin.status).toBe(200);
    const teacherSession = (await teacherLogin.json()) as {
      token: string;
      user: { email: string; roles: Array<{ code: string }> };
      school: { id: number };
    };
    expect(teacherSession.token.startsWith('school.')).toBe(true);
    expect(teacherSession.school.id).toBe(reg.school.id);
    expect(teacherSession.user.roles.map((r) => r.code)).toEqual(['TEACHER']);

    const meRes = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { Authorization: `Bearer ${teacherSession.token}` },
    });
    expect(meRes.status).toBe(200);
    expect(((await meRes.json()) as { user: { email: string } }).user.email).toBe(
      'teacher@gamma.test'
    );

    // Admin logs in with registration e-mail + school password
    const adminLogin = await post('/schools/role-login', {
      deviceToken: reg.deviceToken,
      email: 'gina@gamma.test',
      password: 'GammaPassword!2026',
    });
    expect(adminLogin.status).toBe(200);

    // Wrong password and forged device token are rejected
    const wrong = await post('/schools/role-login', {
      deviceToken: reg.deviceToken,
      email: 'teacher@gamma.test',
      password: 'nope-nope',
    });
    expect(wrong.status).toBe(401);
    expect(((await wrong.json()) as { error: { code: string } }).error.code).toBe('UNAUTHORIZED');

    const forged = await post('/schools/role-login', {
      deviceToken: `${reg.deviceToken.slice(0, -2)}xx`,
      email: 'teacher@gamma.test',
      password: 'TeacherPass!2026',
    });
    expect(forged.status).toBe(401);
    expect(((await forged.json()) as { error: { code: string } }).error.code).toBe(
      'SCHOOL_DEVICE_REVOKED'
    );

    // Changing the school password unlinks previously linked PCs
    const changeRes = await post(
      '/schools/password',
      { currentPassword: 'GammaPassword!2026', newPassword: 'GammaPassword!2027' },
      reg.token
    );
    expect(changeRes.status).toBe(204);
    const revoked = await post('/schools/role-login', {
      deviceToken: reg.deviceToken,
      email: 'teacher@gamma.test',
      password: 'TeacherPass!2026',
    });
    expect(revoked.status).toBe(401);
    expect(((await revoked.json()) as { error: { code: string } }).error.code).toBe(
      'SCHOOL_DEVICE_REVOKED'
    );

    // A fresh school login re-links the PC
    const relogin = await post('/schools/login', {
      name: 'Lycée Gamma',
      password: 'GammaPassword!2027',
    });
    expect(relogin.status).toBe(200);
    const relinked = (await relogin.json()) as { deviceToken: string };
    const afterRelink = await post('/schools/role-login', {
      deviceToken: relinked.deviceToken,
      email: 'teacher@gamma.test',
      password: 'TeacherPass!2026',
    });
    expect(afterRelink.status).toBe(200);

    // The founding administrator's password follows the school password rotation
    const adminOldPassword = await post('/schools/role-login', {
      deviceToken: relinked.deviceToken,
      email: 'gina@gamma.test',
      password: 'GammaPassword!2026',
    });
    expect(adminOldPassword.status).toBe(401);
    const adminNewPassword = await post('/schools/role-login', {
      deviceToken: relinked.deviceToken,
      email: 'gina@gamma.test',
      password: 'GammaPassword!2027',
    });
    expect(adminNewPassword.status).toBe(200);
  });
});
