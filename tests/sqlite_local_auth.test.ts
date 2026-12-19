import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

describe('SQLite & Local Desktop Authentication Flow', () => {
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
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'academia-sqlite-test-'));
    process.env.SQLITE_DB_PATH = path.join(tempDir, `test-${crypto.randomUUID()}.db`);
    process.env.LOCAL_SINGLE_PC_MODE = 'true';
    process.env.ACADEMIA_DESKTOP_ELECTRON = 'true';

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
      throw new Error('Failed to bind test HTTP server');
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

  it('reports healthz as sqlite ok and detects initial local setup needed', async () => {
    const healthRes = await fetch(`${baseUrl}/healthz`);
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as { status: string; engine: string };
    expect(health).toEqual({ status: 'ok', database: 'ok', engine: 'sqlite' });

    const statusRes = await fetch(`${baseUrl}/api/v1/auth/local-status`);
    expect(statusRes.status).toBe(200);
    const status = (await statusRes.json()) as { localSinglePcMode: boolean; needsSetup: boolean };
    expect(status).toEqual({ localSinglePcMode: true, needsSetup: true });
  });

  it('provisions first local admin, prevents duplicate setup, authenticates, and exports SQLite backup', async () => {
    const setupRes = await fetch(`${baseUrl}/api/v1/auth/local-setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'directeur@ecole.local',
        firstName: 'Marc',
        lastName: 'Lefèvre',
        password: 'MotDePasseSolide!2026',
      }),
    });
    expect(setupRes.status).toBe(201);
    const setupBody = (await setupRes.json()) as {
      token: string;
      user: { email: string; roles: Array<{ code: string }>; permissions: string[] };
    };
    expect(setupBody.token.startsWith('local.')).toBe(true);
    expect(setupBody.user.email).toBe('directeur@ecole.local');
    expect(setupBody.user.roles.map((r) => r.code)).toContain('ADMIN');

    // Second setup attempt must be rejected with 409 Conflict
    const secondSetupRes = await fetch(`${baseUrl}/api/v1/auth/local-setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'autre@ecole.local',
        firstName: 'Pirate',
        lastName: 'Test',
        password: 'AutreMotDePasse123',
      }),
    });
    expect(secondSetupRes.status).toBe(409);

    // local-status should now report needsSetup: false
    const statusAfter = await fetch(`${baseUrl}/api/v1/auth/local-status`);
    expect((await statusAfter.json()) as { needsSetup: boolean }).toEqual({
      localSinglePcMode: true,
      needsSetup: false,
    });

    // Wrong password rejected
    const badLoginRes = await fetch(`${baseUrl}/api/v1/auth/local-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'directeur@ecole.local',
        password: 'MauvaisPassword',
      }),
    });
    expect(badLoginRes.status).toBe(401);

    // Correct password succeeds and returns bearer token
    const loginRes = await fetch(`${baseUrl}/api/v1/auth/local-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'directeur@ecole.local',
        password: 'MotDePasseSolide!2026',
      }),
    });
    expect(loginRes.status).toBe(200);
    const loginBody = (await loginRes.json()) as { token: string; user: { email: string } };
    expect(loginBody.token.startsWith('local.')).toBe(true);

    // Authenticated request with local bearer token succeeds
    const meRes = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { Authorization: `Bearer ${loginBody.token}` },
    });
    expect(meRes.status).toBe(200);

    // Allows local Electron desktop origin CORS preflight cleanly
    const corsRes = await fetch(`${baseUrl}/api/v1/settings/runtime-info`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'http://127.0.0.1:3000',
        'Access-Control-Request-Method': 'GET',
        'Access-Control-Request-Headers': 'authorization',
      },
    });
    expect(corsRes.status).toBe(204);
    expect(corsRes.headers.get('access-control-allow-origin')).toBe('http://127.0.0.1:3000');

    // Database backup export streams a valid SQLite file header ("SQLite format 3\0")
    const backupRes = await fetch(`${baseUrl}/api/v1/settings/database-backup`, {
      headers: { Authorization: `Bearer ${loginBody.token}` },
    });
    expect(backupRes.status).toBe(200);
    const buf = Buffer.from(await backupRes.arrayBuffer());
    expect(buf.subarray(0, 15).toString('utf8')).toBe('SQLite format 3');

    // Change password and verify new password works
    const pwdRes = await fetch(`${baseUrl}/api/v1/auth/local-password`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${loginBody.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        currentPassword: 'MotDePasseSolide!2026',
        newPassword: 'NouveauPassword!2027',
      }),
    });
    expect(pwdRes.status).toBe(204);

    const newLoginRes = await fetch(`${baseUrl}/api/v1/auth/local-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'directeur@ecole.local',
        password: 'NouveauPassword!2027',
      }),
    });
    expect(newLoginRes.status).toBe(200);
  });
});
