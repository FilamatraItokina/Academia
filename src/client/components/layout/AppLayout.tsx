import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  BarChart3,
  Bell,
  BookOpen,
  BookUser,
  Building2,
  CalendarClock,
  CalendarDays,
  CalendarRange,
  CheckCheck,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Command,
  FileText,
  GraduationCap,
  HeartHandshake,
  HelpCircle,
  Keyboard,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  ScrollText,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  UserCheck,
  UserCircle,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.tsx';
import { useTheme } from '../../context/ThemeContext.tsx';
import { useWorkspace } from '../../context/WorkspaceContext.tsx';
import {
  buildWorkspaceStorageKey,
  isEditableTarget,
  resolveChordRoute,
} from '../../context/workspaceContextUtils.ts';
import { apiFetch } from '../../services/apiClient.ts';
import { sanitizeImageSrc } from '../../utils/safeUrl.ts';
import { AcademiaLogo } from '../brand/AcademiaLogo.tsx';
import { PWAInstallButton } from '../pwa/PWAInstallButton.tsx';
import { KeyboardShortcutsModal } from '../ui/KeyboardShortcutsModal.tsx';
import type {
  ClassItem,
  PaginatedResponse,
  StudentItem,
  TeacherItem,
} from '../../types/api.ts';

interface NavItem {
  to: string;
  label: string;
  shortLabel?: string;
  icon: typeof LayoutDashboard;
  permission?: string;
}

interface NavGroup {
  id: string;
  label: string;
  defaultOpen: boolean;
  items: NavItem[];
}

const DASHBOARD_ITEM: NavItem = {
  to: '/',
  label: 'Tableau de bord',
  shortLabel: 'Accueil',
  icon: LayoutDashboard,
};

const NAV_GROUPS: NavGroup[] = [
  {
    id: 'daily',
    label: 'Quotidien',
    defaultOpen: true,
    items: [
      { to: '/attendance', label: 'Absences & Retards', shortLabel: 'Absences', icon: UserCheck, permission: 'attendance:read' },
      { to: '/grades', label: 'Évaluations & Notes', shortLabel: 'Notes', icon: ClipboardList, permission: 'grades:read' },
      { to: '/exams', label: 'Examens & PV', shortLabel: 'Examens', icon: ClipboardCheck, permission: 'exams:read' },
      { to: '/report-cards', label: 'Bulletins scolaires', shortLabel: 'Bulletins', icon: FileText, permission: 'report_cards:read' },
      { to: '/timetable', label: 'Emplois du temps', shortLabel: 'Horaires', icon: CalendarClock, permission: 'timetables:read' },
      { to: '/calendar', label: 'Calendrier scolaire', shortLabel: 'Calendrier', icon: CalendarDays, permission: 'calendar:read' },
      { to: '/tasks', label: 'Tâches & Suivi', shortLabel: 'Tâches', icon: CheckSquare, permission: 'tasks:read' },
      { to: '/statistics', label: 'Statistiques', shortLabel: 'Stats', icon: BarChart3, permission: 'analytics:read' },
    ],
  },
  {
    id: 'organization',
    label: 'Organisation',
    defaultOpen: true,
    items: [
      { to: '/academic-years', label: 'Années scolaires', shortLabel: 'Années', icon: CalendarRange, permission: 'academic_years:read' },
      { to: '/classes', label: 'Classes & Niveaux', shortLabel: 'Classes', icon: Layers, permission: 'classes:read' },
      { to: '/subjects', label: 'Matières & Programmes', shortLabel: 'Matières', icon: BookOpen, permission: 'subjects:read' },
      { to: '/students', label: 'Élèves', shortLabel: 'Élèves', icon: GraduationCap, permission: 'students:read' },
      { to: '/teachers', label: 'Enseignants', shortLabel: 'Profs', icon: BookUser, permission: 'teachers:read' },
      { to: '/guardians', label: 'Parents & Tuteurs', shortLabel: 'Parents', icon: HeartHandshake, permission: 'guardians:read' },
    ],
  },
  {
    id: 'admin',
    label: 'Administration',
    defaultOpen: false,
    items: [
      { to: '/users', label: 'Utilisateurs', shortLabel: 'Comptes', icon: Users, permission: 'users:read' },
      { to: '/roles', label: 'Rôles & Permissions', shortLabel: 'Rôles', icon: ShieldCheck, permission: 'roles:read' },
      { to: '/audit', label: 'Journal d’audit', shortLabel: 'Audit', icon: ScrollText, permission: 'audit:read' },
      { to: '/settings', label: 'Établissement', shortLabel: 'Réglages', icon: Building2, permission: 'settings:read' },
      { to: '/profile', label: 'Mon profil', shortLabel: 'Profil', icon: UserCircle },
    ],
  },
];

const BREADCRUMB_MAP: Record<string, { section: string; page: string }> = {
  '/': { section: 'Pilotage', page: 'Tableau de bord' },
  '/attendance': { section: 'Quotidien', page: 'Absences & Retards' },
  '/grades': { section: 'Quotidien', page: 'Évaluations, Notes & Moyennes' },
  '/exams': { section: 'Quotidien', page: 'Examens, Délibérations & PV' },
  '/report-cards': { section: 'Quotidien', page: 'Bulletins scolaires' },
  '/timetable': { section: 'Quotidien', page: 'Emplois du temps' },
  '/calendar': { section: 'Quotidien', page: 'Calendrier scolaire' },
  '/tasks': { section: 'Quotidien', page: 'Tâches & Notifications' },
  '/statistics': { section: 'Pilotage', page: 'Statistiques & Analyses' },
  '/academic-years': { section: 'Organisation', page: 'Années scolaires & Périodes' },
  '/classes': { section: 'Organisation', page: 'Classes & Niveaux' },
  '/subjects': { section: 'Organisation', page: 'Matières & Programmes' },
  '/students': { section: 'Organisation', page: 'Élèves & Inscriptions' },
  '/teachers': { section: 'Organisation', page: 'Corps enseignant' },
  '/guardians': { section: 'Organisation', page: 'Parents & Tuteurs' },
  '/users': { section: 'Administration', page: 'Utilisateurs' },
  '/roles': { section: 'Administration', page: 'Rôles & Permissions' },
  '/audit': { section: 'Administration', page: 'Journal d’audit' },
  '/settings': { section: 'Administration', page: 'Établissement' },
  '/profile': { section: 'Compte', page: 'Mon profil' },
};

const MOBILE_PRIORITY_ROUTES = ['/', '/attendance', '/grades', '/report-cards', '/students', '/classes', '/profile'];
const SIDEBAR_STORAGE_KEY = 'academia-sidebar-collapsed';
const SIDEBAR_LIGHT_KEY = 'academia-sidebar-light';

interface PaletteOption {
  id: string;
  href?: string;
  onSelect?: () => void;
  section: 'actions' | 'students' | 'teachers' | 'classes' | 'routes';
}

interface QuickActionItem {
  id: string;
  label: string;
  description: string;
  icon: typeof UserCheck;
  href?: string;
  action?: 'shortcuts';
  permission?: string;
}

function readGroupState(key: string): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'boolean') out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

function writeGroupState(key: string, state: Record<string, boolean>): void {
  try {
    localStorage.setItem(key, JSON.stringify(state));
  } catch {
    // Ignore storage errors
  }
}

