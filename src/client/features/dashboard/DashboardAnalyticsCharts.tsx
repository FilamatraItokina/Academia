import { useQuery } from '@tanstack/react-query';
import { ArrowUpDown, Award } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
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
  canReadClasses: boolean;
  canReadGrades: boolean;
}

function getAverageFillId(avg: number | null): string {
  if (avg === null) return '#CBD5E1';
  if (avg >= 14) return 'url(#gradeEmeraldGrad)';
  if (avg >= 10) return 'url(#gradeIndigoGrad)';
  return 'url(#gradeRoseGrad)';
}

export function DashboardAnalyticsCharts({
  selectedAcademicYearId,
  canReadClasses,
  canReadGrades,
}: DashboardAnalyticsChartsProps) {
  const { isDark } = useTheme();
  const chartTheme = getChartTheme(isDark);

  const [selectedTermId, setSelectedTermId] = useState<number | null>(null);
  const [gradeSortBy, setGradeSortBy] = useState<'default' | 'averageDesc'>('default');

  const showGradesChart = canReadGrades && canReadClasses;

  useEffect(() => {
    setSelectedTermId(null);
  }, [selectedAcademicYearId]);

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

  if (!showGradesChart) {
    return null;
  }

  return (
    <section
      aria-label="Moyennes générales par classe"
      className="bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-2xl p-4 sm:p-6 flex flex-col"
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
  );
}
