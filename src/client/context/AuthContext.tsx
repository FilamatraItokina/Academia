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
  useState,
  type ReactNode,
} from 'react';
import { auth, googleAuthProvider } from '../../lib/firebase.ts';
import { apiFetch, ApiClientError } from '../services/apiClient.ts';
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
const PROFILE_CACHE_PREFIX = 'academia-profile-cache:';
const QUERY_CACHE_KEY = 'academia-rq-cache-v1';

function readCachedProfile(uid: string): UserProfile | null {
  try {
    const raw = localStorage.getItem(`${PROFILE_CACHE_PREFIX}${uid}`);
    if (!raw) return null;
    return JSON.parse(raw) as UserProfile;
  } catch {
    return null;
  }
}

function writeCachedProfile(uid: string, userProfile: UserProfile): void {
  try {
    localStorage.setItem(`${PROFILE_CACHE_PREFIX}${uid}`, JSON.stringify(userProfile));
  } catch {
    // Ignore quota errors
  }
}

function clearCachedSession(uid?: string | null): void {
  try {
    if (uid) {
      localStorage.removeItem(`${PROFILE_CACHE_PREFIX}${uid}`);
    }
    localStorage.removeItem(QUERY_CACHE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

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
        await loadBackendProfile(user.uid);
      } else {
        setProfile(null);
        setAuthError(null);
      }
      setLoading(false);
    });
    return () => unsubscribe();
  }, [loadBackendProfile]);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    setLoading(true);
    try {
      const cred = await signInWithPopup(auth, googleAuthProvider);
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
  }, [loadBackendProfile]);

  const signOut = useCallback(async () => {
    const currentUid = auth.currentUser?.uid;
    if (profile && navigator.onLine) {
      await apiFetch('/auth/session-audit', {
        method: 'POST',
        body: JSON.stringify({ event: 'AUTH_LOGOUT' }),
      }).catch(() => undefined);
    }
    clearCachedSession(currentUid);
    await firebaseSignOut(auth);
    setProfile(null);
    setAuthError(null);
  }, [profile]);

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