export function AppLayout({
  children,
  headerAction,
}: {
  children: ReactNode;
  headerAction?: ReactNode;
}) {
  const { profile, school, signOut, hasPermission } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const {
    years,
    yearId,
    termId,
    classId,
    termsForYear,
    filteredClasses,
    activeYear,
    currentTerm,
    activeClass,
    setYearId,
    setTermId,
    setClassId,
    syncFromClass,
    buildModuleHref,
    shortcutsModalOpen,
    setShortcutsModalOpen,
  } = useWorkspace();

  const location = useLocation();
  const navigate = useNavigate();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const [activeResultIndex, setActiveResultIndex] = useState(0);
  const queryClient = useQueryClient();
  const [quickMenuOpen, setQuickMenuOpen] = useState(false);
  const [contextPopoverOpen, setContextPopoverOpen] = useState(false);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [gChordActive, setGChordActive] = useState(false);

  const gChordTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const quickMenuRef = useRef<HTMLDivElement | null>(null);
  const contextPopoverRef = useRef<HTMLDivElement | null>(null);
  const inboxRef = useRef<HTMLDivElement | null>(null);

  const navGroupsStorageKey = useMemo(
    () => buildWorkspaceStorageKey('academia-nav-groups', school?.id),
    [school?.id],
  );

  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });

  const [sidebarLight, setSidebarLight] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_LIGHT_KEY) === '1';
    } catch {
      return false;
    }
  });

  const toggleSidebarLight = () => {
    setSidebarLight((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_LIGHT_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  interface InboxNotif {
    id: number;
    title: string;
    message: string;
    category: string;
    isRead: boolean;
    createdAt: string;
  }

  const inboxQuery = useQuery({
    queryKey: ['internal-inbox'],
    queryFn: () =>
      apiFetch<{ items: InboxNotif[]; unreadCount: number }>('/tasks/inbox'),
    enabled: Boolean(profile),
    refetchInterval: 45_000,
  });

  const markNotifRead = useMutation({
    mutationFn: (id: number) =>
      apiFetch(`/tasks/inbox/${id}/read`, { method: 'PATCH' }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['internal-inbox'] }),
  });

  const markAllNotifsRead = useMutation({
    mutationFn: () =>
      apiFetch('/tasks/inbox/read-all', { method: 'POST' }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['internal-inbox'] }),
  });

  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>(() => {
    const stored = readGroupState(navGroupsStorageKey);
    const initial: Record<string, boolean> = {};
    for (const g of NAV_GROUPS) {
      initial[g.id] = stored[g.id] ?? g.defaultOpen;
    }
    return initial;
  });

  // Reload group open state when switching school
  useEffect(() => {
    const stored = readGroupState(navGroupsStorageKey);
    const next: Record<string, boolean> = {};
    for (const g of NAV_GROUPS) {
      next[g.id] = stored[g.id] ?? g.defaultOpen;
    }
    setExpandedGroups(next);
  }, [navGroupsStorageKey]);

  // Always auto-expand the group containing the active route
  useEffect(() => {
    const activeGroup = NAV_GROUPS.find((g) =>
      g.items.some((item) => location.pathname.startsWith(item.to)),
    );
    if (!activeGroup) return;
    setExpandedGroups((prev) => {
      if (prev[activeGroup.id]) return prev;
      const next = { ...prev, [activeGroup.id]: true };
      writeGroupState(navGroupsStorageKey, next);
      return next;
    });
  }, [location.pathname, navGroupsStorageKey]);

  const toggleGroup = (groupId: string) => {
    setExpandedGroups((prev) => {
      const next = { ...prev, [groupId]: !prev[groupId] };
      writeGroupState(navGroupsStorageKey, next);
      return next;
    });
  };

  const toggleSidebar = () => {
    setQuickMenuOpen(false);
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  // Close popovers on outside click
  useEffect(() => {
    if (!quickMenuOpen && !contextPopoverOpen && !inboxOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (quickMenuOpen && quickMenuRef.current && !quickMenuRef.current.contains(e.target as Node)) {
        setQuickMenuOpen(false);
      }
      if (
        contextPopoverOpen &&
        contextPopoverRef.current &&
        !contextPopoverRef.current.contains(e.target as Node)
      ) {
        setContextPopoverOpen(false);
      }
      if (inboxOpen && inboxRef.current && !inboxRef.current.contains(e.target as Node)) {
        setInboxOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [quickMenuOpen, contextPopoverOpen, inboxOpen]);

  useEffect(() => {
    if (!mobileMenuOpen && !paletteOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [mobileMenuOpen, paletteOpen]);

  useEffect(() => {
    setMobileMenuOpen(false);
    setQuickMenuOpen(false);
    setContextPopoverOpen(false);
    setInboxOpen(false);
  }, [location.pathname, location.search]);

  const canReadStudents = hasPermission('students:read');
  const canReadTeachers = hasPermission('teachers:read');
  const canReadClasses = hasPermission('classes:read');
  const canReadYears = hasPermission('academic_years:read');

  const trimmedQuery = paletteQuery.trim();
  const studentSearchQuery = useQuery({
    queryKey: ['palette-students', trimmedQuery],
    queryFn: () =>
      apiFetch<PaginatedResponse<StudentItem>>(
        `/students?search=${encodeURIComponent(trimmedQuery)}&limit=5`,
      ),
    enabled: paletteOpen && canReadStudents && trimmedQuery.length >= 2,
  });

  const teacherSearchQuery = useQuery({
    queryKey: ['palette-teachers', trimmedQuery],
    queryFn: () =>
      apiFetch<PaginatedResponse<TeacherItem>>(
        `/teachers?search=${encodeURIComponent(trimmedQuery)}&limit=5`,
      ),
    enabled: paletteOpen && canReadTeachers && trimmedQuery.length >= 2,
  });

  const classSearchQuery = useQuery({
    queryKey: ['palette-classes', trimmedQuery],
    queryFn: () =>
      apiFetch<PaginatedResponse<ClassItem>>(
        `/classes?search=${encodeURIComponent(trimmedQuery)}&limit=5`,
      ),
    enabled: paletteOpen && canReadClasses && trimmedQuery.length >= 2,
  });

  const clearGChord = () => {
    if (gChordTimerRef.current) {
      clearTimeout(gChordTimerRef.current);
      gChordTimerRef.current = null;
    }
    setGChordActive(false);
  };

  useEffect(() => {
    return () => {
      if (gChordTimerRef.current) clearTimeout(gChordTimerRef.current);
    };
  }, []);

  // Global keyboard shortcuts (Ctrl/Cmd+K, ?, Esc, G + letter)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        clearGChord();
        setShortcutsModalOpen(false);
        setPaletteOpen((prev) => !prev);
        return;
      }

      if (e.key === 'Escape') {
        clearGChord();
        if (paletteOpen) setPaletteOpen(false);
        if (mobileMenuOpen) setMobileMenuOpen(false);
        if (quickMenuOpen) setQuickMenuOpen(false);
        if (contextPopoverOpen) setContextPopoverOpen(false);
        return;
      }

      if (paletteOpen || shortcutsModalOpen || e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableTarget(e.target)) return;

      if (e.key === '?') {
        e.preventDefault();
        clearGChord();
        setShortcutsModalOpen(true);
        return;
      }

      if (gChordActive) {
        const dest = resolveChordRoute(e.key, hasPermission);
        clearGChord();
        if (dest) {
          e.preventDefault();
          navigate(dest);
        }
        return;
      }

      if (e.key.toLowerCase() === 'g') {
        setGChordActive(true);
        gChordTimerRef.current = setTimeout(() => {
          setGChordActive(false);
          gChordTimerRef.current = null;
        }, 1200);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    contextPopoverOpen,
    gChordActive,
    hasPermission,
    mobileMenuOpen,
    navigate,
    paletteOpen,
    quickMenuOpen,
    setShortcutsModalOpen,
    shortcutsModalOpen,
  ]);

  const visibleGroups = useMemo(
    () =>
      NAV_GROUPS.map((group) => ({
        ...group,
        items: group.items.filter((item) => !item.permission || hasPermission(item.permission)),
      })).filter((group) => group.items.length > 0),
    [hasPermission],
  );

  const flatVisibleItems = useMemo(
    () => [DASHBOARD_ITEM, ...visibleGroups.flatMap((g) => g.items)],
    [visibleGroups],
  );

  const quickActions = useMemo<QuickActionItem[]>(() => {
    const items: QuickActionItem[] = [
      {
        id: 'qa-roll',
        label: 'Faire l’appel du jour',
        description: activeClass ? `Ouvrir l’appel de ${activeClass.name}` : 'Saisir les présences',
        icon: UserCheck,
        href: buildModuleHref('/attendance', { extra: { tab: 'roll' } }),
        permission: 'attendance:read',
      },
      {
        id: 'qa-eval',
        label: 'Nouvelle évaluation',
        description: activeClass ? `Session multi-matières · ${activeClass.name}` : 'Créer une session',
        icon: ClipboardList,
        href: buildModuleHref('/grades', { includeTerm: true, extra: { action: 'new' } }),
        permission: 'grades:write',
      },
      {
        id: 'qa-bulletins',
        label: 'Imprimer les bulletins',
        description: activeClass ? `Aperçu PDF · ${activeClass.name}` : 'Générer et imprimer',
        icon: FileText,
        href: buildModuleHref('/report-cards', { includeTerm: true }),
        permission: 'report_cards:read',
      },
      {
        id: 'qa-student',
        label: 'Inscrire un élève',
        description: 'Ouvrir le formulaire d’inscription',
        icon: GraduationCap,
        href: '/students?action=new',
        permission: 'students:write',
      },
      {
        id: 'qa-shortcuts',
        label: 'Raccourcis clavier & aide',
        description: 'Afficher la liste des raccourcis (?)',
        icon: Keyboard,
        action: 'shortcuts',
      },
    ];
    return items.filter((item) => !item.permission || hasPermission(item.permission));
  }, [activeClass, buildModuleHref, hasPermission]);

  const filteredQuickActions = useMemo(() => {
    if (!trimmedQuery) return quickActions;
    const q = trimmedQuery.toLowerCase();
    return quickActions.filter(
      (a) => a.label.toLowerCase().includes(q) || a.description.toLowerCase().includes(q),
    );
  }, [quickActions, trimmedQuery]);

  const filteredRoutes = useMemo(
    () =>
      trimmedQuery
        ? flatVisibleItems.filter((item) =>
            item.label.toLowerCase().includes(trimmedQuery.toLowerCase()),
          )
        : flatVisibleItems,
    [flatVisibleItems, trimmedQuery],
  );

  const mobileBottomItems = useMemo(() => {
    const prioritized: NavItem[] = [];
    for (const path of MOBILE_PRIORITY_ROUTES) {
      const match = flatVisibleItems.find((item) => item.to === path);
      if (match && !prioritized.some((p) => p.to === match.to)) {
        prioritized.push(match);
      }
      if (prioritized.length >= 4) break;
    }
    if (prioritized.length < 4) {
      for (const item of flatVisibleItems) {
        if (!prioritized.some((p) => p.to === item.to)) {
          prioritized.push(item);
        }
        if (prioritized.length >= 4) break;
      }
    }
    return prioritized;
  }, [flatVisibleItems]);

  const paletteOptions = useMemo<PaletteOption[]>(() => {
    const list: PaletteOption[] = [];
    for (const qa of filteredQuickActions) {
      list.push({
        id: qa.id,
        href: qa.href,
        onSelect: qa.action === 'shortcuts' ? () => setShortcutsModalOpen(true) : undefined,
        section: 'actions',
      });
    }
    if (trimmedQuery.length >= 2) {
      for (const st of studentSearchQuery.data?.items ?? []) {
        list.push({ id: `st-${st.id}`, href: `/students?studentId=${st.id}`, section: 'students' });
      }
      for (const t of teacherSearchQuery.data?.items ?? []) {
        list.push({ id: `tc-${t.id}`, href: `/teachers?teacherId=${t.id}`, section: 'teachers' });
      }
      for (const c of classSearchQuery.data?.items ?? []) {
        list.push({
          id: `cl-${c.id}`,
          onSelect: () => {
            syncFromClass(c);
            navigate(buildModuleHref('/grades', { classId: c.id, yearId: c.academicYearId, includeTerm: true }));
          },
          section: 'classes',
        });
      }
    }
    for (const r of filteredRoutes) {
      list.push({ id: `rt-${r.to}`, href: r.to, section: 'routes' });
    }
    return list;
  }, [
    buildModuleHref,
    classSearchQuery.data,
    filteredQuickActions,
    filteredRoutes,
    navigate,
    setShortcutsModalOpen,
    studentSearchQuery.data,
    syncFromClass,
    teacherSearchQuery.data,
    trimmedQuery,
  ]);

  useEffect(() => {
    setActiveResultIndex(0);
  }, [paletteQuery, paletteOpen]);

  const breadcrumb = BREADCRUMB_MAP[location.pathname] ?? { section: 'Académia', page: 'Espace' };
  const primaryRoleName = profile?.roles[0]?.name ?? 'Utilisateur';

  const openPalette = () => {
    setPaletteQuery('');
    setActiveResultIndex(0);
    setPaletteOpen(true);
  };

  const navigateAndClose = (path: string) => {
    setPaletteOpen(false);
    setPaletteQuery('');
    setQuickMenuOpen(false);
    setMobileMenuOpen(false);
    navigate(path);
  };

  const triggerOption = (option: PaletteOption) => {
    setPaletteOpen(false);
    setPaletteQuery('');
    if (option.onSelect) {
      option.onSelect();
    } else if (option.href) {
      navigate(option.href);
    }
  };

  const handlePaletteKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (paletteOptions.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveResultIndex((prev) => (prev + 1) % paletteOptions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveResultIndex((prev) => (prev - 1 + paletteOptions.length) % paletteOptions.length);
    } else if (e.key === 'Enter') {
      const target = paletteOptions[activeResultIndex];
      if (target) {
        e.preventDefault();
        triggerOption(target);
      }
    }
  };

  const isSearchingEntities =
    trimmedQuery.length >= 2 &&
    (studentSearchQuery.isFetching || teacherSearchQuery.isFetching || classSearchQuery.isFetching);

  const hasContextSelector = (canReadYears && years.length > 0) || (canReadClasses && filteredClasses.length > 0);
  const compactContextLabel = [activeClass?.name, currentTerm?.name, activeYear?.name]
    .filter(Boolean)
    .join(' · ');

  const renderSidebar = (isMobileDrawer: boolean) => {
    const collapsed = !isMobileDrawer && sidebarCollapsed;
    const isDashboardActive = location.pathname === '/';
    const light = sidebarLight;

    return (
      <div
        className={`flex flex-col h-full select-none transition-colors duration-150 ${
          light
            ? 'bg-white text-slate-700 border-r border-[#E5E2D9]'
            : 'bg-[#11151D] dark:bg-[#080B10] text-slate-300'
        }`}
      >
        <div
          className={`h-16 flex items-center border-b shrink-0 ${
            light ? 'border-[#E5E2D9]' : 'border-white/[0.07]'
          } ${collapsed ? 'justify-center px-2' : 'justify-between px-4 sm:px-5'}`}
        >
          {!collapsed ? (
            <Link
              to="/"
              onClick={() => setMobileMenuOpen(false)}
              className="whitespace-nowrap shrink-0 min-w-0 rounded-lg focus-visible:outline-indigo-400"
            >
              <AcademiaLogo
                size="md"
                subtitle="Gestion scolaire"
                tone={light ? 'light-surface' : 'dark-surface'}
                appName={school?.appName || school?.name}
                appIconUrl={school?.appIconUrl}
              />
            </Link>
          ) : (
            <Link
              to="/"
              title={`${school?.appName || school?.name || 'Académia'} — Tableau de bord`}
              className="flex items-center justify-center rounded-lg hover:opacity-90 transition-opacity"
            >
              <AcademiaLogo
                size="md"
                showWordmark={false}
                tone={light ? 'light-surface' : 'dark-surface'}
                appName={school?.appName || school?.name}
                appIconUrl={school?.appIconUrl}
              />
            </Link>
          )}

          {isMobileDrawer ? (
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Fermer le menu"
              className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg cursor-pointer ${
                light ? 'text-slate-500 hover:text-slate-900' : 'text-slate-400 hover:text-white'
              }`}
            >
              <X className="w-5 h-5" />
            </button>
          ) : (
            !collapsed && (
              <button
                type="button"
                onClick={toggleSidebar}
                aria-label="Réduire la barre latérale"
                title="Réduire la barre latérale"
                className={`hidden lg:flex items-center justify-center w-8 h-8 rounded-lg transition-colors cursor-pointer ${
                  light
                    ? 'text-slate-500 hover:text-slate-900 hover:bg-[#F0EEE8]'
                    : 'text-slate-400 hover:text-white hover:bg-white/[0.06]'
                }`}
              >
                <PanelLeftClose className="w-4 h-4" />
              </button>
            )
          )}
        </div>

        {/* Zone permanente : Tableau de bord + Actions rapides (+) */}
        <div className={`pt-4 pb-2 shrink-0 ${collapsed ? 'px-2.5' : 'px-3.5'}`}>
          <div className={`flex items-center ${collapsed ? 'flex-col gap-1.5' : 'gap-1.5'}`}>
            <Link
              to="/"
              title={collapsed ? 'Tableau de bord' : undefined}
              aria-label={collapsed ? 'Tableau de bord' : undefined}
              onClick={() => setMobileMenuOpen(false)}
              className={`flex-1 group flex items-center rounded-lg text-[13.5px] font-medium transition-all whitespace-nowrap ${
                collapsed
                  ? 'justify-center p-2.5 w-full'
                  : 'justify-between gap-2 px-3 py-2.5 lg:py-2 min-h-[44px] lg:min-h-0'
              } ${
                isDashboardActive
                  ? light
                    ? 'bg-indigo-50 text-indigo-700 ring-1 ring-inset ring-indigo-200'
                    : 'bg-indigo-600/20 text-white ring-1 ring-inset ring-indigo-400/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
                  : light
                    ? 'text-slate-600 hover:bg-[#F0EEE8] hover:text-slate-950'
                    : 'text-slate-300/90 hover:bg-white/[0.05] hover:text-white'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <LayoutDashboard
                  className={`w-4 h-4 shrink-0 ${
                    isDashboardActive
                      ? light ? 'text-indigo-600' : 'text-indigo-400'
                      : light ? 'text-slate-400 group-hover:text-slate-700' : 'text-slate-400 group-hover:text-slate-200'
                  }`}
                />
                {!collapsed && <span className="truncate">Tableau de bord</span>}
              </span>
              {!collapsed && isDashboardActive && (
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" aria-hidden="true" />
              )}
            </Link>

            {!isMobileDrawer && (
              <div ref={quickMenuRef} className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => setQuickMenuOpen((prev) => !prev)}
                  title="Actions rapides"
                  aria-label="Actions rapides"
                  aria-expanded={quickMenuOpen}
                  className={`flex items-center justify-center rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white transition-colors cursor-pointer ${
                    collapsed ? 'w-10 h-9' : 'w-9 h-9'
                  }`}
                >
                  <Plus className={`w-4 h-4 transition-transform ${quickMenuOpen ? 'rotate-45' : ''}`} />
                </button>

                {quickMenuOpen && (
                  <div
                    role="menu"
                    aria-label="Actions rapides"
                    className={`absolute z-50 w-64 bg-[#171C27] border border-white/10 rounded-xl shadow-2xl p-1.5 animate-fade-in ${
                      collapsed ? 'left-12 top-0' : 'left-0 top-11'
                    }`}
                  >
                    <p className="px-2.5 pt-1.5 pb-1 text-[10px] font-mono font-semibold uppercase tracking-[0.12em] text-slate-400">
                      Actions rapides
                    </p>
                    {quickActions.map((qa) => {
                      const Icon = qa.icon;
                      return (
                        <button
                          key={qa.id}
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setQuickMenuOpen(false);
                            if (qa.action === 'shortcuts') {
                              setShortcutsModalOpen(true);
                            } else if (qa.href) {
                              navigateAndClose(qa.href);
                            }
                          }}
                          className="w-full flex items-start gap-2.5 px-2.5 py-2 rounded-lg text-left hover:bg-white/[0.07] transition-colors cursor-pointer"
                        >
                          <Icon className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
                          <span className="min-w-0">
                            <span className="block text-[13px] font-medium text-white leading-tight">
                              {qa.label}
                            </span>
                            <span className="block text-[11px] text-slate-400 truncate mt-0.5">
                              {qa.description}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        <nav
          className={`flex-1 py-2 space-y-2 overflow-y-auto overscroll-contain ${
            collapsed ? 'px-2.5' : 'px-3.5'
          }`}
          aria-label="Navigation principale"
        >
          {visibleGroups.map((group) => {
            const isExpanded = collapsed || Boolean(expandedGroups[group.id]);
            const groupHasActive = group.items.some((item) => location.pathname.startsWith(item.to));

            return (
              <div key={group.id} className="pt-2">
                {!collapsed ? (
                  <button
                    type="button"
                    onClick={() => toggleGroup(group.id)}
                    aria-expanded={isExpanded}
                    className={`w-full flex items-center justify-between px-3 py-1.5 mb-0.5 text-[10px] font-mono font-semibold tracking-[0.14em] uppercase rounded-md transition-colors cursor-pointer ${
                      light
                        ? 'text-slate-500 hover:text-slate-900 hover:bg-[#F0EEE8]'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]'
                    }`}
                  >
                    <span className="flex items-center gap-1.5">
                      {group.label}
                      {!isExpanded && groupHasActive && (
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-400" aria-hidden="true" />
                      )}
                    </span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 transition-transform duration-150 ${
                        isExpanded ? 'rotate-0' : '-rotate-90'
                      }`}
                    />
                  </button>
                ) : (
                  <div
                    className={`mx-2 mb-2 border-t ${light ? 'border-[#E5E2D9]' : 'border-white/[0.08]'}`}
                    aria-hidden="true"
                  />
                )}

                {isExpanded && (
                  <div className="space-y-0.5">
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const isActive = location.pathname.startsWith(item.to);

                      return (
                        <Link
                          key={item.to}
                          to={item.to}
                          title={collapsed ? item.label : undefined}
                          aria-label={collapsed ? item.label : undefined}
                          onClick={() => setMobileMenuOpen(false)}
                          className={`group flex items-center rounded-lg text-[13.5px] font-medium transition-all whitespace-nowrap ${
                            collapsed
                              ? 'justify-center p-2.5'
                              : 'justify-between gap-2.5 px-3 py-2.5 lg:py-2 min-h-[44px] lg:min-h-0'
                          } ${
                            isActive
                              ? light
                                ? 'bg-indigo-50 text-indigo-700 ring-1 ring-inset ring-indigo-200'
                                : 'bg-indigo-600/20 text-white ring-1 ring-inset ring-indigo-400/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
                              : light
                                ? 'text-slate-600 hover:bg-[#F0EEE8] hover:text-slate-950'
                                : 'text-slate-300/90 hover:bg-white/[0.05] hover:text-white'
                          }`}
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <Icon
                              className={`w-4 h-4 shrink-0 transition-colors ${
                                isActive
                                  ? light ? 'text-indigo-600' : 'text-indigo-400'
                                  : light ? 'text-slate-400 group-hover:text-slate-700' : 'text-slate-400 group-hover:text-slate-200'
                              }`}
                            />
                            {!collapsed && <span className="truncate">{item.label}</span>}
                          </span>
                          {!collapsed && isActive && (
                            <span
                              className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0"
                              aria-hidden="true"
                            />
                          )}
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        <div
          className={`border-t shrink-0 ${
            light ? 'border-[#E5E2D9]' : 'border-white/[0.07]'
          } ${collapsed ? 'p-2.5 space-y-2' : 'p-3.5 space-y-2'}`}
        >
          {collapsed && (
            <button
              type="button"
              onClick={toggleSidebar}
              aria-label="Déplier la barre latérale"
              title="Déplier la barre latérale"
              className={`w-full flex items-center justify-center p-2 rounded-lg transition-colors cursor-pointer ${
                light
                  ? 'text-slate-500 hover:text-slate-900 hover:bg-[#F0EEE8]'
                  : 'text-slate-400 hover:text-white hover:bg-white/[0.06]'
              }`}
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            onClick={toggleSidebarLight}
            title={light ? 'Barre latérale sombre' : 'Barre latérale claire'}
            aria-label={light ? 'Passer la barre latérale en sombre' : 'Passer la barre latérale en clair'}
            className={`w-full flex items-center justify-center gap-2 px-3 py-1.5 text-[11px] font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
              light
                ? 'text-slate-700 bg-[#FAF9F5] hover:bg-[#F0EEE8] border-[#E5E2D9]'
                : 'text-slate-300 bg-white/[0.03] hover:bg-white/[0.08] border-white/[0.08]'
            }`}
          >
            {light ? <Moon className="w-3.5 h-3.5 shrink-0" /> : <Sun className="w-3.5 h-3.5 shrink-0 text-amber-400" />}
            {!collapsed && <span>{light ? 'Menu sombre' : 'Menu clair'}</span>}
          </button>

          <div
            className={`flex items-center rounded-xl border ${
              light
                ? 'bg-[#FAF9F5] border-[#E5E2D9]'
                : 'bg-white/[0.03] border-white/[0.06]'
            } ${collapsed ? 'justify-center p-1.5' : 'gap-2.5 p-2.5'}`}
          >
            {sanitizeImageSrc(profile?.avatarUrl) ? (
              <img
                src={sanitizeImageSrc(profile?.avatarUrl)!}
                alt={`${profile?.firstName ?? ''} ${profile?.lastName ?? ''}`}
                referrerPolicy="no-referrer"
                title={collapsed ? `${profile?.firstName ?? ''} ${profile?.lastName ?? ''} (${primaryRoleName})` : undefined}
                className="w-8 h-8 rounded-lg object-cover border border-white/15 shrink-0"
              />
            ) : (
              <div
                title={collapsed ? `${profile?.firstName ?? ''} ${profile?.lastName ?? ''} (${primaryRoleName})` : undefined}
                className={`w-8 h-8 rounded-lg border flex items-center justify-center text-xs font-mono font-semibold shrink-0 ${
                  light
                    ? 'bg-indigo-50 border-indigo-200 text-indigo-700'
                    : 'bg-indigo-600/25 border-indigo-400/30 text-indigo-200'
                }`}
              >
                {profile?.firstName?.[0] ?? 'A'}
                {profile?.lastName?.[0] ?? 'C'}
              </div>
            )}
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <p className={`text-[13px] font-medium truncate leading-tight ${light ? 'text-slate-900' : 'text-white'}`}>
                  {school ? school.name : `${profile?.firstName ?? ''} ${profile?.lastName ?? ''}`}
                </p>
                <p className={`text-[11px] truncate mt-0.5 ${light ? 'text-slate-500' : 'text-slate-400'}`}>
                  {school ? `${profile?.firstName ?? ''} ${profile?.lastName ?? ''} · ${primaryRoleName}` : primaryRoleName}
                </p>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => signOut()}
            title={collapsed ? 'Se déconnecter' : undefined}
            aria-label="Se déconnecter"
            className={`w-full flex items-center justify-center gap-2 min-h-[40px] lg:min-h-0 px-3 py-2 text-xs font-medium border rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
              light
                ? 'text-slate-700 bg-[#FAF9F5] hover:bg-[#F0EEE8] border-[#E5E2D9]'
                : 'text-slate-300 bg-white/[0.04] hover:bg-white/[0.09] hover:text-white border-white/[0.08]'
            }`}
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            {!collapsed && <span>Se déconnecter</span>}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen flex bg-[#F7F6F2] dark:bg-[#0B0E14] text-[#14181F] dark:text-slate-100">
      <aside
        className={`hidden lg:block shrink-0 border-r border-black/10 dark:border-white/[0.07] transition-[width] duration-200 ease-out ${
          sidebarCollapsed ? 'w-[74px]' : 'w-[258px]'
        }`}
      >
        <div className="sticky top-0 h-screen">{renderSidebar(false)}</div>
      </aside>

      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/65 backdrop-blur-[2px] animate-fade-in"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <div className="relative w-72 max-w-[85vw] h-[100dvh] z-10 shadow-2xl">
            {renderSidebar(true)}
          </div>
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 lg:h-16 bg-[#FAF9F5]/90 dark:bg-[#0E1219]/90 backdrop-blur-md border-b border-[#E5E2D9] dark:border-[#1E2533] px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-2 sm:gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Ouvrir le menu"
              className="lg:hidden min-h-[44px] min-w-[44px] -ml-1.5 flex items-center justify-center text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white rounded-lg cursor-pointer shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>

            <nav aria-label="Fil d'Ariane" className="flex items-center gap-1.5 text-sm min-w-0">
              <span className="hidden sm:inline text-xs font-mono uppercase tracking-[0.08em] text-slate-400 dark:text-slate-500 shrink-0">
                {breadcrumb.section}
              </span>
              <ChevronRight className="hidden sm:inline w-3.5 h-3.5 text-slate-300 dark:text-slate-600 shrink-0" />
              <span className="font-display font-semibold text-slate-900 dark:text-slate-100 truncate">
                {breadcrumb.page}
              </span>
            </nav>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Sélecteur global mémorisé — Desktop inline */}
            {hasContextSelector && (
              <div
                aria-label="Contexte de travail"
                className="hidden xl:flex items-center bg-white dark:bg-[#151B26] border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg divide-x divide-[#E5E2D9] dark:divide-[#252E3F] overflow-hidden shadow-[0_1px_1px_rgba(0,0,0,0.02)]"
              >
                {canReadYears && years.length > 0 && (
                  <label className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-slate-600 dark:text-slate-300">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-600 dark:bg-amber-400 shrink-0" aria-hidden="true" />
                    <span className="sr-only">Année scolaire</span>
                    <select
                      value={yearId || ''}
                      onChange={(e) => setYearId(Number(e.target.value))}
                      className="bg-transparent font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums focus:outline-none cursor-pointer pr-1 max-w-[104px]"
                    >
                      {years.map((y) => (
                        <option key={y.id} value={y.id} className="bg-white dark:bg-[#151B26]">
                          {y.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {canReadYears && termsForYear.length > 0 && (
                  <label className="flex items-center px-2.5 py-1.5 text-xs">
                    <span className="sr-only">Période</span>
                    <select
                      value={termId || ''}
                      onChange={(e) => setTermId(Number(e.target.value))}
                      className="bg-transparent text-slate-700 dark:text-slate-200 focus:outline-none cursor-pointer pr-1 max-w-[116px]"
                    >
                      {termsForYear.map((t) => (
                        <option key={t.id} value={t.id} className="bg-white dark:bg-[#151B26]">
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {canReadClasses && filteredClasses.length > 0 && (
                  <label className="flex items-center px-2.5 py-1.5 text-xs">
                    <span className="sr-only">Classe active</span>
                    <select
                      value={classId || ''}
                      onChange={(e) => setClassId(Number(e.target.value))}
                      className="bg-transparent font-medium text-indigo-700 dark:text-indigo-300 focus:outline-none cursor-pointer pr-1 max-w-[130px]"
                    >
                      {filteredClasses.map((c) => (
                        <option key={c.id} value={c.id} className="bg-white dark:bg-[#151B26] text-slate-900 dark:text-slate-100">
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            )}

            {/* Sélecteur global mémorisé — Compact popover (< xl) */}
            {hasContextSelector && (
              <div ref={contextPopoverRef} className="relative xl:hidden">
                <button
                  type="button"
                  onClick={() => setContextPopoverOpen((prev) => !prev)}
                  aria-label="Choisir l’année, la période et la classe"
                  aria-expanded={contextPopoverOpen}
                  className="inline-flex items-center gap-1.5 min-h-[38px] sm:min-h-0 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#151B26] hover:bg-[#F0EEE8] dark:hover:bg-[#1C2331] border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg transition-colors cursor-pointer whitespace-nowrap max-w-[155px] sm:max-w-[230px]"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <span className="truncate">{compactContextLabel || 'Contexte'}</span>
                </button>

                {contextPopoverOpen && (
                  <div className="absolute right-0 top-11 z-40 w-72 bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-xl shadow-xl p-3.5 space-y-3 animate-fade-in">
                    <p className="text-[10px] font-mono font-semibold uppercase tracking-[0.12em] text-slate-400 dark:text-slate-500">
                      Contexte mémorisé
                    </p>
                    {canReadYears && years.length > 0 && (
                      <label className="block space-y-1">
                        <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                          Année scolaire
                        </span>
                        <select
                          value={yearId || ''}
                          onChange={(e) => setYearId(Number(e.target.value))}
                          className="w-full min-h-[40px] px-2.5 text-xs bg-[#FAF9F5] dark:bg-[#181F2C] border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg text-slate-900 dark:text-slate-100"
                        >
                          {years.map((y) => (
                            <option key={y.id} value={y.id}>
                              {y.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    {canReadYears && termsForYear.length > 0 && (
                      <label className="block space-y-1">
                        <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                          Période
                        </span>
                        <select
                          value={termId || ''}
                          onChange={(e) => setTermId(Number(e.target.value))}
                          className="w-full min-h-[40px] px-2.5 text-xs bg-[#FAF9F5] dark:bg-[#181F2C] border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg text-slate-900 dark:text-slate-100"
                        >
                          {termsForYear.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    {canReadClasses && filteredClasses.length > 0 && (
                      <label className="block space-y-1">
                        <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                          Classe active
                        </span>
                        <select
                          value={classId || ''}
                          onChange={(e) => setClassId(Number(e.target.value))}
                          className="w-full min-h-[40px] px-2.5 text-xs bg-[#FAF9F5] dark:bg-[#181F2C] border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg text-slate-900 dark:text-slate-100"
                        >
                          {filteredClasses.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={openPalette}
              className="inline-flex items-center justify-center gap-2 min-h-[38px] sm:min-h-0 px-2.5 sm:px-3 py-1.5 text-xs text-slate-600 dark:text-slate-300 bg-white dark:bg-[#151B26] hover:bg-[#F0EEE8] dark:hover:bg-[#1C2331] border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg transition-colors cursor-pointer whitespace-nowrap shadow-[0_1px_1px_rgba(0,0,0,0.02)]"
              aria-label="Recherche rapide"
              title="Rechercher ou exécuter une action (Ctrl+K)"
            >
              <Search className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
              <span className="hidden md:inline">Rechercher...</span>
              <kbd className="hidden sm:inline-flex items-center gap-0.5 text-[10px] font-mono text-slate-500 dark:text-slate-400 pl-1.5 border-l border-[#E5E2D9] dark:border-[#252E3F]">
                <Command className="w-2.5 h-2.5" />K
              </kbd>
            </button>

            <div ref={inboxRef} className="relative">
              <button
                type="button"
                onClick={() => setInboxOpen((prev) => !prev)}
                aria-label="Notifications internes"
                title="Boîte de réception interne"
                className="relative inline-flex items-center justify-center min-h-[38px] sm:min-h-0 w-8 h-[30px] text-slate-600 dark:text-slate-300 bg-white dark:bg-[#151B26] hover:bg-[#F0EEE8] dark:hover:bg-[#1C2331] border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg transition-colors cursor-pointer shrink-0 shadow-[0_1px_1px_rgba(0,0,0,0.02)]"
              >
                <Bell className="w-3.5 h-3.5" />
                {(inboxQuery.data?.unreadCount ?? 0) > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-red-600 text-white text-[10px] font-mono font-bold flex items-center justify-center tabular-nums">
                    {inboxQuery.data?.unreadCount}
                  </span>
                )}
              </button>

              {inboxOpen && (
                <div className="absolute right-0 top-10 z-50 w-80 max-w-[90vw] bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-xl shadow-2xl overflow-hidden animate-modal-in">
                  <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-[#E5E2D9] dark:border-[#232B3B]">
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Notifications internes
                    </span>
                    {(inboxQuery.data?.unreadCount ?? 0) > 0 && (
                      <button
                        type="button"
                        onClick={() => markAllNotifsRead.mutate()}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                      >
                        <CheckCheck className="w-3 h-3" />
                        Tout lire
                      </button>
                    )}
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-[#F0EEE8] dark:divide-[#1D2432]">
                    {(inboxQuery.data?.items ?? []).length === 0 ? (
                      <p className="px-4 py-6 text-xs text-slate-500 dark:text-slate-400 text-center">
                        Aucune notification pour le moment.
                      </p>
                    ) : (
                      (inboxQuery.data?.items ?? []).slice(0, 15).map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => {
                            if (!n.isRead) markNotifRead.mutate(n.id);
                          }}
                          className={`w-full text-left px-3.5 py-2.5 hover:bg-[#FAF9F5] dark:hover:bg-[#181F2C] transition-colors cursor-pointer ${
                            n.isRead ? 'opacity-65' : ''
                          }`}
                        >
                          <div className="flex items-start gap-2">
                            {!n.isRead && (
                              <span className="w-1.5 h-1.5 rounded-full bg-indigo-600 dark:bg-indigo-400 mt-1.5 shrink-0" />
                            )}
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                                {n.title}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">
                                {n.message}
                              </p>
                            </div>
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                  <div className="px-3.5 py-2 border-t border-[#E5E2D9] dark:border-[#232B3B] bg-[#FAF9F5] dark:bg-[#0D1118]">
                    <button
                      type="button"
                      onClick={() => {
                        setInboxOpen(false);
                        navigate('/tasks');
                      }}
                      className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                    >
                      Ouvrir les tâches &amp; la boîte de réception →
                    </button>
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShortcutsModalOpen(true)}
              aria-label="Raccourcis clavier et aide"
              title="Raccourcis clavier & aide (?)"
              className="hidden sm:inline-flex items-center justify-center min-h-[38px] sm:min-h-0 w-8 h-[30px] text-slate-600 dark:text-slate-300 bg-white dark:bg-[#151B26] hover:bg-[#F0EEE8] dark:hover:bg-[#1C2331] border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg transition-colors cursor-pointer shrink-0 shadow-[0_1px_1px_rgba(0,0,0,0.02)]"
            >
              <HelpCircle className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'Passer en mode clair' : 'Passer en mode sombre'}
              title={isDark ? 'Passer en mode clair' : 'Passer en mode sombre'}
              className="inline-flex items-center justify-center gap-1.5 min-h-[38px] sm:min-h-0 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#151B26] hover:bg-[#F0EEE8] dark:hover:bg-[#1C2331] border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 shadow-[0_1px_1px_rgba(0,0,0,0.02)]"
            >
              {isDark ? (
                <Sun className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              ) : (
                <Moon className="w-3.5 h-3.5 text-slate-600 shrink-0" />
              )}
              <span className="hidden 2xl:inline">{isDark ? 'Clair' : 'Sombre'}</span>
            </button>

            <PWAInstallButton compact />

            {headerAction && (
              <div className="hidden sm:flex items-center gap-2 shrink-0">{headerAction}</div>
            )}
          </div>
        </header>

        <main
          key={location.pathname}
          className="flex-1 px-3.5 py-5 sm:p-6 lg:p-8 pb-24 lg:pb-10 max-w-[1440px] w-full mx-auto animate-page-in"
        >
          {headerAction && (
            <div className="sm:hidden mb-4 flex flex-wrap items-center justify-end gap-2">
              {headerAction}
            </div>
          )}
          {children}
        </main>
      </div>

      {/* Indicateur discret de raccourci en deux temps (G puis ...) */}
      {gChordActive && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 lg:bottom-5 right-5 z-40 px-3 py-2 rounded-lg bg-[#11151D] text-white border border-white/15 shadow-xl text-xs font-mono flex items-center gap-2 animate-fade-in"
        >
          <kbd className="px-1.5 py-0.5 rounded bg-indigo-600 text-[10px] font-semibold">G</kbd>
          <span className="text-slate-300">Tapez d, a, c, m, h, e, n, b ou p…</span>
        </div>
      )}

      {/* Barre de navigation rapide mobile */}
      <nav
        aria-label="Accès rapide mobile"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-[#FAF9F5]/95 dark:bg-[#0E1219]/95 backdrop-blur-md border-t border-[#E5E2D9] dark:border-[#1E2533] pb-[env(safe-area-inset-bottom)]"
      >
        <div className="h-14 grid grid-cols-5 items-stretch">
          {mobileBottomItems.map((item) => {
            const Icon = item.icon;
            const isActive =
              item.to === '/'
                ? location.pathname === '/'
                : location.pathname.startsWith(item.to);
            return (
              <Link
                key={item.to}
                to={item.to}
                className={`relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors px-1 ${
                  isActive
                    ? 'text-indigo-600 dark:text-indigo-400'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {isActive && (
                  <span
                    className="absolute top-0 inset-x-4 h-0.5 rounded-b-full bg-indigo-600 dark:bg-indigo-400"
                    aria-hidden="true"
                  />
                )}
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate max-w-full">{item.shortLabel ?? item.label}</span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 cursor-pointer px-1"
            aria-label="Tout le menu"
          >
            <Menu className="w-4 h-4 shrink-0" />
            <span>Menu</span>
          </button>
        </div>
      </nav>

      {/* Palette de recherche globale & actions rapides (Ctrl+K / Cmd+K) */}
      {paletteOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center pt-[max(1rem,8vh)] px-3 sm:px-4 bg-slate-950/65 backdrop-blur-[2px] animate-fade-in"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPaletteOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Recherche rapide"
            className="w-full max-w-xl bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-2xl shadow-2xl overflow-hidden animate-slide-up"
          >
            <div className="flex items-center gap-3 px-4 py-3.5 border-b border-[#E5E2D9] dark:border-[#232B3B]">
              <Search className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <input
                type="search"
                autoFocus
                value={paletteQuery}
                onChange={(e) => setPaletteQuery(e.target.value)}
                onKeyDown={handlePaletteKeyDown}
                placeholder="Rechercher un élève, un prof, une classe ou lancer une action..."
                className="flex-1 bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setPaletteOpen(false)}
                className="min-h-[36px] sm:min-h-0 text-[11px] font-mono text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 px-2 py-1 bg-[#F7F6F2] dark:bg-[#181F2C] border border-[#E5E2D9] dark:border-[#252E3F] rounded-md cursor-pointer"
              >
                Échap
              </button>
            </div>

            <div className="max-h-[65dvh] overflow-y-auto divide-y divide-[#F0EEE8] dark:divide-[#1D2432] overscroll-contain">
              {isSearchingEntities && (
                <p className="px-4 py-2.5 text-xs font-mono text-slate-400 dark:text-slate-500">
                  Recherche dans la base...
                </p>
              )}

              {filteredQuickActions.length > 0 && (
                <div className="p-2">
                  <p className="px-2.5 py-1 text-[10px] font-mono font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-[0.12em]">
                    Actions rapides
                  </p>
                  {filteredQuickActions.map((qa) => {
                    const Icon = qa.icon;
                    const idx = paletteOptions.findIndex((o) => o.id === qa.id);
                    const isSelected = idx === activeResultIndex;
                    return (
                      <button
                        key={qa.id}
                        type="button"
                        onMouseEnter={() => idx >= 0 && setActiveResultIndex(idx)}
                        onClick={() => {
                          setPaletteOpen(false);
                          setPaletteQuery('');
                          if (qa.action === 'shortcuts') {
                            setShortcutsModalOpen(true);
                          } else if (qa.href) {
                            navigate(qa.href);
                          }
                        }}
                        className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 sm:py-2 text-left text-sm rounded-lg cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-950 dark:text-indigo-100'
                            : 'hover:bg-[#F7F6F2] dark:hover:bg-[#181F2C]'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Icon
                            className={`w-4 h-4 shrink-0 ${
                              isSelected ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-400'
                            }`}
                          />
                          <span className="truncate">
                            <span className="font-medium text-slate-900 dark:text-slate-100">
                              {qa.label}
                            </span>
                            <span className="hidden sm:inline ml-2 text-xs text-slate-500 dark:text-slate-400">
                              {qa.description}
                            </span>
                          </span>
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      </button>
                    );
                  })}
                </div>
              )}

              {trimmedQuery.length >= 2 &&
                studentSearchQuery.data &&
                studentSearchQuery.data.items.length > 0 && (
                  <div className="p-2">
                    <p className="px-2.5 py-1 text-[10px] font-mono font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-[0.12em]">
                      Élèves
                    </p>
                    {studentSearchQuery.data.items.map((st) => {
                      const idx = paletteOptions.findIndex((o) => o.id === `st-${st.id}`);
                      const isSelected = idx === activeResultIndex;
                      return (
                        <button
                          key={`st-${st.id}`}
                          type="button"
                          onMouseEnter={() => idx >= 0 && setActiveResultIndex(idx)}
                          onClick={() => navigateAndClose(`/students?studentId=${st.id}`)}
                          className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 sm:py-2 text-left text-sm rounded-lg cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-950 dark:text-indigo-100'
                              : 'hover:bg-[#F7F6F2] dark:hover:bg-[#181F2C]'
                          }`}
                        >
                          <div className="min-w-0 truncate">
                            <span className="font-medium text-slate-900 dark:text-slate-100">
                              {st.lastName} {st.firstName}
                            </span>
                            <span className="ml-2 font-mono text-xs text-slate-500 dark:text-slate-400">
                              {st.matricule}
                            </span>
                          </div>
                          <span className="text-xs text-slate-500 dark:text-slate-400 shrink-0">
                            {st.currentEnrollment?.className ?? 'Non inscrit'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

              {trimmedQuery.length >= 2 &&
                teacherSearchQuery.data &&
                teacherSearchQuery.data.items.length > 0 && (
                  <div className="p-2">
                    <p className="px-2.5 py-1 text-[10px] font-mono font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-[0.12em]">
                      Enseignants
                    </p>
                    {teacherSearchQuery.data.items.map((t) => {
                      const idx = paletteOptions.findIndex((o) => o.id === `tc-${t.id}`);
                      const isSelected = idx === activeResultIndex;
                      return (
                        <button
                          key={`tc-${t.id}`}
                          type="button"
                          onMouseEnter={() => idx >= 0 && setActiveResultIndex(idx)}
                          onClick={() => navigateAndClose(`/teachers?teacherId=${t.id}`)}
                          className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 sm:py-2 text-left text-sm rounded-lg cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-950 dark:text-indigo-100'
                              : 'hover:bg-[#F7F6F2] dark:hover:bg-[#181F2C]'
                          }`}
                        >
                          <div className="min-w-0 truncate">
                            <span className="font-medium text-slate-900 dark:text-slate-100">
                              {t.lastName} {t.firstName}
                            </span>
                            <span className="ml-2 font-mono text-xs text-slate-500 dark:text-slate-400">
                              {t.employeeCode}
                            </span>
                          </div>
                          <span className="text-xs text-slate-500 dark:text-slate-400 shrink-0">
                            {t.specialty}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

              {trimmedQuery.length >= 2 &&
                classSearchQuery.data &&
                classSearchQuery.data.items.length > 0 && (
                  <div className="p-2">
                    <p className="px-2.5 py-1 text-[10px] font-mono font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-[0.12em]">
                      Classes (accès direct)
                    </p>
                    {classSearchQuery.data.items.map((c) => {
                      const idx = paletteOptions.findIndex((o) => o.id === `cl-${c.id}`);
                      const isSelected = idx === activeResultIndex;
                      return (
                        <div
                          key={`cl-${c.id}`}
                          onMouseEnter={() => idx >= 0 && setActiveResultIndex(idx)}
                          className={`w-full flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm rounded-lg transition-colors ${
                            isSelected
                              ? 'bg-indigo-50 dark:bg-indigo-950/60'
                              : 'hover:bg-[#F7F6F2] dark:hover:bg-[#181F2C]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              syncFromClass(c);
                              navigateAndClose(
                                buildModuleHref('/grades', {
                                  classId: c.id,
                                  yearId: c.academicYearId,
                                  includeTerm: true,
                                }),
                              );
                            }}
                            className="text-left min-w-0 cursor-pointer"
                          >
                            <span className="font-medium text-slate-900 dark:text-slate-100">
                              {c.name}
                            </span>
                            <span className="ml-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                              {c.levelName} · {c.enrolledCount}/{c.capacity}
                            </span>
                          </button>
                          <div className="flex items-center gap-1 shrink-0">
                            {hasPermission('subjects:read') && (
                              <button
                                type="button"
                                onClick={() => {
                                  syncFromClass(c);
                                  navigateAndClose(
                                    buildModuleHref('/subjects', {
                                      classId: c.id,
                                      yearId: c.academicYearId,
                                    }),
                                  );
                                }}
                                className="px-2 py-1 text-[11px] font-medium rounded border border-[#E5E2D9] dark:border-[#252E3F] text-slate-700 dark:text-slate-300 hover:border-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 cursor-pointer"
                              >
                                Matières
                              </button>
                            )}
                            {hasPermission('grades:read') && (
                              <button
                                type="button"
                                onClick={() => {
                                  syncFromClass(c);
                                  navigateAndClose(
                                    buildModuleHref('/grades', {
                                      classId: c.id,
                                      yearId: c.academicYearId,
                                      includeTerm: true,
                                    }),
                                  );
                                }}
                                className="px-2 py-1 text-[11px] font-medium rounded border border-[#E5E2D9] dark:border-[#252E3F] text-slate-700 dark:text-slate-300 hover:border-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 cursor-pointer"
                              >
                                Notes
                              </button>
                            )}
                            {hasPermission('report_cards:read') && (
                              <button
                                type="button"
                                onClick={() => {
                                  syncFromClass(c);
                                  navigateAndClose(
                                    buildModuleHref('/report-cards', {
                                      classId: c.id,
                                      yearId: c.academicYearId,
                                      includeTerm: true,
                                    }),
                                  );
                                }}
                                className="px-2 py-1 text-[11px] font-medium rounded border border-[#E5E2D9] dark:border-[#252E3F] text-slate-700 dark:text-slate-300 hover:border-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 cursor-pointer"
                              >
                                Bulletins
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

              <div className="p-2">
                <p className="px-2.5 py-1 text-[10px] font-mono font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-[0.12em]">
                  Navigation directe
                </p>
                {filteredRoutes.length === 0 ? (
                  <p className="px-3 py-4 text-xs text-slate-500 dark:text-slate-400 text-center">
                    Aucun résultat correspondant.
                  </p>
                ) : (
                  filteredRoutes.map((item) => {
                    const Icon = item.icon;
                    const idx = paletteOptions.findIndex((o) => o.id === `rt-${item.to}`);
                    const isSelected = idx === activeResultIndex;
                    return (
                      <button
                        key={item.to}
                        type="button"
                        onMouseEnter={() => idx >= 0 && setActiveResultIndex(idx)}
                        onClick={() => navigateAndClose(item.to)}
                        className={`w-full flex items-center justify-between px-3 py-2.5 sm:py-2 text-sm rounded-lg cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-900 dark:text-indigo-100'
                            : 'text-slate-700 dark:text-slate-300 hover:bg-[#F7F6F2] dark:hover:bg-[#181F2C] hover:text-slate-950 dark:hover:text-white'
                        }`}
                      >
                        <span className="flex items-center gap-2.5">
                          <Icon className={`w-4 h-4 ${isSelected ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-400'}`} />
                          {item.label}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            <div className="hidden sm:flex items-center justify-between px-4 py-2.5 border-t border-[#E5E2D9] dark:border-[#232B3B] bg-[#FAF9F5] dark:bg-[#0D1118] text-[11px] text-slate-500 dark:text-slate-400">
              <span>↑ ↓ pour naviguer · Entrée pour ouvrir · ? pour tous les raccourcis</span>
              <span className="font-mono">{paletteOptions.length} résultat(s)</span>
            </div>
          </div>
        </div>
      )}

      <KeyboardShortcutsModal />
    </div>
  );
}
