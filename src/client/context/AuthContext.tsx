import { useQueryClient } from '@tanstack/react-query';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { auth, googleAuthProvider } from '../../lib/firebase.ts';
import { apiFetch, ApiClientError } from '../services/apiClient.ts';
import {
  clearUserOfflineCaches,
  hydrateUserQueryCache,
  readCachedProfile,
  writeCachedProfile,
} from '../services/offlineCache.ts';
import type { UserProfile } from '../types/api.ts';

interface AuthContextValue {
  firebaseUser: FirebaseUser | null;
  profile: UserProfile | null;
  loading: boolean;
  authError: string | null;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  hasPermission: (code: string) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const activeUidRef = useRef<string | null>(null);

  const loadBackendProfile = useCallback(async (uid?: string | null) => {
    try {
      setAuthError(null);
      const data = await apiFetch<{ user: UserProfile }>('/auth/me');
      setProfile(data.user);
      const cacheUid = uid ?? auth.currentUser?.uid;
      if (cacheUid) {
        writeCachedProfile(cacheUid, data.user);
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        setProfile(null);
        setAuthError(err.message);
      } else {
        const cacheUid = uid ?? auth.currentUser?.uid;
        const cached = cacheUid ? readCachedProfile(cacheUid) : null;
        if (cached && !navigator.onLine) {
          setProfile(cached);
          setAuthError(null);
        } else {
          setProfile(null);
          setAuthError('Impossible de vérifier votre profil scolaire.');
        }
      }
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        if (activeUidRef.current && activeUidRef.current !== user.uid) {
          await clearUserOfflineCaches(queryClient, activeUidRef.current);
        }
        if (activeUidRef.current !== user.uid) {
          hydrateUserQueryCache(queryClient, user.uid);
          activeUidRef.current = user.uid;
        }
        await loadBackendProfile(user.uid);
      } else {
        await clearUserOfflineCaches(queryClient, activeUidRef.current);
        activeUidRef.current = null;
        setProfile(null);
        setAuthError(null);
      }
      setLoading(false);
    });
    return () => unsubscribe();
  }, [loadBackendProfile, queryClient]);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    setLoading(true);
    try {
      const cred = await signInWithPopup(auth, googleAuthProvider);
      if (activeUidRef.current && activeUidRef.current !== cred.user.uid) {
        await clearUserOfflineCaches(queryClient, activeUidRef.current);
      }
      if (activeUidRef.current !== cred.user.uid) {
        hydrateUserQueryCache(queryClient, cred.user.uid);
        activeUidRef.current = cred.user.uid;
      }
      await loadBackendProfile(cred.user.uid);
      await apiFetch('/auth/session-audit', {
        method: 'POST',
        body: JSON.stringify({ event: 'AUTH_LOGIN' }),
      }).catch(() => undefined);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setAuthError(err.message);
      } else if (err instanceof Error && err.message.includes('popup-closed-by-user')) {
        setAuthError('La fenêtre de connexion a été fermée avant la validation.');
      } else {
        setAuthError('Échec de l’authentification Google. Veuillez réessayer.');
      }
    } finally {
      setLoading(false);
    }
  }, [loadBackendProfile, queryClient]);

  const signOut = useCallback(async () => {
    const currentUid = auth.currentUser?.uid ?? activeUidRef.current;
    if (profile && navigator.onLine) {
      await apiFetch('/auth/session-audit', {
        method: 'POST',
        body: JSON.stringify({ event: 'AUTH_LOGOUT' }),
      }).catch(() => undefined);
    }
    await clearUserOfflineCaches(queryClient, currentUid);
    activeUidRef.current = null;
    await firebaseSignOut(auth);
    setProfile(null);
    setAuthError(null);
  }, [profile, queryClient]);

  const hasPermission = useCallback(
    (code: string) => {
      return Boolean(profile?.permissions.includes(code));
    },
    [profile]
  );

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        loading,
        authError,
        signInWithGoogle,
        signOut,
        refreshProfile: loadBackendProfile,
        hasPermission,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
