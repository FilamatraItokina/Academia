export interface DesktopInfo {
  version: string;
  dbPath: string;
  dataDir: string;
  runtime: 'electron';
  platform: string;
  arch?: string;
  activePort?: number;
}

export type DesktopMode = 'local' | 'lan';

export interface DesktopConfig {
  mode: DesktopMode;
  port: number;
  shareOnLan: boolean;
  remoteUrl: string;
  lanUrls: string[];
  askPortOnStartup: boolean;
  activePort: number;
  backendUrl: string;
  isPackaged: boolean;
}

export interface PortCheckResult {
  available: boolean;
  reason?: string;
}

export interface RemoteServerTestResult {
  ok: boolean;
  url?: string;
  error?: string;
}

export interface RestartServerResult {
  ok: boolean;
  requiresManualRestart?: boolean;
  mode?: DesktopMode;
  port?: number;
  url?: string;
  lanUrls?: string[];
  message?: string;
  error?: string;
}

export interface OutboxRecord {
  id: string;
  idempotencyKey: string;
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  body: string | null;
  schoolId: number | null;
  label: string;
  createdAt: number;
  attempts: number;
  status: 'pending' | 'failed';
  lastError: string | null;
  lastStatus: number | null;
}

interface AcademiaDesktopBridge {
  isDesktop: true;
  runtime: 'electron';
  getBackendUrl: () => Promise<string>;
  getDesktopInfo: () => Promise<DesktopInfo>;
  getDesktopConfig: () => Promise<DesktopConfig>;
  saveDesktopConfig: (
    patch: Partial<Pick<DesktopConfig, 'mode' | 'port' | 'shareOnLan' | 'remoteUrl' | 'askPortOnStartup'>>
  ) => Promise<DesktopConfig>;
  checkPortAvailable: (port: number, shareOnLan?: boolean) => Promise<PortCheckResult>;
  testRemoteServer: (url: string) => Promise<RemoteServerTestResult>;
  applyServerConfig: (
    payload: Partial<Pick<DesktopConfig, 'mode' | 'port' | 'shareOnLan' | 'remoteUrl' | 'askPortOnStartup'>>
  ) => Promise<RestartServerResult>;
  restartLocalServer: (port: number) => Promise<RestartServerResult>;
  getSecureToken: () => Promise<string | null>;
  setSecureToken: (token: string | null) => Promise<boolean>;
  readOfflineCache: <T = unknown>(scopeKey: string) => Promise<T | null>;
  writeOfflineCache: (scopeKey: string, payload: unknown) => Promise<boolean>;
  clearOfflineCache: (scopeKey?: string | null) => Promise<boolean>;
  readOutbox: () => Promise<OutboxRecord[]>;
  writeOutbox: (items: OutboxRecord[]) => Promise<boolean>;
  setWindowBranding: (branding: { appName: string; appIconUrl: string }) => Promise<boolean>;
  saveBinaryFile: (defaultFileName: string, bytes: Uint8Array) => Promise<boolean>;
  openPdfPreview: (defaultFileName: string, bytes: Uint8Array) => Promise<boolean>;
}

declare global {
  interface Window {
    academiaDesktop?: AcademiaDesktopBridge;
  }
}

let cachedLocalBackendUrl: string | null = null;
let initPromise: Promise<string> | null = null;

function getBridge(): AcademiaDesktopBridge | null {
  if (typeof window === 'undefined') {
    return null;
  }
  return window.academiaDesktop?.isDesktop ? window.academiaDesktop : null;
}

export function isDesktop(): boolean {
  return getBridge() !== null;
}

function normalizeUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

export function getResolvedApiBaseUrl(): string {
  if (cachedLocalBackendUrl !== null) {
    return cachedLocalBackendUrl;
  }
  return normalizeUrl(import.meta.env.VITE_API_BASE_URL ?? '');
}

export async function initBackendBaseUrl(forceReload = false): Promise<string> {
  const bridge = getBridge();
  if (!bridge) {
    return getResolvedApiBaseUrl();
  }
  if (!forceReload && cachedLocalBackendUrl !== null) {
    return getResolvedApiBaseUrl();
  }
  if (!initPromise || forceReload) {
    initPromise = bridge
      .getBackendUrl()
      .catch(() => '')
      .then((localUrl) => {
        cachedLocalBackendUrl = normalizeUrl(localUrl || '');
        return getResolvedApiBaseUrl();
      })
      .catch((error) => {
        initPromise = null;
        throw error;
      });
  }
  return initPromise;
}

export async function getDesktopInfo(): Promise<DesktopInfo | null> {
  const bridge = getBridge();
  if (!bridge) return null;
  try {
    return await bridge.getDesktopInfo();
  } catch {
    return null;
  }
}

