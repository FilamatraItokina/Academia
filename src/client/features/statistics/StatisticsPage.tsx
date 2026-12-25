import { useQuery } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AppLayout } from '../../components/layout/AppLayout.tsx';
import { ErrorBanner, TableSkeleton } from '../../components/ui/States.tsx';
import { useWorkspace } from '../../context/WorkspaceContext.tsx';
import { apiFetch } from '../../services/apiClient.ts';

interface StatisticsOverview {
  selectedYear: { id: number; name: string } | null;
  selectedTerm: { id: number; name: string } | null;
  kpis: {
    totalStudents: number;
    maleCount: number;
    femaleCount: number;
    classesCount: number;
    overallAverage: number | null;
    passRatePct: number | null;
    attendanceRatePct: number | null;
    totalAbsences: number;
    totalLates: number;
  };
  headcountByClass: Array<{ className: string; enrolled: number; capacity: number }>;
  headcountByLevel: Array<{ label: string; cycle: string; count: number }>;
  headcountBySeries: Array<{ label: string; count: number }>;
  evolutionByYear: Array<{ academicYearName: string; studentsCount: number }>;
  attendanceTotals: { PRESENT: number; ABSENT: number; LATE: number; EXCUSED: number };
  attendanceTrend: Array<{ date: string; present: number; absent: number; late: number }>;
  averagesByClass: Array<{ className: string; average: number | null; passRatePct: number | null }>;
  averagesBySubject: Array<{ subjectName: string; color: string; average: number; gradesCount: number }>;
  termTrends: Array<{ termName: string; average: number | null; passRatePct: number | null }>;
  scoreDistribution: Array<{ range: string; count: number }>;
  topStudents: Array<{ studentId: number; fullName: string; className: string; average: number; decision: string }>;
}

const CHART_COLORS = ['#1e4ed8', '#0f766e', '#b45309', '#be123c', '#4338ca', '#0369a1'];

