import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeftRight,
  ArrowRight,
  BookOpen,
  BookUser,
  Building2,
  CalendarClock,
  CalendarRange,
  ChevronRight,
  ClipboardList,
  Command,
  FileText,
  GraduationCap,
  HeartHandshake,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  ScrollText,
  Search,
  ShieldCheck,
  Sun,
  UserCircle,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.tsx';
import { useTheme } from '../../context/ThemeContext.tsx';
import { apiFetch } from '../../services/apiClient.ts';
import { getPendingCountForSchool } from '../../services/syncQueue.ts';
import { sanitizeImageSrc } from '../../utils/safeUrl.ts';
import { AcademiaLogo } from '../brand/AcademiaLogo.tsx';
import { PWAInstallButton } from '../pwa/PWAInstallButton.tsx';
import { SyncStatusControl } from '../pwa/SyncStatusControl.tsx';
import type {
  AcademicYearItem,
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
  label: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Pilotage',
    items: [
      { to: '/', label: 'Tableau de bord', shortLabel: 'Accueil', icon: LayoutDashboard },
    ],
  },
  {
    label: 'Scolarité',
    items: [
      { to: '/academic-years', label: 'Années scolaires', shortLabel: 'Années', icon: CalendarRange, permission: 'academic_years:read' },
      { to: '/classes', label: 'Classes & Niveaux', shortLabel: 'Classes', icon: Layers, permission: 'classes:read' },
      { to: '/students', label: 'Élèves', shortLabel: 'Élèves', icon: GraduationCap, permission: 'students:read' },
      { to: '/teachers', label: 'Enseignants', shortLabel: 'Profs', icon: BookUser, permission: 'teachers:read' },
      { to: '/guardians', label: 'Parents & Tuteurs', shortLabel: 'Parents', icon: HeartHandshake, permission: 'guardians:read' },
    ],
  },
  {
    label: 'Pédagogie',
    items: [
      { to: '/subjects', label: 'Matières & Programmes', shortLabel: 'Matières', icon: BookOpen, permission: 'subjects:read' },
      { to: '/timetable', label: 'Emplois du temps', shortLabel: 'Horaires', icon: CalendarClock, permission: 'timetables:read' },
      { to: '/grades', label: 'Évaluations & Notes', shortLabel: 'Notes', icon: ClipboardList, permission: 'grades:read' },
      { to: '/report-cards', label: 'Bulletins scolaires', shortLabel: 'Bulletins', icon: FileText, permission: 'report_cards:read' },
    ],
  },
  {
    label: 'Administration',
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
  '/academic-years': { section: 'Scolarité', page: 'Années scolaires & Périodes' },
  '/classes': { section: 'Scolarité', page: 'Niveaux, Salles & Classes' },
  '/students': { section: 'Scolarité', page: 'Élèves & Inscriptions' },
  '/teachers': { section: 'Scolarité', page: 'Corps enseignant' },
  '/guardians': { section: 'Scolarité', page: 'Parents & Responsables légaux' },
  '/subjects': { section: 'Pédagogie', page: 'Matières, Coefficients & Programmes' },
  '/timetable': { section: 'Pédagogie', page: 'Emplois du temps hebdomadaires' },
  '/grades': { section: 'Pédagogie', page: 'Évaluations, Notes & Moyennes' },
  '/report-cards': { section: 'Pédagogie', page: 'Bulletins scolaires (PDF & Word)' },
  '/users': { section: 'Administration', page: 'Utilisateurs' },
  '/roles': { section: 'Administration', page: 'Rôles & Permissions' },
  '/audit': { section: 'Sécurité', page: 'Journal d’audit' },
  '/settings': { section: 'Configuration', page: 'Établissement' },
  '/profile': { section: 'Compte', page: 'Mon profil' },
};

const MOBILE_PRIORITY_ROUTES = ['/', '/timetable', '/students', '/grades', '/classes', '/report-cards', '/profile'];
const SIDEBAR_STORAGE_KEY = 'academia-sidebar-collapsed';

interface PaletteOption {
  id: string;
  href: string;
  section: 'students' | 'teachers' | 'classes' | 'routes';
}

