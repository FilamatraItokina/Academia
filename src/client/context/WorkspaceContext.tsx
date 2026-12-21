import { useQuery } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useLocation } from 'react-router-dom';
import { apiFetch } from '../services/apiClient.ts';
import type { AcademicYearItem, ClassItem, PaginatedResponse, TermItem } from '../types/api.ts';
import { useAuth } from './AuthContext.tsx';
import {
  buildClassModuleHref,
  buildWorkspaceStorageKey,
  parsePositiveIntParam,
  resolveWorkspaceSelection,
  type StoredWorkspaceSelection,
} from './workspaceContextUtils.ts';

interface WorkspaceContextValue {
  yearId: number;
  termId: number;
  classId: number;
  years: AcademicYearItem[];
  termsForYear: TermItem[];
  activeYear: AcademicYearItem | null;
  currentTerm: TermItem | null;
  classes: ClassItem[];
  filteredClasses: ClassItem[];
  activeClass: ClassItem | null;
  loading: boolean;
  setYearId: (id: number) => void;
  setTermId: (id: number) => void;
  setClassId: (id: number) => void;
  syncFromClass: (cls: { id: number; academicYearId: number }) => void;
  buildModuleHref: (
    path: string,
    options?: {
      classId?: number | null;
      yearId?: number | null;
      termId?: number | null;
      includeTerm?: boolean;
      extra?: Record<string, string | number | null | undefined>;
    },
  ) => string;
  onboardingDismissed: boolean;
  setOnboardingDismissed: (dismissed: boolean) => void;
  shortcutsModalOpen: boolean;
  setShortcutsModalOpen: (open: boolean) => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

function readStoredSelection(key: string): StoredWorkspaceSelection {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      yearId: typeof parsed.yearId === 'number' && parsed.yearId > 0 ? parsed.yearId : null,
      termId: typeof parsed.termId === 'number' && parsed.termId > 0 ? parsed.termId : null,
      classId: typeof parsed.classId === 'number' && parsed.classId > 0 ? parsed.classId : null,
    };
  } catch {
    return {};
  }
}

function writeStoredSelection(key: string, value: StoredWorkspaceSelection): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

