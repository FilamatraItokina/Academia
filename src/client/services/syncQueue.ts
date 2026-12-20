import {
  getResolvedApiBaseUrl,
  initBackendBaseUrl,
  isDesktop,
  readDesktopOutbox,
  writeDesktopOutbox,
  type OutboxRecord,
} from '../lib/desktop.ts';

const WEB_OUTBOX_KEY = 'academia-sync-outbox-v1';

export interface SyncStateSnapshot {
  items: OutboxRecord[];
  pendingCount: number;
  failedCount: number;
  isSyncing: boolean;
  lastSyncedAt: number | null;
  lastSyncError: string | null;
}

type Listener = (state: SyncStateSnapshot) => void;
type TokenGetter = () => Promise<string | null>;
type SyncCompleteHandler = () => void;

let items: OutboxRecord[] = [];
let hydrated = false;
let hydratePromise: Promise<void> | null = null;
let isSyncing = false;
let lastSyncedAt: number | null = null;
let lastSyncError: string | null = null;
let tokenGetter: TokenGetter = async () => null;
let onSyncedCallback: SyncCompleteHandler | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<Listener>();

function getSnapshot(): SyncStateSnapshot {
  let pendingCount = 0;
  let failedCount = 0;
  for (const item of items) {
    if (item.status === 'failed') failedCount += 1;
    else pendingCount += 1;
  }
  return {
    items: [...items],
    pendingCount,
    failedCount,
    isSyncing,
    lastSyncedAt,
    lastSyncError,
  };
}

function emit(): void {
  const snapshot = getSnapshot();
  for (const listener of listeners) {
    listener(snapshot);
  }
}

export function subscribeSyncState(listener: Listener): () => void {
  listeners.add(listener);
  listener(getSnapshot());
  void ensureOutboxLoaded();
  return () => {
    listeners.delete(listener);
  };
}

export function configureSyncQueue(options: {
  getToken: TokenGetter;
  onSynced?: SyncCompleteHandler;
}): void {
  tokenGetter = options.getToken;
  onSyncedCallback = options.onSynced ?? null;
}