export function StatisticsPage() {
  const { yearId, termId } = useWorkspace();

  const statsQuery = useQuery({
    queryKey: ['statistics-overview', yearId, termId],
    queryFn: () => {
      const params = new URLSearchParams();
      if (yearId) params.set('academicYearId', String(yearId));
      if (termId) params.set('termId', String(termId));
      const qs = params.toString();
      return apiFetch<StatisticsOverview>(qs ? `/statistics/overview?${qs}` : '/statistics/overview');
    },
  });

  const data = statsQuery.data;

  return (
    <AppLayout>
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
            Statistiques &amp; Analyses
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Indicateurs calculés en temps réel depuis la base SQLite locale
            {data?.selectedYear ? ` — ${data.selectedYear.name}` : ''}
            {data?.selectedTerm ? ` · ${data.selectedTerm.name}` : ''}.
          </p>
        </div>

        {statsQuery.isLoading ? (
          <TableSkeleton rows={5} cols={4} />
        ) : statsQuery.error ? (
          <ErrorBanner message={(statsQuery.error as Error).message} />
        ) : !data ? null : (
          <>
            {/* KPI strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-xl p-4">
                <p className="text-xs text-slate-500">Effectif actif</p>
                <p className="text-2xl font-display font-bold tabular-nums mt-1">{data.kpis.totalStudents}</p>
                <p className="text-[11px] text-slate-500 tabular-nums mt-1">
                  {data.kpis.maleCount} G · {data.kpis.femaleCount} F · {data.kpis.classesCount} classes
                </p>
              </div>
              <div className="bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-xl p-4">
                <p className="text-xs text-slate-500">Moyenne générale</p>
                <p className="text-2xl font-display font-bold tabular-nums mt-1">
                  {data.kpis.overallAverage !== null ? `${data.kpis.overallAverage.toFixed(2)} /20` : '—'}
                </p>
                <p className="text-[11px] text-slate-500 tabular-nums mt-1">
                  Période sélectionnée
                </p>
              </div>
              <div className="bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-xl p-4">
                <p className="text-xs text-slate-500">Taux de réussite (≥ 10)</p>
                <p className="text-2xl font-display font-bold tabular-nums mt-1">
                  {data.kpis.passRatePct !== null ? `${data.kpis.passRatePct.toFixed(1)} %` : '—'}
                </p>
                <p className="text-[11px] text-slate-500 mt-1">Calculé sur les bulletins</p>
              </div>
              <div className="bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-xl p-4">
                <p className="text-xs text-slate-500">Taux d’assiduité</p>
                <p className="text-2xl font-display font-bold tabular-nums mt-1">
                  {data.kpis.attendanceRatePct !== null ? `${data.kpis.attendanceRatePct.toFixed(1)} %` : '—'}
                </p>
                <p className="text-[11px] text-slate-500 tabular-nums mt-1">
                  {data.kpis.totalAbsences} abs. · {data.kpis.totalLates} retards
                </p>
              </div>
            </div>

            {/* Charts Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* Headcount by Class */}
              <div className="bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-xl p-5">
                <h2 className="font-display text-sm font-bold mb-4">Effectifs par classe</h2>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.headcountByClass}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#94a3b830" />
                      <XAxis dataKey="className" tick={{ fontSize: 11 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar dataKey="enrolled" name="Inscrits" fill="#1e4ed8" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Headcount by Series */}
              <div className="bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-xl p-5">
                <h2 className="font-display text-sm font-bold mb-4">Répartition par série</h2>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={data.headcountBySeries}
                        dataKey="count"
                        nameKey="label"
                        cx="50%"
                        cy="50%"
                        outerRadius={88}
                        label
                      >
                        {data.headcountBySeries.map((_, i) => (
                          <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Averages by Subject */}
              <div className="bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-xl p-5">
                <h2 className="font-display text-sm font-bold mb-4">Moyennes par matière (/20)</h2>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.averagesBySubject} layout="vertical">
                      <CartesianGrid strokeDasharray="3 3" stroke="#94a3b830" />
                      <XAxis type="number" domain={[0, 20]} tick={{ fontSize: 11 }} />
                      <YAxis type="category" dataKey="subjectName" width={110} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar dataKey="average" name="Moyenne" radius={[0, 4, 4, 0]}>
                        {data.averagesBySubject.map((s, i) => (
                          <Cell key={i} fill={s.color || CHART_COLORS[i % CHART_COLORS.length]} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Score Distribution */}
              <div className="bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-xl p-5">
                <h2 className="font-display text-sm font-bold mb-4">Distribution des moyennes générales</h2>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.scoreDistribution}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#94a3b830" />
                      <XAxis dataKey="range" tick={{ fontSize: 11 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar dataKey="count" name="Élèves" fill="#0f766e" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Term Performance Trend */}
              <div className="bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-xl p-5">
                <h2 className="font-display text-sm font-bold mb-4">Évolution par période</h2>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={data.termTrends}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#94a3b830" />
                      <XAxis dataKey="termName" tick={{ fontSize: 11 }} />
                      <YAxis domain={[0, 20]} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Line type="monotone" dataKey="average" name="Moyenne /20" stroke="#1e4ed8" strokeWidth={2} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Enrollment evolution across academic years */}
              <div className="bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-xl p-5">
                <h2 className="font-display text-sm font-bold mb-4">Évolution des effectifs (années)</h2>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={data.evolutionByYear}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#94a3b830" />
                      <XAxis dataKey="academicYearName" tick={{ fontSize: 11 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Line type="monotone" dataKey="studentsCount" name="Élèves" stroke="#b45309" strokeWidth={2} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>

            {/* Top 10 ranking */}
            <div className="bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E5E2D9] dark:border-[#232B3B]">
                <h2 className="font-display text-sm font-bold">Classement — Top 10 élèves</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-[#FAF9F5] dark:bg-[#181F2C] text-xs font-mono uppercase text-slate-500">
                    <tr>
                      <th className="text-left px-4 py-2.5">Rang</th>
                      <th className="text-left px-4 py-2.5">Élève</th>
                      <th className="text-left px-4 py-2.5">Classe</th>
                      <th className="text-right px-4 py-2.5">Moyenne /20</th>
                      <th className="text-left px-4 py-2.5">Décision</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E2D9] dark:divide-[#232B3B]">
                    {data.topStudents.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-xs text-slate-500">
                          Aucun bulletin calculé pour cette période.
                        </td>
                      </tr>
                    ) : (
                      data.topStudents.map((st, idx) => (
                        <tr key={st.studentId}>
                          <td className="px-4 py-2.5 font-mono tabular-nums font-semibold">{idx + 1}</td>
                          <td className="px-4 py-2.5 font-medium">{st.fullName}</td>
                          <td className="px-4 py-2.5 text-xs text-slate-500">{st.className}</td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold">
                            {st.average.toFixed(2)}
                          </td>
                          <td className="px-4 py-2.5 text-xs">{st.decision}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>
    </AppLayout>
  );
}
