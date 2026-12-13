import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  ArrowUpRight,
  BookUser,
  CalendarRange,
  GraduationCap,
  HeartHandshake,
  Layers,
  Users,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AppLayout } from '../../components/layout/AppLayout.tsx';
import { ErrorBanner } from '../../components/ui/States.tsx';
import { useAuth } from '../../context/AuthContext.tsx';
import { useTheme } from '../../context/ThemeContext.tsx';
import { apiFetch } from '../../services/apiClient.ts';
import type {
  AcademicYearItem,
  AuditLogItem,
  ClassItem,
  GuardianItem,
  PaginatedResponse,
  RoleWithPermissions,
  SchoolSettings,
  StudentItem,
  TeacherItem,
  UserProfile,
} from '../../types/api.ts';
import {
  buildClassEnrollmentChartData,
  buildTeacherDistributionData,
  computeCapacitySummary,
  type ClassEnrollmentChartPoint,
} from './dashboardMetrics.ts';
import { DailyAttendanceModule } from './DailyAttendanceModule.tsx';
import { DashboardAnalyticsCharts } from './DashboardAnalyticsCharts.tsx';
import { UpcomingEventsModule } from './UpcomingEventsModule.tsx';
import {
  ChartScrollContainer,
  ChartTooltipCard,
  getChartTheme,
} from './ChartPrimitives.tsx';

function CapacityRing({ percentage }: { percentage: number }) {
  const clamped = Math.max(0, Math.min(100, percentage));
  const radius = 16;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <svg viewBox="0 0 40 40" className="w-10 h-10 shrink-0 -rotate-90" aria-hidden="true">
      <circle
        cx="20"
        cy="20"
        r={radius}
        fill="none"
        className="stroke-[#EAE7DF] dark:stroke-[#232B3B]"
        strokeWidth="3.5"
      />
      <circle
        cx="20"
        cy="20"
        r={radius}
        fill="none"
        className="stroke-indigo-600 dark:stroke-indigo-400 transition-all duration-500"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={offset}
      />
    </svg>
  );
}

