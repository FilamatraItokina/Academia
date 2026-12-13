import { invoke } from '@tauri-apps/api/core';
import { save } from '@tauri-apps/plugin-dialog';
import { writeFile } from '@tauri-apps/plugin-fs';

export interface DesktopInfo {
  version: string;
  dbPath: string;
  dataDir: string;
}

let cachedBackendUrl: string | null = null;
let backendUrlPromise: Promise<string> | null = null;

export function isTauri(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  return '__TAURI_INTERNALS__' in window || '__TAURI__' in window;
}

export function getResolvedApiBaseUrl(): string {
  if (cachedBackendUrl !== null) {
    return cachedBackendUrl;
  }
  return (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');
}

export async function initBackendBaseUrl(): Promise<string> {
  if (!isTauri()) {
    return getResolvedApiBaseUrl();
  }
  if (cachedBackendUrl !== null) {
    return cachedBackendUrl;
  }
  if (!backendUrlPromise) {
    backendUrlPromise = invoke<string>('get_backend_url')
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
  if (!isTauri()) {
    return null;
  }
  try {
    return await invoke<DesktopInfo>('get_desktop_info');
  } catch {
    return null;
  }
}

export async function saveBinaryFile(blob: Blob, defaultFileName: string): Promise<boolean> {
  if (isTauri()) {
    const ext = defaultFileName.includes('.')
      ? defaultFileName.split('.').pop()?.toLowerCase()
      : undefined;
    const filters = ext
      ? [{ name: ext.toUpperCase(), extensions: [ext] }]
      : undefined;

    const targetPath = await save({
      defaultPath: defaultFileName,
      filters,
    });
    if (!targetPath) {
      return false;
    }
    const bytes = new Uint8Array(await blob.arrayBuffer());
    await writeFile(targetPath, bytes);
    return true;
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
