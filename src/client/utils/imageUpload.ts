const ALLOWED_IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);
const MAX_SOURCE_BYTES = 5 * 1024 * 1024;
const TARGET_ICON_PX = 128;

export async function fileToResizedIconDataUrl(file: File): Promise<string> {
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    throw new Error('Format non supporté : utilisez une image PNG, JPEG, WebP ou GIF.');
  }
  if (file.size > MAX_SOURCE_BYTES) {
    throw new Error('Image trop volumineuse (maximum 5 Mo avant redimensionnement).');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Impossible de lire le fichier image.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const element = new Image();
    element.onload = () => resolve(element);
    element.onerror = () => reject(new Error('Fichier image invalide ou corrompu.'));
    element.src = rawDataUrl;
  });

  const canvas = document.createElement('canvas');
  canvas.width = TARGET_ICON_PX;
  canvas.height = TARGET_ICON_PX;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Impossible de traiter l’image dans ce navigateur.');
  }

  // Center-crop square so any aspect ratio looks clean as an app icon
  const side = Math.min(img.width, img.height);
  const sx = Math.floor((img.width - side) / 2);
  const sy = Math.floor((img.height - side) / 2);
  ctx.clearRect(0, 0, TARGET_ICON_PX, TARGET_ICON_PX);
  ctx.drawImage(img, sx, sy, side, side, 0, 0, TARGET_ICON_PX, TARGET_ICON_PX);

  return canvas.toDataURL('image/png', 0.92);
}

const MAX_PHOTO_SOURCE_BYTES = 5 * 1024 * 1024;
const ALLOWED_PHOTO_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

export function compressPhotoFile(file: File): Promise<string> {
  if (!ALLOWED_PHOTO_TYPES.has(file.type)) {
    return Promise.reject(new Error('Format non supporté : utilisez PNG, JPEG ou WebP.'));
  }
  if (file.size > MAX_PHOTO_SOURCE_BYTES) {
    return Promise.reject(new Error('Image trop volumineuse (maximum 5 Mo avant redimensionnement).'));
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Impossible de lire l’image.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Format d’image non pris en charge.'));
      img.onload = () => {
        const maxSize = 320;
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas indisponible.'));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

