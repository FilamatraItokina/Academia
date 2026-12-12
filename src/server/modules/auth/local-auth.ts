import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1 } as const;
const LOCAL_TOKEN_PREFIX = 'local.';
const SESSION_TTL_SECONDS = 12 * 60 * 60;

let ephemeralProcessSecret: Buffer | null = null;

function getLocalSessionSecret(): Buffer {
  const configured = process.env.LOCAL_SESSION_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return Buffer.from(configured, 'utf8');
  }
  if (!ephemeralProcessSecret) {
    ephemeralProcessSecret = randomBytes(32);
  }
  return ephemeralProcessSecret;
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
  iat: number;
  exp: number;
}

export function issueLocalSessionToken(userId: number, email: string): string {
  const now = Math.floor(Date.now() / 1000);
  const payload: LocalSessionPayload = {
    sub: userId,
    email: email.trim().toLowerCase(),
    iat: now,
    exp: now + SESSION_TTL_SECONDS,
  };
  const payloadEncoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = createHmac('sha256', getLocalSessionSecret())
    .update(payloadEncoded)
    .digest('base64url');

  return `${LOCAL_TOKEN_PREFIX}${payloadEncoded}.${signature}`;
}

export function isLocalSessionToken(token: string): boolean {
  return token.startsWith(LOCAL_TOKEN_PREFIX);
}

export function verifyLocalSessionToken(token: string): { userId: number; email: string } | null {
  if (!token.startsWith(LOCAL_TOKEN_PREFIX)) {
    return null;
  }
  const raw = token.slice(LOCAL_TOKEN_PREFIX.length);
  const dotIndex = raw.indexOf('.');
  if (dotIndex <= 0 || dotIndex === raw.length - 1) {
    return null;
  }

  const payloadEncoded = raw.slice(0, dotIndex);
  const providedSig = raw.slice(dotIndex + 1);
  const expectedSig = createHmac('sha256', getLocalSessionSecret())
    .update(payloadEncoded)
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
    return {
      userId: parsed.sub,
      email: parsed.email.toLowerCase(),
    };
  } catch {
    return null;
  }
}
