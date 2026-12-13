import { useQuery } from '@tanstack/react-query';
import { ArrowUpDown, Award, CheckCircle2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useTheme } from '../../context/ThemeContext.tsx';
import { apiFetch } from '../../services/apiClient.ts';
import type {
  AttendanceClassAnalyticsItem,
  AttendanceClassAnalyticsResponse,
  AttendanceTrendPoint,
  ClassAverageAnalyticsItem,
  ClassesGradesAnalyticsResponse,
} from '../../types/api.ts';
import {
  ChartScrollContainer,
  ChartTooltipCard,
  getChartTheme,
} from './ChartPrimitives.tsx';

interface DashboardAnalyticsChartsProps {
  selectedAcademicYearId: number | null;
  canReadAttendance: boolean;
  canReadClasses: boolean;
  canReadGrades: boolean;
}

type AttendanceSeriesKey = 'presentCount' | 'lateCount' | 'excusedCount' | 'absentCount';

const ATTENDANCE_SERIES: {
  key: AttendanceSeriesKey;
  label: string;
  color: string;
}[] = [
  { key: 'presentCount', label: 'Présents', color: '#10B981' },
  { key: 'lateCount', label: 'Retards', color: '#F59E0B' },
  { key: 'excusedCount', label: 'Justifiés', color: '#0EA5E9' },
  { key: 'absentCount', label: 'Absents', color: '#F43F5E' },
];

