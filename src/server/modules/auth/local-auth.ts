import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { resolveSqliteDatabasePath } from '../../../db/index.ts';

const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1 } as const;
const LOCAL_TOKEN_PREFIX = 'local.';
const SCHOOL_TOKEN_PREFIX = 'school.';
const SCHOOL_DEVICE_TOKEN_PREFIX = 'device.';
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
const SCHOOL_DEVICE_TTL_SECONDS = 10 * 365 * 24 * 60 * 60;

let cachedProcessSecret: Buffer | null = null;

function getSessionSecret(): Buffer {
  const configured = process.env.LOCAL_SESSION_SECRET?.trim();
  if (configured && configured.length >= 16) {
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
        if (raw.length >= 32) {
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
  schoolId?: number;
  schoolName?: string;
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
      typeof parsed.exp !== 'number' ||
      parsed.exp <= now
    ) {
      return null;
    }
    return parsed as LocalSessionPayload;
  } catch {
    return null;
  }
}

export function issueLocalSessionToken(userId: number, email: string): string {
  const now = Math.floor(Date.now() / 1000);
  return signPayload(LOCAL_TOKEN_PREFIX, {
    sub: userId,
    email: email.trim().toLowerCase(),
    iat: now,
    exp: now + SESSION_TTL_SECONDS,
  });
}

export function issueSchoolSessionToken(params: {
  userId: number;
  email: string;
  schoolId: number;
  schoolName: string;
}): string {
  const now = Math.floor(Date.now() / 1000);
  return signPayload(SCHOOL_TOKEN_PREFIX, {
    sub: params.userId,
    email: params.email.trim().toLowerCase(),
    schoolId: params.schoolId,
    schoolName: params.schoolName,
    iat: now,
    exp: now + SESSION_TTL_SECONDS,
  });
}

export function isLocalSessionToken(token: string): boolean {
  return token.startsWith(LOCAL_TOKEN_PREFIX);
}

export function isSchoolSessionToken(token: string): boolean {
  return token.startsWith(SCHOOL_TOKEN_PREFIX);
}

export function verifyLocalSessionToken(token: string): { userId: number; email: string } | null {
  const parsed = verifyPrefixedToken(LOCAL_TOKEN_PREFIX, token);
  if (!parsed) return null;
  return {
    userId: parsed.sub,
    email: parsed.email.toLowerCase(),
  };
}

export function verifySchoolSessionToken(token: string): {
  userId: number;
  email: string;
  schoolId: number;
  schoolName: string;
} | null {
  const parsed = verifyPrefixedToken(SCHOOL_TOKEN_PREFIX, token);
  if (
    !parsed ||
    typeof parsed.schoolId !== 'number' ||
    !Number.isInteger(parsed.schoolId) ||
    parsed.schoolId <= 0
  ) {
    return null;
  }
  return {
    userId: parsed.sub,
    email: parsed.email.toLowerCase(),
    schoolId: parsed.schoolId,
    schoolName: typeof parsed.schoolName === 'string' ? parsed.schoolName : '',
  };
}

function schoolPasswordFingerprint(schoolPasswordHash: string): string {
  return createHash('sha256').update(schoolPasswordHash).digest('base64url').slice(0, 22);
}

function signDeviceToken(payloadEncoded: string): string {
  return createHmac('sha256', getSessionSecret())
    .update(`${SCHOOL_DEVICE_TOKEN_PREFIX}${payloadEncoded}`)
    .digest('base64url');
}

/**
 * Long-lived token binding a PC to a school after a successful school-password login.
 * It only allows role (user) logins for that school; changing the school password revokes it.
 */
export function issueSchoolDeviceToken(schoolId: number, schoolPasswordHash: string): string {
  const now = Math.floor(Date.now() / 1000);
  const payloadEncoded = Buffer.from(
    JSON.stringify({
      sid: schoolId,
      pv: schoolPasswordFingerprint(schoolPasswordHash),
      iat: now,
      exp: now + SCHOOL_DEVICE_TTL_SECONDS,
    }),
    'utf8'
  ).toString('base64url');
  return `${SCHOOL_DEVICE_TOKEN_PREFIX}${payloadEncoded}.${signDeviceToken(payloadEncoded)}`;
}

export function readSchoolDeviceToken(token: string): { schoolId: number; fingerprint: string } | null {
  if (!token.startsWith(SCHOOL_DEVICE_TOKEN_PREFIX)) {
    return null;
  }
  const raw = token.slice(SCHOOL_DEVICE_TOKEN_PREFIX.length);
  const dotIndex = raw.indexOf('.');
  if (dotIndex <= 0 || dotIndex === raw.length - 1) {
    return null;
  }
  const payloadEncoded = raw.slice(0, dotIndex);
  const providedBuf = Buffer.from(raw.slice(dotIndex + 1), 'utf8');
  const expectedBuf = Buffer.from(signDeviceToken(payloadEncoded), 'utf8');
  if (providedBuf.length !== expectedBuf.length || !timingSafeEqual(providedBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payloadEncoded, 'base64url').toString('utf8')) as {
      sid?: unknown;
      pv?: unknown;
      exp?: unknown;
    };
    if (
      typeof parsed.sid !== 'number' ||
      !Number.isInteger(parsed.sid) ||
      parsed.sid <= 0 ||
      typeof parsed.pv !== 'string' ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= Math.floor(Date.now() / 1000)
    ) {
      return null;
    }
    return { schoolId: parsed.sid, fingerprint: parsed.pv };
  } catch {
    return null;
  }
}

export function schoolDeviceTokenMatchesPassword(
  fingerprint: string,
  schoolPasswordHash: string
): boolean {
  const expected = Buffer.from(schoolPasswordFingerprint(schoolPasswordHash), 'utf8');
  const provided = Buffer.from(fingerprint, 'utf8');
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}
