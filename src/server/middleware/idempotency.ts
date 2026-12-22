import { createHash, timingSafeEqual } from 'node:crypto';
import { and, eq, isNull, lte, or } from 'drizzle-orm';
import type { NextFunction, Request, Response } from 'express';
import { db } from '../../db/index.ts';
import { idempotencyKeys } from '../../db/schema.ts';

const MUTATING_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);
const VALID_KEY_RE = /^[A-Za-z0-9:_-]{8,128}$/;
const MAX_STORED_BODY_BYTES = 512 * 1024;
const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
const IN_FLIGHT_LEASE_MS = 60 * 1000;
const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
const MAX_CANONICAL_DEPTH = 32;

const STATE_IN_PROGRESS = 'IN_PROGRESS';
const STATE_COMPLETED = 'COMPLETED';

let lastCleanupMs = 0;

function canonicalizeValue(value: unknown, depth: number, seen: WeakSet<object>): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object') return value;
  if (depth >= MAX_CANONICAL_DEPTH) return '[max-depth]';
  if (seen.has(value)) return '[circular]';

  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item) => canonicalizeValue(item, depth + 1, seen));
    }
    if (value instanceof Date) {
      return value.toISOString();
    }
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      const entry = record[key];
      if (entry !== undefined) {
        sorted[key] = canonicalizeValue(entry, depth + 1, seen);
      }
    }
    return sorted;
  } finally {
    seen.delete(value);
  }
}

export function computeRequestBodyHash(body: unknown): string {
  try {
    const canonical = canonicalizeValue(body ?? null, 0, new WeakSet<object>());
    const serialized = JSON.stringify(canonical);
    return createHash('sha256').update(serialized, 'utf8').digest('hex');
  } catch {
    return createHash('sha256').update('unserializable', 'utf8').digest('hex');
  }
}

function hashesMatch(storedHash: string, incomingHash: string): boolean {
  // Legacy rows migrated from before request_hash existed have an empty hash.
  if (storedHash === '') return true;
  if (storedHash.length !== incomingHash.length) return false;
  try {
    return timingSafeEqual(
      Buffer.from(storedHash, 'utf8'),
      Buffer.from(incomingHash, 'utf8')
    );
  } catch {
    return false;
  }
}

function normalizeRequestPath(req: Request): string {
  const rawPath = (req.originalUrl.split('?')[0] ?? req.path) || '/';
  if (rawPath.length > 1 && rawPath.endsWith('/')) {
    return rawPath.replace(/\/+$/, '') || '/';
  }
  return rawPath;
}

async function maybeCleanupExpiredDbRows(now: number): Promise<void> {
  if (now - lastCleanupMs < CLEANUP_INTERVAL_MS) return;
  lastCleanupMs = now;
  await db
    .delete(idempotencyKeys)
    .where(lte(idempotencyKeys.expiresAt, now))
    .catch(() => undefined);
}

export function clearIdempotencyStateForTest(): void {
  lastCleanupMs = 0;
}

export async function purgeExpiredIdempotencyKeys(now: number = Date.now()): Promise<void> {
  await db.delete(idempotencyKeys).where(lte(idempotencyKeys.expiresAt, now));
}

async function releaseReservation(
  key: string,
  userId: number,
  method: string,
  requestPath: string,
  requestHash: string
): Promise<void> {
  await db
    .delete(idempotencyKeys)
    .where(
      and(
        eq(idempotencyKeys.key, key),
        eq(idempotencyKeys.userId, userId),
        eq(idempotencyKeys.method, method),
        eq(idempotencyKeys.path, requestPath),
        eq(idempotencyKeys.state, STATE_IN_PROGRESS),
        eq(idempotencyKeys.requestHash, requestHash)
      )
    )
    .catch(() => undefined);
}

