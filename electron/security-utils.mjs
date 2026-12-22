import path from 'node:path';

export const MAX_IPC_SCOPE_KEY_LENGTH = 120;
export const MAX_IPC_TOKEN_LENGTH = 8192;
export const MAX_IPC_BRANDING_NAME_LENGTH = 80;
export const MAX_IPC_BRANDING_ICON_LENGTH = 350_000;
export const MAX_SAVE_FILE_BYTES = 50 * 1024 * 1024;

const ALLOWED_CONFIG_KEYS = new Set([
  'mode',
  'port',
  'shareOnLan',
  'remoteUrl',
  'askPortOnStartup',
]);

const SAFE_BRANDING_ICON_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/;

export const ALLOWED_SAVE_EXTENSIONS = new Set([
  'pdf',
  'docx',
  'zip',
  'csv',
  'db',
  'enc',
  'xlsx',
  'json',
  'txt',
]);

export function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function isLoopbackHostname(hostname) {
  const lower = String(hostname || '')
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  return lower === 'localhost' || lower === '127.0.0.1' || lower === '::1';
}

export function isPrivateLanHostname(hostname) {
  const lower = String(hostname || '')
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  return (
    isLoopbackHostname(lower) ||
    /^10\./.test(lower) ||
    /^192\.168\./.test(lower) ||
    /^172\.(1[6-9]|2[0-9]|3[01])\./.test(lower) ||
    lower.endsWith('.local')
  );
}

export function isBlockedMetadataHost(hostname) {
  const lower = String(hostname || '')
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  if (!lower) return true;
  if (lower === 'metadata.google.internal' || lower === 'metadata.goog') {
    return true;
  }
  if (lower.startsWith('169.254.') || lower.startsWith('fe80:')) {
    return true;
  }
  return false;
}

export function validatePort(rawPort) {
  const port = Number(rawPort);
  if (!Number.isInteger(port) || (port !== 0 && (port < 1024 || port > 65535))) {
    throw new Error('Port invalide : choisissez 0 (automatique) ou un entier entre 1024 et 65535.');
  }
  return port;
}

export function normalizeRemoteServerUrl(rawUrl) {
  if (typeof rawUrl !== 'string') {
    throw new Error('Adresse du serveur invalide.');
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error('Veuillez saisir l’adresse du serveur de l’école (ex. : https://192.168.1.25:3000).');
  }
  const hasExplicitScheme =
    /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed) ||
    /^(javascript|data|file|vbscript|blob):/i.test(trimmed);
  if (hasExplicitScheme && !/^https?:\/\//i.test(trimmed)) {
    throw new Error('Seuls les protocoles https:// et http:// (LAN privé uniquement) sont autorisés.');
  }
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new Error('Adresse du serveur invalide. Exemple : https://192.168.1.25:3000');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Seuls les protocoles https:// et http:// (LAN privé uniquement) sont autorisés.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('L’adresse du serveur ne doit pas contenir d’identifiants.');
  }
  if (!parsed.hostname) {
    throw new Error('Nom d’hôte ou adresse IP manquant.');
  }
  if (isBlockedMetadataHost(parsed.hostname)) {
    throw new Error('Cette adresse réseau (lien local / métadonnées) n’est pas autorisée.');
  }
  if (parsed.protocol === 'http:' && !isPrivateLanHostname(parsed.hostname)) {
    throw new Error(
      'Le protocole HTTP non chiffré est interdit hors réseau local privé. Utilisez https://.'
    );
  }
  return parsed.origin;
}

export function isTrustedStartupSenderUrl(senderUrl, expectedStartupUrl) {
  if (typeof senderUrl !== 'string' || typeof expectedStartupUrl !== 'string') {
    return false;
  }
  try {
    const actual = new URL(senderUrl);
    const expected = new URL(expectedStartupUrl);
    if (actual.protocol !== 'file:' || expected.protocol !== 'file:') {
      return false;
    }
    return actual.pathname === expected.pathname;
  } catch {
    return false;
  }
}

export function sanitizeScopeKey(raw) {
  if (typeof raw !== 'string') {
    throw new Error('Clé de cache invalide.');
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_IPC_SCOPE_KEY_LENGTH) {
    throw new Error('Clé de cache invalide ou trop longue.');
  }
  return trimmed.replace(/[^a-zA-Z0-9._:-]/g, '_');
}

export function validateConfigPatch(patch) {
  if (!isPlainObject(patch)) {
    throw new Error('Configuration invalide.');
  }
  const clean = {};
  for (const [key, value] of Object.entries(patch)) {
    if (!ALLOWED_CONFIG_KEYS.has(key)) continue;
    clean[key] = value;
  }
  return clean;
}

export function validateSecureTokenInput(token) {
  if (token === null || token === undefined || token === '') {
    return null;
  }
  if (typeof token !== 'string' || token.length > MAX_IPC_TOKEN_LENGTH) {
    throw new Error('Jeton de session invalide.');
  }
  return token;
}

export function isSafeBrandingIconDataUrl(rawIcon) {
  if (typeof rawIcon !== 'string') return false;
  const trimmed = rawIcon.trim();
  if (!trimmed) return false;
  if (trimmed.length > MAX_IPC_BRANDING_ICON_LENGTH) return false;
  return SAFE_BRANDING_ICON_RE.test(trimmed);
}

export function sanitizeSaveFileName(rawName) {
  if (typeof rawName !== 'string') {
    throw new Error('Nom de fichier invalide.');
  }
  const base = path.basename(rawName.trim());
  const cleaned = base.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    throw new Error('Nom de fichier invalide.');
  }
  const ext = cleaned.includes('.') ? cleaned.split('.').pop()?.toLowerCase() : '';
  if (!ext || !ALLOWED_SAVE_EXTENSIONS.has(ext)) {
    throw new Error(`Extension de fichier non autorisée (.${ext || '?'}).`);
  }
  return cleaned;
}
