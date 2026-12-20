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
import { initBackendBaseUrl, isDesktop, setWindowBranding } from '../lib/desktop.ts';
import {
  apiFetch,
  ApiClientError,
  getAccessToken,
  getLocalAccessToken,
  loadPersistedSessionToken,
  loadSchoolDevice,
  persistSchoolDevice,
  persistSessionToken,
  setActiveSchoolIdForSync,
  setLocalAccessToken,
} from '../services/apiClient.ts';
import {
  clearUserOfflineCaches,
  hydrateUserQueryCache,
  readCachedProfileAsync,
  readCachedSchoolAsync,
  setActiveCacheScopeKey,
  writeCachedProfile,
  writeCachedSchool,
} from '../services/offlineCache.ts';
import { configureSyncQueue, processOutbox } from '../services/syncQueue.ts';
import type { SchoolSummary, UserProfile } from '../types/api.ts';

export interface AuthModeState {
  openTestAccess: boolean;
  localSinglePcMode: boolean;
  needsLocalSetup: boolean;
  multiSchoolEnabled: boolean;
  ready: boolean;
}

export interface RegisterSchoolInput {
  name: string;
  appName?: string;
  appIconUrl?: string;
  schoolType: 'COLLEGE' | 'LYCEE' | 'LYCEE_COLLEGE';
  academicSystem: 'TRIMESTER' | 'SEMESTER';
  gradingScale: number;
  currency: string;
  address: string;
  phone: string;
  email: string;
  adminFirstName: string;
  adminLastName: string;
  adminEmail: string;
  password: string;
}

