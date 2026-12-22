import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

describe('Atomic Initial School Registration Transaction', () => {
  let tempDir: string;
  let server: http.Server;
  let baseUrl: string;
  let closeDbFn: (() => Promise<void>) | undefined;
  let sqliteClientRef: typeof import('../src/db/index.ts').sqliteClient | undefined;
  let dbRef: typeof import('../src/db/index.ts').db | undefined;
  let schemaRef: typeof import('../src/db/schema.ts') | undefined;
  const previousEnv = {
    SQLITE_DB_PATH: process.env.SQLITE_DB_PATH,
    ACADEMIA_DESKTOP_ELECTRON: process.env.ACADEMIA_DESKTOP_ELECTRON,
  };

  const validPayload = (suffix: string) => ({
    name: `Lycée Atomique ${suffix}`,
    appName: `Academia ${suffix}`,
    schoolType: 'LYCEE_COLLEGE',
    academicSystem: 'TRIMESTER',
    gradingScale: 20,
    currency: 'MGA',
    address: 'Lot 12, Centre',
    phone: '+261340000001',
    email: `contact-${suffix}@ecole.mg`,
    adminFirstName: 'Nirina',
    adminLastName: 'Rakoto',
    adminEmail: `admin-${suffix}@ecole.mg`,
    password: 'CourDeMaths#2026',
  });

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'academia-reg-atomic-'));
    process.env.SQLITE_DB_PATH = path.join(tempDir, `reg-${crypto.randomUUID()}.db`);
    process.env.ACADEMIA_DESKTOP_ELECTRON = 'true';

    const dbModule = await import('../src/db/index.ts');
    const schemaModule = await import('../src/db/schema.ts');
    const { ensureFoundationSeeded } = await import('../src/server/config/rbac.ts');
    const { createApiApp } = await import('../src/server/app.ts');

    closeDbFn = dbModule.closeDatabase;
    sqliteClientRef = dbModule.sqliteClient;
    dbRef = dbModule.db;
    schemaRef = schemaModule;

    await dbModule.initializeSqliteDatabase();
    await ensureFoundationSeeded();

    const app = createApiApp();
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Failed to bind registration test server');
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
    if (previousEnv.SQLITE_DB_PATH === undefined) {
      delete process.env.SQLITE_DB_PATH;
    } else {
      process.env.SQLITE_DB_PATH = previousEnv.SQLITE_DB_PATH;
    }
    if (previousEnv.ACADEMIA_DESKTOP_ELECTRON === undefined) {
      delete process.env.ACADEMIA_DESKTOP_ELECTRON;
    } else {
      process.env.ACADEMIA_DESKTOP_ELECTRON = previousEnv.ACADEMIA_DESKTOP_ELECTRON;
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('rolls back school, school_settings, admin user, and audit log completely if a mid-transaction write fails', async () => {
    // Reuse the seeded school_settings row (if present) so we verify updates roll back cleanly
    const existingSettings = await dbRef!.select().from(schemaRef!.schoolSettings).limit(1);
    if (existingSettings.length > 0) {
      await dbRef!
        .update(schemaRef!.schoolSettings)
        .set({
          schoolName: 'Original Empty Name',
          schoolType: 'COLLEGE',
          academicSystem: 'SEMESTER',
          gradingScale: 100,
          currency: 'EUR',
        })
        .where(eq(schemaRef!.schoolSettings.id, existingSettings[0].id));
    } else {
      await dbRef!.insert(schemaRef!.schoolSettings).values({
        schoolName: 'Original Empty Name',
        schoolType: 'COLLEGE',
        academicSystem: 'SEMESTER',
        gradingScale: 100,
        currency: 'EUR',
        address: '',
        phone: '',
        email: '',
      });
    }

    // Install a real SQLite trigger that aborts AFTER schools and school_settings have been written
    await sqliteClientRef!.execute(`
      CREATE TRIGGER fail_user_insert_for_test
      BEFORE INSERT ON users
      BEGIN
        SELECT RAISE(ABORT, 'SIMULATED_MID_TX_FAILURE');
      END;
    `);

    try {
      const res = await fetch(`${baseUrl}/api/v1/schools/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(validPayload('rollback')),
      });
      expect(res.status).toBe(500);

      // Nothing may have been committed or mutated
      const schoolsRows = await dbRef!.select().from(schemaRef!.schools);
      const usersRows = await dbRef!.select().from(schemaRef!.users);
      const credRows = await dbRef!.select().from(schemaRef!.localCredentials);
      const settingsRows = await dbRef!.select().from(schemaRef!.schoolSettings);
      const auditRows = await dbRef!
        .select()
        .from(schemaRef!.auditLogs)
        .where(eq(schemaRef!.auditLogs.action, 'SCHOOL_REGISTERED'));

      expect(schoolsRows).toHaveLength(0);
      expect(usersRows).toHaveLength(0);
      expect(credRows).toHaveLength(0);
      expect(auditRows).toHaveLength(0);
      expect(settingsRows).toHaveLength(1);
      expect(settingsRows[0].schoolName).toBe('Original Empty Name');
      expect(settingsRows[0].currency).toBe('EUR');
    } finally {
      await sqliteClientRef!.execute('DROP TRIGGER IF EXISTS fail_user_insert_for_test');
    }
  });

  it('allows exactly one winner under concurrent initial registration requests', async () => {
    const responses = await Promise.all(
      [1, 2, 3, 4, 5].map((idx) =>
        fetch(`${baseUrl}/api/v1/schools/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(validPayload(`race${idx}`)),
        })
      )
    );

    const statuses = responses.map((r) => r.status).sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409, 409, 409, 409]);

    const schoolsRows = await dbRef!.select().from(schemaRef!.schools);
    const settingsRows = await dbRef!.select().from(schemaRef!.schoolSettings);
    const usersRows = await dbRef!.select().from(schemaRef!.users);
    const credRows = await dbRef!.select().from(schemaRef!.localCredentials);
    const auditRows = await dbRef!
      .select()
      .from(schemaRef!.auditLogs)
      .where(eq(schemaRef!.auditLogs.action, 'SCHOOL_REGISTERED'));

    expect(schoolsRows).toHaveLength(1);
    expect(settingsRows).toHaveLength(1);
    expect(usersRows).toHaveLength(1);
    expect(credRows).toHaveLength(1);
    expect(auditRows).toHaveLength(1);
  });
});
