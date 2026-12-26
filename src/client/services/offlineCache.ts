import type { QueryClient } from '@tanstack/react-query';
import {
  clearDesktopOfflineCache,
  isDesktop,
  readDesktopOfflineCache,
  writeDesktopOfflineCache,
} from '../lib/desktop.ts';
import type { SchoolSummary, UserProfile } from '../types/api.ts';

const QUERY_CACHE_PREFIX = 'academia-rq-cache-v2:';
const LEGACY_QUERY_CACHE_KEY = 'academia-rq-cache-v1';
const PROFILE_CACHE_PREFIX = 'academia-profile-cache:';
const SCHOOL_CACHE_PREFIX = 'academia-school-cache:';
const QUERY_CACHE_MAX_AGE_MS = 1000 * 60 * 60 * 24 * 14;

const EXCLUDED_QUERY_ROOTS = new Set([
  'users',
  'roles',
  'roles-permissions',
  'audit-logs',
  'openapi-spec',
  'students',
  'guardians',
  'attendance',
  'grades',
  'report-cards',
  'deliberation',
  'teachers',
]);

let activeCacheScopeKey: string | null = null;

export function setActiveCacheScopeKey(scopeKey: string | null): void {
  activeCacheScopeKey = scopeKey;
}

export function getActiveCacheScopeKey(): string | null {
  return activeCacheScopeKey;
}

function isCacheableQueryKey(queryKey: readonly unknown[]): boolean {
  const firstKey = String(queryKey[0] ?? '');
  if (!firstKey || firstKey.startsWith('palette-')) return false;
  return !EXCLUDED_QUERY_ROOTS.has(firstKey);
}

interface PersistedQueryBundle {
  savedAt: number;
  entries: Array<{ queryKey: readonly unknown[]; data: unknown; dataUpdatedAt: number }>;
}

export function clearLegacyQueryCache(): void {
  try {
    localStorage.removeItem(LEGACY_QUERY_CACHE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function readCachedProfile(scopeKey: string): UserProfile | null {
  try {
    const raw = localStorage.getItem(`${PROFILE_CACHE_PREFIX}${scopeKey}`);
    if (!raw) return null;
    return JSON.parse(raw) as UserProfile;
  } catch {
    return null;
  }
}

export function writeCachedProfile(scopeKey: string, userProfile: UserProfile): void {
  try {
    localStorage.setItem(`${PROFILE_CACHE_PREFIX}${scopeKey}`, JSON.stringify(userProfile));
  } catch {
    // Ignore quota errors
  }
  if (isDesktop()) {
    void writeDesktopOfflineCache(`profile_${scopeKey}`, userProfile);
  }
}

export async function readCachedProfileAsync(scopeKey: string): Promise<UserProfile | null> {
  const local = readCachedProfile(scopeKey);
  if (local) return local;
  if (isDesktop()) {
    return readDesktopOfflineCache<UserProfile>(`profile_${scopeKey}`);
  }
  return null;
}

export function readCachedSchool(scopeKey: string): SchoolSummary | null {
  try {
    const raw = localStorage.getItem(`${SCHOOL_CACHE_PREFIX}${scopeKey}`);
    if (!raw) return null;
    return JSON.parse(raw) as SchoolSummary;
  } catch {
    return null;
  }
}

export function writeCachedSchool(scopeKey: string, school: SchoolSummary): void {
  try {
    localStorage.setItem(`${SCHOOL_CACHE_PREFIX}${scopeKey}`, JSON.stringify(school));
  } catch {
    // Ignore quota errors
  }
  if (isDesktop()) {
    void writeDesktopOfflineCache(`school_${scopeKey}`, school);
  }
}

export async function readCachedSchoolAsync(scopeKey: string): Promise<SchoolSummary | null> {
  const local = readCachedSchool(scopeKey);
  if (local) return local;
  if (isDesktop()) {
    return readDesktopOfflineCache<SchoolSummary>(`school_${scopeKey}`);
  }
  return null;
}

function applyQueryBundle(queryClient: QueryClient, parsed: PersistedQueryBundle | null): void {
  if (!parsed || !Array.isArray(parsed.entries)) return;
  if (Date.now() - parsed.savedAt >= QUERY_CACHE_MAX_AGE_MS) return;
  for (const entry of parsed.entries) {
    if (!isCacheableQueryKey(entry.queryKey)) continue;
    queryClient.setQueryData(entry.queryKey, entry.data, {
      updatedAt: entry.dataUpdatedAt,
    });
  }
}

export function hydrateUserQueryCache(queryClient: QueryClient, scopeKey: string): void {
  clearLegacyQueryCache();
  queryClient.clear();
  try {
    const raw = localStorage.getItem(`${QUERY_CACHE_PREFIX}${scopeKey}`);
    if (raw) {
      applyQueryBundle(queryClient, JSON.parse(raw) as PersistedQueryBundle);
    }
  } catch {
    // Ignore corrupted cache
  }
  if (isDesktop()) {
    void readDesktopOfflineCache<PersistedQueryBundle>(`rq_${scopeKey}`).then((diskBundle) => {
      if (activeCacheScopeKey === scopeKey && diskBundle) {
        applyQueryBundle(queryClient, diskBundle);
      }
    });
  }
}

export function persistUserQueryCache(queryClient: QueryClient, scopeKey: string): void {
  const queries = queryClient
    .getQueryCache()
    .findAll()
    .filter((q) => q.state.status === 'success' && isCacheableQueryKey(q.queryKey))
    .slice(-100)
    .map((q) => ({
      queryKey: q.queryKey,
      data: q.state.data,
      dataUpdatedAt: q.state.dataUpdatedAt,
    }));

  const bundle: PersistedQueryBundle = { savedAt: Date.now(), entries: queries };

  try {
    localStorage.setItem(`${QUERY_CACHE_PREFIX}${scopeKey}`, JSON.stringify(bundle));
  } catch {
    // Ignore storage quota overflow
  }
  if (isDesktop()) {
    void writeDesktopOfflineCache(`rq_${scopeKey}`, bundle);
  }
}

export async function clearUserOfflineCaches(
  queryClient: QueryClient,
  scopeKey?: string | null
): Promise<void> {
  queryClient.clear();
  clearLegacyQueryCache();
  try {
    if (scopeKey) {
      localStorage.removeItem(`${PROFILE_CACHE_PREFIX}${scopeKey}`);
      localStorage.removeItem(`${SCHOOL_CACHE_PREFIX}${scopeKey}`);
      localStorage.removeItem(`${QUERY_CACHE_PREFIX}${scopeKey}`);
    } else {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (
          key &&
          (key.startsWith(PROFILE_CACHE_PREFIX) ||
            key.startsWith(SCHOOL_CACHE_PREFIX) ||
            key.startsWith(QUERY_CACHE_PREFIX))
        ) {
          localStorage.removeItem(key);
        }
      }
    }
  } catch {
    // Ignore storage errors
  }

  if (isDesktop()) {
    if (scopeKey) {
      await clearDesktopOfflineCache(`profile_${scopeKey}`);
      await clearDesktopOfflineCache(`school_${scopeKey}`);
      await clearDesktopOfflineCache(`rq_${scopeKey}`);
    } else {
      await clearDesktopOfflineCache(null);
    }
  }

  if (typeof window !== 'undefined' && 'caches' in window) {
    try {
      await window.caches.delete('academia-api-cache');
    } catch {
      // Ignore cache deletion failures
    }
  }
}