interface AuthContextValue {
  firebaseUser: FirebaseUser | null;
  profile: UserProfile | null;
  school: SchoolSummary | null;
  loading: boolean;
  authError: string | null;
  authMode: AuthModeState;
  isLocalSession: boolean;
  isSchoolSession: boolean;
  deviceSchool: SchoolSummary | null;
  signInWithRole: (email: string, password: string) => Promise<void>;
  registerSchool: (payload: RegisterSchoolInput) => Promise<void>;
  updateSchoolBranding: (payload: { appName: string; appIconUrl: string }) => Promise<SchoolSummary>;
  signInWithSchool: (name: string, password: string) => Promise<void>;
  switchSchool: () => Promise<void>;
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

const LAST_SCOPE_STORAGE_KEY = 'academia-last-session-scope';
const SCHOOL_DEVICE_REVOKED_CODE = 'SCHOOL_DEVICE_REVOKED';

interface SchoolAuthResponse {
  token: string;
  deviceToken?: string;
  user: UserProfile;
  school: SchoolSummary;
}

function saveLastScope(scopeKey: string | null): void {
  try {
    if (scopeKey) {
      localStorage.setItem(LAST_SCOPE_STORAGE_KEY, scopeKey);
    } else {
      localStorage.removeItem(LAST_SCOPE_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

function readLastScope(): string | null {
  try {
    return localStorage.getItem(LAST_SCOPE_STORAGE_KEY);
  } catch {
    return null;
  }
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [school, setSchool] = useState<SchoolSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isLocalSession, setIsLocalSession] = useState(false);
  const [isSchoolSession, setIsSchoolSession] = useState(false);
  const [deviceSchool, setDeviceSchool] = useState<SchoolSummary | null>(null);
  const deviceTokenRef = useRef<string | null>(null);
  const [authMode, setAuthMode] = useState<AuthModeState>({
    openTestAccess: false,
    localSinglePcMode: isDesktop(),
    needsLocalSetup: false,
    multiSchoolEnabled: true,
    ready: false,
  });
  const activeUidRef = useRef<string | null>(null);

  useEffect(() => {
    configureSyncQueue({
      getToken: getAccessToken,
      onSynced: () => {
        void queryClient.invalidateQueries();
      },
    });
  }, [queryClient]);

  useEffect(() => {
    setActiveSchoolIdForSync(school?.id ?? null);
  }, [school]);

  // Apply school-specific app name & icon dynamically across web tab and Electron window
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const effectiveName = school?.appName?.trim() || school?.name?.trim() || '';
    const effectiveIcon = school?.appIconUrl?.trim() || '';

    document.title = effectiveName
      ? `${effectiveName} — Gestion Scolaire`
      : 'Académia — Gestion Scolaire';

    const appleTitle = document.querySelector('meta[name="apple-mobile-web-app-title"]');
    if (appleTitle) {
      appleTitle.setAttribute('content', effectiveName || 'Académia');
    }

    const defaultFaviconHref = `${import.meta.env.BASE_URL}icon.svg`;
    let faviconLink = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!faviconLink) {
      faviconLink = document.createElement('link');
      faviconLink.rel = 'icon';
      document.head.appendChild(faviconLink);
    }
    if (
      effectiveIcon &&
      (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/.test(effectiveIcon) ||
        effectiveIcon.startsWith('https://'))
    ) {
      faviconLink.type = effectiveIcon.startsWith('data:image/png') ? 'image/png' : '';
      faviconLink.href = effectiveIcon;
    } else {
      faviconLink.type = 'image/svg+xml';
      faviconLink.href = defaultFaviconHref;
    }

    if (isDesktop()) {
      void setWindowBranding({ appName: effectiveName, appIconUrl: effectiveIcon });
    }
  }, [school?.appName, school?.appIconUrl, school?.name]);

  const refreshAuthMode = useCallback(async () => {
    try {
      if (isDesktop()) {
        await initBackendBaseUrl();
      }
      const [modeRes, localRes] = await Promise.all([
        apiFetch<{
          openTestAccess: boolean;
          localSinglePcMode: boolean;
          multiSchoolEnabled?: boolean;
        }>('/auth/mode'),
        apiFetch<{ localSinglePcMode: boolean; needsSetup: boolean }>('/auth/local-status').catch(
          () => ({ localSinglePcMode: false, needsSetup: false })
        ),
      ]);
      setAuthMode({
        openTestAccess: Boolean(modeRes.openTestAccess),
        localSinglePcMode: Boolean(modeRes.localSinglePcMode || localRes.localSinglePcMode),
        needsLocalSetup: Boolean(localRes.needsSetup),
        multiSchoolEnabled: modeRes.multiSchoolEnabled !== false,
        ready: true,
      });
    } catch {
      setAuthMode((prev) => ({
        ...prev,
        multiSchoolEnabled: true,
        localSinglePcMode: prev.localSinglePcMode || isDesktop(),
        ready: true,
      }));
    }
  }, []);

  const loadBackendProfile = useCallback(async (scopeOverride?: string | null) => {
    const scopeKey = scopeOverride ?? activeUidRef.current ?? auth.currentUser?.uid ?? null;
    try {
      setAuthError(null);
      const [meData, schoolData] = await Promise.all([
        apiFetch<{ user: UserProfile }>('/auth/me'),
        apiFetch<{ school: SchoolSummary | null }>('/schools/current').catch(() => ({ school: null })),
      ]);
      setProfile(meData.user);
      if (schoolData.school) {
        setSchool(schoolData.school);
      }
      if (scopeKey) {
        writeCachedProfile(scopeKey, meData.user);
        if (schoolData.school) {
          writeCachedSchool(scopeKey, schoolData.school);
        }
      }
    } catch (err) {
      if (err instanceof ApiClientError && (err.status === 401 || err.status === 403)) {
        setProfile(null);
        setSchool(null);
        setAuthError(err.message);
        if (getLocalAccessToken()?.startsWith('school.')) {
          await persistSessionToken(null);
          setIsSchoolSession(false);
          saveLastScope(null);
        }
      } else {
        const [cachedProfile, cachedSchool] = scopeKey
          ? await Promise.all([
              readCachedProfileAsync(scopeKey),
              readCachedSchoolAsync(scopeKey),
            ])
          : [null, null];
        if (cachedProfile) {
          setProfile(cachedProfile);
          if (cachedSchool) setSchool(cachedSchool);
          setAuthError(null);
        } else {
          setProfile(null);
          setAuthError('Impossible de vérifier votre profil scolaire.');
        }
      }
    }
  }, []);

  const establishSchoolSession = useCallback(
    async (token: string, user: UserProfile, schoolSummary: SchoolSummary) => {
      await persistSessionToken(token);
      setIsSchoolSession(true);
      setIsLocalSession(false);
      setSchool(schoolSummary);
      setActiveSchoolIdForSync(schoolSummary.id);

      const scopeKey = `school:${schoolSummary.id}:${user.id}`;
      activeUidRef.current = scopeKey;
      setActiveCacheScopeKey(scopeKey);
      saveLastScope(scopeKey);
      hydrateUserQueryCache(queryClient, scopeKey);
      writeCachedProfile(scopeKey, user);
      writeCachedSchool(scopeKey, schoolSummary);

      setProfile(user);
      setAuthError(null);
      setAuthMode((prev) => ({
        ...prev,
        multiSchoolEnabled: true,
        ready: true,
      }));
      void processOutbox(schoolSummary.id);
    },
    [queryClient]
  );

  const rememberSchoolDevice = useCallback(
    async (deviceToken: string | null, schoolSummary: SchoolSummary | null) => {
      deviceTokenRef.current = deviceToken;
      setDeviceSchool(deviceToken ? schoolSummary : null);
      await persistSchoolDevice(
        deviceToken && schoolSummary ? { deviceToken, school: schoolSummary } : null
      );
    },
    []
  );

  // Restore persisted school session on startup (Web + Electron)
  useEffect(() => {
    let cancelled = false;
    const bootstrap = async () => {
      if (isDesktop()) {
        await initBackendBaseUrl().catch(() => undefined);
      }
      await refreshAuthMode();

      const device = await loadSchoolDevice();
      if (cancelled) return;
      if (device) {
        deviceTokenRef.current = device.deviceToken;
        setDeviceSchool(device.school);
        // On a PC linked to a school, every launch starts at the role (user) login.
        if (isDesktop()) {
          await persistSessionToken(null);
          if (!cancelled) setLoading(false);
          return;
        }
      }

      const savedToken = await loadPersistedSessionToken();
      if (savedToken && savedToken.startsWith('school.')) {
        const lastScope = readLastScope();
        try {
          const [meData, schoolData] = await Promise.all([
            apiFetch<{ user: UserProfile }>('/auth/me'),
            apiFetch<{ school: SchoolSummary | null }>('/schools/current'),
          ]);
          if (cancelled) return;
          if (schoolData.school) {
            await establishSchoolSession(savedToken, meData.user, schoolData.school);
          } else {
            await persistSessionToken(null);
          }
        } catch (err) {
          if (cancelled) return;
          if (err instanceof ApiClientError && (err.status === 401 || err.status === 403)) {
            await persistSessionToken(null);
            saveLastScope(null);
            setIsSchoolSession(false);
            setSchool(null);
            setProfile(null);
          } else if (lastScope) {
            const [cachedProfile, cachedSchool] = await Promise.all([
              readCachedProfileAsync(lastScope),
              readCachedSchoolAsync(lastScope),
            ]);
            if (cachedProfile && cachedSchool) {
              setIsSchoolSession(true);
              setSchool(cachedSchool);
              setActiveSchoolIdForSync(cachedSchool.id);
              activeUidRef.current = lastScope;
              setActiveCacheScopeKey(lastScope);
              hydrateUserQueryCache(queryClient, lastScope);
              setProfile(cachedProfile);
            }
          }
        }
        if (!cancelled) {
          setLoading(false);
        }
        return;
      }

      if (isDesktop() && !cancelled) {
        setLoading(false);
      }
    };

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [establishSchoolSession, queryClient, refreshAuthMode]);

  // Listen to Firebase Auth only on Web when no school session is active
  useEffect(() => {
    if (isDesktop()) {
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (getLocalAccessToken()?.startsWith('school.')) {
        return;
      }
      if (user) {
        setLocalAccessToken(null);
        setIsLocalSession(false);
        setIsSchoolSession(false);
        setSchool(null);
        if (activeUidRef.current && activeUidRef.current !== user.uid) {
          await clearUserOfflineCaches(queryClient, activeUidRef.current);
        }
        if (activeUidRef.current !== user.uid) {
          activeUidRef.current = user.uid;
          setActiveCacheScopeKey(user.uid);
          hydrateUserQueryCache(queryClient, user.uid);
        }
        await loadBackendProfile(user.uid);
      } else if (!getLocalAccessToken()) {
        activeUidRef.current = null;
        setActiveCacheScopeKey(null);
        setProfile(null);
        setSchool(null);
        setAuthError(null);
      }
      setLoading(false);
    });
    return () => unsubscribe();
  }, [loadBackendProfile, queryClient]);

  // Auto-sync queued offline mutations when online or window regains focus
  useEffect(() => {
    if (!profile) return;
    const triggerSync = () => {
      if (navigator.onLine) {
        void processOutbox(school?.id ?? null);
      }
    };
    window.addEventListener('online', triggerSync);
    window.addEventListener('focus', triggerSync);
    return () => {
      window.removeEventListener('online', triggerSync);
      window.removeEventListener('focus', triggerSync);
    };
  }, [profile, school?.id]);

  const registerSchool = useCallback(
    async (payload: RegisterSchoolInput) => {
      setAuthError(null);
      setLoading(true);
      try {
        const res = await apiFetch<SchoolAuthResponse>('/schools/register', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        await establishSchoolSession(res.token, res.user, res.school);
        await rememberSchoolDevice(res.deviceToken ?? null, res.school);
      } catch (err) {
        setAuthError(
          err instanceof ApiClientError
            ? err.message
            : 'Impossible d’inscrire cet établissement. Vérifiez votre connexion au serveur.'
        );
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [establishSchoolSession, rememberSchoolDevice]
  );

  const updateSchoolBranding = useCallback(
    async (payload: { appName: string; appIconUrl: string }) => {
      const res = await apiFetch<{ school: SchoolSummary }>('/schools/branding', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      setSchool(res.school);
      if (activeUidRef.current) {
        writeCachedSchool(activeUidRef.current, res.school);
      }
      return res.school;
    },
    []
  );

  const signInWithSchool = useCallback(
    async (name: string, password: string) => {
      setAuthError(null);
      setLoading(true);
      try {
        const res = await apiFetch<SchoolAuthResponse>('/schools/login', {
          method: 'POST',
          body: JSON.stringify({ name, password }),
        });
        await establishSchoolSession(res.token, res.user, res.school);
        await rememberSchoolDevice(res.deviceToken ?? null, res.school);
      } catch (err) {
        setAuthError(
          err instanceof ApiClientError
            ? err.message
            : 'Connexion impossible. Vérifiez le nom exact de l’école, le mot de passe et l’accès au serveur.'
        );
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [establishSchoolSession, rememberSchoolDevice]
  );

  const signInWithRole = useCallback(
    async (email: string, password: string) => {
      const deviceToken = deviceTokenRef.current;
      if (!deviceToken) {
        setAuthError('Ce poste n’est lié à aucune école. Connectez d’abord l’école.');
        return;
      }
      setAuthError(null);
      setLoading(true);
      try {
        const res = await apiFetch<SchoolAuthResponse>('/schools/role-login', {
          method: 'POST',
          body: JSON.stringify({ deviceToken, email, password }),
        });
        await establishSchoolSession(res.token, res.user, res.school);
        await rememberSchoolDevice(deviceToken, res.school);
      } catch (err) {
        if (err instanceof ApiClientError && err.code === SCHOOL_DEVICE_REVOKED_CODE) {
          await rememberSchoolDevice(null, null);
        }
        setAuthError(
          err instanceof ApiClientError
            ? err.message
            : 'Connexion impossible. Vérifiez votre e-mail, votre mot de passe et l’accès au serveur.'
        );
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [establishSchoolSession, rememberSchoolDevice]
  );

  const establishLocalSession = useCallback(
    async (token: string, user: UserProfile) => {
      setLocalAccessToken(token);
      setIsLocalSession(true);
      setIsSchoolSession(false);
      setSchool(null);
      const localUid = `local:${user.id}`;
      activeUidRef.current = localUid;
      setActiveCacheScopeKey(localUid);
      hydrateUserQueryCache(queryClient, localUid);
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
      await persistSessionToken(null);
      setIsLocalSession(false);
      setIsSchoolSession(false);
      setSchool(null);
      saveLastScope(null);
      if (activeUidRef.current && activeUidRef.current !== cred.user.uid) {
        await clearUserOfflineCaches(queryClient, activeUidRef.current);
      }
      if (activeUidRef.current !== cred.user.uid) {
        activeUidRef.current = cred.user.uid;
        setActiveCacheScopeKey(cred.user.uid);
        hydrateUserQueryCache(queryClient, cred.user.uid);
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

  const switchSchool = useCallback(async () => {
    await persistSessionToken(null);
    await rememberSchoolDevice(null, null);
    saveLastScope(null);
    setIsSchoolSession(false);
    setIsLocalSession(false);
    setSchool(null);
    setActiveSchoolIdForSync(null);
    setActiveCacheScopeKey(null);
    activeUidRef.current = null;
    queryClient.clear();
    setProfile(null);
    setAuthError(null);
    await refreshAuthMode();
  }, [queryClient, refreshAuthMode, rememberSchoolDevice]);

  const signOut = useCallback(async () => {
    const currentUid = activeUidRef.current ?? auth.currentUser?.uid ?? null;
    if (profile && (getLocalAccessToken() || navigator.onLine)) {
      await apiFetch('/auth/session-audit', {
        method: 'POST',
        body: JSON.stringify({ event: 'AUTH_LOGOUT' }),
      }).catch(() => undefined);
    }
    await persistSessionToken(null);
    saveLastScope(null);
    setIsLocalSession(false);
    setIsSchoolSession(false);
    setSchool(null);
    setActiveSchoolIdForSync(null);
    setActiveCacheScopeKey(null);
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
        school,
        loading,
        authError,
        authMode,
        isLocalSession,
        isSchoolSession,
        deviceSchool,
        signInWithRole,
        registerSchool,
        updateSchoolBranding,
        signInWithSchool,
        switchSchool,
        signInWithGoogle,
        signInWithLocalPassword,
        setupLocalAdmin,
        signOut,
        refreshProfile: () => loadBackendProfile(activeUidRef.current),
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