function formatShortDate(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}`;
}

function getAverageFillId(avg: number | null): string {
  if (avg === null) return '#CBD5E1';
  if (avg >= 14) return 'url(#gradeEmeraldGrad)';
  if (avg >= 10) return 'url(#gradeIndigoGrad)';
  return 'url(#gradeRoseGrad)';
}

export function DashboardAnalyticsCharts({
  selectedAcademicYearId,
  canReadAttendance,
  canReadClasses,
  canReadGrades,
}: DashboardAnalyticsChartsProps) {
  const { isDark } = useTheme();
  const chartTheme = getChartTheme(isDark);

  const [attendanceDays, setAttendanceDays] = useState<1 | 7 | 30>(7);
  const [attendanceView, setAttendanceView] = useState<'classes' | 'trend'>('classes');
  const [visibleSeries, setVisibleSeries] = useState<Record<AttendanceSeriesKey, boolean>>({
    presentCount: true,
    lateCount: true,
    excusedCount: true,
    absentCount: true,
  });

  const [selectedTermId, setSelectedTermId] = useState<number | null>(null);
  const [gradeSortBy, setGradeSortBy] = useState<'default' | 'averageDesc'>('default');

  const showAttendanceChart = canReadAttendance && canReadClasses;
  const showGradesChart = canReadGrades && canReadClasses;

  useEffect(() => {
    setSelectedTermId(null);
  }, [selectedAcademicYearId]);

  const attendanceAnalyticsQuery = useQuery({
    queryKey: ['dashboard-attendance-analytics', attendanceDays, selectedAcademicYearId],
    queryFn: () => {
      const params = new URLSearchParams({ days: String(attendanceDays) });
      if (selectedAcademicYearId) {
        params.set('academicYearId', String(selectedAcademicYearId));
      }
      return apiFetch<AttendanceClassAnalyticsResponse>(
        `/attendance/class-analytics?${params.toString()}`
      );
    },
    enabled: showAttendanceChart,
  });

  const gradesAnalyticsQuery = useQuery({
    queryKey: ['dashboard-grades-analytics', selectedAcademicYearId, selectedTermId],
    queryFn: () => {
      const params = new URLSearchParams();
      if (selectedAcademicYearId) {
        params.set('academicYearId', String(selectedAcademicYearId));
      }
      if (selectedTermId) {
        params.set('termId', String(selectedTermId));
      }
      const qs = params.toString();
      return apiFetch<ClassesGradesAnalyticsResponse>(
        `/grades/classes-analytics${qs ? `?${qs}` : ''}`
      );
    },
    enabled: showGradesChart,
  });

  const attendanceData = attendanceAnalyticsQuery.data;
  const attendanceByClass = attendanceData?.classes ?? [];
  const attendanceTrend = useMemo(
    () =>
      (attendanceData?.trend ?? []).map((pt) => ({
        ...pt,
        shortDate: formatShortDate(pt.date),
      })),
    [attendanceData?.trend]
  );
  const hasAnyAttendanceRecords = (attendanceData?.totals.totalRecorded ?? 0) > 0;

  const activeSeriesList = ATTENDANCE_SERIES.filter((s) => visibleSeries[s.key]);
  const topVisibleSeriesKey =
    activeSeriesList.length > 0
      ? activeSeriesList[activeSeriesList.length - 1].key
      : null;

  const toggleSeries = (key: AttendanceSeriesKey) => {
    setVisibleSeries((prev) => {
      const activeCount = Object.values(prev).filter(Boolean).length;
      if (prev[key] && activeCount === 1) {
        // Restore all series when clicking the sole remaining active series
        return {
          presentCount: true,
          lateCount: true,
          excusedCount: true,
          absentCount: true,
        };
      }
      return { ...prev, [key]: !prev[key] };
    });
  };

  const gradesData = gradesAnalyticsQuery.data;
  const gradeChartRows = useMemo(() => {
    const rows = (gradesData?.classes ?? []).filter((c) => c.generalAverageOn20 !== null);
    if (gradeSortBy === 'averageDesc') {
      return [...rows].sort(
        (a, b) => (b.generalAverageOn20 ?? 0) - (a.generalAverageOn20 ?? 0)
      );
    }
    return rows;
  }, [gradesData?.classes, gradeSortBy]);

  if (!showAttendanceChart && !showGradesChart) {
    return null;
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {showAttendanceChart && (
        <section
          aria-label="Statistiques de présence par classe"
          className={`${
            showGradesChart ? 'lg:col-span-6' : 'lg:col-span-12'
          } bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-2xl p-4 sm:p-6 flex flex-col`}
        >
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 mb-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Statistiques de présence
                </h2>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                {attendanceData?.academicYearName ?? 'Année en cours'} ·{' '}
                {attendanceData?.totals.overallAttendanceRatePct !== null &&
                attendanceData?.totals.overallAttendanceRatePct !== undefined
                  ? `${attendanceData.totals.overallAttendanceRatePct}% de présence globale`
                  : 'Aucune donnée saisie'}
              </p>
            </div>

            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar shrink-0">
              <div className="flex items-center gap-0.5 p-0.5 bg-[#F2EFE8] dark:bg-[#181F2C] rounded-lg shrink-0">
                {([1, 7, 30] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setAttendanceDays(d)}
                    className={`min-h-[34px] sm:min-h-0 px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      attendanceDays === d
                        ? 'bg-white dark:bg-[#232B3B] text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {d === 1 ? "Aujourd'hui" : `${d}j`}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-0.5 p-0.5 bg-[#F2EFE8] dark:bg-[#181F2C] rounded-lg shrink-0">
                <button
                  type="button"
                  onClick={() => setAttendanceView('classes')}
                  className={`min-h-[34px] sm:min-h-0 px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    attendanceView === 'classes'
                      ? 'bg-white dark:bg-[#232B3B] text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Par classe
                </button>
                <button
                  type="button"
                  onClick={() => setAttendanceView('trend')}
                  className={`min-h-[34px] sm:min-h-0 px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    attendanceView === 'trend'
                      ? 'bg-white dark:bg-[#232B3B] text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Tendance
                </button>
              </div>
            </div>
          </div>

          {attendanceData && (
            <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#EAE7DF] dark:divide-[#1F2736] border border-[#E5E2D9] dark:border-[#232B3B] bg-[#FAF9F5]/60 dark:bg-[#151B27] rounded-xl mb-4 overflow-hidden">
              {ATTENDANCE_SERIES.map((series) => {
                const count = attendanceData.totals[series.key];
                const total = attendanceData.totals.totalRecorded;
                const pct = total > 0 ? Math.round((count / total) * 100) : 0;
                return (
                  <div key={series.key} className="px-3 py-2.5">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="w-2 h-2 rounded-xs shrink-0"
                        style={{ backgroundColor: series.color }}
                        aria-hidden="true"
                      />
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        {series.label}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-baseline justify-between gap-2">
                      <span className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {count}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
                        {pct}%
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {attendanceAnalyticsQuery.isLoading ? (
            <div className="h-64 bg-[#FAF9F5] dark:bg-[#181F2C] rounded-xl animate-pulse border border-[#EAE7DF] dark:border-[#232B3B]" />
          ) : attendanceAnalyticsQuery.isError ? (
            <div className="h-64 flex items-center justify-center text-sm text-rose-600 dark:text-rose-400 border border-dashed border-rose-200 dark:border-rose-900/50 rounded-md px-4 text-center">
              Impossible de charger les statistiques de présence par classe.
            </div>
          ) : !hasAnyAttendanceRecords || attendanceByClass.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center text-center border border-dashed border-slate-200 dark:border-slate-700 rounded-md px-6">
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Aucun appel enregistré sur cette période
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-sm">
                Enregistrez les présences depuis le module d’appel quotidien pour visualiser la
                répartition par classe et la courbe d’assiduité.
              </p>
            </div>
          ) : attendanceView === 'classes' ? (
            <div className="space-y-2.5">
              {/* Interactive series toggles */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-slate-400 dark:text-slate-500">
                  Cliquez une série pour filtrer
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {ATTENDANCE_SERIES.map((series) => {
                    const active = visibleSeries[series.key];
                    return (
                      <button
                        key={series.key}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleSeries(series.key)}
                        className={`inline-flex items-center gap-1.5 px-2 py-1 text-[11px] font-medium rounded border transition-opacity cursor-pointer ${
                          active
                            ? 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/70 text-slate-700 dark:text-slate-200'
                            : 'border-slate-200/60 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-400 dark:text-slate-500 opacity-55'
                        }`}
                      >
                        <span
                          className="w-2 h-2 rounded-xs shrink-0"
                          style={{ backgroundColor: series.color }}
                          aria-hidden="true"
                        />
                        {series.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <ChartScrollContainer itemCount={attendanceByClass.length} heightClassName="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={attendanceByClass}
                    margin={{ top: 8, right: 8, left: -18, bottom: 4 }}
                    barCategoryGap="24%"
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke={chartTheme.grid}
                      vertical={false}
                    />
                    <XAxis
                      dataKey="className"
                      tick={{ fontSize: 11, fill: chartTheme.tick }}
                      axisLine={{ stroke: chartTheme.axis }}
                      tickLine={false}
                      interval={0}
                      angle={attendanceByClass.length > 5 ? -20 : 0}
                      textAnchor={attendanceByClass.length > 5 ? 'end' : 'middle'}
                      height={attendanceByClass.length > 5 ? 44 : 28}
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
                        const row = payload[0]?.payload as AttendanceClassAnalyticsItem | undefined;
                        if (!row) return null;
                        return (
                          <ChartTooltipCard
                            title={row.className}
                            subtitle={row.levelName}
                            rows={activeSeriesList.map((s) => ({
                              label: s.label,
                              value: String(row[s.key]),
                              color: s.color,
                            }))}
                            footer={{
                              label: 'Assiduité',
                              value:
                                row.attendanceRatePct !== null
                                  ? `${row.attendanceRatePct}%`
                                  : 'Non saisi',
                            }}
                          />
                        );
                      }}
                    />
                    {ATTENDANCE_SERIES.map((series) =>
                      visibleSeries[series.key] ? (
                        <Bar
                          key={series.key}
                          dataKey={series.key}
                          name={series.label}
                          stackId="att"
                          fill={series.color}
                          maxBarSize={38}
                          radius={
                            topVisibleSeriesKey === series.key ? [4, 4, 0, 0] : [0, 0, 0, 0]
                          }
                        />
                      ) : null
                    )}
                  </BarChart>
                </ResponsiveContainer>
              </ChartScrollContainer>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-0.5 bg-emerald-500 inline-block" aria-hidden="true" />
                  Taux de présence quotidien (%)
                </span>
                <span className="flex items-center gap-1.5 font-mono tabular-nums">
                  <span
                    className="w-3 border-t border-dashed border-amber-500 inline-block"
                    aria-hidden="true"
                  />
                  Objectif 90%
                </span>
              </div>

              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={attendanceTrend}
                    margin={{ top: 10, right: 12, left: -14, bottom: 4 }}
                  >
                    <defs>
                      <linearGradient id="attendanceRateGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#10B981" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#10B981" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke={chartTheme.grid}
                      vertical={false}
                    />
                    <XAxis
                      dataKey="shortDate"
                      tick={{ fontSize: 11, fill: chartTheme.tick }}
                      axisLine={{ stroke: chartTheme.axis }}
                      tickLine={false}
                    />
                    <YAxis
                      domain={[0, 100]}
                      unit="%"
                      tick={{ fontSize: 11, fill: chartTheme.tick }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <ReferenceLine
                      y={90}
                      stroke="#F59E0B"
                      strokeDasharray="4 4"
                      strokeWidth={1.5}
                    />
                    <Tooltip
                      cursor={{ stroke: chartTheme.axis, strokeWidth: 1, strokeDasharray: '3 3' }}
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const pt = payload[0]?.payload as
                          | (AttendanceTrendPoint & { shortDate: string })
                          | undefined;
                        if (!pt) return null;
                        return (
                          <ChartTooltipCard
                            title={`Appel du ${pt.date}`}
                            rows={[
                              { label: 'Présents', value: String(pt.presentCount), color: '#10B981' },
                              { label: 'Retards', value: String(pt.lateCount), color: '#F59E0B' },
                              { label: 'Justifiés', value: String(pt.excusedCount), color: '#0EA5E9' },
                              { label: 'Absents', value: String(pt.absentCount), color: '#F43F5E' },
                            ]}
                            footer={{
                              label: 'Taux de présence',
                              value:
                                pt.attendanceRatePct !== null
                                  ? `${pt.attendanceRatePct}%`
                                  : 'Aucun appel',
                            }}
                          />
                        );
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="attendanceRatePct"
                      name="Taux de présence (%)"
                      stroke="#10B981"
                      strokeWidth={2.5}
                      fill="url(#attendanceRateGradient)"
                      connectNulls
                      dot={{
                        r: 3,
                        fill: '#10B981',
                        strokeWidth: 1.5,
                        stroke: chartTheme.cardBg,
                      }}
                      activeDot={{
                        r: 5,
                        fill: '#10B981',
                        strokeWidth: 2,
                        stroke: chartTheme.cardBg,
                      }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </section>
      )}

      {showGradesChart && (
        <section
          aria-label="Moyennes générales par classe"
          className={`${
            showAttendanceChart ? 'lg:col-span-6' : 'lg:col-span-12'
          } bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-2xl p-4 sm:p-6 flex flex-col`}
        >
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 mb-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Award className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Moyennes générales par classe
                </h2>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                {gradesData?.academicYear?.name ?? 'Année en cours'}
                {gradesData?.selectedTerm ? ` · ${gradesData.selectedTerm.name}` : ''}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {gradesData && gradesData.terms.length > 0 && (
                <select
                  aria-label="Filtrer les moyennes par période"
                  value={gradesData.selectedTerm?.id ?? ''}
                  onChange={(e) => setSelectedTermId(Number(e.target.value) || null)}
                  className="min-h-[36px] sm:min-h-0 px-2.5 py-1.5 text-xs bg-[#FAF9F5] dark:bg-[#181F2C] border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg text-slate-700 dark:text-slate-200"
                >
                  {gradesData.terms.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                onClick={() =>
                  setGradeSortBy((prev) => (prev === 'default' ? 'averageDesc' : 'default'))
                }
                title="Changer l’ordre d’affichage des classes"
                className={`inline-flex items-center gap-1 min-h-[36px] sm:min-h-0 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                  gradeSortBy === 'averageDesc'
                    ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300'
                    : 'bg-[#FAF9F5] dark:bg-[#181F2C] border-[#E5E2D9] dark:border-[#252E3F] text-slate-700 dark:text-slate-300 hover:bg-[#F0EEE8] dark:hover:bg-[#1E2738]'
                }`}
              >
                <ArrowUpDown className="w-3.5 h-3.5 shrink-0" />
                {gradeSortBy === 'averageDesc' ? 'Tri : Moyenne' : 'Ordre'}
              </button>

              <Link
                to="/grades"
                className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-300 whitespace-nowrap"
              >
                Notes
              </Link>
            </div>
          </div>

          {gradesData && (
            <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[#EAE7DF] dark:divide-[#1F2736] border border-[#E5E2D9] dark:border-[#232B3B] bg-[#FAF9F5]/60 dark:bg-[#151B27] rounded-xl mb-4 overflow-hidden">
              <div className="px-3 py-2.5">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Moyenne établissement
                </p>
                <p className="mt-0.5 text-sm font-bold font-mono tabular-nums text-indigo-600 dark:text-indigo-400">
                  {gradesData.summary.overallAverageOn20 !== null
                    ? `${gradesData.summary.overallAverageOn20.toFixed(2)} / 20`
                    : '—'}
                </p>
              </div>
              <div className="px-3 py-2.5">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Réussite (≥ 10)
                </p>
                <p className="mt-0.5 text-sm font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                  {gradesData.summary.overallPassRatePct !== null
                    ? `${gradesData.summary.overallPassRatePct}%`
                    : '—'}
                </p>
              </div>
              <div className="px-3 py-2.5">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Classes évaluées
                </p>
                <p className="mt-0.5 text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {gradesData.summary.evaluatedClassesCount} / {gradesData.summary.totalClassesCount}
                </p>
              </div>
            </div>
          )}

          {gradesAnalyticsQuery.isLoading ? (
            <div className="h-64 bg-[#FAF9F5] dark:bg-[#181F2C] rounded-xl animate-pulse border border-[#EAE7DF] dark:border-[#232B3B]" />
          ) : gradesAnalyticsQuery.isError ? (
            <div className="h-64 flex items-center justify-center text-sm text-rose-600 dark:text-rose-400 border border-dashed border-rose-200 dark:border-rose-900/50 rounded-md px-4 text-center">
              Impossible de calculer les moyennes générales par classe.
            </div>
          ) : gradeChartRows.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center text-center border border-dashed border-slate-200 dark:border-slate-700 rounded-md px-6">
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Aucune note saisie sur cette période
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-sm">
                Créez des évaluations et saisissez les résultats par matière pour comparer les
                moyennes générales pondérées des classes.
              </p>
              <Link
                to="/grades"
                className="mt-4 px-3 py-1.5 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-md"
              >
                Ouvrir les évaluations
              </Link>
            </div>
          ) : (
            <div className="space-y-2.5">
              {/* Performance tier key */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-xs bg-emerald-500" aria-hidden="true" />
                    ≥ 14 Très bien
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-xs bg-indigo-600" aria-hidden="true" />
                    10 – 13,9 Satisfaisant
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-xs bg-rose-500" aria-hidden="true" />
                    &lt; 10 À suivre
                  </span>
                </div>
                <span className="inline-flex items-center gap-1.5 font-mono tabular-nums text-amber-600 dark:text-amber-400">
                  <span
                    className="w-3 border-t border-dashed border-amber-500 inline-block"
                    aria-hidden="true"
                  />
                  Seuil 10/20
                </span>
              </div>

              <ChartScrollContainer itemCount={gradeChartRows.length} heightClassName="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={gradeChartRows}
                    margin={{ top: 10, right: 8, left: -18, bottom: 4 }}
                    barCategoryGap="24%"
                  >
                    <defs>
                      <linearGradient id="gradeEmeraldGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#10B981" stopOpacity={0.95} />
                        <stop offset="100%" stopColor="#059669" stopOpacity={0.78} />
                      </linearGradient>
                      <linearGradient id="gradeIndigoGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#366AF5" stopOpacity={0.95} />
                        <stop offset="100%" stopColor="#1E4ED8" stopOpacity={0.85} />
                      </linearGradient>
                      <linearGradient id="gradeRoseGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#FB7185" stopOpacity={0.95} />
                        <stop offset="100%" stopColor="#E11D48" stopOpacity={0.8} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke={chartTheme.grid}
                      vertical={false}
                    />
                    <XAxis
                      dataKey="className"
                      tick={{ fontSize: 11, fill: chartTheme.tick }}
                      axisLine={{ stroke: chartTheme.axis }}
                      tickLine={false}
                      interval={0}
                      angle={gradeChartRows.length > 5 ? -20 : 0}
                      textAnchor={gradeChartRows.length > 5 ? 'end' : 'middle'}
                      height={gradeChartRows.length > 5 ? 44 : 28}
                    />
                    <YAxis
                      domain={[0, 20]}
                      ticks={[0, 5, 10, 15, 20]}
                      tick={{ fontSize: 11, fill: chartTheme.tick }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <ReferenceLine
                      y={10}
                      stroke="#F59E0B"
                      strokeDasharray="4 4"
                      strokeWidth={1.5}
                    />
                    <Tooltip
                      cursor={{ fill: chartTheme.cursor }}
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const row = payload[0]?.payload as ClassAverageAnalyticsItem | undefined;
                        if (!row) return null;
                        const tierColor =
                          row.generalAverageOn20 !== null && row.generalAverageOn20 >= 14
                            ? '#10B981'
                            : row.generalAverageOn20 !== null && row.generalAverageOn20 >= 10
                            ? '#1E4ED8'
                            : '#F43F5E';
                        return (
                          <ChartTooltipCard
                            title={row.className}
                            subtitle={row.levelName}
                            rows={[
                              {
                                label: 'Moyenne générale',
                                value:
                                  row.generalAverageOn20 !== null
                                    ? `${row.generalAverageOn20.toFixed(2)} / 20`
                                    : '—',
                                color: tierColor,
                              },
                              {
                                label: 'Élèves évalués',
                                value: `${row.evaluatedStudentsCount} / ${row.enrolledStudentsCount}`,
                              },
                            ]}
                            footer={{
                              label: 'Taux de réussite',
                              value:
                                row.passRatePct !== null ? `${row.passRatePct}%` : '—',
                            }}
                          />
                        );
                      }}
                    />
                    <Bar
                      dataKey="generalAverageOn20"
                      name="Moyenne générale (/20)"
                      radius={[5, 5, 0, 0]}
                      maxBarSize={42}
                      background={{ fill: chartTheme.track, radius: 5 }}
                    >
                      {gradeChartRows.map((entry) => (
                        <Cell
                          key={entry.classId}
                          fill={getAverageFillId(entry.generalAverageOn20)}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </ChartScrollContainer>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
