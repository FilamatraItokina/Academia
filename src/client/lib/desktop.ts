export interface DesktopInfo {
  version: string;
  dbPath: string;
  dataDir: string;
  runtime: 'electron';
  platform: string;
  arch?: string;
  activePort?: number;
  centralServerUrl?: string;
}

export interface DesktopConfig {
  port: number;
  askPortOnStartup: boolean;
  centralServerUrl: string;
  activePort: number;
  backendUrl: string;
  isPackaged: boolean;
}

export interface PortCheckResult {
  available: boolean;
  reason?: string;
}

export interface RestartServerResult {
  ok: boolean;
  requiresManualRestart?: boolean;
  port?: number;
  url?: string;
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
    patch: Partial<Pick<DesktopConfig, 'port' | 'askPortOnStartup' | 'centralServerUrl'>>
  ) => Promise<DesktopConfig>;
  checkPortAvailable: (port: number) => Promise<PortCheckResult>;
  restartLocalServer: (port: number) => Promise<RestartServerResult>;
  getSecureToken: () => Promise<string | null>;
  setSecureToken: (token: string | null) => Promise<boolean>;
  getSchoolDevice?: () => Promise<string | null>;
  setSchoolDevice?: (value: string | null) => Promise<boolean>;
  readOfflineCache: <T = unknown>(scopeKey: string) => Promise<T | null>;
  writeOfflineCache: (scopeKey: string, payload: unknown) => Promise<boolean>;
  clearOfflineCache: (scopeKey?: string | null) => Promise<boolean>;
  readOutbox: () => Promise<OutboxRecord[]>;
  writeOutbox: (items: OutboxRecord[]) => Promise<boolean>;
  setWindowBranding: (branding: { appName: string; appIconUrl: string }) => Promise<boolean>;
  saveBinaryFile: (defaultFileName: string, bytes: Uint8Array) => Promise<boolean>;
}

declare global {
  interface Window {
    academiaDesktop?: AcademiaDesktopBridge;
  }
}

let cachedLocalBackendUrl: string | null = null;
let cachedCentralServerUrl: string | null = null;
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
  if (cachedCentralServerUrl) {
    return cachedCentralServerUrl;
  }
  if (cachedLocalBackendUrl !== null) {
    return cachedLocalBackendUrl;
  }
  return normalizeUrl(import.meta.env.VITE_API_BASE_URL ?? '');
}

export function getActiveCentralServerUrl(): string {
  return cachedCentralServerUrl ?? '';
}

export function setCentralServerUrlOverride(url: string): void {
  const normalized = normalizeUrl(url);
  cachedCentralServerUrl = normalized || null;
}

export async function initBackendBaseUrl(forceReload = false): Promise<string> {
  const bridge = getBridge();
  if (!bridge) {
    return getResolvedApiBaseUrl();
  }
  if (!forceReload && (cachedCentralServerUrl !== null || cachedLocalBackendUrl !== null)) {
    return getResolvedApiBaseUrl();
  }
  if (!initPromise || forceReload) {
    initPromise = Promise.all([
      bridge.getBackendUrl().catch(() => ''),
      bridge.getDesktopConfig().catch(() => null),
    ])
      .then(([localUrl, config]) => {
        cachedLocalBackendUrl = normalizeUrl(localUrl || '');
        cachedCentralServerUrl = normalizeUrl(config?.centralServerUrl || '') || null;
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
    cachedCentralServerUrl = normalizeUrl(config.centralServerUrl || '') || null;
    cachedLocalBackendUrl = normalizeUrl(config.backendUrl || cachedLocalBackendUrl || '');
    return config;
  } catch {
    return null;
  }
}

export async function saveDesktopConfig(
  patch: Partial<Pick<DesktopConfig, 'port' | 'askPortOnStartup' | 'centralServerUrl'>>
): Promise<DesktopConfig | null> {
  const bridge = getBridge();
  if (!bridge) return null;
  const saved = await bridge.saveDesktopConfig(patch);
  cachedCentralServerUrl = normalizeUrl(saved.centralServerUrl || '') || null;
  cachedLocalBackendUrl = normalizeUrl(saved.backendUrl || cachedLocalBackendUrl || '');
  return saved;
}

export async function checkPortAvailable(port: number): Promise<PortCheckResult> {
  const bridge = getBridge();
  if (!bridge) return { available: true };
  return bridge.checkPortAvailable(port);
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

export async function getDesktopSchoolDevice(): Promise<string | null> {
  const bridge = getBridge();
  if (!bridge?.getSchoolDevice) return null;
  try {
    return await bridge.getSchoolDevice();
  } catch {
    return null;
  }
}

export async function setDesktopSchoolDevice(value: string | null): Promise<boolean> {
  const bridge = getBridge();
  if (!bridge?.setSchoolDevice) return false;
  try {
    return await bridge.setSchoolDevice(value);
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
