import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { resolveSqliteDatabasePath } from '../../../db/index.ts';

const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1 } as const;
const LOCAL_TOKEN_PREFIX = 'local.';
const SESSION_TTL_SECONDS = 12 * 60 * 60; // 12 heures max
const MAX_REVOKED_JTIS = 50000;

let cachedProcessSecret: Buffer | null = null;
const revokedJtis = new Map<string, number>(); // jti -> exp (epoch seconds)

function pruneRevokedJtis(nowSec: number): void {
  if (revokedJtis.size === 0) return;
  for (const [jti, exp] of revokedJtis) {
    if (exp <= nowSec) {
      revokedJtis.delete(jti);
    }
  }
  if (revokedJtis.size > MAX_REVOKED_JTIS) {
    const excess = revokedJtis.size - MAX_REVOKED_JTIS;
    let removed = 0;
    for (const jti of revokedJtis.keys()) {
      revokedJtis.delete(jti);
      removed += 1;
      if (removed >= excess) break;
    }
  }
}

export function revokeSessionTokenJti(jti: string, exp: number): void {
  if (!jti || typeof exp !== 'number') return;
  const nowSec = Math.floor(Date.now() / 1000);
  pruneRevokedJtis(nowSec);
  if (exp > nowSec) {
    revokedJtis.set(jti, exp);
  }
}

export function isSessionJtiRevoked(jti: string): boolean {
  if (!jti) return true;
  const exp = revokedJtis.get(jti);
  if (exp === undefined) return false;
  const nowSec = Math.floor(Date.now() / 1000);
  if (exp <= nowSec) {
    revokedJtis.delete(jti);
    return false;
  }
  return true;
}

export function clearRevokedJtisForTest(): void {
  revokedJtis.clear();
}

export function validatePasswordStrength(password: string): string | null {
  if (password.length < 8) {
    return 'Le mot de passe doit contenir au moins 8 caractères.';
  }
  if (password.length > 128) {
    return 'Le mot de passe ne doit pas dépasser 128 caractères.';
  }
  if (!/[A-Za-zÀ-ÿ]/.test(password) || !/\d/.test(password)) {
    return 'Le mot de passe doit contenir au moins une lettre et un chiffre.';
  }
  return null;
}

function getSessionSecret(): Buffer {
  const configured = process.env.LOCAL_SESSION_SECRET?.trim();
  if (configured && configured.length >= 32) {
    return Buffer.from(configured, 'utf8');
  }
  if (cachedProcessSecret) {
    return cachedProcessSecret;
  }

  const dbPath = resolveSqliteDatabasePath();
  if (dbPath !== ':memory:') {
    try {
      const secretPath = path.join(path.dirname(dbPath), '.academia-session-secret');
      if (fs.existsSync(secretPath)) {
        const raw = fs.readFileSync(secretPath, 'utf8').trim();
        if (raw.length >= 64) {
          cachedProcessSecret = Buffer.from(raw, 'hex');
          return cachedProcessSecret;
        }
      }
      fs.mkdirSync(path.dirname(secretPath), { recursive: true });
      const generated = randomBytes(32);
      fs.writeFileSync(secretPath, generated.toString('hex'), { mode: 0o600 });
      cachedProcessSecret = generated;
      return cachedProcessSecret;
    } catch {
      // Fall through to in-memory secret if filesystem is read-only
    }
  }

  cachedProcessSecret = randomBytes(32);
  return cachedProcessSecret;
}

export function hashLocalPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 64, SCRYPT_OPTIONS).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyLocalPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) {
    return false;
  }
  try {
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    const actualBuf = scryptSync(password, salt, expectedBuf.length, SCRYPT_OPTIONS);
    if (actualBuf.length !== expectedBuf.length) {
      return false;
    }
    return timingSafeEqual(actualBuf, expectedBuf);
  } catch {
    return false;
  }
}

export interface LocalSessionPayload {
  sub: number;
  email: string;
  jti: string;
  ver: number;
  iat: number;
  exp: number;
}

function signPayload(prefix: string, payload: LocalSessionPayload): string {
  const payloadEncoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = createHmac('sha256', getSessionSecret())
    .update(`${prefix}${payloadEncoded}`)
    .digest('base64url');
  return `${prefix}${payloadEncoded}.${signature}`;
}

function verifyPrefixedToken(prefix: string, token: string): LocalSessionPayload | null {
  if (!token.startsWith(prefix)) {
    return null;
  }
  const raw = token.slice(prefix.length);
  const dotIndex = raw.indexOf('.');
  if (dotIndex <= 0 || dotIndex === raw.length - 1) {
    return null;
  }

  const payloadEncoded = raw.slice(0, dotIndex);
  const providedSig = raw.slice(dotIndex + 1);
  const expectedSig = createHmac('sha256', getSessionSecret())
    .update(`${prefix}${payloadEncoded}`)
    .digest('base64url');

  const providedBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (providedBuf.length !== expectedBuf.length || !timingSafeEqual(providedBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(payloadEncoded, 'base64url').toString('utf8')
    ) as Partial<LocalSessionPayload>;
    const now = Math.floor(Date.now() / 1000);
    if (
      typeof parsed.sub !== 'number' ||
      !Number.isInteger(parsed.sub) ||
      parsed.sub <= 0 ||
      typeof parsed.email !== 'string' ||
      !parsed.email ||
      typeof parsed.jti !== 'string' ||
      parsed.jti.length < 16 ||
      typeof parsed.ver !== 'number' ||
      !Number.isInteger(parsed.ver) ||
      parsed.ver < 1 ||
      typeof parsed.iat !== 'number' ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= now ||
      parsed.exp - parsed.iat > SESSION_TTL_SECONDS + 60
    ) {
      return null;
    }
    if (isSessionJtiRevoked(parsed.jti)) {
      return null;
    }
    return parsed as LocalSessionPayload;
  } catch {
    return null;
  }
}

export function issueLocalSessionToken(
  userId: number,
  email: string,
  tokenVersion = 1
): string {
  const now = Math.floor(Date.now() / 1000);
  const safeVersion = Number.isInteger(tokenVersion) && tokenVersion >= 1 ? tokenVersion : 1;
  return signPayload(LOCAL_TOKEN_PREFIX, {
    sub: userId,
    email: email.trim().toLowerCase(),
    jti: randomBytes(16).toString('hex'),
    ver: safeVersion,
    iat: now,
    exp: now + SESSION_TTL_SECONDS,
  });
}

export type VerifiedLocalSessionPayload = LocalSessionPayload & { userId: number };

export function verifyLocalSessionToken(token: string): VerifiedLocalSessionPayload | null {
  const payload = verifyPrefixedToken(LOCAL_TOKEN_PREFIX, token);
  return payload ? { ...payload, userId: payload.sub } : null;
}

export function isLocalSessionToken(token: string): boolean {
  return token.startsWith(LOCAL_TOKEN_PREFIX);
}
