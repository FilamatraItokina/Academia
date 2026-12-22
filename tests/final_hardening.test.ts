import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  isBlockedMetadataHost,
  isPrivateLanHostname,
  normalizeRemoteServerUrl,
  selectPinnedAddress,
} from '../electron/security-utils.mjs';
import {
  assertDistinctSecrets,
  readOrCreatePersistentSecret,
} from '../src/server/shared/secret-files.ts';

describe('Final Hardening — Secrets, SSRF/DNS, Persistent Rate Limit & Backup Recovery', () => {
  let tempDir: string;
  let dbPath: string;
  let prevDbPath: string | undefined;
  let prevSessionSecret: string | undefined;
  let prevReportSecret: string | undefined;
  let prevPrevSecrets: string | undefined;

  let closeDatabaseFn: (() => Promise<void>) | undefined;

  beforeAll(async () => {
    prevDbPath = process.env.SQLITE_DB_PATH;
    prevSessionSecret = process.env.LOCAL_SESSION_SECRET;
    prevReportSecret = process.env.REPORT_CARD_SIGNING_SECRET;
    prevPrevSecrets = process.env.REPORT_CARD_PREVIOUS_SECRETS;

    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'academia-final-hardening-'));
    dbPath = path.join(tempDir, 'academia.db');
    process.env.SQLITE_DB_PATH = dbPath;
    process.env.LOCAL_SESSION_SECRET = 's'.repeat(48);
    process.env.REPORT_CARD_SIGNING_SECRET = 'r'.repeat(48);

    const dbMod = await import('../src/db/index.ts');
    closeDatabaseFn = dbMod.closeDatabase;
    await dbMod.initializeSqliteDatabase();
  });

  afterAll(async () => {
    if (closeDatabaseFn) {
      await closeDatabaseFn();
    }
    if (prevDbPath === undefined) delete process.env.SQLITE_DB_PATH;
    else process.env.SQLITE_DB_PATH = prevDbPath;
    if (prevSessionSecret === undefined) delete process.env.LOCAL_SESSION_SECRET;
    else process.env.LOCAL_SESSION_SECRET = prevSessionSecret;
    if (prevReportSecret === undefined) delete process.env.REPORT_CARD_SIGNING_SECRET;
    else process.env.REPORT_CARD_SIGNING_SECRET = prevReportSecret;
    if (prevPrevSecrets === undefined) delete process.env.REPORT_CARD_PREVIOUS_SECRETS;
    else process.env.REPORT_CARD_PREVIOUS_SECRETS = prevPrevSecrets;
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('enforces 0700/0600 permissions, never overwrites corrupted secret files, and checks distinctness', () => {
    const secDir = path.join(tempDir, 'secrets-box');
    const secFile = path.join(secDir, '.test-secret');

    const created = readOrCreatePersistentSecret({
      secretPath: secFile,
      minLength: 64,
      purpose: 'test secret',
      generateEncoding: 'hex',
    });
    expect(created.length).toBeGreaterThanOrEqual(64);
    expect(
      readOrCreatePersistentSecret({
        secretPath: secFile,
        minLength: 64,
        purpose: 'test secret',
        generateEncoding: 'hex',
      })
    ).toBe(created);

    if (process.platform !== 'win32') {
      // Intentionally relax permissions and verify enforcement tightens them back.
      fs.chmodSync(secFile, 0o644);
      fs.chmodSync(secDir, 0o755);
      readOrCreatePersistentSecret({
        secretPath: secFile,
        minLength: 64,
        purpose: 'test secret',
        generateEncoding: 'hex',
      });
      expect(fs.statSync(secFile).mode & 0o077).toBe(0);
      expect(fs.statSync(secDir).mode & 0o077).toBe(0);
    }

    // Corrupted / truncated secret file must FAIL instead of silently overwriting.
    const corruptFile = path.join(secDir, '.corrupt-secret');
    fs.writeFileSync(corruptFile, 'short', { mode: 0o600 });
    expect(() =>
      readOrCreatePersistentSecret({
        secretPath: corruptFile,
        minLength: 32,
        purpose: 'corrupt test',
        generateEncoding: 'hex',
      })
    ).toThrow(/invalide ou tronqué/i);
    expect(fs.readFileSync(corruptFile, 'utf8')).toBe('short');

    expect(() => assertDistinctSecrets('same-secret', 'same-secret', 'A', 'B')).toThrow(/différent/i);
    expect(() => assertDistinctSecrets('alpha', 'beta', 'A', 'B')).not.toThrow();
  });

  it('rejects short REPORT_CARD_SIGNING_SECRET and preserves legacy verification keys on rotation', async () => {
    const repo = await import('../src/server/modules/report-cards/report-card.repository.ts');
    const saved = process.env.REPORT_CARD_SIGNING_SECRET;
    try {
      process.env.REPORT_CARD_SIGNING_SECRET = 'too-short';
      await expect(repo.getSigningKeyRing()).rejects.toThrow(/32 caractères/);

      process.env.REPORT_CARD_SIGNING_SECRET = 'n'.repeat(48);
      process.env.REPORT_CARD_PREVIOUS_SECRETS = `old-v1:${'o'.repeat(48)}`;
      const ring = await repo.getSigningKeyRing();
      expect(ring.active.secret).toBe('n'.repeat(48));
      expect(ring.verificationKeys.some((k) => k.keyId === 'old-v1')).toBe(true);
    } finally {
      process.env.REPORT_CARD_SIGNING_SECRET = saved;
      delete process.env.REPORT_CARD_PREVIOUS_SECRETS;
    }
  });

  it('blocks IPv4-mapped IPv6, metadata trailing dots, reserved CIDRs, and DNS rebinding', () => {
    expect(isBlockedMetadataHost('169.254.169.254')).toBe(true);
    expect(isBlockedMetadataHost('metadata.google.internal.')).toBe(true);
    expect(isBlockedMetadataHost('::ffff:169.254.169.254')).toBe(true);
    expect(isBlockedMetadataHost('0:0:0:0:0:ffff:a9fe:a9fe')).toBe(true);
    expect(isBlockedMetadataHost('0.0.0.0')).toBe(true);
    expect(isBlockedMetadataHost('::')).toBe(true);
    expect(isBlockedMetadataHost('100.64.0.1')).toBe(true);
    expect(isBlockedMetadataHost('224.0.0.1')).toBe(true);
    expect(isBlockedMetadataHost('fe80::1')).toBe(true);
    expect(isBlockedMetadataHost('fe80::1%eth0')).toBe(true);

    expect(isPrivateLanHostname('192.168.1.25')).toBe(true);
    expect(isPrivateLanHostname('fd00::10')).toBe(true);
    expect(isPrivateLanHostname('::ffff:192.168.1.25')).toBe(true);
    expect(isPrivateLanHostname('127.0.0.1')).toBe(true);
    expect(isPrivateLanHostname('8.8.8.8')).toBe(false);

    expect(() => normalizeRemoteServerUrl('http://[::ffff:169.254.169.254]/')).toThrow();
    expect(() => normalizeRemoteServerUrl('http://metadata.google.internal./')).toThrow();
    expect(() => normalizeRemoteServerUrl('http://0.0.0.0:3000')).toThrow();
    expect(() => normalizeRemoteServerUrl('http://192.168.1.25:3000\\evil')).toThrow();
    expect(() => normalizeRemoteServerUrl('ftp://192.168.1.25')).toThrow();
    expect(normalizeRemoteServerUrl('http://192.168.1.25:3000')).toBe('http://192.168.1.25:3000');
    expect(normalizeRemoteServerUrl('https://school.example.org')).toBe('https://school.example.org');

    // DNS pinning / rebinding guards
    expect(() =>
      selectPinnedAddress('https:', 'school.example.org', [
        { address: '169.254.169.254', family: 4 },
      ])
    ).toThrow(/interdite/);
    expect(() =>
      selectPinnedAddress('http:', 'school.local', [
        { address: '93.184.216.34', family: 4 },
      ])
    ).toThrow(/hors réseau local privé/);
    expect(
      selectPinnedAddress('http:', 'school.local', [
        { address: '192.168.1.25', family: 4 },
      ]).address
    ).toBe('192.168.1.25');
  });

  it('persists SQLite rate limits across store restarts and isolates auth accounts behind one IP', async () => {
    const { SqliteRateLimitStore, clearAllRateLimitBucketsForTest } = await import(
      '../src/server/middleware/sqliteRateLimitStore.ts'
    );
    await clearAllRateLimitBucketsForTest();

    const storeA = new SqliteRateLimitStore('restart-test');
    storeA.init({ windowMs: 60_000 } as never);
    expect((await storeA.increment('client-1')).totalHits).toBe(1);
    expect((await storeA.increment('client-1')).totalHits).toBe(2);

    // Simulate process restart with a brand-new Store instance sharing the same SQLite DB.
    const storeB = new SqliteRateLimitStore('restart-test');
    storeB.init({ windowMs: 60_000 } as never);
    expect((await storeB.increment('client-1')).totalHits).toBe(3);

    // Verify API authAccountLimiter allows account B from the same IP after account A hits 429.
    const { createApiApp } = await import('../src/server/app.ts');
    const app = createApiApp();
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind server');
    const url = `http://127.0.0.1:${addr.port}`;
    try {
      let lastStatusA = 0;
      for (let i = 0; i < 11; i += 1) {
        const res = await fetch(`${url}/api/v1/schools/login-user`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'locked-a@ecole.test', password: 'WrongPassword1!' }),
        });
        lastStatusA = res.status;
      }
      expect(lastStatusA).toBe(429);

      const resB = await fetch(`${url}/api/v1/schools/login-user`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'other-b@ecole.test', password: 'WrongPassword1!' }),
      });
      // Account B is NOT blocked by Account A's per-account limit behind the same LAN IP.
      expect(resB.status).not.toBe(429);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
      await clearAllRateLimitBucketsForTest();
    }
  });

  it('rejects empty/corrupted restores and preserves external secret files during restore', async () => {
    const backupMod = await import('../src/server/modules/settings/backup.service.ts');
    const sessionFile = path.join(tempDir, '.academia-session-secret');
    const rcFile = path.join(tempDir, '.academia-report-card-secret');
    const sessionVal = crypto.randomBytes(32).toString('hex');
    const rcVal = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(sessionFile, sessionVal, { mode: 0o600 });
    fs.writeFileSync(rcFile, rcVal, { mode: 0o600 });

    await expect(backupMod.restoreDatabaseFromBackupBuffer(Buffer.alloc(0))).rejects.toThrow(/vide/i);
    await expect(
      backupMod.restoreDatabaseFromBackupBuffer(Buffer.from('NOT-A-SQLITE-FILE'))
    ).rejects.toThrow(/SQLite valide/i);

    const { buffer } = await backupMod.createVerifiedSqliteBackupBuffer();
    const encrypted = backupMod.encryptBackupBuffer(buffer, 'StrongPassphrase#2026!');
    const result = await backupMod.restoreDatabaseFromBackupBuffer(encrypted, {
      passphrase: 'StrongPassphrase#2026!',
    });
    expect(result.wasEncrypted).toBe(true);
    expect(fs.readFileSync(sessionFile, 'utf8')).toBe(sessionVal);
    expect(fs.readFileSync(rcFile, 'utf8')).toBe(rcVal);
  });
});
