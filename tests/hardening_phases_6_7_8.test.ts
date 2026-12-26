import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

describe('Phases 6, 7 & 8 — LAN/TLS Preflight, Sensitive Data Protection & Encrypted Backup/Restore', () => {
  let tempDir: string;
  let dbPath: string;
  let server: http.Server;
  let baseUrl: string;
  let closeDbFn: (() => Promise<void>) | undefined;
  let adminToken = '';
  let accountantToken = '';
  let supervisorToken = '';
  let studentId = 0;

  const previousEnv = {
    SQLITE_DB_PATH: process.env.SQLITE_DB_PATH,
    ACADEMIA_DESKTOP_ELECTRON: process.env.ACADEMIA_DESKTOP_ELECTRON,
    NODE_ENV: process.env.NODE_ENV,
    ACADEMIA_TLS_CERT_PATH: process.env.ACADEMIA_TLS_CERT_PATH,
    ACADEMIA_TLS_KEY_PATH: process.env.ACADEMIA_TLS_KEY_PATH,
    ACADEMIA_ALLOW_INSECURE_LAN_HTTP: process.env.ACADEMIA_ALLOW_INSECURE_LAN_HTTP,
  };

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'academia-p678-test-'));
    dbPath = path.join(tempDir, 'academia.db');
    process.env.SQLITE_DB_PATH = dbPath;
    process.env.ACADEMIA_DESKTOP_ELECTRON = 'true';

    const dbModule = await import('../src/db/index.ts');
    const { ensureFoundationSeeded } = await import('../src/server/config/rbac.ts');
    const { createApiApp } = await import('../src/server/app.ts');

    closeDbFn = dbModule.closeDatabase;
    await dbModule.initializeSqliteDatabase();
    await ensureFoundationSeeded();

    const app = createApiApp();
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind test server');
    baseUrl = `http://127.0.0.1:${addr.port}`;

    // Register school + ADMIN
    const regRes = await fetch(`${baseUrl}/api/v1/schools/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Lycée Sécurisé',
        adminFirstName: 'Alice',
        adminLastName: 'Admin',
        adminEmail: 'admin@sec.local',
        password: 'AdminVaultPassword#2026',
      }),
    });
    expect(regRes.status).toBe(201);
    adminToken = (await regRes.json()).token;

    // Create ACCOUNTANT and SUPERVISOR users
    const accRes = await fetch(`${baseUrl}/api/v1/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        email: 'compta@sec.local',
        firstName: 'Bob',
        lastName: 'Compta',
        roleCodes: ['ACCOUNTANT'],
        localPassword: 'ComptaVaultPassword#2026',
        confirmLocalPassword: 'ComptaVaultPassword#2026',
      }),
    });
    expect(accRes.status).toBe(201);

    const supRes = await fetch(`${baseUrl}/api/v1/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        email: 'surv@sec.local',
        firstName: 'Cara',
        lastName: 'Surv',
        roleCodes: ['SUPERVISOR'],
        localPassword: 'SurvVaultPassword#2026',
        confirmLocalPassword: 'SurvVaultPassword#2026',
      }),
    });
    expect(supRes.status).toBe(201);

    const loginAcc = await fetch(`${baseUrl}/api/v1/schools/login-user`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'compta@sec.local', password: 'ComptaVaultPassword#2026' }),
    });
    accountantToken = (await loginAcc.json()).token;

    const loginSup = await fetch(`${baseUrl}/api/v1/schools/login-user`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'surv@sec.local', password: 'SurvVaultPassword#2026' }),
    });
    supervisorToken = (await loginSup.json()).token;

    // Create student with sensitive medical notes
    const stRes = await fetch(`${baseUrl}/api/v1/students`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        firstName: 'Lina',
        lastName: 'Test',
        gender: 'F',
        dateOfBirth: '2012-05-14',
        medicalNotes: 'Asthme sévère — Ventoline dans le sac.',
      }),
    });
    expect(stRes.status).toBe(201);
    studentId = (await stRes.json()).id;
  });

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
    }
    if (closeDbFn) await closeDbFn();
    for (const [k, v] of Object.entries(previousEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('Phase 6: enforces TLS pairing, secret separation, and TRUST_PROXY warnings in preflight checks', async () => {
    const { validateProductionEnv } = await import('../scripts/preflight-prod.mjs');

    const bad = validateProductionEnv({
      NODE_ENV: 'production',
      CORS_ALLOWED_ORIGINS: 'http://192.168.1.20:3000',
      SQLITE_DB_PATH: '/var/lib/academia/academia.db',
      LOCAL_SESSION_SECRET: 's'.repeat(32),
      REPORT_CARD_SIGNING_SECRET: 's'.repeat(32),
      ACADEMIA_TLS_CERT_PATH: '/nonexistent/cert.pem',
      TRUST_PROXY: 'true',
    });

    expect(bad.errors.some((e: string) => e.includes('ACADEMIA_ALLOW_INSECURE_LAN_HTTP'))).toBe(true);
    expect(bad.errors.some((e: string) => e.includes('distinct'))).toBe(true);
    expect(bad.errors.some((e: string) => e.includes('ensemble'))).toBe(true);
    expect(bad.warnings.some((w: string) => w.includes('TRUST_PROXY'))).toBe(true);
  });

  it('Phase 6: refuses to start production server on non-loopback HTTP without TLS or explicit override', async () => {
    const { startServer } = await import('../server.ts');
    process.env.NODE_ENV = 'production';
    delete process.env.ACADEMIA_TLS_CERT_PATH;
    delete process.env.ACADEMIA_TLS_KEY_PATH;
    delete process.env.ACADEMIA_ALLOW_INSECURE_LAN_HTTP;

    await expect(
      startServer({ host: '0.0.0.0', port: 0, embeddedDesktop: false, attachSignalHandlers: false })
    ).rejects.toThrow(/HTTP non chiffré/);

    // Restore test env
    if (previousEnv.NODE_ENV === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousEnv.NODE_ENV;
  });

  it('Phase 7: applies restrictive POSIX permissions, reports honest encryptionAtRest=false, and redacts medicalNotes in audit', async () => {
    if (process.platform !== 'win32') {
      const dbMode = fs.statSync(dbPath).mode & 0o777;
      const dirMode = fs.statSync(tempDir).mode & 0o777;
      expect(dbMode & 0o077).toBe(0);
      expect(dirMode & 0o077).toBe(0);
    }

    const infoRes = await fetch(`${baseUrl}/api/v1/settings/runtime-info`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(infoRes.status).toBe(200);
    const info = await infoRes.json();
    expect(info.encryptionAtRest).toBe(false);
    expect(info.walMode).toBe(true);
    expect(info.secureDeleteEnabled).toBe(true);

    const { redactAuditDetails } = await import('../src/server/modules/audit/audit.service.ts');
    expect(
      redactAuditDetails({ medicalNotes: 'confidentiel', passphrase: 'secret', ok: 1 })
    ).toEqual({
      medicalNotes: '[REDACTED]',
      passphrase: '[REDACTED]',
      ok: 1,
    });
  });

  it('Phase 7: enforces least-privilege students:medical_read across roles', async () => {
    const adminDossier = await fetch(`${baseUrl}/api/v1/students/${studentId}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect((await adminDossier.json()).medicalNotes).toContain('Asthme');

    const supDossier = await fetch(`${baseUrl}/api/v1/students/${studentId}`, {
      headers: { Authorization: `Bearer ${supervisorToken}` },
    });
    expect((await supDossier.json()).medicalNotes).toContain('Asthme');

    const accDossier = await fetch(`${baseUrl}/api/v1/students/${studentId}`, {
      headers: { Authorization: `Bearer ${accountantToken}` },
    });
    expect(accDossier.status).toBe(200);
    expect((await accDossier.json()).medicalNotes).toBe('');

    const accList = await fetch(`${baseUrl}/api/v1/students`, {
      headers: { Authorization: `Bearer ${accountantToken}` },
    });
    const accItems = (await accList.json()).items;
    expect(accItems.length).toBeGreaterThanOrEqual(1);
    expect(accItems.every((item: { medicalNotes: string }) => item.medicalNotes === '')).toBe(true);
  });

  it('Phase 8: exports verified encrypted AES-256-GCM backups, rejects tampering/non-admin, and restores cleanly with safety snapshot', async () => {
    // Non-admin blocked
    const forbiddenExport = await fetch(`${baseUrl}/api/v1/settings/database-backup/encrypted`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accountantToken}` },
      body: JSON.stringify({ passphrase: 'VeryStrongPassphrase#99' }),
    });
    expect(forbiddenExport.status).toBe(403);

    // Export plain verified backup
    const plainRes = await fetch(`${baseUrl}/api/v1/settings/database-backup`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(plainRes.status).toBe(200);
    expect(plainRes.headers.get('X-Backup-Sha256')).toMatch(/^[a-f0-9]{64}$/);
    const plainBuf = Buffer.from(await plainRes.arrayBuffer());
    expect(plainBuf.subarray(0, 15).toString('ascii')).toBe('SQLite format 3');

    // Short passphrase rejected
    const weakEnc = await fetch(`${baseUrl}/api/v1/settings/database-backup/encrypted`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ passphrase: 'short' }),
    });
    expect(weakEnc.status).toBe(400);

    // Export AES-256-GCM encrypted backup
    const passphrase = 'BackupMasterPhrase#2026';
    const encRes = await fetch(`${baseUrl}/api/v1/settings/database-backup/encrypted`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ passphrase }),
    });
    expect(encRes.status).toBe(200);
    const encBuf = Buffer.from(await encRes.arrayBuffer());
    const encSha = encRes.headers.get('X-Backup-Sha256')!;
    expect(encBuf.subarray(0, 7).toString('ascii')).toBe('ACABKP1');
    expect(encBuf.includes(Buffer.from('Asthme'))).toBe(false);

    // Add a second student AFTER the backup so we verify restore actually rolls back DB state
    const postStudentRes = await fetch(`${baseUrl}/api/v1/students`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        firstName: 'Apres',
        lastName: 'Backup',
        gender: 'M',
        dateOfBirth: '2011-09-20',
      }),
    });
    expect(postStudentRes.status).toBe(201);
    const postStudentId = (await postStudentRes.json()).id;

    // Missing confirm header rejected
    const noConfirm = await fetch(`${baseUrl}/api/v1/settings/database-restore`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/octet-stream',
        'X-Backup-Passphrase': passphrase,
      },
      body: encBuf,
    });
    expect(noConfirm.status).toBe(400);

    // Wrong passphrase rejected without touching live DB
    const wrongPass = await fetch(`${baseUrl}/api/v1/settings/database-restore`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/octet-stream',
        'X-Confirm-Restore': 'RESTORE_DATABASE',
        'X-Backup-Passphrase': 'WrongPassphrase!1234',
      },
      body: encBuf,
    });
    expect(wrongPass.status).toBe(400);

    // Tampered encrypted payload rejected
    const tampered = Buffer.from(encBuf);
    tampered[tampered.length - 1] ^= 0xff;
    const tamperedRes = await fetch(`${baseUrl}/api/v1/settings/database-restore`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/octet-stream',
        'X-Confirm-Restore': 'RESTORE_DATABASE',
        'X-Backup-Passphrase': passphrase,
      },
      body: tampered,
    });
    expect(tamperedRes.status).toBe(400);

    // Valid SHA-256 mismatch rejected
    const badSha = await fetch(`${baseUrl}/api/v1/settings/database-restore`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/octet-stream',
        'X-Confirm-Restore': 'RESTORE_DATABASE',
        'X-Backup-Passphrase': passphrase,
        'X-Backup-Sha256': crypto.createHash('sha256').update('nope').digest('hex'),
      },
      body: encBuf,
    });
    expect(badSha.status).toBe(400);

    // Valid restore succeeds and creates safety backup
    const restoreRes = await fetch(`${baseUrl}/api/v1/settings/database-restore`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/octet-stream',
        'X-Confirm-Restore': 'RESTORE_DATABASE',
        'X-Backup-Passphrase': passphrase,
        'X-Backup-Sha256': encSha,
      },
      body: encBuf,
    });
    expect(restoreRes.status).toBe(200);
    const restoreData = await restoreRes.json();
    expect(restoreData.ok).toBe(true);
    expect(restoreData.wasEncrypted).toBe(true);
    expect(fs.existsSync(path.join(tempDir, 'backups', restoreData.safetyBackupFile))).toBe(true);

    // Verify post-backup student is gone and pre-backup student still exists
    const afterRestoreList = await fetch(`${baseUrl}/api/v1/students`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const afterItems = (await afterRestoreList.json()).items as Array<{ id: number; firstName: string }>;
    expect(afterItems.some((s) => s.id === studentId)).toBe(true);
    expect(afterItems.some((s) => s.id === postStudentId)).toBe(false);
  });
});
