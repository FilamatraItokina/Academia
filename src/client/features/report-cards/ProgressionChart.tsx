import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { ReportCardProgressionPoint } from '../../types/api.ts';

interface ProgressionChartProps {
  points: ReportCardProgressionPoint[];
  cohortLabel: string;
  compact?: boolean;
}

function shortPeriodName(name: string, idx: number): string {
  const lower = name.toLowerCase();
  if (lower.includes('trimestre')) {
    const m = name.match(/\d+/);
    return m ? `T${m[0]}` : `T${idx + 1}`;
  }
  if (lower.includes('semestre')) {
    const m = name.match(/\d+/);
    return m ? `S${m[0]}` : `S${idx + 1}`;
  }
  return name.length > 10 ? `${name.slice(0, 9)}.` : name;
}

export function ProgressionChart({ points, cohortLabel, compact = false }: ProgressionChartProps) {
  const chartData = points.map((p, idx) => ({
    ...p,
    shortLabel: shortPeriodName(p.termName, idx),
  }));

  const hasAnyValue = chartData.some(
    (d) => d.studentAverage !== null || d.cohortAverage !== null
  );

  return (
    <div className="border border-slate-200 dark:border-slate-700/80 rounded-lg bg-slate-50/60 dark:bg-slate-800/30 p-3.5 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Progression de la moyenne générale
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Élève comparé à la moyenne {cohortLabel || 'du niveau'} (/20)
          </p>
        </div>

        <div className="flex items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 h-0.5 bg-indigo-600 dark:bg-indigo-400 inline-block" aria-hidden="true" />
            Élève
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="w-4 h-0 border-t-2 border-dashed border-slate-500 dark:border-slate-400 inline-block"
              aria-hidden="true"
            />
            Moy. niveau
          </span>
        </div>
      </div>

      {!hasAnyValue ? (
        <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
          Aucune moyenne disponible pour tracer la courbe de progression.
        </p>
      ) : (
        <div className={compact ? 'h-40 w-full' : 'h-48 w-full'}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData} margin={{ top: 10, right: 14, left: -18, bottom: 2 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#cbd5e1" strokeOpacity={0.5} />
              <XAxis
                dataKey="shortLabel"
                tick={{ fontSize: 11, fill: '#64748b' }}
                axisLine={{ stroke: '#cbd5e1' }}
                tickLine={false}
              />
              <YAxis
                domain={[0, 20]}
                ticks={[0, 5, 10, 15, 20]}
                tick={{ fontSize: 11, fill: '#64748b' }}
                axisLine={false}
                tickLine={false}
              />
              <ReferenceLine
                y={10}
                stroke="#94a3b8"
                strokeDasharray="4 4"
                strokeOpacity={0.8}
              />
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const row = payload[0].payload as ReportCardProgressionPoint & { shortLabel: string };
                  return (
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md px-3 py-2 text-xs shadow-sm space-y-1">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">
                        {row.termName}
                      </p>
                      <p className="font-mono tabular-nums text-indigo-700 dark:text-indigo-300">
                        Élève : {row.studentAverage !== null ? `${row.studentAverage.toFixed(2)} / 20` : '—'}
                      </p>
                      <p className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        Niveau : {row.cohortAverage !== null ? `${row.cohortAverage.toFixed(2)} / 20` : '—'}
                      </p>
                      {row.rank !== null && (
                        <p className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          Rang : {row.rank}e / {row.totalStudents}
                        </p>
                      )}
                    </div>
                  );
                }}
              />
              <Line
                type="monotone"
                dataKey="cohortAverage"
                name="Moy. niveau"
                stroke="#64748b"
                strokeWidth={2}
                strokeDasharray="5 4"
                dot={{ r: 3, fill: '#ffffff', stroke: '#64748b', strokeWidth: 1.5 }}
                activeDot={{ r: 4.5 }}
                connectNulls
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="studentAverage"
                name="Élève"
                stroke="#4338ca"
                strokeWidth={2.5}
                dot={{ r: 4, fill: '#4338ca', stroke: '#ffffff', strokeWidth: 1.5 }}
                activeDot={{ r: 5.5 }}
                connectNulls
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}

      {chartData.length <= 1 && hasAnyValue && (
        <p className="text-[11px] text-slate-500 dark:text-slate-400 italic text-center">
          Période initiale — la courbe s’enrichira automatiquement aux périodes suivantes.
        </p>
      )}
    </div>
  );
}
