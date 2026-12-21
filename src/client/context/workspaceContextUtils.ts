export interface WorkspaceTermLike {
  id: number;
  name?: string;
  isCurrent?: boolean;
  startDate?: string | null;
  endDate?: string | null;
}

export interface WorkspaceYearLike {
  id: number;
  name?: string;
  isActive?: boolean;
  terms?: WorkspaceTermLike[];
}

export interface WorkspaceClassLike {
  id: number;
  academicYearId: number;
  name?: string;
  isArchived?: boolean;
}

export interface StoredWorkspaceSelection {
  yearId?: number | null;
  termId?: number | null;
  classId?: number | null;
}

export interface ResolvedWorkspaceSelection {
  yearId: number;
  termId: number;
  classId: number;
}

export function buildWorkspaceStorageKey(prefix: string, schoolId?: number | string | null): string {
  const scope = schoolId !== undefined && schoolId !== null && `${schoolId}`.trim() !== '' ? `${schoolId}` : 'default';
  return `${prefix}:${scope}`;
}

export function resolveWorkspaceSelection({
  stored,
  years,
  classes,
}: {
  stored?: StoredWorkspaceSelection | null;
  years: WorkspaceYearLike[];
  classes: WorkspaceClassLike[];
}): ResolvedWorkspaceSelection {
  const activeClasses = classes.filter((c) => !c.isArchived);

  // Resolve year: valid stored -> active -> first available
  let resolvedYear =
    stored?.yearId && stored.yearId > 0 ? years.find((y) => y.id === stored.yearId) : undefined;
  if (!resolvedYear) {
    resolvedYear = years.find((y) => y.isActive) ?? years[0];
  }
  const yearId = resolvedYear?.id ?? 0;

  // Resolve term within resolved year: valid stored -> current -> first available
  const terms = resolvedYear?.terms ?? [];
  let resolvedTerm =
    stored?.termId && stored.termId > 0 ? terms.find((t) => t.id === stored.termId) : undefined;
  if (!resolvedTerm) {
    resolvedTerm = terms.find((t) => t.isCurrent) ?? terms[0];
  }
  const termId = resolvedTerm?.id ?? 0;

  // Resolve class: valid stored active class in resolved year -> first active class in resolved year -> 0
  const classesInYear = yearId > 0 ? activeClasses.filter((c) => c.academicYearId === yearId) : activeClasses;
  let resolvedClass =
    stored?.classId && stored.classId > 0
      ? classesInYear.find((c) => c.id === stored.classId)
      : undefined;
  if (!resolvedClass && stored?.classId && stored.classId > 0 && yearId === 0) {
    resolvedClass = activeClasses.find((c) => c.id === stored.classId);
  }
  if (!resolvedClass) {
    resolvedClass = classesInYear[0];
  }
  const classId = resolvedClass?.id ?? 0;

  return { yearId, termId, classId };
}

export function parsePositiveIntParam(value: string | null | undefined): number | null {
  if (!value) return null;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function buildClassModuleHref(
  path: string,
  context: {
    yearId?: number | null;
    termId?: number | null;
    classId?: number | null;
    extra?: Record<string, string | number | null | undefined>;
  },
): string {
  const params = new URLSearchParams();
  if (context.yearId && context.yearId > 0) params.set('yearId', String(context.yearId));
  if (context.termId && context.termId > 0) params.set('termId', String(context.termId));
  if (context.classId && context.classId > 0) params.set('classId', String(context.classId));
  if (context.extra) {
    for (const [k, v] of Object.entries(context.extra)) {
      if (v !== undefined && v !== null && String(v).trim() !== '') {
        params.set(k, String(v));
      }
    }
  }
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as { tagName?: string; isContentEditable?: boolean; getAttribute?: (name: string) => string | null };
  const tag = (el.tagName ?? '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (el.isContentEditable) return true;
  if (typeof el.getAttribute === 'function') {
    const ce = el.getAttribute('contenteditable');
    if (ce === '' || ce === 'true') return true;
    const role = el.getAttribute('role');
    if (role === 'textbox' || role === 'combobox' || role === 'searchbox') return true;
  }
  return false;
}

export interface ShortcutRouteDef {
  key: string;
  to: string;
  label: string;
  permission?: string;
}

export const SHORTCUT_ROUTES: ShortcutRouteDef[] = [
  { key: 'd', to: '/', label: 'Tableau de bord' },
  { key: 'a', to: '/attendance', label: 'Absences & Retards', permission: 'attendance:read' },
  { key: 'c', to: '/classes', label: 'Classes & Niveaux', permission: 'classes:read' },
  { key: 'm', to: '/subjects', label: 'Matières & Programmes', permission: 'subjects:read' },
  { key: 'h', to: '/timetable', label: 'Emplois du temps', permission: 'timetables:read' },
  { key: 'e', to: '/students', label: 'Élèves', permission: 'students:read' },
  { key: 'n', to: '/grades', label: 'Évaluations & Notes', permission: 'grades:read' },
  { key: 'b', to: '/report-cards', label: 'Bulletins scolaires', permission: 'report_cards:read' },
  { key: 'p', to: '/settings', label: 'Paramètres établissement', permission: 'settings:read' },
];

export function resolveChordRoute(
  key: string,
  hasPermission: (permission: string) => boolean,
): string | null {
  const normalized = key.trim().toLowerCase();
  if (!normalized) return null;
  const match = SHORTCUT_ROUTES.find((item) => item.key === normalized);
  if (!match) return null;
  if (match.permission && !hasPermission(match.permission)) return null;
  return match.to;
}