export function AppLayout({
  children,
  headerAction,
}: {
  children: ReactNode;
  headerAction?: ReactNode;
}) {
  const { profile, school, isSchoolSession, switchSchool, signOut, hasPermission } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const [activeResultIndex, setActiveResultIndex] = useState(0);
  const [confirmSwitchOpen, setConfirmSwitchOpen] = useState(false);
  const [pendingSwitchCount, setPendingSwitchCount] = useState(0);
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

  const canReadYears = hasPermission('academic_years:read');
  const canReadStudents = hasPermission('students:read');
  const canReadTeachers = hasPermission('teachers:read');
  const canReadClasses = hasPermission('classes:read');

  const yearsQuery = useQuery({
    queryKey: ['academic-years'],
    queryFn: () => apiFetch<{ items: AcademicYearItem[] }>('/academic-years'),
    enabled: canReadYears,
    staleTime: 60_000,
  });

  const activeYear = yearsQuery.data?.items.find((y) => y.status === 'ACTIVE');
  const currentTerm = activeYear?.terms.find((t) => t.isCurrent);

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

  const visibleGroups = NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => !item.permission || hasPermission(item.permission)),
  })).filter((group) => group.items.length > 0);

  const flatVisibleItems = visibleGroups.flatMap((g) => g.items);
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

  const paletteOptions = useMemo<PaletteOption[]>(() => {
    const list: PaletteOption[] = [];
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
      <div className="flex flex-col h-full bg-[#11151D] dark:bg-[#080B10] text-slate-300 select-none">
        <div
          className={`h-16 flex items-center border-b border-white/[0.07] shrink-0 ${
            collapsed ? 'justify-center px-2' : 'justify-between px-4 sm:px-5'
          }`}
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
                tone="dark-surface"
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
                tone="dark-surface"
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
              className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-400 hover:text-white rounded-lg cursor-pointer"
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
                className="hidden lg:flex items-center justify-center w-8 h-8 text-slate-400 hover:text-white hover:bg-white/[0.06] rounded-lg transition-colors cursor-pointer"
              >
                <PanelLeftClose className="w-4 h-4" />
              </button>
            )
          )}
        </div>

        <nav
          className={`flex-1 py-5 space-y-6 overflow-y-auto overscroll-contain ${
            collapsed ? 'px-2.5' : 'px-3.5'
          }`}
          aria-label="Navigation principale"
        >
          {visibleGroups.map((group) => (
            <div key={group.label}>
              {!collapsed ? (
                <p className="px-3 mb-2 text-[10px] font-mono font-semibold tracking-[0.14em] text-slate-500 uppercase">
                  {group.label}
                </p>
              ) : (
                <div className="mx-2 mb-2 border-t border-white/[0.08]" aria-hidden="true" />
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
                      className={`group flex items-center rounded-lg text-[13.5px] font-medium transition-all whitespace-nowrap ${
                        collapsed
                          ? 'justify-center p-2.5'
                          : 'justify-between gap-2.5 px-3 py-2.5 lg:py-2 min-h-[44px] lg:min-h-0'
                      } ${
                        isActive
                          ? 'bg-indigo-600/20 text-white ring-1 ring-inset ring-indigo-400/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
                          : 'text-slate-300/90 hover:bg-white/[0.05] hover:text-white'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon
                          className={`w-4 h-4 shrink-0 transition-colors ${
                            isActive
                              ? 'text-indigo-400'
                              : 'text-slate-400 group-hover:text-slate-200'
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
            </div>
          ))}
        </nav>

        <div className={`border-t border-white/[0.07] shrink-0 ${collapsed ? 'p-2.5 space-y-2' : 'p-3.5'}`}>
          {collapsed && (
            <button
              type="button"
              onClick={toggleSidebar}
              aria-label="Déplier la barre latérale"
              title="Déplier la barre latérale"
              className="w-full flex items-center justify-center p-2 text-slate-400 hover:text-white hover:bg-white/[0.06] rounded-lg transition-colors cursor-pointer"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
          )}

          <div
            className={`flex items-center rounded-xl bg-white/[0.03] border border-white/[0.06] ${
              collapsed ? 'justify-center p-1.5' : 'gap-2.5 p-2.5 mb-2.5'
            }`}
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
                className="w-8 h-8 rounded-lg bg-indigo-600/25 border border-indigo-400/30 text-indigo-200 flex items-center justify-center text-xs font-mono font-semibold shrink-0"
              >
                {profile?.firstName?.[0] ?? 'A'}
                {profile?.lastName?.[0] ?? 'C'}
              </div>
            )}
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-medium text-white truncate leading-tight">
                  {school ? school.name : `${profile?.firstName ?? ''} ${profile?.lastName ?? ''}`}
                </p>
                <p className="text-[11px] text-slate-400 truncate mt-0.5">
                  {school ? `${profile?.firstName ?? ''} ${profile?.lastName ?? ''} · ${primaryRoleName}` : primaryRoleName}
                </p>
              </div>
            )}
          </div>

          {isSchoolSession && (
            <button
              type="button"
              onClick={() => {
                const pending = getPendingCountForSchool(school?.id ?? null);
                if (pending > 0) {
                  setPendingSwitchCount(pending);
                  setConfirmSwitchOpen(true);
                } else {
                  void switchSchool();
                }
              }}
              title={collapsed ? 'Changer d’école' : undefined}
              aria-label="Changer d’école"
              className="w-full mb-1.5 flex items-center justify-center gap-2 min-h-[38px] lg:min-h-0 px-3 py-1.5 text-xs font-medium text-indigo-200 bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-400/25 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
              {!collapsed && <span>Changer d’école</span>}
            </button>
          )}

          <button
            type="button"
            onClick={() => signOut()}
            title={collapsed ? 'Se déconnecter' : undefined}
            aria-label="Se déconnecter"
            className="w-full flex items-center justify-center gap-2 min-h-[40px] lg:min-h-0 px-3 py-2 text-xs font-medium text-slate-300 bg-white/[0.04] hover:bg-white/[0.09] hover:text-white border border-white/[0.08] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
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

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            {canReadYears && activeYear && (
              <Link
                to="/academic-years"
                className="hidden md:inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white pr-3 mr-0.5 border-r border-[#E5E2D9] dark:border-[#232B3B] whitespace-nowrap transition-colors"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-amber-600 dark:bg-amber-400 shrink-0" aria-hidden="true" />
                <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                  {activeYear.name}
                </span>
                {currentTerm && (
                  <>
                    <span className="text-slate-300 dark:text-slate-600">·</span>
                    <span>{currentTerm.name}</span>
                  </>
                )}
              </Link>
            )}

            <button
              type="button"
              onClick={openPalette}
              className="inline-flex items-center justify-center gap-2 min-h-[38px] sm:min-h-0 px-2.5 sm:px-3 py-1.5 text-xs text-slate-600 dark:text-slate-300 bg-white dark:bg-[#151B26] hover:bg-[#F0EEE8] dark:hover:bg-[#1C2331] border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg transition-colors cursor-pointer whitespace-nowrap shadow-[0_1px_1px_rgba(0,0,0,0.02)]"
              aria-label="Recherche rapide"
            >
              <Search className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
              <span className="hidden sm:inline">Rechercher...</span>
              <kbd className="hidden sm:inline-flex items-center gap-0.5 text-[10px] font-mono text-slate-500 dark:text-slate-400 pl-1.5 border-l border-[#E5E2D9] dark:border-[#252E3F]">
                <Command className="w-2.5 h-2.5" />K
              </kbd>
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
              <span className="hidden md:inline">{isDark ? 'Clair' : 'Sombre'}</span>
            </button>

            <SyncStatusControl />

            <PWAInstallButton compact />

            {headerAction && (
              <div className="hidden sm:flex items-center gap-2 shrink-0">{headerAction}</div>
            )}
          </div>
        </header>

        <main className="flex-1 px-3.5 py-5 sm:p-6 lg:p-8 pb-24 lg:pb-10 max-w-[1440px] w-full mx-auto">
          {headerAction && (
            <div className="sm:hidden mb-4 flex flex-wrap items-center justify-end gap-2">
              {headerAction}
            </div>
          )}
          {children}
        </main>
      </div>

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

      {/* Palette de recherche globale (Ctrl+K / Cmd+K) */}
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
                placeholder="Rechercher un élève, un enseignant, une classe ou une page..."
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
                          className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 sm:py-2 text-left text-sm rounded-lg cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-950 dark:text-indigo-100'
                              : 'hover:bg-[#F7F6F2] dark:hover:bg-[#181F2C]'
                          }`}
                        >
                          <span className="font-medium text-slate-900 dark:text-slate-100">{c.name}</span>
                          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                            {c.levelName} · {c.enrolledCount}/{c.capacity} élèves
                          </span>
                        </button>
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
              <span>Utilisez ↑ ↓ pour naviguer, Entrée pour ouvrir</span>
              <span className="font-mono">{paletteOptions.length} résultat(s)</span>
            </div>
          </div>
        </div>
      )}

      {confirmSwitchOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center px-4 bg-slate-950/65 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirmSwitchOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Changer d’école"
            className="w-full max-w-md bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-2xl p-6 shadow-2xl space-y-4"
          >
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Modifications en attente de synchronisation
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {pendingSwitchCount} modification{pendingSwitchCount > 1 ? 's' : ''} de cette école
              {pendingSwitchCount > 1 ? ' sont' : ' est'} encore en attente. Elles seront
              conservées et envoyées lorsque vous rouvrirez cette école avec Internet.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmSwitchOpen(false)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmSwitchOpen(false);
                  void switchSchool();
                }}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg cursor-pointer"
              >
                Changer d’école quand même
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
