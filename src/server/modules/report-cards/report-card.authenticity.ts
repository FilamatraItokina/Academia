import crypto from 'node:crypto';
import QRCode from 'qrcode';

// Unambiguous uppercase alphanumeric alphabet (excludes 0, O, 1, I)
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const CURRENT_SIGNATURE_VERSION = 2;

export interface AuthenticityPayload {
  schoolName: string;
  academicYearName: string;
  termName: string;
  studentMatricule: string;
  studentLastName: string;
  studentFirstName: string;
  className: string;
  cohortLabel: string;
  generalAverage: number | null;
  rank: number | null;
  totalStudents: number;
  absencesCount: number;
  latesCount: number;
  honorMention: string;
  validatedDate: string; // YYYY-MM-DD
}

export interface AnnualAuthenticitySummary {
  annualAverage: number | null;
  annualRank: number | null;
  cohortTotalStudents: number;
  totalAbsences: number;
  totalLates: number;
  annualHonorMention: string;
}

export interface SigningKeyEntry {
  keyId: string;
  secret: string;
}

export interface ParsedQrVerificationPayload {
  version: number;
  code: string;
  seal: string;
  keyId?: string;
}

function sanitizeField(val: string, maxLen = 60): string {
  return val
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function sanitizeKeyId(val: string): string {
  const cleaned = val.trim().replace(/[^A-Za-z0-9._-]/g, '');
  return cleaned.slice(0, 48) || 'v2-primary';
}

function randomFromAlphabet(length: number): string {
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}

export function normalizeVerificationCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '');
}

export function normalizeSeal(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '');
}

export function generateVerificationCode(academicYearName: string): string {
  const yearMatch = academicYearName.match(/20\d{2}/);
  const year = yearMatch ? yearMatch[0] : String(new Date().getFullYear());
  // 14 unambiguous characters (~70 bits entropy) to resist guessing/enumeration
  return `ACA-${year}-${randomFromAlphabet(8)}-${randomFromAlphabet(6)}`;
}

function buildCanonicalSigningString(
  code: string,
  payload: AuthenticityPayload,
  version: number
): string {
  const prefix = version >= 2 ? 'ACADEMIA_RC_V2' : 'ACADEMIA_RC_V1';
  return [
    prefix,
    normalizeVerificationCode(code),
    sanitizeField(payload.schoolName, 120),
    sanitizeField(payload.academicYearName, 32),
    sanitizeField(payload.termName, 64),
    sanitizeField(payload.studentMatricule, 40),
    sanitizeField(payload.studentLastName, 80),
    sanitizeField(payload.studentFirstName, 80),
    sanitizeField(payload.className, 64),
    sanitizeField(payload.cohortLabel, 64),
    payload.generalAverage !== null ? payload.generalAverage.toFixed(2) : 'NA',
    payload.rank !== null ? `${payload.rank}/${payload.totalStudents}` : 'NA',
    `${payload.absencesCount}`,
    `${payload.latesCount}`,
    sanitizeField(payload.honorMention, 80),
    sanitizeField(payload.validatedDate, 20),
  ].join('|');
}

function formatHexGroups(hex: string, groupSize: number): string {
  const groups: string[] = [];
  for (let i = 0; i < hex.length; i += groupSize) {
    groups.push(hex.slice(i, i + groupSize));
  }
  return groups.join('-');
}

export function computeVerificationSeal(
  secret: string,
  code: string,
  payload: AuthenticityPayload,
  version: number = CURRENT_SIGNATURE_VERSION
): string {
  const canonical = buildCanonicalSigningString(code, payload, version);
  const fullHex = crypto
    .createHmac('sha256', secret)
    .update(canonical, 'utf8')
    .digest('hex')
    .toUpperCase();

  if (version >= 2) {
    // Full 256-bit HMAC-SHA256 (64 hex characters in 8 readable groups of 8)
    return formatHexGroups(fullHex, 8);
  }
  // Legacy V1 compatibility (128-bit truncated HMAC in 8 groups of 4)
  return formatHexGroups(fullHex.slice(0, 32), 4);
}

