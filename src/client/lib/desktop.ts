export interface DesktopInfo {
  version: string;
  dbPath: string;
  dataDir: string;
  runtime: 'electron';
  platform: string;
}

interface AcademiaDesktopBridge {
  isDesktop: true;
  runtime: 'electron';
  getBackendUrl: () => Promise<string>;
  getDesktopInfo: () => Promise<DesktopInfo>;
  saveBinaryFile: (defaultFileName: string, bytes: Uint8Array) => Promise<boolean>;
}

declare global {
  interface Window {
    academiaDesktop?: AcademiaDesktopBridge;
  }
}

let cachedBackendUrl: string | null = null;
let backendUrlPromise: Promise<string> | null = null;

function getBridge(): AcademiaDesktopBridge | null {
  if (typeof window === 'undefined') {
    return null;
  }
  return window.academiaDesktop?.isDesktop ? window.academiaDesktop : null;
}

export function isDesktop(): boolean {
  return getBridge() !== null;
}

export function getResolvedApiBaseUrl(): string {
  if (cachedBackendUrl !== null) {
    return cachedBackendUrl;
  }
  return (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');
}

export async function initBackendBaseUrl(): Promise<string> {
  const bridge = getBridge();
  if (!bridge) {
    return getResolvedApiBaseUrl();
  }
  if (cachedBackendUrl !== null) {
    return cachedBackendUrl;
  }
  if (!backendUrlPromise) {
    backendUrlPromise = bridge
      .getBackendUrl()
      .then((url) => {
        const normalized = url.trim().replace(/\/+$/, '');
        cachedBackendUrl = normalized;
        return normalized;
      })
      .catch((error) => {
        backendUrlPromise = null;
        throw error;
      });
  }
  return backendUrlPromise;
}

export async function getDesktopInfo(): Promise<DesktopInfo | null> {
  const bridge = getBridge();
  if (!bridge) {
    return null;
  }
  try {
    return await bridge.getDesktopInfo();
  } catch {
    return null;
  }
}

export async function saveBinaryFile(blob: Blob, defaultFileName: string): Promise<boolean> {
  const bridge = getBridge();
  if (bridge) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return bridge.saveBinaryFile(defaultFileName, bytes);
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = defaultFileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return true;
}
