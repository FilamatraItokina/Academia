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
import { initBackendBaseUrl, isDesktop } from '../lib/desktop.ts';
import {
  apiFetch,
  ApiClientError,
  getLocalAccessToken,
  setLocalAccessToken,
} from '../services/apiClient.ts';
import {
  clearUserOfflineCaches,
  hydrateUserQueryCache,
  readCachedProfile,
  writeCachedProfile,
} from '../services/offlineCache.ts';
import type { UserProfile } from '../types/api.ts';

export interface AuthModeState {
  openTestAccess: boolean;
  localSinglePcMode: boolean;
  needsLocalSetup: boolean;
  ready: boolean;
}

interface AuthContextValue {
  firebaseUser: FirebaseUser | null;
  profile: UserProfile | null;
  loading: boolean;
  authError: string | null;
  authMode: AuthModeState;
  isLocalSession: boolean;
  signInWithGoogle: () => Promise<void>;
  signInWithLocalPassword: (email: string, password: string) => Promise<void>;
  setupLocalAdmin: (payload: {
    email: string;
    firstName: string;
    lastName: string;
    password: string;
  }) => Promise<void>;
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
  const [isLocalSession, setIsLocalSession] = useState(false);
  const [authMode, setAuthMode] = useState<AuthModeState>({
    openTestAccess: false,
    localSinglePcMode: isDesktop(),
    needsLocalSetup: false,
    ready: false,
  });
  const activeUidRef = useRef<string | null>(null);

  const refreshAuthMode = useCallback(async () => {
    try {
      if (isDesktop()) {
        await initBackendBaseUrl();
      }
      const [modeRes, localRes] = await Promise.all([
        apiFetch<{ openTestAccess: boolean; localSinglePcMode: boolean }>('/auth/mode'),
        apiFetch<{ localSinglePcMode: boolean; needsSetup: boolean }>('/auth/local-status').catch(
          () => ({ localSinglePcMode: false, needsSetup: false })
        ),
      ]);
      setAuthMode({
        openTestAccess: Boolean(modeRes.openTestAccess),
        localSinglePcMode: Boolean(modeRes.localSinglePcMode || localRes.localSinglePcMode),
        needsLocalSetup: Boolean(localRes.needsSetup),
        ready: true,
      });
    } catch {
      setAuthMode((prev) => ({
        ...prev,
        localSinglePcMode: prev.localSinglePcMode || isDesktop(),
        ready: true,
      }));
    }
  }, []);

  const loadBackendProfile = useCallback(async (uid?: string | null) => {
    try {
      setAuthError(null);
      const data = await apiFetch<{ user: UserProfile }>('/auth/me');
      setProfile(data.user);
      const cacheUid =
        uid ?? (getLocalAccessToken() ? `local:${data.user.id}` : auth.currentUser?.uid);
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
    void refreshAuthMode();
  }, [refreshAuthMode]);

  useEffect(() => {
    if (isDesktop()) {
      setLoading(false);
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        setLocalAccessToken(null);
        setIsLocalSession(false);
        if (activeUidRef.current && activeUidRef.current !== user.uid) {
          await clearUserOfflineCaches(queryClient, activeUidRef.current);
        }
        if (activeUidRef.current !== user.uid) {
          hydrateUserQueryCache(queryClient, user.uid);
          activeUidRef.current = user.uid;
        }
        await loadBackendProfile(user.uid);
      } else if (!getLocalAccessToken()) {
        await clearUserOfflineCaches(queryClient, activeUidRef.current);
        activeUidRef.current = null;
        setProfile(null);
        setAuthError(null);
      }
      setLoading(false);
    });
    return () => unsubscribe();
  }, [loadBackendProfile, queryClient]);

  const establishLocalSession = useCallback(
    async (token: string, user: UserProfile) => {
      setLocalAccessToken(token);
      setIsLocalSession(true);
      const localUid = `local:${user.id}`;
      if (activeUidRef.current && activeUidRef.current !== localUid) {
        await clearUserOfflineCaches(queryClient, activeUidRef.current);
      }
      if (activeUidRef.current !== localUid) {
        hydrateUserQueryCache(queryClient, localUid);
        activeUidRef.current = localUid;
      }
      writeCachedProfile(localUid, user);
      setProfile(user);
      setAuthError(null);
      setAuthMode((prev) => ({
        ...prev,
        localSinglePcMode: true,
        needsLocalSetup: false,
        ready: true,
      }));
    },
    [queryClient]
  );

  const setupLocalAdmin = useCallback(
    async (payload: {
      email: string;
      firstName: string;
      lastName: string;
      password: string;
    }) => {
      setAuthError(null);
      setLoading(true);
      try {
        const res = await apiFetch<{ token: string; user: UserProfile }>('/auth/local-setup', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        await establishLocalSession(res.token, res.user);
      } catch (err) {
        setAuthError(
          err instanceof ApiClientError
            ? err.message
            : 'Impossible de créer le compte administrateur local.'
        );
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [establishLocalSession]
  );

  const signInWithLocalPassword = useCallback(
    async (email: string, password: string) => {
      setAuthError(null);
      setLoading(true);
      try {
        const res = await apiFetch<{ token: string; user: UserProfile }>('/auth/local-login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        await establishLocalSession(res.token, res.user);
      } catch (err) {
        setAuthError(
          err instanceof ApiClientError
            ? err.message
            : 'Connexion locale impossible. Vérifiez vos identifiants.'
        );
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [establishLocalSession]
  );

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    setLoading(true);
    try {
      const cred = await signInWithPopup(auth, googleAuthProvider);
      setLocalAccessToken(null);
      setIsLocalSession(false);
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
    const currentUid = activeUidRef.current ?? auth.currentUser?.uid ?? null;
    if (profile && (getLocalAccessToken() || navigator.onLine)) {
      await apiFetch('/auth/session-audit', {
        method: 'POST',
        body: JSON.stringify({ event: 'AUTH_LOGOUT' }),
      }).catch(() => undefined);
    }
    setLocalAccessToken(null);
    setIsLocalSession(false);
    await clearUserOfflineCaches(queryClient, currentUid);
    activeUidRef.current = null;
    if (!isDesktop()) {
      await firebaseSignOut(auth).catch(() => undefined);
    }
    setProfile(null);
    setAuthError(null);
    await refreshAuthMode();
  }, [profile, queryClient, refreshAuthMode]);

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
        authMode,
        isLocalSession,
        signInWithGoogle,
        signInWithLocalPassword,
        setupLocalAdmin,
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
