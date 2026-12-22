import net from 'node:net';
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

function normalizeHostToken(hostname) {
  return String(hostname || '')
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.+$/, '');
}

function parseIpv4Octets(ip) {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  const octets = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    if (part.length > 1 && part.startsWith('0')) return null; // Reject octal-like encodings
    const num = Number(part);
    if (num < 0 || num > 255) return null;
    octets.push(num);
  }
  return octets;
}

/**
 * Extracts an embedded IPv4 tuple from an IPv4-mapped IPv6 address (e.g. ::ffff:127.0.0.1
 * or ::ffff:7f00:1 / 0:0:0:0:0:ffff:a9fe:a9fe).
 */
function extractMappedIpv4Octets(ipv6) {
  const lower = normalizeHostToken(ipv6);
  if (!lower.includes(':')) return null;

  // Dotted tail form: ::ffff:a.b.c.d
  const lastColon = lower.lastIndexOf(':');
  const tail = lower.slice(lastColon + 1);
  if (tail.includes('.')) {
    const prefix = lower.slice(0, lastColon);
    const expanded = expandIpv6Groups(`${prefix}:0:0`);
    if (!expanded) return null;
    const isMapped =
      expanded[0] === 0 &&
      expanded[1] === 0 &&
      expanded[2] === 0 &&
      expanded[3] === 0 &&
      expanded[4] === 0 &&
      (expanded[5] === 0xffff || expanded[5] === 0);
    return isMapped ? parseIpv4Octets(tail) : null;
  }

  const groups = expandIpv6Groups(lower);
  if (!groups) return null;
  const isMapped =
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0xffff;
  if (!isMapped) return null;

  return [
    (groups[6] >> 8) & 0xff,
    groups[6] & 0xff,
    (groups[7] >> 8) & 0xff,
    groups[7] & 0xff,
  ];
}

function expandIpv6Groups(raw) {
  const lower = normalizeHostToken(raw);
  if (!lower || !lower.includes(':') || lower.includes('%')) return null;
  const halves = lower.split('::');
  if (halves.length > 2) return null;

  const parsePart = (part) => {
    if (!part) return [];
    const tokens = part.split(':');
    const out = [];
    for (const token of tokens) {
      if (!/^[0-9a-f]{1,4}$/.test(token)) return null;
      out.push(parseInt(token, 16));
    }
    return out;
  };

  if (halves.length === 1) {
    const groups = parsePart(halves[0]);
    return groups && groups.length === 8 ? groups : null;
  }

  const left = parsePart(halves[0]);
  const right = parsePart(halves[1]);
  if (!left || !right) return null;
  const missing = 8 - left.length - right.length;
  if (missing < 1) return null;
  return [...left, ...new Array(missing).fill(0), ...right];
}

function isBlockedIpv4Octets(o) {
  const [a, b, c] = o;
  if (a === 0) return true; // 0.0.0.0/8 unspecified
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24 IETF protocol
  if (a === 192 && b === 0 && c === 2) return true; // 192.0.2.0/24 TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // 198.51.100.0/24 TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // 203.0.113.0/24 TEST-NET-3
  if (a >= 224) return true; // 224.0.0.0/4 multicast + 240.0.0.0/4 reserved
  return false;
}

function isPrivateIpv4Octets(o) {
  const [a, b] = o;
  return (
    a === 127 ||
    a === 10 ||
    (a === 192 && b === 168) ||
    (a === 172 && b >= 16 && b <= 31)
  );
}

function isLoopbackIpv4Octets(o) {
  return o[0] === 127;
}

function isBlockedIpv6Groups(g) {
  // Unspecified ::/128
  if (g.every((val) => val === 0)) return true;
  // Link-local fe80::/10
  if ((g[0] & 0xffc0) === 0xfe80) return true;
  // Multicast ff00::/8
  if ((g[0] & 0xff00) === 0xff00) return true;
  // Documentation 2001:db8::/32
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true;
  return false;
}

