const SAFE_DATA_IMAGE_REGEX = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i;

/**
 * Allows only HTTPS image URLs (without embedded credentials) or strict base64
 * raster image data URIs (PNG/JPEG/WebP). Blocks javascript:, http:, and SVG data URIs.
 */
export function sanitizeImageSrc(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  if (SAFE_DATA_IMAGE_REGEX.test(trimmed)) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' && !parsed.username && !parsed.password && parsed.hostname) {
      return parsed.toString();
    }
  } catch {
    return null;
  }

  return null;
}