function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `ac-${crypto.randomUUID()}`;
  }
  return `ac-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

function buildActionLabel(method: string, path: string): string {
  const clean = path.split('?')[0].replace(/\/\d+/g, '').replace(/^\/+/, '');
  const verb =
    method === 'POST'
      ? 'Création'
      : method === 'DELETE'
        ? 'Suppression'
        : 'Mise à jour';
  const sectionMap: Record<string, string> = {
    students: 'élèves',
    classes: 'classes',
    teachers: 'enseignants',
    guardians: 'parents',
    attendance: 'présences',
    events: 'événements',
    subjects: 'matières',
    grades: 'notes',
    'report-cards': 'bulletins',
    timetable: 'emploi du temps',
    'academic-years': 'années scolaires',
    settings: 'paramètres',
    users: 'utilisateurs',
    roles: 'rôles',
  };
  const root = clean.split('/')[0] || '';
  const target = sectionMap[root] ?? (clean || 'données');
  return `${verb} · ${target}`;
}

async function persistItems(): Promise<void> {
  if (isDesktop()) {
    await writeDesktopOutbox(items);
    return;
  }
  try {
    localStorage.setItem(WEB_OUTBOX_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

export async function ensureOutboxLoaded(): Promise<OutboxRecord[]> {
  if (hydrated) return items;
  if (!hydratePromise) {
    hydratePromise = (async () => {
      try {
        if (isDesktop()) {
          items = await readDesktopOutbox();
        } else {
          const raw = localStorage.getItem(WEB_OUTBOX_KEY);
          const parsed = raw ? JSON.parse(raw) : [];
          items = Array.isArray(parsed) ? parsed : [];
        }
      } catch {
        items = [];
      } finally {
        hydrated = true;
        emit();
      }
    })();
  }
  await hydratePromise;
  return items;
}

export function getSyncSnapshot(): SyncStateSnapshot {
  return getSnapshot();
}

export function getPendingCountForSchool(schoolId: number | null): number {
  return items.filter((item) => schoolId === null || item.schoolId === null || item.schoolId === schoolId).length;
}

export async function enqueueOfflineMutation(input: {
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  body: string | null;
  schoolId: number | null;
  idempotencyKey?: string;
}): Promise<OutboxRecord> {
  await ensureOutboxLoaded();
  const record: OutboxRecord = {
    id: generateIdempotencyKey(),
    idempotencyKey: input.idempotencyKey || generateIdempotencyKey(),
    method: input.method,
    path: input.path.startsWith('/') ? input.path : `/${input.path}`,
    body: input.body,
    schoolId: input.schoolId,
    label: buildActionLabel(input.method, input.path),
    createdAt: Date.now(),
    attempts: 0,
    status: 'pending',
    lastError: null,
    lastStatus: null,
  };
  items = [...items, record];
  await persistItems();
  emit();
  scheduleRetry(15_000);
  return record;
}

function scheduleRetry(delayMs: number): void {
  if (retryTimer) {
    clearTimeout(retryTimer);
  }
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (typeof navigator === 'undefined' || navigator.onLine) {
      void processOutbox();
    }
  }, delayMs);
}

export async function retryOutboxItem(id: string): Promise<void> {
  await ensureOutboxLoaded();
  items = items.map((item) =>
    item.id === id ? { ...item, status: 'pending', lastError: null, lastStatus: null } : item
  );
  await persistItems();
  emit();
  await processOutbox();
}

export async function removeOutboxItem(id: string): Promise<void> {
  await ensureOutboxLoaded();
  items = items.filter((item) => item.id !== id);
  await persistItems();
  emit();
}

export async function processOutbox(activeSchoolId?: number | null): Promise<{
  syncedCount: number;
  remainingCount: number;
}> {
  await ensureOutboxLoaded();
  if (isSyncing) {
    return { syncedCount: 0, remainingCount: items.length };
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { syncedCount: 0, remainingCount: items.length };
  }

  const pending = items.filter((item) => item.status === 'pending');
  if (pending.length === 0) {
    return { syncedCount: 0, remainingCount: items.length };
  }

  const token = await tokenGetter();
  if (!token) {
    return { syncedCount: 0, remainingCount: items.length };
  }

  if (isDesktop()) {
    await initBackendBaseUrl();
  }
  const baseUrl = getResolvedApiBaseUrl();

  isSyncing = true;
  lastSyncError = null;
  emit();

  let syncedCount = 0;
  let stoppedForNetwork = false;

  try {
    for (const current of pending) {
      if (
        activeSchoolId !== undefined &&
        activeSchoolId !== null &&
        current.schoolId !== null &&
        current.schoolId !== activeSchoolId
      ) {
        continue;
      }

      const headers = new Headers();
      headers.set('Authorization', `Bearer ${token}`);
      headers.set('X-Idempotency-Key', current.idempotencyKey);
      if (current.body) {
        headers.set('Content-Type', 'application/json');
      }

      try {
        const res = await fetch(`${baseUrl}/api/v1${current.path}`, {
          method: current.method,
          headers,
          body: current.body ?? undefined,
        });

        if (res.ok || res.status === 204) {
          items = items.filter((item) => item.id !== current.id);
          syncedCount += 1;
          await persistItems();
          emit();
          continue;
        }

        if (res.status === 401) {
          lastSyncError = 'Session expirée : reconnectez-vous pour synchroniser les modifications.';
          stoppedForNetwork = true;
          break;
        }

        if (res.status === 403) {
          // Queued by another role on this PC: keep it for a user allowed to replay it.
          lastSyncError =
            'Des modifications en attente nécessitent un compte autorisé pour être synchronisées.';
          stoppedForNetwork = true;
          break;
        }

        if (res.status >= 500 || res.status === 429) {
          items = items.map((item) =>
            item.id === current.id
              ? {
                  ...item,
                  attempts: item.attempts + 1,
                  lastStatus: res.status,
                  lastError: 'Serveur temporairement indisponible.',
                }
              : item
          );
          await persistItems();
          emit();
          stoppedForNetwork = true;
          break;
        }

        const payload = await res.json().catch(() => null);
        const message =
          payload?.error?.message || `Conflit ou requête refusée (HTTP ${res.status}).`;
        items = items.map((item) =>
          item.id === current.id
            ? {
                ...item,
                attempts: item.attempts + 1,
                status: 'failed',
                lastStatus: res.status,
                lastError: message,
              }
            : item
        );
        await persistItems();
        emit();
      } catch {
        items = items.map((item) =>
          item.id === current.id
            ? {
                ...item,
                attempts: item.attempts + 1,
                lastError: 'Connexion au serveur interrompue.',
              }
            : item
        );
        await persistItems();
        emit();
        stoppedForNetwork = true;
        break;
      }
    }

    if (syncedCount > 0) {
      lastSyncedAt = Date.now();
      onSyncedCallback?.();
    }
    if (stoppedForNetwork) {
      scheduleRetry(30_000);
    }
  } finally {
    isSyncing = false;
    emit();
  }

  return { syncedCount, remainingCount: items.length };
}

export function createMutationIdempotencyKey(): string {
  return generateIdempotencyKey();
}