export function verifySealConstantTime(expected: string, actual: string): boolean {
  const a = Buffer.from(normalizeSeal(expected), 'utf8');
  const b = Buffer.from(normalizeSeal(actual), 'utf8');
  if (a.length === 0 || b.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function verifySealWithKeyRing(params: {
  code: string;
  payload: AuthenticityPayload;
  actualSeal: string;
  version: number;
  signingKeyId?: string | null;
  keys: SigningKeyEntry[];
}): { matched: boolean; matchedKeyId: string | null } {
  const preferredId = params.signingKeyId?.trim();
  const ordered = [...params.keys].sort((a, b) => {
    if (preferredId && a.keyId === preferredId) return -1;
    if (preferredId && b.keyId === preferredId) return 1;
    return 0;
  });

  let matchedKeyId: string | null = null;
  for (const entry of ordered) {
    if (!entry.secret || entry.secret.length < 32) continue;
    const expected = computeVerificationSeal(entry.secret, params.code, params.payload, params.version);
    if (verifySealConstantTime(expected, params.actualSeal) && matchedKeyId === null) {
      matchedKeyId = entry.keyId;
    }
  }
  return { matched: matchedKeyId !== null, matchedKeyId };
}

/**
 * Privacy-preserving offline QR payload:
 * contains NO personal student or school information — only the opaque verification code,
 * format version, key identifier, and full cryptographic HMAC-SHA256 signature.
 */
export function buildQrVerificationText(
  _payload: AuthenticityPayload,
  code: string,
  seal: string,
  _annualSummary?: AnnualAuthenticitySummary | null,
  _gradingScale = 20,
  options?: { version?: number; keyId?: string }
): string {
  const version = options?.version ?? CURRENT_SIGNATURE_VERSION;
  const lines = [
    `ACADEMIA:RC:V${version}`,
    `CODE:${normalizeVerificationCode(code)}`,
    `SIG:${normalizeSeal(seal)}`,
  ];
  if (options?.keyId) {
    lines.push(`KID:${sanitizeKeyId(options.keyId)}`);
  }
  return lines.join('\n');
}

export function parseQrVerificationText(raw: string): ParsedQrVerificationPayload | null {
  if (!raw || typeof raw !== 'string') return null;
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length < 3) return null;

  const headerMatch = /^ACADEMIA:RC:V(\d+)$/i.exec(lines[0]);
  if (!headerMatch) return null;
  const version = Number(headerMatch[1]);
  if (!Number.isInteger(version) || version < 1) return null;

  let code = '';
  let seal = '';
  let keyId: string | undefined;

  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.toUpperCase().startsWith('CODE:')) {
      code = normalizeVerificationCode(line.slice(5));
    } else if (line.toUpperCase().startsWith('SIG:')) {
      seal = normalizeSeal(line.slice(4));
    } else if (line.toUpperCase().startsWith('KID:')) {
      keyId = sanitizeKeyId(line.slice(4));
    }
  }

  if (!code || !seal) return null;
  return { version, code, seal, keyId };
}

export async function renderQrCodePngBuffer(
  text: string,
  sizePx = 220
): Promise<Buffer> {
  return QRCode.toBuffer(text, {
    type: 'png',
    errorCorrectionLevel: 'M',
    margin: 1,
    width: sizePx,
    color: {
      dark: '#0F172A',
      light: '#FFFFFF',
    },
  });
}

export async function renderQrCodeDataUrl(
  text: string,
  sizePx = 180
): Promise<string> {
  return QRCode.toDataURL(text, {
    errorCorrectionLevel: 'M',
    margin: 1,
    width: sizePx,
    color: {
      dark: '#0F172A',
      light: '#FFFFFF',
    },
  });
}