export async function getDesktopConfig(): Promise<DesktopConfig | null> {
  const bridge = getBridge();
  if (!bridge) return null;
  try {
    const config = await bridge.getDesktopConfig();
    cachedLocalBackendUrl = normalizeUrl(config.backendUrl || cachedLocalBackendUrl || '');
    return config;
  } catch {
    return null;
  }
}

export async function saveDesktopConfig(
  patch: Partial<Pick<DesktopConfig, 'mode' | 'port' | 'shareOnLan' | 'remoteUrl' | 'askPortOnStartup'>>
): Promise<DesktopConfig | null> {
  const bridge = getBridge();
  if (!bridge) return null;
  const saved = await bridge.saveDesktopConfig(patch);
  cachedLocalBackendUrl = normalizeUrl(saved.backendUrl || cachedLocalBackendUrl || '');
  return saved;
}

export async function checkPortAvailable(
  port: number,
  shareOnLan = false
): Promise<PortCheckResult> {
  const bridge = getBridge();
  if (!bridge) return { available: true };
  return bridge.checkPortAvailable(port, shareOnLan);
}

export async function testRemoteServer(url: string): Promise<RemoteServerTestResult> {
  const bridge = getBridge();
  if (!bridge) return { ok: false, error: 'Disponible uniquement dans la version bureau.' };
  return bridge.testRemoteServer(url);
}

export async function applyDesktopServerConfig(
  payload: Partial<Pick<DesktopConfig, 'mode' | 'port' | 'shareOnLan' | 'remoteUrl' | 'askPortOnStartup'>>
): Promise<RestartServerResult> {
  const bridge = getBridge();
  if (!bridge) return { ok: false, error: 'Disponible uniquement dans la version bureau.' };
  const result = await bridge.applyServerConfig(payload);
  if (result.ok && result.url) {
    cachedLocalBackendUrl = normalizeUrl(result.url);
  }
  return result;
}

export async function restartLocalServer(port: number): Promise<RestartServerResult> {
  const bridge = getBridge();
  if (!bridge) return { ok: false, error: 'Disponible uniquement dans la version bureau.' };
  const result = await bridge.restartLocalServer(port);
  if (result.ok && result.url) {
    cachedLocalBackendUrl = normalizeUrl(result.url);
  }
  return result;
}

export async function getSecureToken(): Promise<string | null> {
  const bridge = getBridge();
  if (!bridge) return null;
  try {
    return await bridge.getSecureToken();
  } catch {
    return null;
  }
}

export async function setSecureToken(token: string | null): Promise<boolean> {
  const bridge = getBridge();
  if (!bridge) return false;
  try {
    return await bridge.setSecureToken(token);
  } catch {
    return false;
  }
}

export async function readDesktopOfflineCache<T = unknown>(scopeKey: string): Promise<T | null> {
  const bridge = getBridge();
  if (!bridge) return null;
  try {
    return await bridge.readOfflineCache<T>(scopeKey);
  } catch {
    return null;
  }
}

export async function writeDesktopOfflineCache(
  scopeKey: string,
  payload: unknown
): Promise<boolean> {
  const bridge = getBridge();
  if (!bridge) return false;
  try {
    return await bridge.writeOfflineCache(scopeKey, payload);
  } catch {
    return false;
  }
}

export async function clearDesktopOfflineCache(scopeKey?: string | null): Promise<boolean> {
  const bridge = getBridge();
  if (!bridge) return false;
  try {
    return await bridge.clearOfflineCache(scopeKey);
  } catch {
    return false;
  }
}

export async function readDesktopOutbox(): Promise<OutboxRecord[]> {
  const bridge = getBridge();
  if (!bridge) return [];
  try {
    const items = await bridge.readOutbox();
    return Array.isArray(items) ? items : [];
  } catch {
    return [];
  }
}

export async function writeDesktopOutbox(items: OutboxRecord[]): Promise<boolean> {
  const bridge = getBridge();
  if (!bridge) return false;
  try {
    return await bridge.writeOutbox(items);
  } catch {
    return false;
  }
}

export async function setWindowBranding(branding: {
  appName: string;
  appIconUrl: string;
}): Promise<boolean> {
  const bridge = getBridge();
  if (!bridge) return false;
  try {
    return await bridge.setWindowBranding(branding);
  } catch {
    return false;
  }
}

export async function openDesktopPdfPreview(blob: Blob, defaultFileName: string): Promise<boolean> {
  const bridge = getBridge();
  if (!bridge) return false;
  try {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return await bridge.openPdfPreview(defaultFileName, bytes);
  } catch {
    return false;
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
