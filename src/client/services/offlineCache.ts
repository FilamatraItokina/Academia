import type { QueryClient } from '@tanstack/react-query';
import type { UserProfile } from '../types/api.ts';

const QUERY_CACHE_PREFIX = 'academia-rq-cache-v2:';
const LEGACY_QUERY_CACHE_KEY = 'academia-rq-cache-v1';
const PROFILE_CACHE_PREFIX = 'academia-profile-cache:';
const QUERY_CACHE_MAX_AGE_MS = 1000 * 60 * 60 * 24 * 7;

const EXCLUDED_QUERY_ROOTS = new Set([
  'users',
  'roles',
  'roles-permissions',
  'audit-logs',
  'openapi-spec',
]);

function isCacheableQueryKey(queryKey: readonly unknown[]): boolean {
  const firstKey = String(queryKey[0] ?? '');
  if (!firstKey || firstKey.startsWith('palette-')) return false;
  return !EXCLUDED_QUERY_ROOTS.has(firstKey);
}

export function clearLegacyQueryCache(): void {
  try {
    localStorage.removeItem(LEGACY_QUERY_CACHE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function readCachedProfile(uid: string): UserProfile | null {
  try {
    const raw = localStorage.getItem(`${PROFILE_CACHE_PREFIX}${uid}`);
    if (!raw) return null;
    return JSON.parse(raw) as UserProfile;
  } catch {
    return null;
  }
}

export function writeCachedProfile(uid: string, userProfile: UserProfile): void {
  try {
    localStorage.setItem(`${PROFILE_CACHE_PREFIX}${uid}`, JSON.stringify(userProfile));
  } catch {
    // Ignore quota errors
  }
}

export function hydrateUserQueryCache(queryClient: QueryClient, uid: string): void {
  clearLegacyQueryCache();
  queryClient.clear();
  try {
    const raw = localStorage.getItem(`${QUERY_CACHE_PREFIX}${uid}`);
    if (!raw) return;
    const parsed = JSON.parse(raw) as {
      savedAt: number;
      entries: Array<{ queryKey: readonly unknown[]; data: unknown; dataUpdatedAt: number }>;
    };
    if (Date.now() - parsed.savedAt < QUERY_CACHE_MAX_AGE_MS && Array.isArray(parsed.entries)) {
      for (const entry of parsed.entries) {
        if (!isCacheableQueryKey(entry.queryKey)) continue;
        queryClient.setQueryData(entry.queryKey, entry.data, {
          updatedAt: entry.dataUpdatedAt,
        });
      }
    }
  } catch {
    // Ignore corrupted cache
  }
}

export function persistUserQueryCache(queryClient: QueryClient, uid: string): void {
  try {
    const queries = queryClient
      .getQueryCache()
      .findAll()
      .filter((q) => q.state.status === 'success' && isCacheableQueryKey(q.queryKey))
      .slice(-60)
      .map((q) => ({
        queryKey: q.queryKey,
        data: q.state.data,
        dataUpdatedAt: q.state.dataUpdatedAt,
      }));

    localStorage.setItem(
      `${QUERY_CACHE_PREFIX}${uid}`,
      JSON.stringify({ savedAt: Date.now(), entries: queries })
    );
  } catch {
    // Ignore storage quota overflow
  }
}

export async function clearUserOfflineCaches(
  queryClient: QueryClient,
  uid?: string | null
): Promise<void> {
  queryClient.clear();
  clearLegacyQueryCache();
  try {
    if (uid) {
      localStorage.removeItem(`${PROFILE_CACHE_PREFIX}${uid}`);
      localStorage.removeItem(`${QUERY_CACHE_PREFIX}${uid}`);
    } else {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (
          key &&
          (key.startsWith(PROFILE_CACHE_PREFIX) || key.startsWith(QUERY_CACHE_PREFIX))
        ) {
          localStorage.removeItem(key);
        }
      }
    }
  } catch {
    // Ignore storage errors
  }

  if (typeof window !== 'undefined' && 'caches' in window) {
    try {
      await window.caches.delete('academia-api-cache');
    } catch {
      // Ignore cache deletion failures
    }
  }
}
