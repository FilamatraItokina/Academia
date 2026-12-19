import { auth } from '../../lib/firebase.ts';
import {
  getResolvedApiBaseUrl,
  getSecureToken,
  initBackendBaseUrl,
  isDesktop,
  setSecureToken,
} from '../lib/desktop.ts';
import { createMutationIdempotencyKey, enqueueOfflineMutation } from './syncQueue.ts';

const WEB_TOKEN_STORAGE_KEY = 'academia-school-token';

let localAccessToken: string | null = null;
let activeSchoolIdForSync: number | null = null;

export function setLocalAccessToken(token: string | null): void {
  localAccessToken = token;
}

export function getLocalAccessToken(): string | null {
  return localAccessToken;
}

export function setActiveSchoolIdForSync(schoolId: number | null): void {
  activeSchoolIdForSync = schoolId;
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

const NON_QUEUEABLE_PREFIXES = [
  '/auth/',
  '/schools/register',
  '/schools/login',
  '/schools/password',
  '/students/import',
  '/docs/',
];

function isQueueableMutation(method: string, path: string, body: unknown): boolean {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    return false;
  }
  if (body !== undefined && body !== null && typeof body !== 'string') {
    return false;
  }
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return !NON_QUEUEABLE_PREFIXES.some((prefix) => normalized.startsWith(prefix));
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

  const canQueue = Boolean(token) && isQueueableMutation(method, path, options.body);
  let idempotencyKey = headers.get('X-Idempotency-Key') ?? undefined;
  if (canQueue && !idempotencyKey) {
    idempotencyKey = createMutationIdempotencyKey();
    headers.set('X-Idempotency-Key', idempotencyKey);
  }

  let response: Response;
  try {
    response = await fetch(apiUrl(path), {
      ...options,
      method,
      headers,
    });
  } catch (networkError) {
    if (canQueue) {
      await enqueueOfflineMutation({
        method: method as 'POST' | 'PUT' | 'PATCH' | 'DELETE',
        path,
        body: typeof options.body === 'string' ? options.body : null,
        schoolId: activeSchoolIdForSync,
        idempotencyKey,
      });
      throw new ApiClientError(
        'Hors ligne : modification enregistrée dans la file d’attente et prête à être synchronisée.',
        202,
        'OFFLINE_QUEUED'
      );
    }
    throw networkError;
  }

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
