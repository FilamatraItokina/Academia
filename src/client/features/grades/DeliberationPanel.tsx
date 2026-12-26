import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { EmptyState, ErrorBanner, TableSkeleton } from '../../components/ui/States.tsx';
import { useAuth } from '../../context/AuthContext.tsx';
import { useToast } from '../../context/ToastContext.tsx';
import { saveBinaryFile } from '../../lib/desktop.ts';
import { apiFetch, apiFetchBlob } from '../../services/apiClient.ts';

type Decision = 'ADMIS' | 'REDOUBLE' | 'ORIENTE' | 'EXCLU' | 'A_DELIBERER';

interface Row {
  studentId: number;
  matricule: string;
  firstName: string;
  lastName: string;
  generalAverage: number | null;
  rank: number | null;
  proposedDecision: Decision;
  finalDecision: Decision;
  isManual: boolean;
  justification: string | null;
  stale: boolean;
}

interface Deliberation {
  status: 'NOT_STARTED' | 'DRAFT' | 'VALIDATED';
  version: number;
  passThreshold: number;
  yearClosed: boolean;
  validatedAt: string | null;
  validatedBy: string | null;
  items: Row[];
  stats: { total: number; admitted: number; repeating: number; pending: number; successRate: number };
}

const LABELS: Record<Decision, string> = {
  ADMIS: 'Admis(e)',
  REDOUBLE: 'Redouble',
  ORIENTE: 'Orienté(e)',
  EXCLU: 'Exclu(e)',
  A_DELIBERER: 'À délibérer',
};

const FIELD =
  'px-3 py-2 min-h-[42px] text-sm rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100';
const BUTTON = `${FIELD} font-medium cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed`;
const PRIMARY =
  'px-3 py-2 min-h-[42px] text-sm rounded-md font-medium bg-indigo-600 text-white cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';

