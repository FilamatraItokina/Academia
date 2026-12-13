import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  BookOpen,
  BookUser,
  Calendar,
  CalendarClock,
  CalendarRange,
  ClipboardCheck,
  ClipboardList,
  Command,
  FileText,
  GraduationCap,
  HeartHandshake,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  ScrollText,
  Search,
  Settings,
  ShieldCheck,
  UserCircle,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.tsx';
import { apiFetch } from '../../services/apiClient.ts';
import type {
  AcademicYearItem,
  ClassItem,
  DailyAttendanceSummary,
  PaginatedResponse,
  SchoolSettings,
  StudentItem,
  TeacherItem,
  UpcomingEventsResponse,
} from '../../types/api.ts';
import { AcademiaLogo } from '../brand/AcademiaLogo.tsx';
import { PWAInstallButton } from '../pwa/PWAInstallButton.tsx';
import { Avatar, Breadcrumb, Dropdown, DropdownItem, PaletteSwitcher } from '../ui/index.ts';

interface NavItem {
  to: string;
  label: string;
  shortLabel?: string;
  icon: typeof LayoutDashboard;
  permission?: string;
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Pilotage',
    items: [{ to: '/', label: 'Tableau de bord', shortLabel: 'Accueil', icon: LayoutDashboard }],
  },
  {
    label: 'Scolarité',
    items: [
      { to: '/students', label: 'Élèves', shortLabel: 'Élèves', icon: GraduationCap, permission: 'students:read' },
      { to: '/teachers', label: 'Enseignants', shortLabel: 'Profs', icon: BookUser, permission: 'teachers:read' },
      { to: '/guardians', label: 'Parents & Tuteurs', shortLabel: 'Parents', icon: HeartHandshake, permission: 'guardians:read' },
      { to: '/classes', label: 'Classes & Niveaux', shortLabel: 'Classes', icon: Layers, permission: 'classes:read' },
      { to: '/subjects', label: 'Matières', shortLabel: 'Matières', icon: BookOpen, permission: 'subjects:read' },
      { to: '/academic-years', label: 'Années scolaires', shortLabel: 'Années', icon: CalendarRange, permission: 'academic_years:read' },
    ],
  },
  {
    label: 'Pédagogie',
    items: [
      { to: '/timetable', label: 'Emplois du temps', shortLabel: 'Horaires', icon: CalendarClock, permission: 'timetables:read' },
      { to: '/grades', label: 'Notes et évaluations', shortLabel: 'Notes', icon: ClipboardList, permission: 'grades:read' },
      { to: '/report-cards', label: 'Bulletins scolaires', shortLabel: 'Bulletins', icon: FileText, permission: 'report_cards:read' },
      { to: '/attendance', label: 'Absences et retards', shortLabel: 'Présences', icon: ClipboardCheck, permission: 'attendance:read' },
    ],
  },
  {
    label: 'Administration',
    items: [
      { to: '/users', label: 'Utilisateurs', shortLabel: 'Comptes', icon: Users, permission: 'users:read' },
      { to: '/roles', label: 'Rôles & Permissions', shortLabel: 'Rôles', icon: ShieldCheck, permission: 'roles:read' },
      { to: '/audit', label: 'Journal d’audit', shortLabel: 'Audit', icon: ScrollText, permission: 'audit:read' },
    ],
  },
  {
    label: 'Système',
    items: [
      { to: '/settings', label: 'Paramètres', shortLabel: 'Réglages', icon: Settings, permission: 'settings:read' },
      { to: '/profile', label: 'Mon profil', shortLabel: 'Profil', icon: UserCircle },
    ],
  },
];