function readBooleanStorage(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function writeBooleanStorage(key: string, value: boolean): void {
  try {
    localStorage.setItem(key, value ? '1' : '0');
  } catch {
    // Ignore storage errors
  }
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const { profile, school, hasPermission } = useAuth();
  const location = useLocation();

  const storageKey = useMemo(
    () => buildWorkspaceStorageKey('academia-workspace', school?.id),
    [school?.id],
  );
  const onboardingKey = useMemo(
    () => buildWorkspaceStorageKey('academia-onboarding-hidden', school?.id),
    [school?.id],
  );

  const [stored, setStored] = useState<StoredWorkspaceSelection>(() =>
    readStoredSelection(storageKey),
  );
  const [onboardingDismissed, setOnboardingDismissedState] = useState<boolean>(() =>
    readBooleanStorage(onboardingKey),
  );
  const [shortcutsModalOpen, setShortcutsModalOpen] = useState(false);

  // Reload per-school preferences whenever school changes
  useEffect(() => {
    setStored(readStoredSelection(storageKey));
  }, [storageKey]);

  useEffect(() => {
    setOnboardingDismissedState(readBooleanStorage(onboardingKey));
  }, [onboardingKey]);

  const canReadYears = Boolean(profile) && hasPermission('academic_years:read');
  const canReadClasses = Boolean(profile) && hasPermission('classes:read');

  const yearsQuery = useQuery({
    queryKey: ['academic-years'],
    queryFn: () => apiFetch<{ items: AcademicYearItem[] }>('/academic-years'),
    enabled: canReadYears,
    staleTime: 60_000,
  });

  const classesQuery = useQuery({
    queryKey: ['classes', 'workspace-context'],
    queryFn: () => apiFetch<PaginatedResponse<ClassItem>>('/classes?page=1&limit=100'),
    enabled: canReadClasses,
    staleTime: 60_000,
  });

  const years = yearsQuery.data?.items ?? [];
  const allClasses = useMemo(
    () => (classesQuery.data?.items ?? []).filter((c) => !c.isArchived),
    [classesQuery.data?.items],
  );

  // Keep workspace synced if URL explicitly carries ?yearId=, ?termId=, or ?classId=
  useEffect(() => {
    if (!profile) return;
    const params = new URLSearchParams(location.search);
    const urlYearId = parsePositiveIntParam(params.get('yearId'));
    const urlTermId = parsePositiveIntParam(params.get('termId'));
    const urlClassId = parsePositiveIntParam(params.get('classId'));

    if (!urlYearId && !urlTermId && !urlClassId) return;

    setStored((prev) => {
      let nextYearId = urlYearId ?? prev.yearId ?? null;
      if (urlClassId && !urlYearId) {
        const matchedClass = allClasses.find((c) => c.id === urlClassId);
        if (matchedClass) nextYearId = matchedClass.academicYearId;
      }
      const next: StoredWorkspaceSelection = {
        yearId: nextYearId,
        termId: urlTermId ?? prev.termId ?? null,
        classId: urlClassId ?? prev.classId ?? null,
      };
      if (
        next.yearId === prev.yearId &&
        next.termId === prev.termId &&
        next.classId === prev.classId
      ) {
        return prev;
      }
      writeStoredSelection(storageKey, next);
      return next;
    });
  }, [allClasses, location.search, profile, storageKey]);

  const resolved = useMemo(
    () =>
      resolveWorkspaceSelection({
        stored,
        years: years.map((y) => ({
          id: y.id,
          name: y.name,
          isActive: y.status === 'ACTIVE',
          terms: y.terms.map((t) => ({
            id: t.id,
            name: t.name,
            isCurrent: t.isCurrent,
            startDate: t.startDate,
            endDate: t.endDate,
          })),
        })),
        classes: allClasses.map((c) => ({
          id: c.id,
          academicYearId: c.academicYearId,
          name: c.name,
          isArchived: c.isArchived,
        })),
      }),
    [allClasses, stored, years],
  );

  const activeYear = useMemo(
    () => years.find((y) => y.id === resolved.yearId) ?? null,
    [resolved.yearId, years],
  );
  const termsForYear = activeYear?.terms ?? [];
  const currentTerm = useMemo(
    () => termsForYear.find((t) => t.id === resolved.termId) ?? null,
    [resolved.termId, termsForYear],
  );
  const filteredClasses = useMemo(
    () =>
      resolved.yearId > 0
        ? allClasses.filter((c) => c.academicYearId === resolved.yearId)
        : allClasses,
    [allClasses, resolved.yearId],
  );
  const activeClass = useMemo(
    () => filteredClasses.find((c) => c.id === resolved.classId) ?? null,
    [filteredClasses, resolved.classId],
  );

  const persistNext = useCallback(
    (next: StoredWorkspaceSelection) => {
      setStored(next);
      writeStoredSelection(storageKey, next);
    },
    [storageKey],
  );

  const setYearId = useCallback(
    (nextYearId: number) => {
      if (!nextYearId || nextYearId <= 0) return;
      const targetYear = years.find((y) => y.id === nextYearId);
      const nextTerm =
        targetYear?.terms.find((t) => t.isCurrent) ?? targetYear?.terms[0] ?? null;
      const classesInNextYear = allClasses.filter((c) => c.academicYearId === nextYearId);
      const keepClass = classesInNextYear.find((c) => c.id === stored.classId);
      persistNext({
        yearId: nextYearId,
        termId: nextTerm?.id ?? null,
        classId: keepClass?.id ?? classesInNextYear[0]?.id ?? null,
      });
    },
    [allClasses, persistNext, stored.classId, years],
  );

  const setTermId = useCallback(
    (nextTermId: number) => {
      if (!nextTermId || nextTermId <= 0) return;
      persistNext({
        yearId: resolved.yearId || stored.yearId || null,
        termId: nextTermId,
        classId: resolved.classId || stored.classId || null,
      });
    },
    [persistNext, resolved.classId, resolved.yearId, stored.classId, stored.yearId],
  );

  const setClassId = useCallback(
    (nextClassId: number) => {
      if (!nextClassId || nextClassId <= 0) {
        persistNext({
          yearId: resolved.yearId || stored.yearId || null,
          termId: resolved.termId || stored.termId || null,
          classId: null,
        });
        return;
      }
      const cls = allClasses.find((c) => c.id === nextClassId);
      const nextYearId = cls?.academicYearId ?? resolved.yearId ?? stored.yearId ?? null;
      let nextTermId = resolved.termId || stored.termId || null;
      if (cls && cls.academicYearId !== resolved.yearId) {
        const y = years.find((yr) => yr.id === cls.academicYearId);
        nextTermId = y?.terms.find((t) => t.isCurrent)?.id ?? y?.terms[0]?.id ?? null;
      }
      persistNext({
        yearId: nextYearId,
        termId: nextTermId,
        classId: nextClassId,
      });
    },
    [allClasses, persistNext, resolved.termId, resolved.yearId, stored.termId, stored.yearId, years],
  );

  const syncFromClass = useCallback(
    (cls: { id: number; academicYearId: number }) => {
      let nextTermId = resolved.termId || stored.termId || null;
      if (cls.academicYearId !== resolved.yearId) {
        const y = years.find((yr) => yr.id === cls.academicYearId);
        nextTermId = y?.terms.find((t) => t.isCurrent)?.id ?? y?.terms[0]?.id ?? null;
      }
      persistNext({
        yearId: cls.academicYearId,
        termId: nextTermId,
        classId: cls.id,
      });
    },
    [persistNext, resolved.termId, resolved.yearId, stored.termId, years],
  );

  const buildModuleHref = useCallback(
    (
      path: string,
      options?: {
        classId?: number | null;
        yearId?: number | null;
        termId?: number | null;
        includeTerm?: boolean;
        extra?: Record<string, string | number | null | undefined>;
      },
    ) => {
      const targetYearId = options?.yearId !== undefined ? options.yearId : resolved.yearId;
      const targetClassId = options?.classId !== undefined ? options.classId : resolved.classId;
      const targetTermId = options?.includeTerm
        ? options?.termId !== undefined
          ? options.termId
          : resolved.termId
        : options?.termId;
      return buildClassModuleHref(path, {
        yearId: targetYearId,
        termId: targetTermId,
        classId: targetClassId,
        extra: options?.extra,
      });
    },
    [resolved.classId, resolved.termId, resolved.yearId],
  );

  const setOnboardingDismissed = useCallback(
    (dismissed: boolean) => {
      setOnboardingDismissedState(dismissed);
      writeBooleanStorage(onboardingKey, dismissed);
    },
    [onboardingKey],
  );

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      yearId: resolved.yearId,
      termId: resolved.termId,
      classId: resolved.classId,
      years,
      termsForYear,
      activeYear,
      currentTerm,
      classes: allClasses,
      filteredClasses,
      activeClass,
      loading: (canReadYears && yearsQuery.isLoading) || (canReadClasses && classesQuery.isLoading),
      setYearId,
      setTermId,
      setClassId,
      syncFromClass,
      buildModuleHref,
      onboardingDismissed,
      setOnboardingDismissed,
      shortcutsModalOpen,
      setShortcutsModalOpen,
    }),
    [
      activeClass,
      activeYear,
      allClasses,
      buildModuleHref,
      canReadClasses,
      canReadYears,
      classesQuery.isLoading,
      currentTerm,
      filteredClasses,
      onboardingDismissed,
      resolved.classId,
      resolved.termId,
      resolved.yearId,
      setClassId,
      setOnboardingDismissed,
      setTermId,
      setYearId,
      shortcutsModalOpen,
      syncFromClass,
      termsForYear,
      years,
      yearsQuery.isLoading,
    ],
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace must be used inside WorkspaceProvider');
  }
  return ctx;
}
