import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { initBackendBaseUrl, isDesktop, setWindowBranding } from '../lib/desktop.ts';
import {
  apiFetch,
  ApiClientError,
  getLocalAccessToken,
  persistSessionToken,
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
import type { SchoolSummary, UserProfile } from '../types/api.ts';

export interface LocalSchoolPublic {
  id: number;
  name: string;
  appName: string | null;
  appIconUrl: string | null;
  schoolType: string;
}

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
  academicSystem: 'TRIMESTER' | 'SEMESTER' | 'BIMESTER';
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
  profile: UserProfile | null;
  school: SchoolSummary | null;
  registeredSchools: LocalSchoolPublic[];
  loading: boolean;
  authError: string | null;
  authMode: AuthModeState;
  isLocalSession: boolean;
  isSchoolSession: boolean;
  registerSchool: (payload: RegisterSchoolInput) => Promise<void>;
  updateSchoolBranding: (payload: { appName: string; appIconUrl: string }) => Promise<SchoolSummary>;
  signInSchoolUser: (email: string, password: string) => Promise<void>;
  switchSchool: () => Promise<void>;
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
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [school, setSchool] = useState<SchoolSummary | null>(null);
  const [registeredSchools, setRegisteredSchools] = useState<LocalSchoolPublic[]>([]);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isLocalSession, setIsLocalSession] = useState(false);
  const [isSchoolSession, setIsSchoolSession] = useState(false);
  const [authMode, setAuthMode] = useState<AuthModeState>({
    openTestAccess: false,
    localSinglePcMode: isDesktop(),
    needsLocalSetup: false,
    multiSchoolEnabled: false,
    ready: false,
  });
  const activeUidRef = useRef<string | null>(null);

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
      const [modeRes, localRes, schoolsStatusRes] = await Promise.all([
        apiFetch<{
          openTestAccess: boolean;
          localSinglePcMode: boolean;
          multiSchoolEnabled?: boolean;
        }>('/auth/mode'),
        apiFetch<{ localSinglePcMode: boolean; needsSetup: boolean }>('/auth/local-status').catch(
          () => ({ localSinglePcMode: false, needsSetup: false })
        ),
        apiFetch<{ hasSchool: boolean; schools: LocalSchoolPublic[] }>('/schools/local-status').catch(
          () => ({ hasSchool: false, schools: [] })
        ),
      ]);
      setRegisteredSchools(Array.isArray(schoolsStatusRes.schools) ? schoolsStatusRes.schools : []);
      setAuthMode({
        openTestAccess: Boolean(modeRes.openTestAccess),
        localSinglePcMode: Boolean(modeRes.localSinglePcMode || localRes.localSinglePcMode),
        needsLocalSetup: Boolean(localRes.needsSetup),
        multiSchoolEnabled: false,
        ready: true,
      });
    } catch {
      setAuthMode((prev) => ({
        ...prev,
        multiSchoolEnabled: false,
        localSinglePcMode: prev.localSinglePcMode || isDesktop(),
        ready: true,
      }));
    }
  }, []);

  const loadBackendProfile = useCallback(async (scopeOverride?: string | null) => {
    const scopeKey = scopeOverride ?? activeUidRef.current ?? null;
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
        multiSchoolEnabled: false,
        ready: true,
      }));
    },
    [queryClient]
  );

  // Chaque lancement impose une nouvelle authentification individuelle.
  // L'inscription initiale crée directement une session pour le premier administrateur.
  useEffect(() => {
    let cancelled = false;
    const bootstrap = async () => {
      if (isDesktop()) {
        await initBackendBaseUrl().catch(() => undefined);
      }
      await persistSessionToken(null);
      setIsSchoolSession(false);
      setIsLocalSession(false);
      setProfile(null);
      setSchool(null);
      activeUidRef.current = null;
      setActiveCacheScopeKey(null);
      saveLastScope(null);
      await refreshAuthMode();
      if (!cancelled) setLoading(false);
    };
    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [refreshAuthMode]);

  const registerSchool = useCallback(
    async (payload: RegisterSchoolInput) => {
      setAuthError(null);
      setLoading(true);
      try {
        const res = await apiFetch<{
          token: string;
          user: UserProfile;
          school: SchoolSummary;
        }>('/schools/register', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        await establishSchoolSession(res.token, res.user, res.school);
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
    [establishSchoolSession]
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

  const signInSchoolUser = useCallback(
    async (email: string, password: string) => {
      setAuthError(null);
      setLoading(true);
      try {
        const res = await apiFetch<{
          token: string;
          user: UserProfile;
          school: SchoolSummary;
        }>('/schools/login-user', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        await establishSchoolSession(res.token, res.user, res.school);
      } catch (err) {
        setAuthError(
          err instanceof ApiClientError
            ? err.message
            : 'Connexion impossible. Vérifiez votre adresse e-mail et votre mot de passe.'
        );
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [establishSchoolSession]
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

  const switchSchool = useCallback(async () => {
    await persistSessionToken(null);
    saveLastScope(null);
    setIsSchoolSession(false);
    setIsLocalSession(false);
    setSchool(null);
    setActiveCacheScopeKey(null);
    activeUidRef.current = null;
    queryClient.clear();
    setProfile(null);
    setAuthError(null);
    await refreshAuthMode();
  }, [queryClient, refreshAuthMode]);

  const signOut = useCallback(async () => {
    const currentUid = activeUidRef.current ?? null;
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
    setActiveCacheScopeKey(null);
    await clearUserOfflineCaches(queryClient, currentUid);
    activeUidRef.current = null;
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
        profile,
        school,
        registeredSchools,
        loading,
        authError,
        authMode,
        isLocalSession,
        isSchoolSession,
        registerSchool,
        updateSchoolBranding,
        signInSchoolUser,
        switchSchool,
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
