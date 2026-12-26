import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

describe('SQLite Mono-School Authentication & Route Security Flow', () => {
  let tempDir: string;
  let server: http.Server;
  let baseUrl: string;
  let closeDbFn: (() => Promise<void>) | undefined;
  let clearLoginAttemptsFn: (() => Promise<void>) | undefined;
  let clearRevokedJtisFn: (() => void) | undefined;
  const previousEnv = {
    SQLITE_DB_PATH: process.env.SQLITE_DB_PATH,
    ACADEMIA_DESKTOP_ELECTRON: process.env.ACADEMIA_DESKTOP_ELECTRON,
  };

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'academia-sqlite-test-'));
    process.env.SQLITE_DB_PATH = path.join(tempDir, `test-${crypto.randomUUID()}.db`);
    process.env.ACADEMIA_DESKTOP_ELECTRON = 'true';

    const { initializeSqliteDatabase, closeDatabase } = await import('../src/db/index.ts');
    const { ensureFoundationSeeded } = await import('../src/server/config/rbac.ts');
    const { createApiApp } = await import('../src/server/app.ts');
    const { clearLoginAttemptsForTest } = await import('../src/server/modules/schools/school.routes.ts');
    const { clearRevokedJtisForTest } = await import('../src/server/modules/auth/local-auth.ts');

    closeDbFn = closeDatabase;
    clearLoginAttemptsFn = clearLoginAttemptsForTest;
    clearRevokedJtisFn = clearRevokedJtisForTest;
    await initializeSqliteDatabase();
    await ensureFoundationSeeded();
    await clearLoginAttemptsFn();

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

  it('reports healthz as sqlite ok and detects initial setup needed', async () => {
    const healthRes = await fetch(`${baseUrl}/healthz`);
    expect(healthRes.status).toBe(200);
    expect(await healthRes.json()).toEqual({ status: 'ok', database: 'ok', engine: 'sqlite' });

    const statusRes = await fetch(`${baseUrl}/api/v1/schools/local-status`);
    expect(statusRes.status).toBe(200);
    const status = (await statusRes.json()) as { hasSchool: boolean; schools: unknown[] };
    expect(status.hasSchool).toBe(false);
    expect(status.schools).toEqual([]);
  });

  it('enforces single registration, password change revocation, logout revocation, ADMIN-only backup, privilege checks, and brute-force lockout', async () => {
    // Weak password rejected on initial registration
    const weakSetup = await fetch(`${baseUrl}/api/v1/schools/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Lycée Test Sécurité',
        adminFirstName: 'Marc',
        adminLastName: 'Lefèvre',
        adminEmail: 'directeur@ecole.local',
        password: 'onlylettersonly',
      }),
    });
    expect(weakSetup.status).toBe(400);

    // Common offline password rejected on initial registration
    const commonSetup = await fetch(`${baseUrl}/api/v1/schools/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Lycée Test Sécurité',
        adminFirstName: 'Marc',
        adminLastName: 'Lefèvre',
        adminEmail: 'directeur@ecole.local',
        password: 'Academia2026',
      }),
    });
    expect(commonSetup.status).toBe(400);

    // Valid initial registration succeeds
    const setupRes = await fetch(`${baseUrl}/api/v1/schools/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Lycée Test Sécurité',
        adminFirstName: 'Marc',
        adminLastName: 'Lefèvre',
        adminEmail: 'directeur@ecole.local',
        password: 'CampusSecure#2026',
      }),
    });
    expect(setupRes.status).toBe(201);
    const setupBody = (await setupRes.json()) as {
      token: string;
      user: { id: number; email: string; roles: Array<{ code: string }> };
    };
    expect(setupBody.token.startsWith('local.')).toBe(true);
    expect(setupBody.user.roles.map((r) => r.code)).toContain('ADMIN');

    // Second registration attempt is permanently refused (409)
    const secondSetupRes = await fetch(`${baseUrl}/api/v1/schools/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Autre École',
        adminFirstName: 'Pirate',
        adminLastName: 'Test',
        adminEmail: 'pirate@ecole.local',
        password: 'AutreMotDePasse2026',
      }),
    });
    expect(secondSetupRes.status).toBe(409);

    // Create a PRINCIPAL user (has settings:manage but NOT ADMIN role)
    const createPrincipalRes = await fetch(`${baseUrl}/api/v1/users`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${setupBody.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: 'principal@ecole.local',
        firstName: 'Claire',
        lastName: 'Martin',
        roleCodes: ['PRINCIPAL'],
        localPassword: 'PrincipalPassword2026',
        confirmLocalPassword: 'PrincipalPassword2026',
      }),
    });
    expect(createPrincipalRes.status).toBe(201);

    // Login as PRINCIPAL
    const principalLogin = await fetch(`${baseUrl}/api/v1/schools/login-user`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'principal@ecole.local',
        password: 'PrincipalPassword2026',
      }),
    });
    expect(principalLogin.status).toBe(200);
    const principalToken = ((await principalLogin.json()) as { token: string }).token;

    // Non-ADMIN cannot export raw SQLite database backup
    const forbiddenBackup = await fetch(`${baseUrl}/api/v1/settings/database-backup`, {
      headers: { Authorization: `Bearer ${principalToken}` },
    });
    expect(forbiddenBackup.status).toBe(403);

    // ADMIN can export valid SQLite backup
    const adminBackup = await fetch(`${baseUrl}/api/v1/settings/database-backup`, {
      headers: { Authorization: `Bearer ${setupBody.token}` },
    });
    expect(adminBackup.status).toBe(200);
    const buf = Buffer.from(await adminBackup.arrayBuffer());
    expect(buf.subarray(0, 15).toString('utf8')).toBe('SQLite format 3');

    // Verify PATCH /report-cards/:id rejects SECRETARY (has report_cards:read but NOT report_cards:manage)
    const createSecretaryRes = await fetch(`${baseUrl}/api/v1/users`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${setupBody.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: 'secretariat@ecole.local',
        firstName: 'Jean',
        lastName: 'Rakoto',
        roleCodes: ['SECRETARY'],
        localPassword: 'SecretaryPassword2026',
        confirmLocalPassword: 'SecretaryPassword2026',
      }),
    });
    expect(createSecretaryRes.status).toBe(201);
    const secretaryLogin = await fetch(`${baseUrl}/api/v1/schools/login-user`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'secretariat@ecole.local',
        password: 'SecretaryPassword2026',
      }),
    });
    expect(secretaryLogin.status).toBe(200);
    const secretaryToken = ((await secretaryLogin.json()) as { token: string }).token;
    const forbiddenRcPatch = await fetch(`${baseUrl}/api/v1/report-cards/1`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${secretaryToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ councilRemark: 'Tentative non autorisée' }),
    });
    expect(forbiddenRcPatch.status).toBe(403);

    // Role change revokes active session of affected user
    const secretaryCreatedBody = (await createSecretaryRes.json()) as { id?: number; user?: { id: number } };
    const secretaryUserId = secretaryCreatedBody.id ?? secretaryCreatedBody.user?.id;
    expect(secretaryUserId).toBeGreaterThan(0);
    const roleChangeRes = await fetch(`${baseUrl}/api/v1/users/${secretaryUserId}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${setupBody.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ roleCodes: ['SUPERVISOR'] }),
    });
    expect(roleChangeRes.status).toBe(200);
    const secretaryAfterRoleChange = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { Authorization: `Bearer ${secretaryToken}` },
    });
    expect(secretaryAfterRoleChange.status).toBe(401);

    // Account deactivation revokes active session
    const deactivateRes = await fetch(`${baseUrl}/api/v1/users/${secretaryUserId}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${setupBody.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ isActive: false }),
    });
    expect(deactivateRes.status).toBe(200);
    const deactivatedLogin = await fetch(`${baseUrl}/api/v1/schools/login-user`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'secretariat@ecole.local',
        password: 'SecretaryPassword2026',
      }),
    });
    expect(deactivatedLogin.status).toBe(401);

    // Change password invalidates old token and returns a valid rotated token
    const oldAdminToken = setupBody.token;
    const changePwdRes = await fetch(`${baseUrl}/api/v1/auth/change-password`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${oldAdminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        currentPassword: 'CampusSecure#2026',
        newPassword: 'SalleDesProfs!2027',
      }),
    });
    expect(changePwdRes.status).toBe(200);
    const newAdminToken = ((await changePwdRes.json()) as { token: string }).token;

    const oldTokenCheck = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { Authorization: `Bearer ${oldAdminToken}` },
    });
    expect(oldTokenCheck.status).toBe(401);

    const newTokenCheck = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { Authorization: `Bearer ${newAdminToken}` },
    });
    expect(newTokenCheck.status).toBe(200);

    // Logout revokes the active token server-side AND persists across memory clear (simulated restart)
    const logoutRes = await fetch(`${baseUrl}/api/v1/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${newAdminToken}` },
    });
    expect(logoutRes.status).toBe(204);

    // Simulate server restart by clearing in-memory revoked JTI cache
    clearRevokedJtisFn?.();

    const afterLogoutCheck = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { Authorization: `Bearer ${newAdminToken}` },
    });
    expect(afterLogoutCheck.status).toBe(401);

    // Brute-force lockout after 5 failed login attempts (persisted in SQLite with progressive backoff)
    for (let i = 0; i < 5; i += 1) {
      const failRes = await fetch(`${baseUrl}/api/v1/schools/login-user`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'directeur@ecole.local',
          password: `WrongPass${i}`,
        }),
      });
      expect(failRes.status).toBe(401);
    }
    const lockedRes = await fetch(`${baseUrl}/api/v1/schools/login-user`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'directeur@ecole.local',
        password: 'SalleDesProfs!2027',
      }),
    });
    expect(lockedRes.status).toBe(429);
    await clearLoginAttemptsFn?.();
  });
});
