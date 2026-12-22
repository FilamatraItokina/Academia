import { createHash } from 'node:crypto';
import { and, eq, lt } from 'drizzle-orm';
import type { NextFunction, Request, Response } from 'express';
import { registryDb } from '../../db/index.ts';
import { idempotencyKeys } from '../../db/schema.ts';

const MUTATING_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);
const VALID_KEY_RE = /^[A-Za-z0-9:_-]{8,128}$/;
const MAX_STORED_BODY_BYTES = 512 * 1024;
const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
const MAX_TRACKED_HASHES = 20000;

const inFlightKeys = new Set<string>();
const requestBodyHashes = new Map<string, { hash: string; expiresAt: number }>();
let lastCleanupMs = 0;

function computeRequestBodyHash(body: unknown): string {
  try {
    const serialized = JSON.stringify(body ?? null);
    return createHash('sha256').update(serialized, 'utf8').digest('hex');
  } catch {
    return createHash('sha256').update('unserializable', 'utf8').digest('hex');
  }
}

function pruneInMemoryState(now: number): void {
  if (requestBodyHashes.size > MAX_TRACKED_HASHES / 2) {
    for (const [k, v] of requestBodyHashes) {
      if (v.expiresAt <= now) requestBodyHashes.delete(k);
    }
  }
  if (requestBodyHashes.size > MAX_TRACKED_HASHES) {
    const excess = requestBodyHashes.size - MAX_TRACKED_HASHES;
    let removed = 0;
    for (const k of requestBodyHashes.keys()) {
      requestBodyHashes.delete(k);
      removed += 1;
      if (removed >= excess) break;
    }
  }
}

function maybeCleanupExpiredDbRows(now: number): void {
  if (now - lastCleanupMs < CLEANUP_INTERVAL_MS) return;
  lastCleanupMs = now;
  const cutoff = new Date(now - IDEMPOTENCY_TTL_MS);
  void registryDb
    .delete(idempotencyKeys)
    .where(lt(idempotencyKeys.createdAt, cutoff))
    .catch(() => undefined);
}

export function clearIdempotencyStateForTest(): void {
  inFlightKeys.clear();
  requestBodyHashes.clear();
  lastCleanupMs = 0;
}

export async function handleIdempotency(
  req: Request,
  res: Response,
  _next: NextFunction
): Promise<boolean> {
  if (!MUTATING_METHODS.has(req.method.toUpperCase())) {
    return false;
  }

  const rawKey = req.get('X-Idempotency-Key')?.trim();
  if (!rawKey || !VALID_KEY_RE.test(rawKey)) {
    return false;
  }

  const schoolId = 0;
  const method = req.method.toUpperCase();
  const requestPath = req.originalUrl.split('?')[0] ?? req.path;
  const userId = req.currentUser?.id ?? 0;
  const scopeKey = `${schoolId}:${userId}:${method}:${requestPath}:${rawKey}`;
  const bodyHash = computeRequestBodyHash(req.body);
  const now = Date.now();

  pruneInMemoryState(now);
  maybeCleanupExpiredDbRows(now);

  const tracked = requestBodyHashes.get(scopeKey);
  if (tracked && tracked.expiresAt > now && tracked.hash !== bodyHash) {
    res.status(409).json({
      error: {
        code: 'IDEMPOTENCY_KEY_REUSED',
        message: 'Cette clé d’idempotence a déjà été utilisée avec un contenu différent.',
      },
    });
    return true;
  }

  if (inFlightKeys.has(scopeKey)) {
    res.status(409).json({
      error: {
        code: 'IDEMPOTENCY_REQUEST_IN_PROGRESS',
        message: 'Une requête identique est déjà en cours de traitement.',
      },
    });
    return true;
  }

  try {
    const existing = await registryDb
      .select()
      .from(idempotencyKeys)
      .where(
        and(
          eq(idempotencyKeys.key, rawKey),
          eq(idempotencyKeys.schoolId, schoolId),
          eq(idempotencyKeys.userId, userId),
          eq(idempotencyKeys.method, method),
          eq(idempotencyKeys.path, requestPath)
        )
      )
      .limit(1);

    if (existing.length > 0) {
      const record = existing[0];
      res.setHeader('X-Idempotency-Replayed', 'true');
      try {
        const parsedBody = JSON.parse(record.responseBody) as unknown;
        res.status(record.statusCode).json(parsedBody);
      } catch {
        res.status(record.statusCode).send(record.responseBody);
      }
      return true;
    }

    inFlightKeys.add(scopeKey);
    requestBodyHashes.set(scopeKey, { hash: bodyHash, expiresAt: now + IDEMPOTENCY_TTL_MS });

    const release = () => {
      inFlightKeys.delete(scopeKey);
    };
    res.once('finish', release);
    res.once('close', release);

    const originalJson = res.json.bind(res);
    let saved = false;
    res.json = ((body: unknown) => {
      if (!saved && res.statusCode < 500) {
        saved = true;
        try {
          const serialized = JSON.stringify(body ?? null);
          if (Buffer.byteLength(serialized, 'utf8') <= MAX_STORED_BODY_BYTES) {
            void registryDb
              .insert(idempotencyKeys)
              .values({
                key: rawKey,
                schoolId,
                userId,
                method,
                path: requestPath,
                statusCode: res.statusCode,
                responseBody: serialized,
              })
              .onConflictDoNothing()
              .catch(() => undefined);
          }
        } catch {
          // Ignore non-serializable payloads
        }
      } else if (res.statusCode >= 500) {
        requestBodyHashes.delete(scopeKey);
      }
      return originalJson(body);
    }) as Response['json'];
  } catch (err) {
    inFlightKeys.delete(scopeKey);
    console.warn('Idempotency lookup failed, continuing normally:', err);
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