function isLoopbackIpv6Groups(g) {
  return (
    g[0] === 0 &&
    g[1] === 0 &&
    g[2] === 0 &&
    g[3] === 0 &&
    g[4] === 0 &&
    g[5] === 0 &&
    g[6] === 0 &&
    g[7] === 1
  );
}

function isUniqueLocalIpv6Groups(g) {
  // fc00::/7
  return (g[0] & 0xfe00) === 0xfc00;
}

export function isLoopbackHostname(hostname) {
  const lower = normalizeHostToken(hostname);
  if (!lower) return false;
  if (lower === 'localhost') return true;
  const v4 = parseIpv4Octets(lower);
  if (v4) return isLoopbackIpv4Octets(v4);
  const mappedV4 = extractMappedIpv4Octets(lower);
  if (mappedV4) return isLoopbackIpv4Octets(mappedV4);
  const v6 = expandIpv6Groups(lower);
  if (v6) return isLoopbackIpv6Groups(v6);
  return false;
}

export function isPrivateLanHostname(hostname) {
  const lower = normalizeHostToken(hostname);
  if (!lower) return false;
  if (lower === 'localhost' || lower.endsWith('.local')) return true;
  const v4 = parseIpv4Octets(lower);
  if (v4) return isPrivateIpv4Octets(v4);
  const mappedV4 = extractMappedIpv4Octets(lower);
  if (mappedV4) return isPrivateIpv4Octets(mappedV4);
  const v6 = expandIpv6Groups(lower);
  if (v6) return isLoopbackIpv6Groups(v6) || isUniqueLocalIpv6Groups(v6);
  return false;
}

export function isBlockedMetadataHost(hostname) {
  const lower = normalizeHostToken(hostname);
  if (!lower) return true;
  if (
    lower === 'metadata.google.internal' ||
    lower === 'metadata.goog' ||
    lower.endsWith('.metadata.google.internal') ||
    lower === 'instance-data' ||
    lower === '0.0.0.0' ||
    lower === '::'
  ) {
    return true;
  }
  if (lower.includes('%')) {
    return true; // Reject IPv6 zone identifiers in remote URLs
  }
  const v4 = parseIpv4Octets(lower);
  if (v4) return isBlockedIpv4Octets(v4);
  const mappedV4 = extractMappedIpv4Octets(lower);
  if (mappedV4) return isBlockedIpv4Octets(mappedV4);
  const v6 = expandIpv6Groups(lower);
  if (v6) return isBlockedIpv6Groups(v6);
  return false;
}

/**
 * Validates every IP address returned by DNS lookup for a target URL origin.
 * Prevents DNS rebinding and SSRF bypasses (e.g. hostname resolving to metadata IPs
 * or HTTP hostname resolving to a public IP outside the school LAN).
 */
export function selectPinnedAddress(protocol, hostname, resolvedRecords) {
  if (!Array.isArray(resolvedRecords) || resolvedRecords.length === 0) {
    throw new Error('Impossible de résoudre l’adresse du serveur.');
  }
  for (const rec of resolvedRecords) {
    const addr = normalizeHostToken(rec?.address);
    if (!addr || net.isIP(addr) === 0) {
      throw new Error('Adresse IP résolue invalide.');
    }
    if (isBlockedMetadataHost(addr)) {
      throw new Error('La résolution DNS pointe vers une adresse réseau interdite.');
    }
    if (protocol === 'http:' && !isPrivateLanHostname(addr)) {
      throw new Error(
        `Le protocole HTTP non chiffré est interdit pour ${hostname} (résolu hors réseau local privé). Utilisez https://.`
      );
    }
  }
  return resolvedRecords[0];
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
  if (/[\x00-\x1f\x7f\\]/.test(trimmed)) {
    throw new Error('Adresse du serveur invalide (caractères de contrôle ou antislash interdits).');
  }
  const hasExplicitScheme =
    /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed) ||
    /^(javascript|data|file|vbscript|blob|ftp|gopher|ws|wss):/i.test(trimmed);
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
    throw new Error('Cette adresse réseau (lien local, réservée ou métadonnées) n’est pas autorisée.');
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
