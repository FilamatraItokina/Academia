import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

describe('Persistent Atomic SQLite Idempotency Middleware', () => {
  let tempDir: string;
  let server: http.Server;
  let baseUrl: string;
  let closeDbFn: (() => Promise<void>) | undefined;
  let clearIdempotencyFn: (() => void) | undefined;
  let purgeExpiredFn: ((now?: number) => Promise<void>) | undefined;
  let computeHashFn: ((body: unknown) => string) | undefined;
  let dbRef: typeof import('../src/db/index.ts').db | undefined;
  let idempotencyTable: typeof import('../src/db/schema.ts').idempotencyKeys | undefined;
  const executionCounts = new Map<string, number>();

  const previousSqlPath = process.env.SQLITE_DB_PATH;

  function bump(name: string): number {
    const next = (executionCounts.get(name) ?? 0) + 1;
    executionCounts.set(name, next);
    return next;
  }

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'academia-idempotency-test-'));
    process.env.SQLITE_DB_PATH = path.join(tempDir, `idemp-${crypto.randomUUID()}.db`);

    const dbModule = await import('../src/db/index.ts');
    const schemaModule = await import('../src/db/schema.ts');
    const idempModule = await import('../src/server/middleware/idempotency.ts');

    closeDbFn = dbModule.closeDatabase;
    dbRef = dbModule.db;
    idempotencyTable = schemaModule.idempotencyKeys;
    clearIdempotencyFn = idempModule.clearIdempotencyStateForTest;
    purgeExpiredFn = idempModule.purgeExpiredIdempotencyKeys;
    computeHashFn = idempModule.computeRequestBodyHash;

    await dbModule.initializeSqliteDatabase();
    clearIdempotencyFn();

    const app = express();
    app.use(express.json({ limit: '2mb' }));
    app.use((req, _res, next) => {
      const uid = Number(req.get('X-Test-User-Id') ?? '1');
      req.currentUser = {
        id: Number.isFinite(uid) ? uid : 1,
      } as Express.Request['currentUser'];
      next();
    });
    app.use(idempModule.attachIdempotencyMiddleware);

    app.post('/items', (req, res) => {
      const count = bump('POST:/items');
      res.status(201).json({ count, received: req.body });
    });

    app.put('/items', (req, res) => {
      const count = bump('PUT:/items');
      res.status(200).json({ count, method: 'PUT', received: req.body });
    });

    app.post('/other-items', (req, res) => {
      const count = bump('POST:/other-items');
      res.status(201).json({ count, route: 'other', received: req.body });
    });

    app.post('/slow', async (_req, res) => {
      const count = bump('POST:/slow');
      await new Promise((resolve) => setTimeout(resolve, 120));
      res.status(201).json({ count, slow: true });
    });

    app.post('/flaky', (_req, res) => {
      const count = bump('POST:/flaky');
      if (count === 1) {
        res.status(500).json({ error: 'transient' });
        return;
      }
      res.status(201).json({ count, recovered: true });
    });

    app.post('/oversized', (_req, res) => {
      const count = bump('POST:/oversized');
      res.status(200).json({ count, blob: 'x'.repeat(600 * 1024) });
    });

    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Failed to bind idempotency test server');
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
    if (previousSqlPath === undefined) {
      delete process.env.SQLITE_DB_PATH;
    } else {
      process.env.SQLITE_DB_PATH = previousSqlPath;
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('computes canonical SHA-256 hashes independent of object key order', () => {
    expect(computeHashFn!({ a: 1, b: { y: 2, x: 3 } })).toBe(
      computeHashFn!({ b: { x: 3, y: 2 }, a: 1 })
    );
    expect(computeHashFn!({ a: 1, b: 2 })).not.toBe(computeHashFn!({ a: 1, b: 3 }));
  });

  it('replays identical response after simulated restart and rejects body mismatch with 409', async () => {
    const key = 'idem-replay-key-001';
    const first = await fetch(`${baseUrl}/items`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Idempotency-Key': key,
      },
      body: JSON.stringify({ name: 'Cahier', qty: 2 }),
    });
    expect(first.status).toBe(201);
    const firstBody = await first.json();
    expect(first.headers.get('X-Idempotency-Replayed')).toBeNull();
    expect(firstBody.count).toBe(1);

    // Simulate process restart (reset module cache flag only; SQLite holds all truth)
    clearIdempotencyFn!();

    // Same payload with reordered keys must replay cleanly
    const replay = await fetch(`${baseUrl}/items/`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Idempotency-Key': key,
      },
      body: JSON.stringify({ qty: 2, name: 'Cahier' }),
    });
    expect(replay.status).toBe(201);
    expect(replay.headers.get('X-Idempotency-Replayed')).toBe('true');
    const replayBody = await replay.json();
    expect(replayBody).toEqual(firstBody);
    expect(executionCounts.get('POST:/items')).toBe(1);

    // Different payload with same key must be rejected with 409 even after restart
    const mismatch = await fetch(`${baseUrl}/items`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Idempotency-Key': key,
      },
      body: JSON.stringify({ name: 'Stylo', qty: 5 }),
    });
    expect(mismatch.status).toBe(409);
    const mismatchBody = await mismatch.json();
    expect(mismatchBody.error?.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(executionCounts.get('POST:/items')).toBe(1);
  });

  it('isolates keys by HTTP method, path, and userId', async () => {
    const sharedKey = 'shared-scope-key-002';

    const postRes = await fetch(`${baseUrl}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Idempotency-Key': sharedKey, 'X-Test-User-Id': '10' },
      body: JSON.stringify({ v: 1 }),
    });
    const putRes = await fetch(`${baseUrl}/items`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-Idempotency-Key': sharedKey, 'X-Test-User-Id': '10' },
      body: JSON.stringify({ v: 1 }),
    });
    const otherRouteRes = await fetch(`${baseUrl}/other-items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Idempotency-Key': sharedKey, 'X-Test-User-Id': '10' },
      body: JSON.stringify({ v: 1 }),
    });
    const otherUserRes = await fetch(`${baseUrl}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Idempotency-Key': sharedKey, 'X-Test-User-Id': '20' },
      body: JSON.stringify({ v: 2 }),
    });

    expect(postRes.status).toBe(201);
    expect(putRes.status).toBe(200);
    expect(otherRouteRes.status).toBe(201);
    expect(otherUserRes.status).toBe(201);
    expect(otherUserRes.headers.get('X-Idempotency-Replayed')).toBeNull();
  });

  it('blocks concurrent duplicate requests atomically via SQLite IN_PROGRESS lock', async () => {
    const key = 'concurrent-key-003';
    const [resA, resB] = await Promise.all([
      fetch(`${baseUrl}/slow`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Idempotency-Key': key },
        body: JSON.stringify({ job: 'build' }),
      }),
      fetch(`${baseUrl}/slow`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Idempotency-Key': key },
        body: JSON.stringify({ job: 'build' }),
      }),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);
    expect(executionCounts.get('POST:/slow')).toBe(1);
  });

  it('allows safe retry after 5xx error and rejects malformed keys with 400', async () => {
    const badKey = await fetch(`${baseUrl}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Idempotency-Key': 'bad key!' },
      body: JSON.stringify({}),
    });
    expect(badKey.status).toBe(400);
    expect((await badKey.json()).error?.code).toBe('INVALID_IDEMPOTENCY_KEY');

    const flakyKey = 'flaky-retry-key-004';
    const first = await fetch(`${baseUrl}/flaky`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Idempotency-Key': flakyKey },
      body: JSON.stringify({ attempt: true }),
    });
    expect(first.status).toBe(500);

    const second = await fetch(`${baseUrl}/flaky`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Idempotency-Key': flakyKey },
      body: JSON.stringify({ attempt: true }),
    });
    expect(second.status).toBe(201);
    expect((await second.json()).recovered).toBe(true);
    expect(executionCounts.get('POST:/flaky')).toBe(2);
  });

  it('takes over expired keys and stale IN_PROGRESS leases, and purges expired rows', async () => {
    const expiredKey = 'expired-lease-key-005';
    const first = await fetch(`${baseUrl}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Idempotency-Key': expiredKey },
      body: JSON.stringify({ step: 1 }),
    });
    expect(first.status).toBe(201);

    // Force expiration in SQLite
    await dbRef!
      .update(idempotencyTable!)
      .set({ expiresAt: Date.now() - 1000 })
      .where(eq(idempotencyTable!.key, expiredKey));

    const taken = await fetch(`${baseUrl}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Idempotency-Key': expiredKey },
      body: JSON.stringify({ step: 2 }),
    });
    expect(taken.status).toBe(201);
    expect(taken.headers.get('X-Idempotency-Replayed')).toBeNull();

    // Force stale IN_PROGRESS lease (simulating crashed worker)
    const staleKey = 'stale-lock-key-006';
    await dbRef!.insert(idempotencyTable!).values({
      key: staleKey,
      userId: 1,
      method: 'POST',
      path: '/items',
      requestHash: computeHashFn!({ stale: true }),
      state: 'IN_PROGRESS',
      statusCode: null,
      responseBody: null,
      expiresAt: Date.now() + 60_000,
      lockedUntil: Date.now() - 5_000,
    });

    const recovered = await fetch(`${baseUrl}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Idempotency-Key': staleKey },
      body: JSON.stringify({ stale: true }),
    });
    expect(recovered.status).toBe(201);

    // Expire and verify purge
    await dbRef!
      .update(idempotencyTable!)
      .set({ expiresAt: Date.now() - 1000 })
      .where(eq(idempotencyTable!.key, staleKey));
    await purgeExpiredFn!();
    const remaining = await dbRef!
      .select()
      .from(idempotencyTable!)
      .where(eq(idempotencyTable!.key, staleKey));
    expect(remaining).toHaveLength(0);
  });

  it('prevents duplicate execution when response body exceeds storage limit', async () => {
    const key = 'oversized-resp-key-007';
    const first = await fetch(`${baseUrl}/oversized`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Idempotency-Key': key },
      body: JSON.stringify({ large: true }),
    });
    expect(first.status).toBe(200);

    const replay = await fetch(`${baseUrl}/oversized`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Idempotency-Key': key },
      body: JSON.stringify({ large: true }),
    });
    expect(replay.status).toBe(409);
    expect((await replay.json()).error?.code).toBe('IDEMPOTENCY_RESPONSE_TOO_LARGE');
    expect(executionCounts.get('POST:/oversized')).toBe(1);
  });

  it('unconditionally refuses replay of legacy rows with empty or malformed request_hash', async () => {
    const emptyHashKey = 'legacy-empty-hash-008';
    await dbRef!.insert(idempotencyTable!).values({
      key: emptyHashKey,
      userId: 1,
      method: 'POST',
      path: '/items',
      requestHash: '',
      state: 'COMPLETED',
      statusCode: 201,
      responseBody: JSON.stringify({ count: 999 }),
      expiresAt: Date.now() + 60_000,
      lockedUntil: null,
    });

    const emptyRes = await fetch(`${baseUrl}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Idempotency-Key': emptyHashKey },
      body: JSON.stringify({ any: 'payload' }),
    });
    expect(emptyRes.status).toBe(409);
    expect((await emptyRes.json()).error?.code).toBe('IDEMPOTENCY_HASH_INVALID');

    const badHashKey = 'corrupt-hash-key-009';
    await dbRef!.insert(idempotencyTable!).values({
      key: badHashKey,
      userId: 1,
      method: 'POST',
      path: '/items',
      requestHash: 'not-a-valid-sha256',
      state: 'COMPLETED',
      statusCode: 201,
      responseBody: JSON.stringify({ count: 999 }),
      expiresAt: Date.now() + 60_000,
      lockedUntil: null,
    });

    const badRes = await fetch(`${baseUrl}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Idempotency-Key': badHashKey },
      body: JSON.stringify({ any: 'payload' }),
    });
    expect(badRes.status).toBe(409);
    expect((await badRes.json()).error?.code).toBe('IDEMPOTENCY_HASH_INVALID');
  });

  it('persists explicit FAILED state on 5xx responses before allowing clean retry', async () => {
    const key = 'failed-state-key-010';
    await dbRef!.insert(idempotencyTable!).values({
      key,
      userId: 1,
      method: 'POST',
      path: '/items',
      requestHash: computeHashFn!({ retry: true }),
      state: 'FAILED',
      statusCode: 500,
      responseBody: null,
      expiresAt: Date.now() + 60_000,
      lockedUntil: null,
    });

    const retry = await fetch(`${baseUrl}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Idempotency-Key': key },
      body: JSON.stringify({ retry: true }),
    });
    expect(retry.status).toBe(201);
    expect(retry.headers.get('X-Idempotency-Replayed')).toBeNull();

    const [row] = await dbRef!
      .select()
      .from(idempotencyTable!)
      .where(eq(idempotencyTable!.key, key));
    expect(row?.state).toBe('COMPLETED');
  });

  it('fails closed with 503 if SQLite completion persistence fails', async () => {
    const { sqliteClient } = await import('../src/db/index.ts');
    const key = 'persist-fail-key-011';
    await sqliteClient.execute(`
      CREATE TRIGGER fail_idemp_complete
      BEFORE UPDATE ON idempotency_keys
      WHEN NEW.key = '${key}' AND NEW.state = 'COMPLETED'
      BEGIN
        SELECT RAISE(ABORT, 'SIMULATED_COMPLETE_FAILURE');
      END;
    `);
    try {
      const res = await fetch(`${baseUrl}/items`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Idempotency-Key': key },
        body: JSON.stringify({ fail: true }),
      });
      expect(res.status).toBe(503);
      const body = await res.json();
      expect(body.error?.code).toBe('IDEMPOTENCY_PERSISTENCE_FAILED');

      const [row] = await dbRef!
        .select()
        .from(idempotencyTable!)
        .where(eq(idempotencyTable!.key, key));
      expect(row?.state).toBe('FAILED');
    } finally {
      await sqliteClient.execute('DROP TRIGGER IF EXISTS fail_idemp_complete');
    }
  });
});