async function completeReservation(
  key: string,
  userId: number,
  method: string,
  requestPath: string,
  requestHash: string,
  statusCode: number,
  responseBody: string | null
): Promise<void> {
  await db
    .update(idempotencyKeys)
    .set({
      state: STATE_COMPLETED,
      statusCode,
      responseBody,
      lockedUntil: null,
    })
    .where(
      and(
        eq(idempotencyKeys.key, key),
        eq(idempotencyKeys.userId, userId),
        eq(idempotencyKeys.method, method),
        eq(idempotencyKeys.path, requestPath),
        eq(idempotencyKeys.state, STATE_IN_PROGRESS),
        eq(idempotencyKeys.requestHash, requestHash)
      )
    )
    .catch(() => undefined);
}

export async function handleIdempotency(
  req: Request,
  res: Response,
  _next: NextFunction
): Promise<boolean> {
  const method = req.method.toUpperCase();
  if (!MUTATING_METHODS.has(method)) {
    return false;
  }

  const headerValue = req.get('X-Idempotency-Key');
  if (headerValue === undefined) {
    return false;
  }
  const rawKey = headerValue.trim();
  if (!rawKey) {
    return false;
  }
  if (!VALID_KEY_RE.test(rawKey)) {
    res.status(400).json({
      error: {
        code: 'INVALID_IDEMPOTENCY_KEY',
        message:
          'Clé d’idempotence invalide (8 à 128 caractères : lettres, chiffres, ":", "_" ou "-").',
      },
    });
    return true;
  }

  const requestPath = normalizeRequestPath(req);
  const userId = req.currentUser?.id ?? 0;
  const bodyHash = computeRequestBodyHash(req.body);
  const now = Date.now();
  const expiresAt = now + IDEMPOTENCY_TTL_MS;
  const lockedUntil = now + IN_FLIGHT_LEASE_MS;

  await maybeCleanupExpiredDbRows(now);

  try {
    // 1. Atomic reservation directly in SQLite (authoritative across restarts and concurrency).
    const inserted = await db
      .insert(idempotencyKeys)
      .values({
        key: rawKey,
        userId,
        method,
        path: requestPath,
        requestHash: bodyHash,
        state: STATE_IN_PROGRESS,
        statusCode: null,
        responseBody: null,
        expiresAt,
        lockedUntil,
      })
      .onConflictDoNothing()
      .returning({ key: idempotencyKeys.key });

    let ownsLock = inserted.length > 0;

    if (!ownsLock) {
      const existingRows = await db
        .select()
        .from(idempotencyKeys)
        .where(
          and(
            eq(idempotencyKeys.key, rawKey),
            eq(idempotencyKeys.userId, userId),
            eq(idempotencyKeys.method, method),
            eq(idempotencyKeys.path, requestPath)
          )
        )
        .limit(1);

      if (existingRows.length === 0) {
        // Row was purged between insert conflict and select: retry one atomic insert.
        const retryInserted = await db
          .insert(idempotencyKeys)
          .values({
            key: rawKey,
            userId,
            method,
            path: requestPath,
            requestHash: bodyHash,
            state: STATE_IN_PROGRESS,
            statusCode: null,
            responseBody: null,
            expiresAt,
            lockedUntil,
          })
          .onConflictDoNothing()
          .returning({ key: idempotencyKeys.key });
        if (retryInserted.length === 0) {
          res.status(409).json({
            error: {
              code: 'IDEMPOTENCY_REQUEST_IN_PROGRESS',
              message: 'Une requête identique est déjà en cours de traitement.',
            },
          });
          return true;
        }
        ownsLock = true;
      } else {
        const record = existingRows[0];
        const isExpired = record.expiresAt <= now;
        const isStaleLock =
          record.state === STATE_IN_PROGRESS &&
          (record.lockedUntil === null || record.lockedUntil <= now);

        if (isExpired || isStaleLock) {
          // Atomic conditional takeover of an expired record or crashed in-flight lease.
          const takenOver = await db
            .update(idempotencyKeys)
            .set({
              requestHash: bodyHash,
              state: STATE_IN_PROGRESS,
              statusCode: null,
              responseBody: null,
              expiresAt,
              lockedUntil,
              createdAt: new Date(now),
            })
            .where(
              and(
                eq(idempotencyKeys.key, rawKey),
                eq(idempotencyKeys.userId, userId),
                eq(idempotencyKeys.method, method),
                eq(idempotencyKeys.path, requestPath),
                or(
                  lte(idempotencyKeys.expiresAt, now),
                  and(
                    eq(idempotencyKeys.state, STATE_IN_PROGRESS),
                    or(isNull(idempotencyKeys.lockedUntil), lte(idempotencyKeys.lockedUntil, now))
                  )
                )
              )
            )
            .returning({ key: idempotencyKeys.key });

          if (takenOver.length === 0) {
            res.status(409).json({
              error: {
                code: 'IDEMPOTENCY_REQUEST_IN_PROGRESS',
                message: 'Une requête identique est déjà en cours de traitement.',
              },
            });
            return true;
          }
          ownsLock = true;
        } else {
          if (!hashesMatch(record.requestHash, bodyHash)) {
            res.status(409).json({
              error: {
                code: 'IDEMPOTENCY_KEY_REUSED',
                message: 'Cette clé d’idempotence a déjà été utilisée avec un contenu différent.',
              },
            });
            return true;
          }

          if (record.state === STATE_IN_PROGRESS) {
            res.status(409).json({
              error: {
                code: 'IDEMPOTENCY_REQUEST_IN_PROGRESS',
                message: 'Une requête identique est déjà en cours de traitement.',
              },
            });
            return true;
          }

          if (record.responseBody === null || record.statusCode === null) {
            res.status(409).json({
              error: {
                code: 'IDEMPOTENCY_RESPONSE_TOO_LARGE',
                message:
                  'Cette requête a déjà été exécutée mais sa réponse dépasse la taille de rejeu autorisée.',
              },
            });
            return true;
          }

          res.setHeader('X-Idempotency-Replayed', 'true');
          try {
            const parsedBody = JSON.parse(record.responseBody) as unknown;
            res.status(record.statusCode).json(parsedBody);
          } catch {
            res.status(record.statusCode).send(record.responseBody);
          }
          return true;
        }
      }
    }

    if (!ownsLock) {
      return true;
    }

    const originalJson = res.json.bind(res);
    let settled = false;

    const cleanupOnAbort = () => {
      if (settled) return;
      settled = true;
      if (res.writableEnded && res.statusCode < 400) {
        // Non-JSON success (e.g. 204 No Content): record as completed with empty body.
        void completeReservation(
          rawKey,
          userId,
          method,
          requestPath,
          bodyHash,
          res.statusCode,
          ''
        );
      } else {
        void releaseReservation(rawKey, userId, method, requestPath, bodyHash);
      }
    };
    res.once('finish', cleanupOnAbort);
    res.once('close', cleanupOnAbort);

    res.json = ((body: unknown) => {
      if (settled) {
        return originalJson(body);
      }
      settled = true;
      const statusCode = res.statusCode;

      if (statusCode >= 500) {
        // Allow clients to safely retry after a server error.
        void releaseReservation(rawKey, userId, method, requestPath, bodyHash).finally(() => {
          originalJson(body);
        });
        return res;
      }

      let storedBody: string | null = null;
      try {
        const serialized = JSON.stringify(body ?? null);
        if (Buffer.byteLength(serialized, 'utf8') <= MAX_STORED_BODY_BYTES) {
          storedBody = serialized;
        }
      } catch {
        storedBody = null;
      }

      // Persist in SQLite BEFORE sending the HTTP response so immediate retries never race.
      void completeReservation(
        rawKey,
        userId,
        method,
        requestPath,
        bodyHash,
        statusCode,
        storedBody
      ).finally(() => {
        originalJson(body);
      });
      return res;
    }) as Response['json'];
  } catch (err) {
    console.error('Idempotency reservation failed:', err);
    res.status(503).json({
      error: {
        code: 'IDEMPOTENCY_UNAVAILABLE',
        message: 'Le service de contrôle d’idempotence est temporairement indisponible.',
      },
    });
    return true;
  }

  return false;
}

export function attachIdempotencyMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  void handleIdempotency(req, res, next).then((replayed) => {
    if (!replayed) next();
  });
}