const BREADCRUMB_MAP: Record<string, { section: string; page: string }> = {
  '/': { section: 'Pilotage', page: 'Tableau de bord' },
  '/students': { section: 'Scolarité', page: 'Élèves & Inscriptions' },
  '/teachers': { section: 'Scolarité', page: 'Corps enseignant' },
  '/guardians': { section: 'Scolarité', page: 'Parents & Tuteurs' },
  '/classes': { section: 'Scolarité', page: 'Classes, Niveaux & Salles' },
  '/subjects': { section: 'Scolarité', page: 'Matières & Programmes' },
  '/academic-years': { section: 'Scolarité', page: 'Années scolaires' },
  '/timetable': { section: 'Pédagogie', page: 'Emplois du temps' },
  '/grades': { section: 'Pédagogie', page: 'Notes et évaluations' },
  '/report-cards': { section: 'Pédagogie', page: 'Bulletins scolaires' },
  '/attendance': { section: 'Pédagogie', page: 'Absences et retards' },
  '/users': { section: 'Administration', page: 'Gestion des utilisateurs' },
  '/roles': { section: 'Administration', page: 'Rôles & Permissions' },
  '/audit': { section: 'Administration', page: 'Journal d’audit' },
  '/settings': { section: 'Système', page: 'Paramètres de l’établissement' },
  '/profile': { section: 'Système', page: 'Mon profil' },
};

const MOBILE_PRIORITY_ROUTES = ['/', '/attendance', '/students', '/grades', '/timetable', '/profile'];
const SIDEBAR_STORAGE_KEY = 'academia-sidebar-collapsed';

interface PaletteOptionItem {
  id: string;
  href: string;
  section: 'students' | 'teachers' | 'classes' | 'routes';
}

