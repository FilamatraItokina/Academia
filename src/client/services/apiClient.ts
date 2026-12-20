import { auth } from '../../lib/firebase.ts';
import {
  getResolvedApiBaseUrl,
  getSecureToken,
  initBackendBaseUrl,
  isDesktop,
  setSecureToken,
} from '../lib/desktop.ts';
const WEB_TOKEN_STORAGE_KEY = 'academia-school-token';

let localAccessToken: string | null = null;

export function setLocalAccessToken(token: string | null): void {
  localAccessToken = token;
}

export function getLocalAccessToken(): string | null {
  return localAccessToken;
}

export async function persistSessionToken(token: string | null): Promise<void> {
  localAccessToken = token;
  if (isDesktop()) {
    await setSecureToken(token);
  }
  try {
    if (token) {
      localStorage.setItem(WEB_TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(WEB_TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export async function loadPersistedSessionToken(): Promise<string | null> {
  if (localAccessToken) {
    return localAccessToken;
  }
  if (isDesktop()) {
    const secure = await getSecureToken();
    if (secure) {
      localAccessToken = secure;
      return secure;
    }
  }
  try {
    const stored = localStorage.getItem(WEB_TOKEN_STORAGE_KEY);
    if (stored) {
      localAccessToken = stored;
      return stored;
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

export async function getAccessToken(): Promise<string | null> {
  if (localAccessToken) {
    return localAccessToken;
  }
  const currentUser = auth.currentUser;
  if (!currentUser) {
    return null;
  }
  try {
    return await currentUser.getIdToken();
  } catch {
    return null;
  }
}

export function apiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const baseUrl = getResolvedApiBaseUrl();
  return `${baseUrl}/api/v1${normalizedPath}`;
}

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(message: string, status: number, code: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  if (isDesktop()) {
    await initBackendBaseUrl();
  }

  const method = (options.method ?? 'GET').toUpperCase();
  const headers = new Headers(options.headers);

  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const token = await getAccessToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(apiUrl(path), {
    ...options,
    method,
    headers,
  });

  if (response.status === 204) {
    return undefined as T;
  }

  const payload = await response.json().catch(() => null);

  if (!response.ok) {
    const message =
      payload?.error?.message ||
      'Une erreur est survenue lors de la communication avec le serveur.';
    const code = payload?.error?.code || 'API_ERROR';
    throw new ApiClientError(message, response.status, code, payload?.error?.details);
  }

  return payload as T;
}

export async function apiFetchBlob(path: string): Promise<Blob> {
  if (isDesktop()) {
    await initBackendBaseUrl();
  }

  const headers = new Headers();
  const token = await getAccessToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(apiUrl(path), { headers });
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    throw new ApiClientError(
      payload?.error?.message || 'Téléchargement impossible.',
      response.status,
      payload?.error?.code || 'API_ERROR'
    );
  }
  return response.blob();
}
