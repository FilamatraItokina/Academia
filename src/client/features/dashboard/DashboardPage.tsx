import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  Award,
  BookUser,
  CalendarRange,
  CheckCircle2,
  ClipboardCheck,
  GraduationCap,
  HeartHandshake,
  Layers,
  Plus,
  Users,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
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
import { Card, ErrorBanner, Select, Skeleton } from '../../components/ui/index.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useTheme } from '../../context/ThemeContext.tsx';
import { apiFetch } from '../../services/apiClient.ts';
import type {
  AcademicYearItem,
  AttendanceClassAnalyticsResponse,
  AuditLogItem,
  ClassItem,
  ClassesGradesAnalyticsResponse,
  DailyAttendanceSummary,
  GuardianItem,
  PaginatedResponse,
  RoleWithPermissions,
  SchoolSettings,
  StudentItem,
  TeacherItem,
  UserProfile,
} from '../../types/api.ts';
import {
  ChartScrollContainer,
  ChartTooltipCard,
  getChartTheme,
} from './ChartPrimitives.tsx';
import { DailyAttendanceModule } from './DailyAttendanceModule.tsx';
import { DashboardAnalyticsCharts } from './DashboardAnalyticsCharts.tsx';
import {
  buildClassEnrollmentChartData,
  buildTeacherDistributionData,
  computeCapacitySummary,
  type ClassEnrollmentChartPoint,
} from './dashboardMetrics.ts';
import { UpcomingEventsModule } from './UpcomingEventsModule.tsx';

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
        className="stroke-slate-200 dark:stroke-slate-800"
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
  const { isDark, paletteOption } = useTheme();
  const primaryAccent = isDark ? paletteOption.darkSwatch : paletteOption.swatch;
  const chartTheme = getChartTheme(isDark, primaryAccent);

  const canReadUsers = hasPermission('users:read');
  const canReadRoles = hasPermission('roles:read');
  const canReadAudit = hasPermission('audit:read');
  const canReadSettings = hasPermission('settings:read');
  const canReadYears = hasPermission('academic_years:read');
  const canReadClasses = hasPermission('classes:read');
  const canReadStudents = hasPermission('students:read');
  const canWriteStudents = hasPermission('students:write');
  const canReadTeachers = hasPermission('teachers:read');
  const canReadGuardians = hasPermission('guardians:read');
  const canReadAttendance = hasPermission('attendance:read');
  const canWriteAttendance = hasPermission('attendance:write');
  const canReadGrades = hasPermission('grades:read');

  const [selectedYearId, setSelectedYearId] = useState<number | null>(null);
  const [teacherChartMode, setTeacherChartMode] = useState<'specialty' | 'contract'>('specialty');
  const [hoveredTeacherKey, setHoveredTeacherKey] = useState<string | null>(null);

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const formattedToday = useMemo(
    () =>
      new Intl.DateTimeFormat('fr-FR', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }).format(new Date()),
    []
  );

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
    queryFn: () => apiFetch<PaginatedResponse<AuditLogItem>>('/audit-logs?page=1&limit=6'),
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

  const dailyAttendanceQuery = useQuery({
    queryKey: ['dashboard-daily-attendance-kpi', todayIso],
    queryFn: () => apiFetch<DailyAttendanceSummary>(`/attendance/daily-summary?date=${todayIso}`),
    enabled: canReadAttendance && canReadStudents,
  });

  const attendance7dQuery = useQuery({
    queryKey: ['dashboard-attendance-analytics', 7, selectedYearId === 0 ? null : selectedYearId],
    queryFn: () => {
      const params = new URLSearchParams({ days: '7' });
      const effYear = selectedYearId === 0 ? null : selectedYearId;
      if (effYear) params.set('academicYearId', String(effYear));
      return apiFetch<AttendanceClassAnalyticsResponse>(
        `/attendance/class-analytics?${params.toString()}`
      );
    },
    enabled: canReadAttendance && canReadClasses,
  });

  const gradesSummaryQuery = useQuery({
    queryKey: ['dashboard-grades-analytics', selectedYearId === 0 ? null : selectedYearId, null],
    queryFn: () => {
      const params = new URLSearchParams();
      const effYear = selectedYearId === 0 ? null : selectedYearId;
      if (effYear) params.set('academicYearId', String(effYear));
      const qs = params.toString();
      return apiFetch<ClassesGradesAnalyticsResponse>(
        `/grades/classes-analytics${qs ? `?${qs}` : ''}`
      );
    },
    enabled: canReadGrades && canReadClasses,
  });

  const activeYear = yearsQuery.data?.items.find((y) => y.status === 'ACTIVE');
  const currentTerm = activeYear?.terms.find((t) => t.isCurrent);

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
  const teacherDistribution = buildTeacherDistributionData(allTeachers, teacherChartMode, true);

  const roleChartData =
    rolesQuery.data?.items.map((r) => ({
      name: r.name,
      utilisateurs: r.userCount,
    })) ?? [];
  const totalRoleUsers = roleChartData.reduce((sum, r) => sum + r.utilisateurs, 0);

  const attendanceRatePct =
    attendance7dQuery.data?.totals.overallAttendanceRatePct ??
    (dailyAttendanceQuery.data && dailyAttendanceQuery.data.recordedCount > 0
      ? Math.round(
          ((dailyAttendanceQuery.data.presentCount + dailyAttendanceQuery.data.lateCount) /
            dailyAttendanceQuery.data.recordedCount) *
            100
        )
      : null);

  return (
    <AppLayout
      headerAction={
        canWriteStudents ? (
          <Link
            to="/students"
            className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Gérer les élèves
          </Link>
        ) : canReadStudents ? (
          <Link
            to="/students"
            className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Dossiers élèves
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        ) : undefined
      }
    >
      <div className="space-y-6">
        {/* Top Executive Header */}
        <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs font-medium text-[var(--ui-text-secondary)] capitalize">
              {formattedToday} · {settingsQuery.data?.schoolName ?? 'Lycée Académia'}
            </p>
            <h1 className="mt-1 font-display text-2xl sm:text-[28px] font-bold text-[var(--ui-text)] [text-wrap:balance]">
              Bonjour, {profile?.firstName} {profile?.lastName}
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-[var(--ui-text-secondary)]">
              {profile?.roles.map((r) => r.name).join(' · ') || 'Accès standard'}
              {' · '}
              <span className="font-mono tabular-nums">
                {profile?.permissions.length ?? 0}
              </span>{' '}
              permissions actives
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {canReadYears && yearsQuery.data && yearsQuery.data.items.length > 0 && (
              <Select
                controlSize="sm"
                aria-label="Sélecteur de période scolaire"
                value={selectedYearId ?? 0}
                onChange={(e) => setSelectedYearId(Number(e.target.value))}
                className="w-auto min-w-[170px]"
              >
                <option value={0}>Toutes les années</option>
                {yearsQuery.data.items.map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.name} {y.status === 'ACTIVE' ? '(Active)' : ''}
                  </option>
                ))}
              </Select>
            )}

            {canReadAttendance && canReadStudents && (
              <Link
                to="/attendance"
                className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-[var(--ui-text)] bg-[var(--ui-surface)] hover:bg-[var(--ui-surface-subtle)] border border-[var(--ui-border)] rounded-lg transition-colors whitespace-nowrap"
              >
                <ClipboardCheck className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                {canWriteAttendance ? 'Faire l’appel' : 'Voir les présences'}
              </Link>
            )}
          </div>
        </section>

        {(usersQuery.isError ||
          rolesQuery.isError ||
          auditQuery.isError ||
          classesQuery.isError ||
          teachersQuery.isError) && (
          <ErrorBanner message="Certaines statistiques de l’établissement n’ont pas pu être chargées." />
        )}

        {/* Real KPI Stat Cards */}
        <section
          aria-label="Indicateurs clés de l'établissement"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4"
        >
          {/* 1. Élèves */}
          <Link
            to={canReadStudents ? '/students' : '/'}
            className="group bg-[var(--ui-surface)] border border-[var(--ui-border)] hover:border-indigo-300 dark:hover:border-indigo-700/80 rounded-xl p-4 transition-colors block"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[var(--ui-text-secondary)] truncate">
                Élèves inscrits
              </span>
              <GraduationCap className="w-4 h-4 text-[var(--ui-text-secondary)] group-hover:text-indigo-600 dark:group-hover:text-indigo-400 shrink-0 transition-colors" />
            </div>
            {canReadStudents && studentsQuery.isLoading ? (
              <Skeleton className="h-7 w-16 mt-3" />
            ) : (
              <p className="mt-2.5 text-2xl font-bold font-mono tabular-nums text-[var(--ui-text)]">
                {canReadStudents ? studentsQuery.data?.pagination.total ?? 0 : '—'}
              </p>
            )}
            <p className="mt-1.5 text-[11px] text-[var(--ui-text-secondary)] truncate">
              {canReadGuardians
                ? `${guardiansQuery.data?.pagination.total ?? 0} responsable(s)`
                : canReadStudents
                  ? 'Effectif scolarisé'
                  : 'Accès restreint'}
            </p>
          </Link>

          {/* 2. Enseignants */}
          <Link
            to={canReadTeachers ? '/teachers' : '/'}
            className="group bg-[var(--ui-surface)] border border-[var(--ui-border)] hover:border-indigo-300 dark:hover:border-indigo-700/80 rounded-xl p-4 transition-colors block"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[var(--ui-text-secondary)] truncate">
                Enseignants
              </span>
              <BookUser className="w-4 h-4 text-[var(--ui-text-secondary)] group-hover:text-indigo-600 dark:group-hover:text-indigo-400 shrink-0 transition-colors" />
            </div>
            {canReadTeachers && teachersQuery.isLoading ? (
              <Skeleton className="h-7 w-14 mt-3" />
            ) : (
              <p className="mt-2.5 text-2xl font-bold font-mono tabular-nums text-[var(--ui-text)]">
                {canReadTeachers ? activeTeachersCount : '—'}
              </p>
            )}
            <p className="mt-1.5 text-[11px] text-[var(--ui-text-secondary)] truncate">
              {canReadTeachers
                ? `${teachersQuery.data?.pagination.total ?? 0} répertorié(s)`
                : 'Accès restreint'}
            </p>
          </Link>

          {/* 3. Classes & Occupation */}
          <Link
            to={canReadClasses ? '/classes' : '/'}
            className="group bg-[var(--ui-surface)] border border-[var(--ui-border)] hover:border-indigo-300 dark:hover:border-indigo-700/80 rounded-xl p-4 transition-colors block"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[var(--ui-text-secondary)] truncate">
                Classes actives
              </span>
              <Layers className="w-4 h-4 text-[var(--ui-text-secondary)] group-hover:text-indigo-600 dark:group-hover:text-indigo-400 shrink-0 transition-colors" />
            </div>
            <div className="mt-2 flex items-center justify-between gap-2">
              <div className="min-w-0">
                {canReadClasses && classesQuery.isLoading ? (
                  <Skeleton className="h-7 w-12 mt-0.5" />
                ) : (
                  <p className="text-2xl font-bold font-mono tabular-nums text-[var(--ui-text)]">
                    {canReadClasses ? capacitySummary.classCount : '—'}
                  </p>
                )}
                <p className="mt-1 text-[11px] font-mono tabular-nums text-[var(--ui-text-secondary)] truncate">
                  {canReadClasses
                    ? `${capacitySummary.occupancyPct}% occupé (${capacitySummary.totalEnrolled}/${capacitySummary.totalCapacity})`
                    : 'Accès restreint'}
                </p>
              </div>
              {canReadClasses && !classesQuery.isLoading && (
                <CapacityRing percentage={capacitySummary.occupancyPct} />
              )}
            </div>
          </Link>

          {/* 4. Taux de présence */}
          <Link
            to={canReadAttendance ? '/attendance' : '/'}
            className="group bg-[var(--ui-surface)] border border-[var(--ui-border)] hover:border-indigo-300 dark:hover:border-indigo-700/80 rounded-xl p-4 transition-colors block"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[var(--ui-text-secondary)] truncate">
                Taux de présence
              </span>
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            </div>
            {canReadAttendance && attendance7dQuery.isLoading ? (
              <Skeleton className="h-7 w-16 mt-3" />
            ) : (
              <p className="mt-2.5 text-2xl font-bold font-mono tabular-nums text-[var(--ui-text)]">
                {canReadAttendance
                  ? attendanceRatePct !== null
                    ? `${attendanceRatePct}%`
                    : '—'
                  : '—'}
              </p>
            )}
            <p className="mt-1.5 text-[11px] text-[var(--ui-text-secondary)] truncate">
              {canReadAttendance && canReadStudents
                ? `${dailyAttendanceQuery.data?.unjustifiedAbsentCount ?? 0} absence(s) non justifiée(s)`
                : 'Suivi sur 7 jours'}
            </p>
          </Link>

          {/* 5. Moyenne générale */}
          <Link
            to={canReadGrades ? '/grades' : '/'}
            className="group bg-[var(--ui-surface)] border border-[var(--ui-border)] hover:border-indigo-300 dark:hover:border-indigo-700/80 rounded-xl p-4 transition-colors block"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[var(--ui-text-secondary)] truncate">
                Moyenne générale
              </span>
              <Award className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            </div>
            {canReadGrades && gradesSummaryQuery.isLoading ? (
              <Skeleton className="h-7 w-16 mt-3" />
            ) : (
              <p className="mt-2.5 text-2xl font-bold font-mono tabular-nums text-[var(--ui-text)]">
                {canReadGrades && gradesSummaryQuery.data?.summary.overallAverageOn20 !== null &&
                gradesSummaryQuery.data?.summary.overallAverageOn20 !== undefined
                  ? `${gradesSummaryQuery.data.summary.overallAverageOn20.toFixed(1)}`
                  : '—'}
                {canReadGrades &&
                  gradesSummaryQuery.data?.summary.overallAverageOn20 !== null &&
                  gradesSummaryQuery.data?.summary.overallAverageOn20 !== undefined && (
                    <span className="text-xs font-normal text-[var(--ui-text-secondary)]">/20</span>
                  )}
              </p>
            )}
            <p className="mt-1.5 text-[11px] text-[var(--ui-text-secondary)] truncate">
              {canReadGrades && gradesSummaryQuery.data?.summary.overallPassRatePct !== null &&
              gradesSummaryQuery.data?.summary.overallPassRatePct !== undefined
                ? `${gradesSummaryQuery.data.summary.overallPassRatePct}% de réussite (≥ 10)`
                : 'Évaluations en cours'}
            </p>
          </Link>

          {/* 6. Année & Période active */}
          <Link
            to={canReadYears ? '/academic-years' : '/'}
            className="group bg-[var(--ui-surface)] border border-[var(--ui-border)] hover:border-indigo-300 dark:hover:border-indigo-700/80 rounded-xl p-4 transition-colors block"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[var(--ui-text-secondary)] truncate">
                Année scolaire
              </span>
              <CalendarRange className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            </div>
            {canReadYears && yearsQuery.isLoading ? (
              <Skeleton className="h-7 w-24 mt-3" />
            ) : (
              <p className="mt-2.5 text-xl font-bold font-mono tabular-nums text-[var(--ui-text)] truncate">
                {canReadYears ? activeYear?.name ?? 'Aucune' : '—'}
              </p>
            )}
            <p className="mt-1.5 text-[11px] text-[var(--ui-text-secondary)] truncate">
              {currentTerm ? currentTerm.name : 'Configurez une période'} · Barème /
              {settingsQuery.data?.gradingScale ?? 20}
            </p>
          </Link>
        </section>

        {/* Analytical Section: Attendance + Grades */}
        <DashboardAnalyticsCharts
          selectedAcademicYearId={effectiveYearId}
          canReadAttendance={canReadAttendance}
          canReadClasses={canReadClasses}
          canReadGrades={canReadGrades}
        />

        {/* Real-time Operations: Daily Attendance + Upcoming Events */}
        <DailyAttendanceModule classes={classesQuery.data?.items ?? []} />
        <UpcomingEventsModule academicYears={yearsQuery.data?.items ?? []} />

        {/* Secondary Analytics: Class Enrollment Capacity & Teacher Distribution */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Card className="lg:col-span-7 p-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
              <div>
                <h2 className="font-display text-[15px] font-semibold text-[var(--ui-text)]">
                  Répartition des élèves par classe
                </h2>
                <p className="text-xs text-[var(--ui-text-secondary)] mt-0.5 font-mono tabular-nums">
                  {capacitySummary.classCount} classe(s) · {capacitySummary.totalEnrolled} inscrit(s)
                  sur {capacitySummary.totalCapacity} places
                </p>
              </div>

              {canReadClasses && (
                <Link
                  to="/classes"
                  className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap"
                >
                  Gérer les classes
                </Link>
              )}
            </div>

            {!canReadClasses ? (
              <div className="h-72 flex items-center justify-center text-sm text-[var(--ui-text-secondary)] border border-dashed border-[var(--ui-border)] rounded-xl">
                Vue réservée aux rôles disposant de l’accès classes:read.
              </div>
            ) : classesQuery.isLoading ? (
              <div className="h-72 bg-[var(--ui-surface-subtle)] rounded-xl animate-pulse border border-[var(--ui-border)]" />
            ) : classChartData.length === 0 ? (
              <div className="h-72 flex flex-col items-center justify-center text-center border border-dashed border-[var(--ui-border)] rounded-xl px-6">
                <p className="text-sm font-semibold text-[var(--ui-text)]">
                  Aucune classe ouverte sur cette période
                </p>
                <p className="mt-1 text-xs text-[var(--ui-text-secondary)] max-w-sm">
                  Créez vos divisions pédagogiques et inscrivez des élèves pour suivre le taux
                  d’occupation.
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
                <div className="flex flex-wrap items-center justify-end gap-4 text-[11px] text-[var(--ui-text-secondary)]">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="w-2.5 h-2.5 rounded-xs"
                      style={{ backgroundColor: primaryAccent }}
                      aria-hidden="true"
                    />
                    Élèves inscrits
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="w-2.5 h-2.5 rounded-xs bg-slate-200 dark:bg-slate-700"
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
                      <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} vertical={false} />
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
                                  color: primaryAccent,
                                },
                                {
                                  label: 'Places disponibles',
                                  value: `${row.placesLibres}`,
                                  color: isDark ? '#334155' : '#CBD5E1',
                                },
                                { label: 'Capacité totale', value: `${row.capacite}` },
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
                        fill={primaryAccent}
                        maxBarSize={42}
                        radius={[0, 0, 0, 0]}
                      />
                      <Bar
                        dataKey="placesLibres"
                        name="Places disponibles"
                        stackId="capacity"
                        fill={isDark ? '#1E293B' : '#E2E8F0'}
                        maxBarSize={42}
                        radius={[5, 5, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </ChartScrollContainer>
              </div>
            )}
          </Card>

          <Card className="lg:col-span-5 p-5 flex flex-col">
            <div className="flex items-start justify-between gap-3 mb-4">
              <div>
                <h2 className="font-display text-[15px] font-semibold text-[var(--ui-text)]">
                  Répartition des enseignants
                </h2>
                <p className="text-xs text-[var(--ui-text-secondary)] mt-0.5 font-mono tabular-nums">
                  {activeTeachersCount} professeur(s) actif(s)
                </p>
              </div>

              <div className="flex items-center gap-0.5 p-0.5 bg-[var(--ui-surface-subtle)] rounded-lg shrink-0">
                <button
                  type="button"
                  onClick={() => setTeacherChartMode('specialty')}
                  className={`min-h-[30px] px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    teacherChartMode === 'specialty'
                      ? 'bg-[var(--ui-surface)] text-[var(--ui-text)] shadow-xs'
                      : 'text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)]'
                  }`}
                >
                  Spécialités
                </button>
                <button
                  type="button"
                  onClick={() => setTeacherChartMode('contract')}
                  className={`min-h-[30px] px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    teacherChartMode === 'contract'
                      ? 'bg-[var(--ui-surface)] text-[var(--ui-text)] shadow-xs'
                      : 'text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)]'
                  }`}
                >
                  Contrats
                </button>
              </div>
            </div>

            {!canReadTeachers ? (
              <div className="flex-1 min-h-[260px] flex items-center justify-center text-sm text-[var(--ui-text-secondary)] border border-dashed border-[var(--ui-border)] rounded-xl">
                Vue réservée aux rôles disposant de l’accès teachers:read.
              </div>
            ) : teachersQuery.isLoading ? (
              <div className="flex-1 min-h-[260px] bg-[var(--ui-surface-subtle)] rounded-xl animate-pulse border border-[var(--ui-border)]" />
            ) : teacherDistribution.length === 0 ? (
              <div className="flex-1 min-h-[260px] flex flex-col items-center justify-center text-center border border-dashed border-[var(--ui-border)] rounded-xl px-6">
                <p className="text-sm font-semibold text-[var(--ui-text)]">
                  Aucun enseignant actif enregistré
                </p>
                <p className="mt-1 text-xs text-[var(--ui-text-secondary)]">
                  Ajoutez des enseignants pour visualiser la ventilation par discipline et statut.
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
                              rows={[{ label: 'Effectif', value: `${item.count} prof.`, color: item.color }]}
                              footer={{ label: 'Part du corps', value: `${item.percentage}%` }}
                            />
                          );
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>

                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="font-mono text-xl font-bold tabular-nums text-[var(--ui-text)] leading-none">
                      {hoveredTeacherKey
                        ? teacherDistribution.find((d) => d.key === hoveredTeacherKey)?.count ??
                          activeTeachersCount
                        : activeTeachersCount}
                    </span>
                    <span className="mt-1 text-[11px] text-[var(--ui-text-secondary)] max-w-[92px] truncate">
                      {hoveredTeacherKey
                        ? teacherDistribution.find((d) => d.key === hoveredTeacherKey)?.label ??
                          'actifs'
                        : 'actifs'}
                    </span>
                  </div>
                </div>

                <ul className="divide-y divide-[var(--ui-border-subtle)] text-xs">
                  {teacherDistribution.map((item) => {
                    const isActive = hoveredTeacherKey === item.key;
                    return (
                      <li
                        key={item.key}
                        onMouseEnter={() => setHoveredTeacherKey(item.key)}
                        onMouseLeave={() => setHoveredTeacherKey(null)}
                        className={`py-2 px-1.5 -mx-1.5 rounded-lg transition-colors ${
                          isActive ? 'bg-[var(--ui-surface-subtle)]' : ''
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className="w-2.5 h-2.5 rounded-xs shrink-0"
                              style={{ backgroundColor: item.color }}
                              aria-hidden="true"
                            />
                            <span className="font-medium text-[var(--ui-text)] truncate">
                              {item.label}
                            </span>
                          </div>
                          <span className="font-mono text-[var(--ui-text-secondary)] tabular-nums shrink-0">
                            {item.count} ({item.percentage}%)
                          </span>
                        </div>
                        <div className="mt-1.5 h-1 w-full bg-[var(--ui-surface-subtle)] rounded-full overflow-hidden">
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
          </Card>
        </div>

        {/* Administration & Activity Feed */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Card className="lg:col-span-7 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
              <div>
                <h2 className="font-display text-[15px] font-semibold text-[var(--ui-text)]">
                  Répartition des comptes par rôle
                </h2>
                <p className="text-xs text-[var(--ui-text-secondary)] mt-0.5 font-mono tabular-nums">
                  {totalRoleUsers} utilisateur(s) rattaché(s) aux 8 rôles
                </p>
              </div>
              {canReadRoles && (
                <Link
                  to="/roles"
                  className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap shrink-0"
                >
                  Configurer les rôles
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
                    <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} horizontal={false} />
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
                                color: primaryAccent,
                              },
                            ]}
                            footer={{ label: 'Part des comptes', value: `${sharePct}%` }}
                          />
                        );
                      }}
                    />
                    <Bar
                      dataKey="utilisateurs"
                      name="Utilisateurs"
                      fill={primaryAccent}
                      barSize={18}
                      radius={[0, 5, 5, 0]}
                      background={{ fill: chartTheme.track, radius: 5 }}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="h-64 flex items-center justify-center text-sm text-[var(--ui-text-secondary)] border border-dashed border-[var(--ui-border)] rounded-xl">
                {canReadRoles
                  ? 'Chargement de la répartition des rôles...'
                  : 'Vue réservée aux rôles disposant de l’accès roles:read.'}
              </div>
            )}
          </Card>

          <Card className="lg:col-span-5 p-5">
            <div className="flex items-center justify-between gap-4 mb-4">
              <h2 className="font-display text-[15px] font-semibold text-[var(--ui-text)]">
                Activité récente
              </h2>
              {canReadAudit && (
                <Link
                  to="/audit"
                  className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap shrink-0"
                >
                  Journal complet
                </Link>
              )}
            </div>

            {canReadAudit ? (
              auditQuery.data && auditQuery.data.items.length > 0 ? (
                <ul className="divide-y divide-[var(--ui-border-subtle)]">
                  {auditQuery.data.items.map((log) => (
                    <li key={log.id} className="py-3 first:pt-0 last:pb-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-mono font-semibold text-[var(--ui-text)] truncate">
                          {log.action}
                        </span>
                        <span className="text-xs font-mono text-[var(--ui-text-secondary)] tabular-nums shrink-0">
                          {new Date(log.createdAt).toLocaleTimeString('fr-FR', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-[var(--ui-text-secondary)] truncate">
                        {log.actorEmail ?? 'Système'} · {log.entityType}
                        {log.entityId ? ` #${log.entityId}` : ''}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-[var(--ui-text-secondary)] py-8 text-center">
                  Aucun événement enregistré pour le moment.
                </p>
              )
            ) : (
              <div className="py-6 space-y-3 text-xs text-[var(--ui-text-secondary)]">
                <div className="flex items-center gap-2 text-[var(--ui-text)] font-medium">
                  <HeartHandshake className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  <span>Raccourcis de votre espace</span>
                </div>
                <p>
                  Utilisez le menu latéral ou la recherche rapide (<kbd className="font-mono">⌘K</kbd>)
                  pour accéder directement aux dossiers autorisés pour votre rôle.
                </p>
                {canReadUsers && (
                  <Link
                    to="/users"
                    className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 font-medium"
                  >
                    <Users className="w-3.5 h-3.5" />
                    Consulter l’annuaire
                  </Link>
                )}
              </div>
            )}
          </Card>
        </div>
      </div>
    </AppLayout>
  );
}