export function DeliberationPanel({ classId, termId }: { classId: number; termId: number }) {
  const { hasPermission } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<number[]>([]);
  const [threshold, setThreshold] = useState('');
  const [decision, setDecision] = useState<Decision>('ADMIS');
  const [justification, setJustification] = useState('');
  const [reason, setReason] = useState('');
  const [confirming, setConfirming] = useState(false);
  const queryKey = ['deliberation', classId, termId];
  const params = `classId=${classId}&termId=${termId}`;

  const query = useQuery({
    queryKey,
    queryFn: () => apiFetch<Deliberation>(`/deliberations?${params}`),
    enabled: classId > 0 && termId > 0,
  });

  const action = useMutation({
    mutationFn: (req: { path: string; method: string; body: Record<string, unknown> }) =>
      apiFetch<Deliberation>(`/deliberations/${req.path}`, {
        method: req.method,
        body: JSON.stringify({ classId, termId, ...req.body }),
      }),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKey, data);
      void queryClient.invalidateQueries({ queryKey: ['report-cards'] });
      void queryClient.invalidateQueries({ queryKey: ['report-card-detail'] });
      setSelected([]);
      setJustification('');
      setReason('');
      setConfirming(false);
    },
    onError: () => {
      setConfirming(false);
      void queryClient.invalidateQueries({ queryKey });
    },
  });
  const run = (path: string, method: string, body: Record<string, unknown>) =>
    action.mutate({ path, method, body });

  if (classId <= 0 || termId <= 0) {
    return <EmptyState title="Sélection incomplète" description="Choisissez une année, une classe et une période." />;
  }
  if (query.isLoading) return <TableSkeleton />;
  const data = query.data;
  if (!data) return <ErrorBanner message={query.error?.message ?? 'Chargement impossible.'} />;

  const locked = data.status === 'VALIDATED' || data.yearClosed;
  const canDecide = !locked && data.status === 'DRAFT' && hasPermission('deliberation:decide');

  const exportCsv = async () => {
    try {
      const blob = await apiFetchBlob(`/deliberations/export.csv?${params}`);
      await saveBinaryFile(blob, `deliberation-${classId}-${termId}.csv`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Export impossible.');
    }
  };

  return (
    <section aria-label="Délibération" className="space-y-4">
      {action.error && <ErrorBanner message={action.error.message} />}

      <dl className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        {[
          ['Élèves', data.stats.total],
          ['Admis', data.stats.admitted],
          ['Redoublants', data.stats.repeating],
          ['À délibérer', data.stats.pending],
          ['Taux de réussite', `${data.stats.successRate} %`],
        ].map(([label, value]) => (
          <div key={label} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3">
            <dt className="text-xs text-slate-500">{label}</dt>
            <dd className="text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">{value}</dd>
          </div>
        ))}
      </dl>

      {data.status === 'VALIDATED' && (
        <p role="status" className="rounded-md bg-emerald-50 dark:bg-emerald-950 p-3 text-sm text-emerald-900 dark:text-emerald-200">
          Délibération validée et verrouillée
          {data.validatedBy ? ` par ${data.validatedBy}` : ''}
          {data.validatedAt ? ` le ${new Date(data.validatedAt).toLocaleDateString('fr-FR')}` : ''}.
        </p>
      )}

      <div className="flex flex-wrap items-end gap-2">
        {!locked && hasPermission('deliberation:generate') && (
          <>
            <label className="text-xs text-slate-500">
              Seuil de passage /20
              <input
                type="number"
                min={0}
                max={20}
                step={0.25}
                value={threshold || data.passThreshold}
                onChange={(e) => setThreshold(e.target.value)}
                className={`${FIELD} block w-28`}
              />
            </label>
            <button
              type="button"
              className={BUTTON}
              disabled={action.isPending}
              onClick={() => run('generate', 'POST', { passThreshold: Number(threshold || data.passThreshold) })}
            >
              Générer les propositions
            </button>
          </>
        )}
        {!locked && data.status === 'DRAFT' && hasPermission('deliberation:validate') && (
          <button type="button" className={PRIMARY} disabled={action.isPending} onClick={() => setConfirming(true)}>
            Valider la délibération
          </button>
        )}
        {data.items.length > 0 && (
          <button type="button" className={BUTTON} onClick={() => void exportCsv()}>
            Exporter (CSV)
          </button>
        )}
      </div>

      {confirming && (
        <div role="alertdialog" aria-label="Récapitulatif avant validation" className="rounded-lg border-2 border-indigo-500 p-4 space-y-3">
          <p className="text-sm text-slate-900 dark:text-slate-100">
            Récapitulatif :{' '}
            {(Object.keys(LABELS) as Decision[])
              .map((d) => `${LABELS[d]} : ${data.items.filter((i) => i.finalDecision === d).length}`)
              .join(' · ')}
            . La validation est définitive tant que la délibération n’est pas réouverte.
          </p>
          <div className="flex gap-2">
            <button type="button" className={PRIMARY} disabled={action.isPending} onClick={() => run('validate', 'POST', { version: data.version })}>
              Confirmer la validation
            </button>
            <button type="button" className={BUTTON} onClick={() => setConfirming(false)}>
              Annuler
            </button>
          </div>
        </div>
      )}

      {data.status === 'VALIDATED' && !data.yearClosed && hasPermission('deliberation:reopen') && (
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            aria-label="Motif de réouverture"
            placeholder="Motif de réouverture (10 caractères min.)"
            className={`${FIELD} flex-1`}
          />
          <button type="button" className={BUTTON} disabled={reason.trim().length < 10 || action.isPending} onClick={() => run('reopen', 'POST', { reason })}>
            Rouvrir
          </button>
        </div>
      )}

      {canDecide && selected.length > 0 && (
        <div className="flex flex-col sm:flex-row gap-2 rounded-lg border border-slate-200 dark:border-slate-700 p-3">
          <select aria-label="Nouvelle décision" value={decision} onChange={(e) => setDecision(e.target.value as Decision)} className={FIELD}>
            {(Object.keys(LABELS) as Decision[]).map((d) => (
              <option key={d} value={d}>{LABELS[d]}</option>
            ))}
          </select>
          <input
            value={justification}
            onChange={(e) => setJustification(e.target.value)}
            aria-label="Justification"
            placeholder="Justification obligatoire"
            className={`${FIELD} flex-1`}
          />
          <button
            type="button"
            className={PRIMARY}
            disabled={justification.trim().length < 5 || action.isPending}
            onClick={() => run('decisions', 'PATCH', { version: data.version, studentIds: selected, decision, justification })}
          >
            Appliquer à {selected.length} élève(s)
          </button>
        </div>
      )}

      {data.items.length === 0 ? (
        <EmptyState title="Aucun élève" description="Aucun élève actif dans cette classe." />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
          <table className="w-full min-w-[640px] text-sm text-left text-slate-800 dark:text-slate-200">
            <thead className="text-xs text-slate-500">
              <tr>
                <th className="p-2">
                  <input
                    type="checkbox"
                    aria-label="Tout sélectionner"
                    disabled={!canDecide}
                    checked={selected.length === data.items.length}
                    onChange={(e) => setSelected(e.target.checked ? data.items.map((i) => i.studentId) : [])}
                  />
                </th>
                {['Rang', 'Matricule', 'Élève', 'Moyenne générale', 'Décision proposée', 'Décision finale'].map((h) => (
                  <th key={h} scope="col" className="p-2">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.items.map((row) => (
                <tr key={row.studentId} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="p-2">
                    <input
                      type="checkbox"
                      aria-label={`Sélectionner ${row.lastName} ${row.firstName}`}
                      disabled={!canDecide}
                      checked={selected.includes(row.studentId)}
                      onChange={(e) =>
                        setSelected((ids) =>
                          e.target.checked ? [...ids, row.studentId] : ids.filter((id) => id !== row.studentId)
                        )
                      }
                    />
                  </td>
                  <td className="p-2 tabular-nums">{row.rank ?? '—'}</td>
                  <td className="p-2 font-mono text-xs">{row.matricule}</td>
                  <td className="p-2">{row.lastName} {row.firstName}</td>
                  <td className="p-2 tabular-nums">
                    {row.generalAverage?.toFixed(2) ?? '—'}
                    {row.stale && <span className="block text-xs text-amber-600">Modifiée : régénérer</span>}
                  </td>
                  <td className="p-2">{data.status === 'NOT_STARTED' ? '—' : LABELS[row.proposedDecision]}</td>
                  <td className="p-2">
                    {data.status === 'NOT_STARTED' ? '—' : LABELS[row.finalDecision]}
                    {row.isManual && <span className="block text-xs text-slate-500">Manuelle : {row.justification}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
