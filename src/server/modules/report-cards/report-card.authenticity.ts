import crypto from 'node:crypto';
import QRCode from 'qrcode';

// Unambiguous uppercase alphanumeric alphabet (excludes 0, O, 1, I)
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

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

function sanitizeField(val: string, maxLen = 60): string {
  return val
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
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

export function generateVerificationCode(academicYearName: string): string {
  const yearMatch = academicYearName.match(/20\d{2}/);
  const year = yearMatch ? yearMatch[0] : String(new Date().getFullYear());
  return `ACA-${year}-${randomFromAlphabet(6)}-${randomFromAlphabet(4)}`;
}

function buildCanonicalSigningString(code: string, payload: AuthenticityPayload): string {
  return [
    'ACADEMIA_RC_V1',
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

export function computeVerificationSeal(
  secret: string,
  code: string,
  payload: AuthenticityPayload
): string {
  const canonical = buildCanonicalSigningString(code, payload);
  const hex = crypto
    .createHmac('sha256', secret)
    .update(canonical, 'utf8')
    .digest('hex')
    .slice(0, 32)
    .toUpperCase();
  return [
    hex.slice(0, 4),
    hex.slice(4, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 24),
    hex.slice(24, 28),
    hex.slice(28, 32),
  ].join('-');
}

export function verifySealConstantTime(expected: string, actual: string): boolean {
  const a = Buffer.from(expected.trim().toUpperCase(), 'utf8');
  const b = Buffer.from(actual.trim().toUpperCase(), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function buildQrVerificationText(
  payload: AuthenticityPayload,
  code: string,
  seal: string,
  annualSummary?: AnnualAuthenticitySummary | null,
  gradingScale = 20
): string {
  const scale = Number.isFinite(gradingScale) && gradingScale > 0 ? gradingScale : 20;
  const avgStr =
    payload.generalAverage !== null ? `${payload.generalAverage.toFixed(2)}/${scale}` : 'N/A';
  const rankStr =
    payload.rank !== null ? `${payload.rank}e/${payload.totalStudents}` : 'Non classe';
  const lines = [
    annualSummary ? 'ACADEMIA - BILAN ANNUEL OFFICIEL' : 'ACADEMIA - BULLETIN OFFICIEL',
    `Etab.: ${sanitizeField(payload.schoolName, 48)}`,
    `Code: ${normalizeVerificationCode(code)}`,
    `Annee: ${sanitizeField(payload.academicYearName, 20)} | ${sanitizeField(payload.termName, 28)}`,
    `Eleve: ${sanitizeField(`${payload.studentLastName} ${payload.studentFirstName}`, 44)} (${sanitizeField(payload.studentMatricule, 24)})`,
    `Classe: ${sanitizeField(payload.className, 28)}${payload.cohortLabel ? ` (${sanitizeField(payload.cohortLabel, 24)})` : ''}`,
    `Moy.: ${avgStr} | Rang: ${rankStr}`,
    `Assiduite: ${payload.absencesCount} abs. / ${payload.latesCount} ret.`,
  ];

  if (annualSummary) {
    const annAvg =
      annualSummary.annualAverage !== null
        ? `${annualSummary.annualAverage.toFixed(2)}/${scale}`
        : 'N/A';
    const annRank =
      annualSummary.annualRank !== null
        ? `${annualSummary.annualRank}e/${annualSummary.cohortTotalStudents}`
        : 'Non classe';
    lines.push(`Moy. ann.: ${annAvg} | Rang ann.: ${annRank}`);
    lines.push(
      `Assiduite ann.: ${annualSummary.totalAbsences} abs. / ${annualSummary.totalLates} ret.`
    );
  }

  const mention = sanitizeField(
    annualSummary?.annualHonorMention || payload.honorMention,
    40
  );
  if (mention) {
    lines.push(`Mention: ${mention}`);
  }

  lines.push(`Valide le: ${sanitizeField(payload.validatedDate, 10)}`);
  lines.push(`Sceau: ${seal}`);
  return lines.join('\n');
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
