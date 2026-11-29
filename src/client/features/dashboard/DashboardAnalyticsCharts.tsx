import { useQuery } from '@tanstack/react-query';
import { Award, CheckCircle2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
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

interface DashboardAnalyticsChartsProps {
  selectedAcademicYearId: number | null;
  canReadAttendance: boolean;
  canReadClasses: boolean;
  canReadGrades: boolean;
}

function formatShortDate(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}`;
}

function getAverageBarColor(avg: number | null, isDark: boolean): string {
  if (avg === null) return isDark ? '#334155' : '#CBD5E1';
  if (avg >= 14) return '#10B981';
  if (avg >= 10) return '#4F46E5';
  return '#F43F5E';
}

export function DashboardAnalyticsCharts({
  selectedAcademicYearId,
  canReadAttendance,
  canReadClasses,
  canReadGrades,
}: DashboardAnalyticsChartsProps) {
  const { isDark } = useTheme();
  const [attendanceDays, setAttendanceDays] = useState<1 | 7 | 30>(7);
  const [attendanceView, setAttendanceView] = useState<'classes' | 'trend'>('classes');
  const [selectedTermId, setSelectedTermId] = useState<number | null>(null);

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

  if (!showAttendanceChart && !showGradesChart) {
    return null;
  }

  const attendanceData = attendanceAnalyticsQuery.data;
  const attendanceByClass = attendanceData?.classes ?? [];
  const attendanceTrend = (attendanceData?.trend ?? []).map((pt) => ({
    ...pt,
    shortDate: formatShortDate(pt.date),
  }));
  const hasAnyAttendanceRecords = (attendanceData?.totals.totalRecorded ?? 0) > 0;

  const gradesData = gradesAnalyticsQuery.data;
  const gradeClasses = gradesData?.classes ?? [];
  const gradeChartRows = gradeClasses.filter((c) => c.generalAverageOn20 !== null);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {showAttendanceChart && (
        <section
          aria-label="Statistiques de présence par classe"
          className={`${
            showGradesChart ? 'lg:col-span-6' : 'lg:col-span-12'
          } bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 flex flex-col`}
        >
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 mb-4">
            <div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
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

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <div className="flex items-center gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md">
                {([1, 7, 30] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setAttendanceDays(d)}
                    className={`px-2 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                      attendanceDays === d
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {d === 1 ? "Aujourd'hui" : `${d}j`}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md">
                <button
                  type="button"
                  onClick={() => setAttendanceView('classes')}
                  className={`px-2 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                    attendanceView === 'classes'
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Par classe
                </button>
                <button
                  type="button"
                  onClick={() => setAttendanceView('trend')}
                  className={`px-2 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                    attendanceView === 'trend'
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Tendance
                </button>
              </div>
            </div>
          </div>

          {attendanceData && (
            <div className="grid grid-cols-4 gap-2 mb-4">
              <div className="px-3 py-2 rounded-md bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900/50">
                <p className="text-[11px] text-emerald-700 dark:text-emerald-400">Présents</p>
                <p className="text-sm font-bold font-mono tabular-nums text-emerald-900 dark:text-emerald-200">
                  {attendanceData.totals.presentCount}
                </p>
              </div>
              <div className="px-3 py-2 rounded-md bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-900/50">
                <p className="text-[11px] text-amber-700 dark:text-amber-400">Retards</p>
                <p className="text-sm font-bold font-mono tabular-nums text-amber-900 dark:text-amber-200">
                  {attendanceData.totals.lateCount}
                </p>
              </div>
              <div className="px-3 py-2 rounded-md bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200/70 dark:border-sky-900/50">
                <p className="text-[11px] text-sky-700 dark:text-sky-400">Justifiés</p>
                <p className="text-sm font-bold font-mono tabular-nums text-sky-900 dark:text-sky-200">
                  {attendanceData.totals.excusedCount}
                </p>
              </div>
              <div className="px-3 py-2 rounded-md bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-900/50">
                <p className="text-[11px] text-rose-700 dark:text-rose-400">Absents</p>
                <p className="text-sm font-bold font-mono tabular-nums text-rose-900 dark:text-rose-200">
                  {attendanceData.totals.absentCount}
                </p>
              </div>
            </div>
          )}

          {attendanceAnalyticsQuery.isLoading ? (
            <div className="h-64 bg-slate-50 dark:bg-slate-800/50 rounded-md animate-pulse border border-slate-100 dark:border-slate-800" />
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
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={attendanceByClass}
                  margin={{ top: 8, right: 12, left: -16, bottom: 8 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke={isDark ? '#1E293B' : '#E2E8F0'}
                    vertical={false}
                  />
                  <XAxis
                    dataKey="className"
                    tick={{ fontSize: 11, fill: isDark ? '#94A3B8' : '#475569' }}
                    axisLine={{ stroke: isDark ? '#334155' : '#CBD5E1' }}
                    tickLine={false}
                    interval={0}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: isDark ? '#94A3B8' : '#475569' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: isDark ? '#020617' : '#0F172A',
                      border: isDark ? '1px solid #334155' : 'none',
                      borderRadius: '6px',
                      color: '#FFFFFF',
                      fontSize: '12px',
                    }}
                    labelFormatter={(label, payload) => {
                      const row = payload?.[0]?.payload as AttendanceClassAnalyticsItem | undefined;
                      if (!row) return String(label);
                      const rate =
                        row.attendanceRatePct !== null ? `${row.attendanceRatePct}% présence` : 'Non saisi';
                      return `${label} (${row.levelName}) — ${rate}`;
                    }}
                  />
                  <Legend
                    verticalAlign="top"
                    align="right"
                    iconType="square"
                    wrapperStyle={{
                      fontSize: '11px',
                      paddingBottom: '8px',
                      color: isDark ? '#CBD5E1' : '#334155',
                    }}
                  />
                  <Bar
                    dataKey="presentCount"
                    name="Présents"
                    stackId="att"
                    fill="#10B981"
                  />
                  <Bar
                    dataKey="lateCount"
                    name="Retards"
                    stackId="att"
                    fill="#F59E0B"
                  />
                  <Bar
                    dataKey="excusedCount"
                    name="Justifiés"
                    stackId="att"
                    fill="#0EA5E9"
                  />
                  <Bar
                    dataKey="absentCount"
                    name="Absents"
                    stackId="att"
                    fill="#F43F5E"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={attendanceTrend}
                  margin={{ top: 8, right: 12, left: -16, bottom: 8 }}
                >
                  <defs>
                    <linearGradient id="attendanceRateGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10B981" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#10B981" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke={isDark ? '#1E293B' : '#E2E8F0'}
                    vertical={false}
                  />
                  <XAxis
                    dataKey="shortDate"
                    tick={{ fontSize: 11, fill: isDark ? '#94A3B8' : '#475569' }}
                    axisLine={{ stroke: isDark ? '#334155' : '#CBD5E1' }}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[0, 100]}
                    unit="%"
                    tick={{ fontSize: 11, fill: isDark ? '#94A3B8' : '#475569' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: isDark ? '#020617' : '#0F172A',
                      border: isDark ? '1px solid #334155' : 'none',
                      borderRadius: '6px',
                      color: '#FFFFFF',
                      fontSize: '12px',
                    }}
                    formatter={(value) => [
                      value !== null && value !== undefined ? `${value}%` : 'Aucun appel',
                      'Taux de présence',
                    ]}
                    labelFormatter={(_label, payload) => {
                      const pt = payload?.[0]?.payload as
                        | (AttendanceTrendPoint & { shortDate: string })
                        | undefined;
                      if (!pt) return '';
                      return `${pt.date} · ${pt.presentCount} P / ${pt.lateCount} R / ${pt.absentCount + pt.excusedCount} Abs`;
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="attendanceRatePct"
                    name="Taux de présence (%)"
                    stroke="#10B981"
                    strokeWidth={2}
                    fill="url(#attendanceRateGradient)"
                    connectNulls
                    dot={{ r: 3, fill: '#10B981' }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      )}

      {showGradesChart && (
        <section
          aria-label="Moyennes générales par classe"
          className={`${
            showAttendanceChart ? 'lg:col-span-6' : 'lg:col-span-12'
          } bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 flex flex-col`}
        >
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 mb-4">
            <div>
              <div className="flex items-center gap-2">
                <Award className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Moyennes générales par classe
                </h2>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                {gradesData?.academicYear?.name ?? 'Année en cours'}
                {gradesData?.selectedTerm ? ` · ${gradesData.selectedTerm.name}` : ''}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {gradesData && gradesData.terms.length > 0 && (
                <select
                  aria-label="Filtrer les moyennes par période"
                  value={gradesData.selectedTerm?.id ?? ''}
                  onChange={(e) => setSelectedTermId(Number(e.target.value) || null)}
                  className="px-2.5 py-1.5 text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-200"
                >
                  {gradesData.terms.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              )}
              <Link
                to="/grades"
                className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-300 whitespace-nowrap"
              >
                Notes
              </Link>
            </div>
          </div>

          {gradesData && (
            <div className="grid grid-cols-3 gap-2 mb-4">
              <div className="px-3 py-2 rounded-md bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-900/50">
                <p className="text-[11px] text-indigo-700 dark:text-indigo-400">
                  Moyenne établissement
                </p>
                <p className="text-sm font-bold font-mono tabular-nums text-indigo-900 dark:text-indigo-200">
                  {gradesData.summary.overallAverageOn20 !== null
                    ? `${gradesData.summary.overallAverageOn20.toFixed(2)} / 20`
                    : '—'}
                </p>
              </div>
              <div className="px-3 py-2 rounded-md bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900/50">
                <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                  Réussite (≥ 10)
                </p>
                <p className="text-sm font-bold font-mono tabular-nums text-emerald-900 dark:text-emerald-200">
                  {gradesData.summary.overallPassRatePct !== null
                    ? `${gradesData.summary.overallPassRatePct}%`
                    : '—'}
                </p>
              </div>
              <div className="px-3 py-2 rounded-md bg-slate-100/80 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700">
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  Classes évaluées
                </p>
                <p className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {gradesData.summary.evaluatedClassesCount} / {gradesData.summary.totalClassesCount}
                </p>
              </div>
            </div>
          )}

          {gradesAnalyticsQuery.isLoading ? (
            <div className="h-64 bg-slate-50 dark:bg-slate-800/50 rounded-md animate-pulse border border-slate-100 dark:border-slate-800" />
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
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={gradeChartRows}
                  margin={{ top: 12, right: 12, left: -16, bottom: 8 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke={isDark ? '#1E293B' : '#E2E8F0'}
                    vertical={false}
                  />
                  <XAxis
                    dataKey="className"
                    tick={{ fontSize: 11, fill: isDark ? '#94A3B8' : '#475569' }}
                    axisLine={{ stroke: isDark ? '#334155' : '#CBD5E1' }}
                    tickLine={false}
                    interval={0}
                  />
                  <YAxis
                    domain={[0, 20]}
                    ticks={[0, 5, 10, 15, 20]}
                    tick={{ fontSize: 11, fill: isDark ? '#94A3B8' : '#475569' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <ReferenceLine
                    y={10}
                    stroke="#F59E0B"
                    strokeDasharray="4 4"
                    label={{
                      value: 'Seuil 10/20',
                      position: 'insideTopRight',
                      fill: isDark ? '#FBBF24' : '#B45309',
                      fontSize: 10,
                    }}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: isDark ? '#020617' : '#0F172A',
                      border: isDark ? '1px solid #334155' : 'none',
                      borderRadius: '6px',
                      color: '#FFFFFF',
                      fontSize: '12px',
                    }}
                    formatter={(value, _name, item) => {
                      const row = item.payload as ClassAverageAnalyticsItem;
                      const passTxt =
                        row.passRatePct !== null ? `${row.passRatePct}% réussite` : '—';
                      return [`${Number(value).toFixed(2)} / 20 (${passTxt})`, 'Moyenne classe'];
                    }}
                    labelFormatter={(label, payload) => {
                      const row = payload?.[0]?.payload as ClassAverageAnalyticsItem | undefined;
                      if (!row) return String(label);
                      return `${label} (${row.levelName}) · ${row.evaluatedStudentsCount}/${row.enrolledStudentsCount} évalué(s)`;
                    }}
                  />
                  <Bar
                    dataKey="generalAverageOn20"
                    name="Moyenne générale (/20)"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={44}
                  >
                    {gradeChartRows.map((entry) => (
                      <Cell
                        key={entry.classId}
                        fill={getAverageBarColor(entry.generalAverageOn20, isDark)}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
