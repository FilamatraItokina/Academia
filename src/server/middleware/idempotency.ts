import { and, eq } from 'drizzle-orm';
import type { NextFunction, Request, Response } from 'express';
import { registryDb } from '../../db/index.ts';
import { idempotencyKeys } from '../../db/schema.ts';

const MUTATING_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);
const VALID_KEY_RE = /^[A-Za-z0-9:_-]{8,128}$/;
const MAX_STORED_BODY_BYTES = 512 * 1024;

export async function handleIdempotency(
  req: Request,
  res: Response,
  next: NextFunction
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
      }
      return originalJson(body);
    }) as Response['json'];
  } catch (err) {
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