export function AppLayout({
  children,
  title,
  subtitle,
  actions,
  headerAction,
}: {
  children: ReactNode;
  title?: string;
  subtitle?: string;
  actions?: ReactNode;
  headerAction?: ReactNode;
}) {
  const { profile, signOut, hasPermission } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const [activeResultIndex, setActiveResultIndex] = useState(0);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });

  const toggleSidebar = () => {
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
  }, [location.pathname]);

  const canReadSettings = hasPermission('settings:read');
  const canReadYears = hasPermission('academic_years:read');
  const canReadStudents = hasPermission('students:read');
  const canReadTeachers = hasPermission('teachers:read');
  const canReadClasses = hasPermission('classes:read');
  const canReadAttendance = hasPermission('attendance:read') && canReadStudents;
  const canReadEvents = hasPermission('announcements:read');

  const settingsQuery = useQuery({
    queryKey: ['settings'],
    queryFn: () => apiFetch<SchoolSettings>('/settings'),
    enabled: canReadSettings,
    staleTime: 120_000,
  });

  const yearsQuery = useQuery({
    queryKey: ['academic-years'],
    queryFn: () => apiFetch<{ items: AcademicYearItem[] }>('/academic-years'),
    enabled: canReadYears,
    staleTime: 60_000,
  });

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const dailyAttendanceQuery = useQuery({
    queryKey: ['header-attendance-alerts', todayIso],
    queryFn: () => apiFetch<DailyAttendanceSummary>(`/attendance/daily-summary?date=${todayIso}`),
    enabled: canReadAttendance,
    staleTime: 60_000,
  });

  const upcomingEventsQuery = useQuery({
    queryKey: ['header-upcoming-events'],
    queryFn: () => apiFetch<UpcomingEventsResponse>('/events/upcoming?limit=5'),
    enabled: canReadEvents,
    staleTime: 60_000,
  });

  const activeYear = yearsQuery.data?.items.find((y) => y.status === 'ACTIVE');
  const currentTerm = activeYear?.terms.find((t) => t.isCurrent);
  const schoolDisplayName = settingsQuery.data?.schoolName?.trim() || 'Académia';

  const trimmedQuery = paletteQuery.trim();
  const studentSearchQuery = useQuery({
    queryKey: ['palette-students', trimmedQuery],
    queryFn: () =>
      apiFetch<PaginatedResponse<StudentItem>>(
        `/students?search=${encodeURIComponent(trimmedQuery)}&limit=5`
      ),
    enabled: paletteOpen && canReadStudents && trimmedQuery.length >= 2,
  });

  const teacherSearchQuery = useQuery({
    queryKey: ['palette-teachers', trimmedQuery],
    queryFn: () =>
      apiFetch<PaginatedResponse<TeacherItem>>(
        `/teachers?search=${encodeURIComponent(trimmedQuery)}&limit=5`
      ),
    enabled: paletteOpen && canReadTeachers && trimmedQuery.length >= 2,
  });

  const classSearchQuery = useQuery({
    queryKey: ['palette-classes', trimmedQuery],
    queryFn: () =>
      apiFetch<PaginatedResponse<ClassItem>>(
        `/classes?search=${encodeURIComponent(trimmedQuery)}&limit=5`
      ),
    enabled: paletteOpen && canReadClasses && trimmedQuery.length >= 2,
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        if (paletteOpen) setPaletteOpen(false);
        if (mobileMenuOpen) setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [paletteOpen, mobileMenuOpen]);

  const visibleGroups = useMemo(
    () =>
      NAV_GROUPS.map((group) => ({
        ...group,
        items: group.items.filter((item) => !item.permission || hasPermission(item.permission)),
      })).filter((group) => group.items.length > 0),
    [hasPermission]
  );

  const flatVisibleItems = useMemo(() => visibleGroups.flatMap((g) => g.items), [visibleGroups]);
  const filteredRoutes = trimmedQuery
    ? flatVisibleItems.filter((item) =>
        item.label.toLowerCase().includes(trimmedQuery.toLowerCase())
      )
    : flatVisibleItems;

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

  const paletteOptions = useMemo<PaletteOptionItem[]>(() => {
    const list: PaletteOptionItem[] = [];
    if (trimmedQuery.length >= 2) {
      for (const st of studentSearchQuery.data?.items ?? []) {
        list.push({ id: `st-${st.id}`, href: `/students?studentId=${st.id}`, section: 'students' });
      }
      for (const t of teacherSearchQuery.data?.items ?? []) {
        list.push({ id: `tc-${t.id}`, href: `/teachers?teacherId=${t.id}`, section: 'teachers' });
      }
      for (const c of classSearchQuery.data?.items ?? []) {
        list.push({ id: `cl-${c.id}`, href: '/classes', section: 'classes' });
      }
    }
    for (const r of filteredRoutes) {
      list.push({ id: `rt-${r.to}`, href: r.to, section: 'routes' });
    }
    return list;
  }, [
    trimmedQuery,
    studentSearchQuery.data,
    teacherSearchQuery.data,
    classSearchQuery.data,
    filteredRoutes,
  ]);

  useEffect(() => {
    setActiveResultIndex(0);
  }, [paletteQuery, paletteOpen]);

  const breadcrumb = BREADCRUMB_MAP[location.pathname] ?? { section: 'Académia', page: 'Espace' };
  const primaryRoleName = profile?.roles[0]?.name ?? 'Utilisateur';

  const unjustifiedCount = dailyAttendanceQuery.data?.unjustifiedAbsentCount ?? 0;
  const urgentEvents = useMemo(
    () => (upcomingEventsQuery.data?.items ?? []).filter((ev) => ev.isUrgent || ev.isOngoing),
    [upcomingEventsQuery.data]
  );
  const alertsTotalCount = (unjustifiedCount > 0 ? 1 : 0) + urgentEvents.length;

  const openPalette = () => {
    setPaletteQuery('');
    setActiveResultIndex(0);
    setPaletteOpen(true);
  };

  const navigateAndClose = (path: string) => {
    setPaletteOpen(false);
    setPaletteQuery('');
    navigate(path);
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
        navigateAndClose(target.href);
      }
    }
  };

  const isSearchingEntities =
    trimmedQuery.length >= 2 &&
    (studentSearchQuery.isFetching || teacherSearchQuery.isFetching || classSearchQuery.isFetching);

  const renderSidebar = (isMobileDrawer: boolean) => {
    const collapsed = !isMobileDrawer && sidebarCollapsed;
    return (
      <div className="flex flex-col h-full bg-[var(--ui-sidebar)] text-[var(--ui-text)] select-none">
        {/* Top brand lockup */}
        <div
          className={`h-16 flex items-center border-b border-[var(--ui-border)] shrink-0 ${
            collapsed ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          {!collapsed ? (
            <Link
              to="/"
              onClick={() => setMobileMenuOpen(false)}
              className="min-w-0 rounded-lg focus-visible:outline-indigo-500"
            >
              <AcademiaLogo
                size="md"
                title={schoolDisplayName}
                subtitle="Gestion scolaire"
                tone="auto"
              />
            </Link>
          ) : (
            <Link
              to="/"
              title={`${schoolDisplayName} — Tableau de bord`}
              className="flex items-center justify-center rounded-lg hover:opacity-90 transition-opacity"
            >
              <AcademiaLogo size="md" showWordmark={false} tone="auto" />
            </Link>
          )}

          {isMobileDrawer ? (
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Fermer le menu"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)] hover:bg-[var(--ui-surface-subtle)] rounded-lg cursor-pointer"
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
                className="hidden lg:flex items-center justify-center w-7 h-7 text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)] hover:bg-[var(--ui-surface-subtle)] rounded-md transition-colors cursor-pointer shrink-0"
              >
                <PanelLeftClose className="w-4 h-4" />
              </button>
            )
          )}
        </div>

        {/* Categorized Navigation */}
        <nav
          className={`flex-1 py-4 space-y-5 overflow-y-auto overscroll-contain ${
            collapsed ? 'px-2.5' : 'px-3'
          }`}
          aria-label="Navigation principale"
        >
          {visibleGroups.map((group) => (
            <div key={group.label}>
              {!collapsed ? (
                <p className="px-2.5 mb-1.5 text-[11px] font-semibold tracking-[0.04em] text-[var(--ui-text-secondary)]">
                  {group.label}
                </p>
              ) : (
                <div className="mx-2 mb-2 border-t border-[var(--ui-border)]" aria-hidden="true" />
              )}
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive =
                    item.to === '/'
                      ? location.pathname === '/'
                      : location.pathname.startsWith(item.to);

                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      title={collapsed ? item.label : undefined}
                      aria-label={collapsed ? item.label : undefined}
                      onClick={() => setMobileMenuOpen(false)}
                      className={`group flex items-center rounded-lg text-[13.5px] transition-colors whitespace-nowrap ${
                        collapsed
                          ? 'justify-center p-2.5'
                          : 'justify-between gap-2.5 px-2.5 py-2 min-h-[40px] lg:min-h-0'
                      } ${
                        isActive
                          ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-semibold'
                          : 'font-medium text-[var(--ui-text-secondary)] hover:bg-[var(--ui-surface-subtle)] hover:text-[var(--ui-text)]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon
                          className={`w-4 h-4 shrink-0 transition-colors ${
                            isActive
                              ? 'text-indigo-600 dark:text-indigo-400'
                              : 'text-[var(--ui-text-secondary)] group-hover:text-[var(--ui-text)]'
                          }`}
                        />
                        {!collapsed && <span className="truncate">{item.label}</span>}
                      </span>
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Bottom user profile & collapse trigger */}
        <div className={`border-t border-[var(--ui-border)] shrink-0 ${collapsed ? 'p-2.5 space-y-2' : 'p-3 space-y-2'}`}>
          {collapsed && (
            <button
              type="button"
              onClick={toggleSidebar}
              aria-label="Déplier la barre latérale"
              title="Déplier la barre latérale"
              className="w-full flex items-center justify-center p-2 text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)] hover:bg-[var(--ui-surface-subtle)] rounded-lg transition-colors cursor-pointer"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
          )}

          <Link
            to="/profile"
            onClick={() => setMobileMenuOpen(false)}
            title={collapsed ? `${profile?.firstName ?? ''} ${profile?.lastName ?? ''} (${primaryRoleName})` : undefined}
            className={`flex items-center rounded-lg hover:bg-[var(--ui-surface-subtle)] transition-colors ${
              collapsed ? 'justify-center p-1.5' : 'gap-2.5 p-2'
            }`}
          >
            <Avatar
              src={profile?.avatarUrl}
              firstName={profile?.firstName}
              lastName={profile?.lastName}
              size="sm"
            />
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold text-[var(--ui-text)] truncate leading-tight">
                  {profile?.firstName} {profile?.lastName}
                </p>
                <p className="text-[11px] text-[var(--ui-text-secondary)] truncate mt-0.5">
                  {primaryRoleName}
                </p>
              </div>
            )}
          </Link>

          <button
            type="button"
            onClick={() => signOut()}
            title={collapsed ? 'Se déconnecter' : undefined}
            aria-label="Se déconnecter"
            className="w-full flex items-center justify-center gap-2 min-h-[36px] px-3 py-1.5 text-xs font-medium text-[var(--ui-text-secondary)] hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50/70 dark:hover:bg-red-950/30 border border-[var(--ui-border)] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            {!collapsed && <span>Se déconnecter</span>}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen flex bg-[var(--ui-canvas)] text-[var(--ui-text)]">
      {/* Desktop Sticky Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 border-r border-[var(--ui-border)] transition-[width] duration-200 ease-out ${
          sidebarCollapsed ? 'w-[72px]' : 'w-[256px]'
        }`}
      >
        <div className="sticky top-0 h-screen">{renderSidebar(false)}</div>
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-[2px] animate-fade-in"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <div className="relative w-72 max-w-[85vw] h-[100dvh] z-10 shadow-2xl border-r border-[var(--ui-border)]">
            {renderSidebar(true)}
          </div>
        </div>
      )}

      {/* Main Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 lg:h-16 bg-[var(--ui-surface)]/92 backdrop-blur-md border-b border-[var(--ui-border)] px-3.5 sm:px-6 lg:px-8 flex items-center justify-between gap-3 sticky top-0 z-30">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Ouvrir le menu"
              className="lg:hidden min-h-[40px] min-w-[40px] -ml-1.5 flex items-center justify-center text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)] rounded-lg cursor-pointer shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>

            <Breadcrumb
              items={[
                { label: breadcrumb.section, to: '/' },
                { label: breadcrumb.page },
              ]}
            />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {canReadYears && activeYear && (
              <Link
                to="/academic-years"
                className="hidden md:inline-flex items-center gap-1.5 text-xs text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)] pr-3 mr-0.5 border-r border-[var(--ui-border)] whitespace-nowrap transition-colors"
              >
                <span className="font-mono font-semibold text-[var(--ui-text)] tabular-nums">
                  {activeYear.name}
                </span>
                {currentTerm && (
                  <>
                    <span className="opacity-50">·</span>
                    <span>{currentTerm.name}</span>
                  </>
                )}
              </Link>
            )}

            {/* Global Search Trigger */}
            <button
              type="button"
              onClick={openPalette}
              className="inline-flex items-center justify-center gap-2 min-h-[36px] px-2.5 sm:px-3 py-1.5 text-xs text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)] bg-[var(--ui-surface)] hover:bg-[var(--ui-surface-subtle)] border border-[var(--ui-border)] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              aria-label="Recherche globale"
            >
              <Search className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Rechercher...</span>
              <kbd className="hidden sm:inline-flex items-center gap-0.5 text-[10px] font-mono text-[var(--ui-text-secondary)] pl-1.5 border-l border-[var(--ui-border)]">
                <Command className="w-2.5 h-2.5" />K
              </kbd>
            </button>

            {/* Real Alerts & Upcoming Events Popover */}
            {(canReadAttendance || canReadEvents) && (
              <Dropdown
                align="right"
                widthClass="w-80"
                trigger={({ toggle }) => (
                  <button
                    type="button"
                    onClick={toggle}
                    aria-label="Alertes et événements réels"
                    title="Alertes et échéances"
                    className="relative inline-flex items-center justify-center min-h-[36px] min-w-[36px] p-1.5 text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)] bg-[var(--ui-surface)] hover:bg-[var(--ui-surface-subtle)] border border-[var(--ui-border)] rounded-lg transition-colors cursor-pointer shrink-0"
                  >
                    <Bell className="w-4 h-4" />
                    {alertsTotalCount > 0 && (
                      <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-indigo-600 text-white text-[10px] font-mono font-semibold flex items-center justify-center tabular-nums">
                        {alertsTotalCount}
                      </span>
                    )}
                  </button>
                )}
              >
                {({ close }) => (
                  <div className="p-3 space-y-2.5">
                    <div className="flex items-center justify-between border-b border-[var(--ui-border-subtle)] pb-2">
                      <p className="text-xs font-semibold text-[var(--ui-text)]">
                        Alertes &amp; Échéances
                      </p>
                      <span className="text-[11px] font-mono text-[var(--ui-text-secondary)] tabular-nums">
                        {alertsTotalCount} actif(s)
                      </span>
                    </div>

                    {alertsTotalCount === 0 ? (
                      <p className="py-4 text-center text-xs text-[var(--ui-text-secondary)]">
                        Aucune absence non justifiée ni échéance urgente aujourd’hui.
                      </p>
                    ) : (
                      <div className="space-y-2 max-h-72 overflow-y-auto">
                        {canReadAttendance && unjustifiedCount > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              close();
                              navigate('/attendance');
                            }}
                            className="w-full flex items-start gap-2.5 p-2.5 rounded-lg bg-amber-50/80 dark:bg-amber-950/35 border border-amber-200/80 dark:border-amber-800/60 text-left hover:opacity-90 transition-opacity cursor-pointer"
                          >
                            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-[var(--ui-text)]">
                                {unjustifiedCount} absence(s) non justifiée(s)
                              </p>
                              <p className="text-[11px] text-[var(--ui-text-secondary)] mt-0.5">
                                Enregistrées aujourd’hui — ouvrir le suivi des présences
                              </p>
                            </div>
                          </button>
                        )}

                        {urgentEvents.map((ev) => (
                          <button
                            key={ev.id}
                            type="button"
                            onClick={() => {
                              close();
                              navigate('/');
                            }}
                            className="w-full flex items-start gap-2.5 p-2.5 rounded-lg bg-[var(--ui-surface-subtle)]/70 hover:bg-[var(--ui-surface-subtle)] text-left transition-colors cursor-pointer"
                          >
                            <Calendar className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-[var(--ui-text)] truncate">
                                {ev.title}
                              </p>
                              <p className="text-[11px] text-[var(--ui-text-secondary)] mt-0.5 font-mono tabular-nums">
                                {ev.startDate}
                                {ev.location ? ` · ${ev.location}` : ''}
                              </p>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </Dropdown>
            )}

            <PaletteSwitcher compact />
            <PWAInstallButton compact />

            {!title && headerAction && (
              <div className="hidden sm:flex items-center gap-2 shrink-0">{headerAction}</div>
            )}

            {/* User quick menu */}
            <Dropdown
              align="right"
              widthClass="w-56"
              trigger={({ toggle }) => (
                <button
                  type="button"
                  onClick={toggle}
                  aria-label="Menu utilisateur"
                  className="hidden sm:inline-flex items-center gap-2 p-1 rounded-lg hover:bg-[var(--ui-surface-subtle)] transition-colors cursor-pointer"
                >
                  <Avatar
                    src={profile?.avatarUrl}
                    firstName={profile?.firstName}
                    lastName={profile?.lastName}
                    size="sm"
                  />
                </button>
              )}
            >
              {({ close }) => (
                <>
                  <div className="px-3 py-2 border-b border-[var(--ui-border-subtle)]">
                    <p className="text-xs font-semibold text-[var(--ui-text)] truncate">
                      {profile?.firstName} {profile?.lastName}
                    </p>
                    <p className="text-[11px] text-[var(--ui-text-secondary)] truncate">
                      {profile?.email}
                    </p>
                  </div>
                  <div className="py-1">
                    <DropdownItem
                      icon={<UserCircle className="w-3.5 h-3.5" />}
                      onClick={() => {
                        close();
                        navigate('/profile');
                      }}
                    >
                      Mon profil
                    </DropdownItem>
                    {canReadSettings && (
                      <DropdownItem
                        icon={<Settings className="w-3.5 h-3.5" />}
                        onClick={() => {
                          close();
                          navigate('/settings');
                        }}
                      >
                        Paramètres
                      </DropdownItem>
                    )}
                  </div>
                  <div className="border-t border-[var(--ui-border-subtle)] pt-1">
                    <DropdownItem
                      danger
                      icon={<LogOut className="w-3.5 h-3.5" />}
                      onClick={() => {
                        close();
                        void signOut();
                      }}
                    >
                      Se déconnecter
                    </DropdownItem>
                  </div>
                </>
              )}
            </Dropdown>
          </div>
        </header>

        <main className="flex-1 px-4 py-5 sm:p-6 lg:p-8 pb-24 lg:pb-10 max-w-[1440px] w-full mx-auto">
          {title ? (
            <div className="mb-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4 print:hidden">
              <div className="min-w-0 space-y-1">
                <h1 className="text-xl sm:text-2xl font-display font-bold tracking-tight text-[var(--ui-text)]">
                  {title}
                </h1>
                {subtitle && (
                  <p className="text-sm text-[var(--ui-text-secondary)]">{subtitle}</p>
                )}
              </div>
              {(actions || headerAction) && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {actions ?? headerAction}
                </div>
              )}
            </div>
          ) : (
            headerAction && (
              <div className="sm:hidden mb-4 flex flex-wrap items-center justify-end gap-2 print:hidden">
                {headerAction}
              </div>
            )
          )}
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Accès rapide mobile"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-[var(--ui-surface)]/95 backdrop-blur-md border-t border-[var(--ui-border)] pb-[env(safe-area-inset-bottom)]"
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
                    : 'text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)]'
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
            className="flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)] cursor-pointer px-1"
            aria-label="Tout le menu"
          >
            <Menu className="w-4 h-4 shrink-0" />
            <span>Menu</span>
          </button>
        </div>
      </nav>

      {/* Command Palette (Ctrl+K / Cmd+K) */}
      {paletteOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center pt-[max(1rem,8vh)] px-3 sm:px-4 bg-slate-950/60 backdrop-blur-[2px] animate-fade-in"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPaletteOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Recherche globale"
            className="w-full max-w-xl bg-[var(--ui-surface)] border border-[var(--ui-border)] rounded-2xl shadow-2xl overflow-hidden animate-slide-up"
          >
            <div className="flex items-center gap-3 px-4 py-3.5 border-b border-[var(--ui-border)]">
              <Search className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <input
                type="search"
                autoFocus
                value={paletteQuery}
                onChange={(e) => setPaletteQuery(e.target.value)}
                onKeyDown={handlePaletteKeyDown}
                placeholder="Rechercher un élève, un enseignant, une classe ou une page..."
                className="flex-1 bg-transparent text-sm text-[var(--ui-text)] placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setPaletteOpen(false)}
                className="text-[11px] font-mono text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)] px-2 py-1 bg-[var(--ui-surface-subtle)] border border-[var(--ui-border)] rounded-md cursor-pointer"
              >
                Échap
              </button>
            </div>

            <div className="max-h-[65dvh] overflow-y-auto divide-y divide-[var(--ui-border-subtle)] overscroll-contain">
              {isSearchingEntities && (
                <p className="px-4 py-2.5 text-xs font-mono text-[var(--ui-text-secondary)]">
                  Recherche dans la base...
                </p>
              )}

              {trimmedQuery.length >= 2 &&
                studentSearchQuery.data &&
                studentSearchQuery.data.items.length > 0 && (
                  <div className="p-2">
                    <p className="px-2.5 py-1 text-[11px] font-semibold text-[var(--ui-text-secondary)]">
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
                          className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-sm rounded-lg cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-900 dark:text-indigo-100'
                              : 'hover:bg-[var(--ui-surface-subtle)]'
                          }`}
                        >
                          <div className="min-w-0 truncate">
                            <span className="font-medium text-[var(--ui-text)]">
                              {st.lastName} {st.firstName}
                            </span>
                            <span className="ml-2 font-mono text-xs text-[var(--ui-text-secondary)]">
                              {st.matricule}
                            </span>
                          </div>
                          <span className="text-xs text-[var(--ui-text-secondary)] shrink-0">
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
                    <p className="px-2.5 py-1 text-[11px] font-semibold text-[var(--ui-text-secondary)]">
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
                          className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-sm rounded-lg cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-900 dark:text-indigo-100'
                              : 'hover:bg-[var(--ui-surface-subtle)]'
                          }`}
                        >
                          <div className="min-w-0 truncate">
                            <span className="font-medium text-[var(--ui-text)]">
                              {t.lastName} {t.firstName}
                            </span>
                            <span className="ml-2 font-mono text-xs text-[var(--ui-text-secondary)]">
                              {t.employeeCode}
                            </span>
                          </div>
                          <span className="text-xs text-[var(--ui-text-secondary)] shrink-0">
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
                    <p className="px-2.5 py-1 text-[11px] font-semibold text-[var(--ui-text-secondary)]">
                      Classes
                    </p>
                    {classSearchQuery.data.items.map((c) => {
                      const idx = paletteOptions.findIndex((o) => o.id === `cl-${c.id}`);
                      const isSelected = idx === activeResultIndex;
                      return (
                        <button
                          key={`cl-${c.id}`}
                          type="button"
                          onMouseEnter={() => idx >= 0 && setActiveResultIndex(idx)}
                          onClick={() => navigateAndClose('/classes')}
                          className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-sm rounded-lg cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-900 dark:text-indigo-100'
                              : 'hover:bg-[var(--ui-surface-subtle)]'
                          }`}
                        >
                          <span className="font-medium text-[var(--ui-text)]">{c.name}</span>
                          <span className="text-xs text-[var(--ui-text-secondary)] tabular-nums">
                            {c.levelName} · {c.enrolledCount}/{c.capacity} élèves
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

              <div className="p-2">
                <p className="px-2.5 py-1 text-[11px] font-semibold text-[var(--ui-text-secondary)]">
                  Navigation directe
                </p>
                {filteredRoutes.length === 0 ? (
                  <p className="px-3 py-4 text-xs text-[var(--ui-text-secondary)] text-center">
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
                        className={`w-full flex items-center justify-between px-3 py-2 text-sm rounded-lg cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-200 font-medium'
                            : 'text-[var(--ui-text)] hover:bg-[var(--ui-surface-subtle)]'
                        }`}
                      >
                        <span className="flex items-center gap-2.5">
                          <Icon
                            className={`w-4 h-4 ${
                              isSelected
                                ? 'text-indigo-600 dark:text-indigo-400'
                                : 'text-[var(--ui-text-secondary)]'
                            }`}
                          />
                          {item.label}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 text-[var(--ui-text-secondary)]" />
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            <div className="hidden sm:flex items-center justify-between px-4 py-2.5 border-t border-[var(--ui-border)] bg-[var(--ui-surface-subtle)]/60 text-[11px] text-[var(--ui-text-secondary)]">
              <span>Utilisez ↑ ↓ pour naviguer, Entrée pour ouvrir</span>
              <span className="font-mono tabular-nums">{paletteOptions.length} résultat(s)</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