export function DashboardPage() {
  const { profile, hasPermission } = useAuth();
  const { isDark } = useTheme();
  const canReadUsers = hasPermission('users:read');
  const canReadRoles = hasPermission('roles:read');
  const canReadAudit = hasPermission('audit:read');
  const canReadSettings = hasPermission('settings:read');
  const canReadYears = hasPermission('academic_years:read');
  const canReadClasses = hasPermission('classes:read');
  const canReadStudents = hasPermission('students:read');
  const canReadTeachers = hasPermission('teachers:read');
  const canReadGuardians = hasPermission('guardians:read');
  const canReadAttendance = hasPermission('attendance:read');
  const canReadGrades = hasPermission('grades:read');

  const [selectedYearId, setSelectedYearId] = useState<number | null>(null);
  const [teacherChartMode, setTeacherChartMode] = useState<'specialty' | 'contract'>('specialty');
  const [hoveredTeacherKey, setHoveredTeacherKey] = useState<string | null>(null);
  const chartTheme = getChartTheme(isDark);

  const usersQuery = useQuery({
    queryKey: ['dashboard-users-count'],
    queryFn: () => apiFetch<PaginatedResponse<UserProfile>>('/users?page=1&limit=1'),
    enabled: canReadUsers,
  });

  const studentsQuery = useQuery({
    queryKey: ['dashboard-students-count'],
    queryFn: () => apiFetch<PaginatedResponse<StudentItem>>('/students?page=1&limit=1'),
    enabled: canReadStudents,
  });

  const teachersQuery = useQuery({
    queryKey: ['dashboard-teachers-analytics'],
    queryFn: () => apiFetch<PaginatedResponse<TeacherItem>>('/teachers?page=1&limit=100'),
    enabled: canReadTeachers,
  });

  const guardiansQuery = useQuery({
    queryKey: ['dashboard-guardians-count'],
    queryFn: () => apiFetch<PaginatedResponse<GuardianItem>>('/guardians?page=1&limit=1'),
    enabled: canReadGuardians,
  });

  const rolesQuery = useQuery({
    queryKey: ['roles'],
    queryFn: () => apiFetch<{ items: RoleWithPermissions[] }>('/roles'),
    enabled: canReadRoles,
  });

  const auditQuery = useQuery({
    queryKey: ['dashboard-audit-recent'],
    queryFn: () => apiFetch<PaginatedResponse<AuditLogItem>>('/audit-logs?page=1&limit=5'),
    enabled: canReadAudit,
  });

  const settingsQuery = useQuery({
    queryKey: ['settings'],
    queryFn: () => apiFetch<SchoolSettings>('/settings'),
    enabled: canReadSettings,
  });

  const yearsQuery = useQuery({
    queryKey: ['academic-years'],
    queryFn: () => apiFetch<{ items: AcademicYearItem[] }>('/academic-years'),
    enabled: canReadYears,
  });

  const classesQuery = useQuery({
    queryKey: ['dashboard-classes-analytics'],
    queryFn: () => apiFetch<PaginatedResponse<ClassItem>>('/classes?page=1&limit=100'),
    enabled: canReadClasses,
  });

  const activeYear = yearsQuery.data?.items.find((y) => y.status === 'ACTIVE');
  const currentTerm = activeYear?.terms.find((t) => t.isCurrent);

  // Default class chart filter to active academic year once loaded
  useEffect(() => {
    if (selectedYearId === null && activeYear) {
      setSelectedYearId(activeYear.id);
    }
  }, [activeYear, selectedYearId]);

  const effectiveYearId = selectedYearId === 0 ? null : selectedYearId;
  const classChartData = buildClassEnrollmentChartData(
    classesQuery.data?.items ?? [],
    effectiveYearId
  );
  const capacitySummary = computeCapacitySummary(classChartData);

  const allTeachers = teachersQuery.data?.items ?? [];
  const activeTeachersCount = allTeachers.filter((t) => t.isActive).length;
  const teacherDistribution = buildTeacherDistributionData(
    allTeachers,
    teacherChartMode,
    true
  );

  const roleChartData =
    rolesQuery.data?.items.map((r) => ({
      name: r.name,
      utilisateurs: r.userCount,
    })) ?? [];
  const totalRoleUsers = roleChartData.reduce((sum, r) => sum + r.utilisateurs, 0);

  return (
    <AppLayout
      headerAction={
        canReadStudents ? (
          <Link
            to="/students"
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors whitespace-nowrap shrink-0 shadow-xs"
          >
            Dossiers élèves
            <ArrowRight className="w-3.5 h-3.5 shrink-0" />
          </Link>
        ) : undefined
      }
    >
      <div className="space-y-7">
        {/* Executive Masthead */}
        <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-1">
          <div>
            <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-600 dark:bg-amber-400" aria-hidden="true" />
              <span>{settingsQuery.data?.schoolName ?? 'Lycée Académia'}</span>
              <span className="text-slate-300 dark:text-slate-600">/</span>
              <span>Pilotage exécutif</span>
            </div>
            <h1 className="mt-2 font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-100 [text-wrap:balance]">
              Bonjour, {profile?.firstName} {profile?.lastName}
            </h1>
            <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
              Rôles actifs :{' '}
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {profile?.roles.map((r) => r.name).join(' · ') || 'Aucun rôle'}
              </span>{' '}
              <span className="text-slate-300 dark:text-slate-600 mx-1">·</span>{' '}
              <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                {profile?.permissions.length ?? 0}
              </span>{' '}
              permissions actives
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canReadClasses && (
              <Link
                to="/classes"
                className="inline-flex items-center gap-1.5 min-h-[38px] sm:min-h-0 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] hover:bg-[#F0EEE8] dark:hover:bg-[#181F2C] rounded-lg whitespace-nowrap transition-colors"
              >
                Classes &amp; Salles
                <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />
              </Link>
            )}
            {canReadTeachers && (
              <Link
                to="/teachers"
                className="inline-flex items-center gap-1.5 min-h-[38px] sm:min-h-0 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] hover:bg-[#F0EEE8] dark:hover:bg-[#181F2C] rounded-lg whitespace-nowrap transition-colors"
              >
                Enseignants
                <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />
              </Link>
            )}
            {canReadGuardians && (
              <Link
                to="/guardians"
                className="inline-flex items-center gap-1.5 min-h-[38px] sm:min-h-0 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] hover:bg-[#F0EEE8] dark:hover:bg-[#181F2C] rounded-lg whitespace-nowrap transition-colors"
              >
                Parents &amp; Tuteurs
                <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />
              </Link>
            )}
          </div>
        </section>

        {(usersQuery.isError ||
          rolesQuery.isError ||
          auditQuery.isError ||
          classesQuery.isError ||
          teachersQuery.isError) && (
          <ErrorBanner message="Certaines statistiques n’ont pas pu être chargées." />
        )}

        {/* Unified Signature KPI Strip (Single-Elevation Hairline Grid) */}
        <section
          aria-label="Indicateurs clés de l'établissement"
          className="bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-2xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
        >
          <div className="grid grid-cols-2 lg:grid-cols-4 divide-x divide-y lg:divide-y-0 divide-[#EAE7DF] dark:divide-[#1F2736]">
            <Link
              to={canReadStudents ? '/students' : '/'}
              className="group p-4 sm:p-6 hover:bg-[#FAF9F5] dark:hover:bg-[#161D2A] transition-colors block"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-mono uppercase tracking-[0.08em] text-slate-500 dark:text-slate-400 truncate">
                  Élèves actifs
                </span>
                <span className="w-7 h-7 rounded-lg bg-[#F7F6F2] dark:bg-[#181F2C] border border-[#EAE7DF] dark:border-[#252E3F] flex items-center justify-center text-indigo-600 dark:text-indigo-400 shrink-0 group-hover:border-indigo-300 dark:group-hover:border-indigo-700 transition-colors">
                  <GraduationCap className="w-3.5 h-3.5" />
                </span>
              </div>
              <p className="mt-3 font-display text-2xl sm:text-[28px] font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums leading-none">
                {canReadStudents
                  ? studentsQuery.isLoading
                    ? '—'
                    : studentsQuery.data?.pagination.total ?? 0
                  : 'Restreint'}
              </p>
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400 truncate">
                {canReadGuardians
                  ? `${guardiansQuery.data?.pagination.total ?? 0} responsable(s) légal(aux)`
                  : 'Effectif scolarisé'}
              </p>
            </Link>

            <Link
              to={canReadClasses ? '/classes' : '/'}
              className="group p-4 sm:p-6 hover:bg-[#FAF9F5] dark:hover:bg-[#161D2A] transition-colors block"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-mono uppercase tracking-[0.08em] text-slate-500 dark:text-slate-400 truncate">
                  Remplissage classes
                </span>
                <span className="w-7 h-7 rounded-lg bg-[#F7F6F2] dark:bg-[#181F2C] border border-[#EAE7DF] dark:border-[#252E3F] flex items-center justify-center text-indigo-600 dark:text-indigo-400 shrink-0 group-hover:border-indigo-300 dark:group-hover:border-indigo-700 transition-colors">
                  <Layers className="w-3.5 h-3.5" />
                </span>
              </div>
              <div className="mt-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-display text-2xl sm:text-[28px] font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums leading-none">
                    {canReadClasses
                      ? classesQuery.isLoading
                        ? '—'
                        : `${capacitySummary.occupancyPct}%`
                      : 'Restreint'}
                  </p>
                  {canReadClasses && !classesQuery.isLoading && (
                    <p className="mt-2 text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums truncate">
                      {capacitySummary.totalEnrolled}/{capacitySummary.totalCapacity} places
                    </p>
                  )}
                </div>
                {canReadClasses && !classesQuery.isLoading && (
                  <CapacityRing percentage={capacitySummary.occupancyPct} />
                )}
              </div>
            </Link>

            <Link
              to={canReadTeachers ? '/teachers' : '/'}
              className="group p-4 sm:p-6 hover:bg-[#FAF9F5] dark:hover:bg-[#161D2A] transition-colors block"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-mono uppercase tracking-[0.08em] text-slate-500 dark:text-slate-400 truncate">
                  Corps enseignant
                </span>
                <span className="w-7 h-7 rounded-lg bg-[#F7F6F2] dark:bg-[#181F2C] border border-[#EAE7DF] dark:border-[#252E3F] flex items-center justify-center text-indigo-600 dark:text-indigo-400 shrink-0 group-hover:border-indigo-300 dark:group-hover:border-indigo-700 transition-colors">
                  <BookUser className="w-3.5 h-3.5" />
                </span>
              </div>
              <p className="mt-3 font-display text-2xl sm:text-[28px] font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums leading-none">
                {canReadTeachers
                  ? teachersQuery.isLoading
                    ? '—'
                    : activeTeachersCount
                  : 'Restreint'}
              </p>
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400 truncate">
                {canReadTeachers
                  ? `${teachersQuery.data?.pagination.total ?? 0} professeur(s) répertorié(s)`
                  : 'Professeurs en exercice'}
              </p>
            </Link>

            <Link
              to={canReadYears ? '/academic-years' : '/'}
              className="group p-4 sm:p-6 hover:bg-[#FAF9F5] dark:hover:bg-[#161D2A] transition-colors block"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-mono uppercase tracking-[0.08em] text-slate-500 dark:text-slate-400 truncate">
                  Année active
                </span>
                <span className="w-7 h-7 rounded-lg bg-[#F7F6F2] dark:bg-[#181F2C] border border-[#EAE7DF] dark:border-[#252E3F] flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0 group-hover:border-amber-300 dark:group-hover:border-amber-700 transition-colors">
                  <CalendarRange className="w-3.5 h-3.5" />
                </span>
              </div>
              <p className="mt-3 font-display text-xl sm:text-[26px] font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums leading-none truncate">
                {canReadYears
                  ? yearsQuery.isLoading
                    ? '—'
                    : activeYear?.name ?? 'Aucune'
                  : 'Restreint'}
              </p>
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400 truncate">
                {currentTerm ? currentTerm.name : 'Configurez une année active'} · Barème /
                {settingsQuery.data?.gradingScale ?? 20}
              </p>
            </Link>
          </div>
        </section>

        {/* Module temps réel : Taux d'absentéisme & Liste des absents du jour */}
        <DailyAttendanceModule classes={classesQuery.data?.items ?? []} />

        {/* Analytique Recharts : Statistiques de présence & Moyennes générales par classe */}
        <DashboardAnalyticsCharts
          selectedAcademicYearId={effectiveYearId}
          canReadAttendance={canReadAttendance}
          canReadClasses={canReadClasses}
          canReadGrades={canReadGrades}
        />

        {/* Module Notifications : Événements scolaires à venir (examens, réunions, vacances) */}
        <UpcomingEventsModule academicYears={yearsQuery.data?.items ?? []} />

        {/* Visualisations principales : Effectifs par classe & Répartition des enseignants */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-2xl p-4 sm:p-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Effectifs étudiants par classe
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                  {capacitySummary.classCount} classe(s) · {capacitySummary.totalEnrolled} inscrit(s) sur{' '}
                  {capacitySummary.totalCapacity} places
                </p>
              </div>

              <div className="flex items-center gap-2.5 shrink-0">
                {canReadYears && yearsQuery.data && yearsQuery.data.items.length > 0 && (
                  <select
                    aria-label="Filtrer les effectifs par année scolaire"
                    value={selectedYearId ?? 0}
                    onChange={(e) => setSelectedYearId(Number(e.target.value))}
                    className="min-h-[38px] sm:min-h-0 px-2.5 py-1.5 text-xs bg-[#FAF9F5] dark:bg-[#181F2C] border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg text-slate-700 dark:text-slate-200"
                  >
                    <option value={0}>Toutes les années</option>
                    {yearsQuery.data.items.map((y) => (
                      <option key={y.id} value={y.id}>
                        {y.name}
                      </option>
                    ))}
                  </select>
                )}
                {canReadClasses && (
                  <Link
                    to="/classes"
                    className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-300 whitespace-nowrap"
                  >
                    Gérer
                  </Link>
                )}
              </div>
            </div>

            {!canReadClasses ? (
              <div className="h-72 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400 border border-dashed border-[#E5E2D9] dark:border-[#232B3B] rounded-xl">
                Vue réservée aux rôles disposant de l’accès classes:read.
              </div>
            ) : classesQuery.isLoading ? (
              <div className="h-72 bg-[#FAF9F5] dark:bg-[#181F2C] rounded-xl animate-pulse border border-[#EAE7DF] dark:border-[#232B3B]" />
            ) : classChartData.length === 0 ? (
              <div className="h-72 flex flex-col items-center justify-center text-center border border-dashed border-[#E5E2D9] dark:border-[#232B3B] rounded-xl px-6">
                <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Aucune classe ouverte sur cette période
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-sm">
                  Créez vos divisions pédagogiques et inscrivez des élèves pour suivre le taux d’occupation en temps réel.
                </p>
                <Link
                  to="/classes"
                  className="mt-4 px-3.5 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg"
                >
                  Configurer les classes
                </Link>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-end gap-4 text-[11px] text-slate-600 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-indigo-600" aria-hidden="true" />
                    Élèves inscrits
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="w-2.5 h-2.5 rounded-xs bg-[#E5E2D9] dark:bg-[#2B3548]"
                      aria-hidden="true"
                    />
                    Places disponibles
                  </span>
                </div>

                <ChartScrollContainer itemCount={classChartData.length} heightClassName="h-68">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={classChartData}
                      margin={{ top: 8, right: 8, left: -18, bottom: 4 }}
                      barCategoryGap="24%"
                    >
                      <defs>
                        <linearGradient id="enrollmentIndigoGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#366AF5" stopOpacity={0.95} />
                          <stop offset="100%" stopColor="#1E4ED8" stopOpacity={0.88} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke={chartTheme.grid}
                        vertical={false}
                      />
                      <XAxis
                        dataKey="name"
                        tick={{ fontSize: 11, fill: chartTheme.tick }}
                        axisLine={{ stroke: chartTheme.axis }}
                        tickLine={false}
                        interval={0}
                        angle={classChartData.length > 5 ? -20 : 0}
                        textAnchor={classChartData.length > 5 ? 'end' : 'middle'}
                        height={classChartData.length > 5 ? 46 : 28}
                      />
                      <YAxis
                        allowDecimals={false}
                        tick={{ fontSize: 11, fill: chartTheme.tick }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        cursor={{ fill: chartTheme.cursor }}
                        content={({ active, payload }) => {
                          if (!active || !payload?.length) return null;
                          const row = payload[0]?.payload as ClassEnrollmentChartPoint | undefined;
                          if (!row) return null;
                          return (
                            <ChartTooltipCard
                              title={row.name}
                              subtitle={row.levelName}
                              rows={[
                                {
                                  label: 'Élèves inscrits',
                                  value: `${row.inscrits}`,
                                  color: '#1E4ED8',
                                },
                                {
                                  label: 'Places disponibles',
                                  value: `${row.placesLibres}`,
                                  color: isDark ? '#334155' : '#D6D2C6',
                                },
                                {
                                  label: 'Capacité totale',
                                  value: `${row.capacite}`,
                                },
                              ]}
                              footer={{
                                label: 'Taux d’occupation',
                                value: `${row.occupancyPct}%`,
                              }}
                            />
                          );
                        }}
                      />
                      <Bar
                        dataKey="inscrits"
                        name="Élèves inscrits"
                        stackId="capacity"
                        fill="url(#enrollmentIndigoGrad)"
                        maxBarSize={42}
                        radius={[0, 0, 0, 0]}
                      />
                      <Bar
                        dataKey="placesLibres"
                        name="Places disponibles"
                        stackId="capacity"
                        fill={isDark ? '#263042' : '#E5E2D9'}
                        maxBarSize={42}
                        radius={[5, 5, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </ChartScrollContainer>
              </div>
            )}
          </div>

          <div className="lg:col-span-5 bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-2xl p-4 sm:p-6 flex flex-col">
            <div className="flex items-start justify-between gap-3 mb-4">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Répartition des enseignants
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                  {activeTeachersCount} professeur(s) actif(s)
                </p>
              </div>

              <div className="flex items-center gap-1 p-0.5 bg-[#F2EFE8] dark:bg-[#181F2C] rounded-lg shrink-0">
                <button
                  type="button"
                  onClick={() => setTeacherChartMode('specialty')}
                  className={`min-h-[32px] sm:min-h-0 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    teacherChartMode === 'specialty'
                      ? 'bg-white dark:bg-[#232B3B] text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Spécialités
                </button>
                <button
                  type="button"
                  onClick={() => setTeacherChartMode('contract')}
                  className={`min-h-[32px] sm:min-h-0 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    teacherChartMode === 'contract'
                      ? 'bg-white dark:bg-[#232B3B] text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Contrats
                </button>
              </div>
            </div>

            {!canReadTeachers ? (
              <div className="flex-1 min-h-[260px] flex items-center justify-center text-sm text-slate-500 dark:text-slate-400 border border-dashed border-[#E5E2D9] dark:border-[#232B3B] rounded-xl">
                Vue réservée aux rôles disposant de l’accès teachers:read.
              </div>
            ) : teachersQuery.isLoading ? (
              <div className="flex-1 min-h-[260px] bg-[#FAF9F5] dark:bg-[#181F2C] rounded-xl animate-pulse border border-[#EAE7DF] dark:border-[#232B3B]" />
            ) : teacherDistribution.length === 0 ? (
              <div className="flex-1 min-h-[260px] flex flex-col items-center justify-center text-center border border-dashed border-[#E5E2D9] dark:border-[#232B3B] rounded-xl px-6">
                <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Aucun enseignant actif enregistré
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Ajoutez des enseignants pour visualiser la ventilation par discipline et statut de contrat.
                </p>
                <Link
                  to="/teachers"
                  className="mt-4 px-3.5 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg"
                >
                  Ajouter un enseignant
                </Link>
              </div>
            ) : (
              <div className="flex-1 flex flex-col justify-between gap-4">
                <div className="h-48 w-full relative">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={teacherDistribution}
                        dataKey="count"
                        nameKey="label"
                        cx="50%"
                        cy="50%"
                        innerRadius={56}
                        outerRadius={82}
                        paddingAngle={2.5}
                        stroke="none"
                        onMouseEnter={(_, idx) => {
                          const target = teacherDistribution[idx];
                          if (target) setHoveredTeacherKey(target.key);
                        }}
                        onMouseLeave={() => setHoveredTeacherKey(null)}
                      >
                        {teacherDistribution.map((entry) => {
                          const isDimmed =
                            hoveredTeacherKey !== null && hoveredTeacherKey !== entry.key;
                          return (
                            <Cell
                              key={entry.key}
                              fill={entry.color}
                              fillOpacity={isDimmed ? 0.35 : 1}
                              style={{ transition: 'fill-opacity 150ms ease' }}
                            />
                          );
                        })}
                      </Pie>
                      <Tooltip
                        content={({ active, payload }) => {
                          if (!active || !payload?.length) return null;
                          const item = payload[0]?.payload as
                            | { key: string; label: string; count: number; percentage: number; color: string }
                            | undefined;
                          if (!item) return null;
                          return (
                            <ChartTooltipCard
                              title={item.label}
                              rows={[
                                {
                                  label: 'Effectif',
                                  value: `${item.count} prof.`,
                                  color: item.color,
                                },
                              ]}
                              footer={{
                                label: 'Part du corps',
                                value: `${item.percentage}%`,
                              }}
                            />
                          );
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>

                  {/* Center KPI overlay inside the Donut */}
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="font-display text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 leading-none">
                      {hoveredTeacherKey
                        ? teacherDistribution.find((d) => d.key === hoveredTeacherKey)?.count ??
                          activeTeachersCount
                        : activeTeachersCount}
                    </span>
                    <span className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 max-w-[92px] truncate">
                      {hoveredTeacherKey
                        ? teacherDistribution.find((d) => d.key === hoveredTeacherKey)?.label ??
                          'actifs'
                        : 'actifs'}
                    </span>
                  </div>
                </div>

                <ul className="divide-y divide-[#F0EEE8] dark:divide-[#1D2432] text-xs">
                  {teacherDistribution.map((item) => {
                    const isActive = hoveredTeacherKey === item.key;
                    return (
                      <li
                        key={item.key}
                        onMouseEnter={() => setHoveredTeacherKey(item.key)}
                        onMouseLeave={() => setHoveredTeacherKey(null)}
                        className={`py-2 px-1.5 -mx-1.5 rounded-lg transition-colors ${
                          isActive ? 'bg-[#FAF9F5] dark:bg-[#181F2C]' : ''
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className="w-2.5 h-2.5 rounded-xs shrink-0"
                              style={{ backgroundColor: item.color }}
                              aria-hidden="true"
                            />
                            <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                              {item.label}
                            </span>
                          </div>
                          <span className="font-mono text-slate-600 dark:text-slate-300 tabular-nums shrink-0">
                            {item.count}{' '}
                            <span className="text-slate-400 dark:text-slate-500">
                              ({item.percentage}%)
                            </span>
                          </span>
                        </div>
                        <div className="mt-1.5 h-1 w-full bg-[#F0EEE8] dark:bg-[#1E2635] rounded-full overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-200"
                            style={{
                              width: `${Math.max(4, item.percentage)}%`,
                              backgroundColor: item.color,
                            }}
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>
        </div>

        {/* Ligne secondaire : Comptes par rôle & Journal d'activité */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-2xl p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Répartition des comptes par rôle
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                  {totalRoleUsers} utilisateur(s) rattaché(s) aux 8 rôles de l’établissement
                </p>
              </div>
              {canReadRoles && (
                <Link
                  to="/roles"
                  className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-300 whitespace-nowrap shrink-0"
                >
                  Configurer la matrice
                </Link>
              )}
            </div>

            {canReadRoles && roleChartData.length > 0 ? (
              <div className="h-68 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={roleChartData}
                    layout="vertical"
                    margin={{ top: 4, right: 20, left: 4, bottom: 4 }}
                  >
                    <defs>
                      <linearGradient id="rolesBarGrad" x1="0" y1="0" x2="1" y2="0">
                        <stop offset="0%" stopColor={isDark ? '#366AF5' : '#1E4ED8'} />
                        <stop offset="100%" stopColor={isDark ? '#5C8DFB' : '#366AF5'} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke={chartTheme.grid}
                      horizontal={false}
                    />
                    <XAxis
                      type="number"
                      allowDecimals={false}
                      tick={{ fontSize: 11, fill: chartTheme.tick }}
                      axisLine={{ stroke: chartTheme.axis }}
                      tickLine={false}
                    />
                    <YAxis
                      type="category"
                      dataKey="name"
                      width={116}
                      tick={{ fontSize: 11, fill: chartTheme.tick }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: chartTheme.cursor }}
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const row = payload[0]?.payload as
                          | { name: string; utilisateurs: number }
                          | undefined;
                        if (!row) return null;
                        const sharePct =
                          totalRoleUsers > 0
                            ? Math.round((row.utilisateurs / totalRoleUsers) * 100)
                            : 0;
                        return (
                          <ChartTooltipCard
                            title={row.name}
                            rows={[
                              {
                                label: 'Comptes attribués',
                                value: String(row.utilisateurs),
                                color: isDark ? '#5C8DFB' : '#1E4ED8',
                              },
                            ]}
                            footer={{
                              label: 'Part des comptes',
                              value: `${sharePct}%`,
                            }}
                          />
                        );
                      }}
                    />
                    <Bar
                      dataKey="utilisateurs"
                      name="Utilisateurs"
                      fill="url(#rolesBarGrad)"
                      barSize={18}
                      radius={[0, 5, 5, 0]}
                      background={{ fill: chartTheme.track, radius: 5 }}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="h-64 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400 border border-dashed border-[#E5E2D9] dark:border-[#232B3B] rounded-xl">
                {canReadRoles
                  ? 'Chargement de la répartition des rôles...'
                  : 'Vue réservée aux rôles disposant de l’accès roles:read.'}
              </div>
            )}
          </div>

          <div className="lg:col-span-5 bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-2xl p-4 sm:p-6">
            <div className="flex items-center justify-between gap-4 mb-4">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Journal d’activité récent
              </h2>
              {canReadAudit && (
                <Link
                  to="/audit"
                  className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-300 whitespace-nowrap shrink-0"
                >
                  Voir tout
                </Link>
              )}
            </div>

            {canReadAudit ? (
              auditQuery.data && auditQuery.data.items.length > 0 ? (
                <ul className="divide-y divide-[#F0EEE8] dark:divide-[#1D2432]">
                  {auditQuery.data.items.map((log) => (
                    <li key={log.id} className="py-3 first:pt-0 last:pb-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-mono font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {log.action}
                        </span>
                        <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                          {new Date(log.createdAt).toLocaleTimeString('fr-FR', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 truncate">
                        {log.actorEmail ?? 'Système'} · {log.entityType}
                        {log.entityId ? ` #${log.entityId}` : ''}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-500 dark:text-slate-400 py-8 text-center">
                  Aucun événement enregistré pour le moment.
                </p>
              )
            ) : (
              <div className="py-6 space-y-3 text-xs text-slate-600 dark:text-slate-400">
                <div className="flex items-center gap-2 text-slate-800 dark:text-slate-200 font-medium">
                  <HeartHandshake className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  <span>Raccourcis de votre espace</span>
                </div>
                <p>
                  Utilisez le menu latéral ou la recherche rapide (<kbd className="font-mono">⌘K</kbd>) pour naviguer directement dans les dossiers autorisés pour votre rôle.
                </p>
                {canReadUsers && (
                  <Link to="/users" className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 font-medium">
                    <Users className="w-3.5 h-3.5" />
                    Consulter l’annuaire
                  </Link>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </AppLayout>
  );
}
