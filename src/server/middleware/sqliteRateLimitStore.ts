import { lt } from 'drizzle-orm';
import type { ClientRateLimitInfo, Options, Store } from 'express-rate-limit';
import { sqliteClient } from '../../db/index.ts';
import { db } from '../../db/index.ts';
import { rateLimitBuckets } from '../../db/schema.ts';

const PRUNE_INTERVAL_MS = 5 * 60 * 1000;

export class SqliteRateLimitStore implements Store {
  readonly prefix: string;
  readonly localKeys = false;
  private windowMs = 60_000;
  private lastPruneMs = 0;

  constructor(prefix: string) {
    this.prefix = prefix;
  }

  init(options: Options): void {
    this.windowMs = options.windowMs;
  }

  private toBucketKey(key: string): string {
    return `${this.prefix}:${key}`;
  }

  private async maybePrune(now: number): Promise<void> {
    if (now - this.lastPruneMs < PRUNE_INTERVAL_MS) return;
    this.lastPruneMs = now;
    try {
      await db.delete(rateLimitBuckets).where(lt(rateLimitBuckets.resetAt, now));
    } catch (err) {
      console.warn(
        'Rate limit cleanup warning:',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  async increment(key: string): Promise<ClientRateLimitInfo> {
    const now = Date.now();
    const bucketKey = this.toBucketKey(key);
    const nextResetAt = now + this.windowMs;

    await this.maybePrune(now);

    const res = await sqliteClient.execute({
      sql: `
        INSERT INTO rate_limit_buckets (bucket_key, hits, reset_at, updated_at)
        VALUES (?, 1, ?, ?)
        ON CONFLICT(bucket_key) DO UPDATE SET
          hits = CASE WHEN rate_limit_buckets.reset_at <= ? THEN 1 ELSE rate_limit_buckets.hits + 1 END,
          reset_at = CASE WHEN rate_limit_buckets.reset_at <= ? THEN ? ELSE rate_limit_buckets.reset_at END,
          updated_at = ?
        RETURNING hits, reset_at
      `,
      args: [bucketKey, nextResetAt, now, now, now, nextResetAt, now],
    });

    const row = res.rows[0];
    const totalHits = Number(row?.hits ?? 1);
    const resetAtMs = Number(row?.reset_at ?? nextResetAt);
    return {
      totalHits,
      resetTime: new Date(resetAtMs),
    };
  }

  async decrement(key: string): Promise<void> {
    const bucketKey = this.toBucketKey(key);
    const now = Date.now();
    await sqliteClient.execute({
      sql: `
        UPDATE rate_limit_buckets
        SET hits = CASE WHEN hits > 0 THEN hits - 1 ELSE 0 END,
            updated_at = ?
        WHERE bucket_key = ?
      `,
      args: [now, bucketKey],
    });
  }

  async resetKey(key: string): Promise<void> {
    const bucketKey = this.toBucketKey(key);
    await sqliteClient.execute({
      sql: `DELETE FROM rate_limit_buckets WHERE bucket_key = ?`,
      args: [bucketKey],
    });
  }

  async resetAll(): Promise<void> {
    await sqliteClient.execute({
      sql: `DELETE FROM rate_limit_buckets WHERE bucket_key LIKE ?`,
      args: [`${this.prefix}:%`],
    });
  }
}

export async function clearAllRateLimitBucketsForTest(): Promise<void> {
  await db.delete(rateLimitBuckets);
}
