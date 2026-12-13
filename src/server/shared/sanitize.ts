import { sql, type AnyColumn, type SQL } from 'drizzle-orm';

const PRIVATE_IPV4_REGEX = /^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;

export const SAFE_BASE64_IMAGE_REGEX =
  /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i;

/**
 * Escapes LIKE/ILIKE wildcard characters (`\`, `%`, `_`) in user-supplied search strings.
 */
export function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

/**
 * Case-insensitive SQLite LIKE expression using explicit backslash escape.
 */
export function ciLike(column: AnyColumn, pattern: string): SQL {
  return sql`LOWER(${column}) LIKE LOWER(${pattern}) ESCAPE '\\'`;
}

function isPrivateOrLoopbackHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }
  if (PRIVATE_IPV4_REGEX.test(host)) {
    return true;
  }
  if (
    host === '::1' ||
    host === '::' ||
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    host.startsWith('fe80') ||
    host.startsWith('::ffff:')
  ) {
    return true;
  }
  return false;
}

/**
 * Validates that an external image URL uses HTTPS, embeds no credentials,
 * and does not target loopback, link-local, or private network addresses.
 */
export function isSafeHttpsImageUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (!parsed.hostname || isPrivateOrLoopbackHostname(parsed.hostname)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}
