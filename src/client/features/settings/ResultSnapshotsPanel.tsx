import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Eye, Plus, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useToast } from '../../context/ToastContext.tsx';
import { useWorkspace } from '../../context/WorkspaceContext.tsx';
import { apiFetch } from '../../services/apiClient.ts';

interface SnapshotRow {
  id: number;
  label: string;
  academicYearId: number;
  classId: number;
  termId: number;
  entriesCount: number;
  createdAt: string;
}

interface SnapshotEntry {
  id: number;
  studentMatricule: string;
  studentFullName: string;
  classOrderNumber: number | null;
  generalAverage: string | null;
  classRank: number | null;
  levelRank: number | null;
  promotionDecision: string;
  honorMention: string;
}

interface SnapshotDetail {
  snapshot: SnapshotRow;
  entries: SnapshotEntry[];
}

export function ResultSnapshotsPanel({ canManage }: { canManage: boolean }) {
  const toast = useToast();
  const { yearId, termId, classId, filteredClasses, termsForYear } = useWorkspace();
  const queryClient = useQueryClient();

  const [label, setLabel] = useState('');
  const [snapClassId, setSnapClassId] = useState<string>('');
  const [snapTermId, setSnapTermId] = useState<string>('');
  const [activeId, setActiveId] = useState<number | null>(null);

  const listQuery = useQuery({
    queryKey: ['result-snapshots'],
    queryFn: () => apiFetch<{ items: SnapshotRow[] }>('/archives/snapshots'),
  });

  const detailQuery = useQuery({
    queryKey: ['result-snapshot-detail', activeId],
    queryFn: () => apiFetch<SnapshotDetail>(`/archives/snapshots/${activeId}`),
    enabled: Boolean(activeId),
  });

  const createSnapshot = useMutation({
    mutationFn: () =>
      apiFetch<SnapshotRow>('/archives/snapshots', {
        method: 'POST',
        body: JSON.stringify({
          label: label.trim() || undefined,
          academicYearId: yearId,
          classId: Number(snapClassId || classId),
          termId: Number(snapTermId || termId),
        }),
      }),
    onSuccess: () => {
      toast.success('Instantané d’archive immuable créé');
      setLabel('');
      void queryClient.invalidateQueries({ queryKey: ['result-snapshots'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const handleCreate = (e: FormEvent) => {
    e.preventDefault();
    const targetClass = Number(snapClassId || classId);
    const targetTerm = Number(snapTermId || termId);
    if (!targetClass || !targetTerm || !yearId) {
      toast.error('Sélectionnez une année, une classe et une période.');
      return;
    }
    createSnapshot.mutate();
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg p-4 sm:p-6 space-y-4">
      <div className="flex items-start gap-3">
        <Archive className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Archives immuables des résultats
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Fige les élèves, matières, notes, moyennes, rangs classe/niveau et décisions de passage. Les modifications ultérieures n’altèrent jamais un instantané archivé.
          </p>
        </div>
      </div>

      {canManage && (
        <form onSubmit={handleCreate} className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end">
          <label className="block space-y-1">
            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">Classe</span>
            <select
              value={snapClassId || (classId ? String(classId) : '')}
              onChange={(e) => setSnapClassId(e.target.value)}
              className="w-full px-2.5 py-2 text-xs bg-[#FAF9F5] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
            >
              <option value="">Choisir…</option>
              {filteredClasses.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">Période</span>
            <select
              value={snapTermId || (termId ? String(termId) : '')}
              onChange={(e) => setSnapTermId(e.target.value)}
              className="w-full px-2.5 py-2 text-xs bg-[#FAF9F5] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
            >
              <option value="">Choisir…</option>
              {termsForYear.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">Libellé (optionnel)</span>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Ex. Clôture conseil T3"
              className="w-full px-2.5 py-2 text-xs bg-[#FAF9F5] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
            />
          </label>
          <button
            type="submit"
            disabled={createSnapshot.isPending}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-md cursor-pointer disabled:opacity-60"
          >
            <Plus className="w-3.5 h-3.5" />
            Figer un instantané
          </button>
        </form>
      )}

      <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-700/80 rounded-md">
        {(listQuery.data?.items ?? []).length === 0 ? (
          <p className="px-4 py-6 text-xs text-slate-500 text-center">
            Aucun instantané de résultats archivé pour le moment.
          </p>
        ) : (
          (listQuery.data?.items ?? []).map((s) => (
            <div key={s.id} className="px-4 py-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {s.label}
                </p>
                <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                  {s.entriesCount} élève(s) · Figé le {new Date(s.createdAt).toLocaleDateString('fr-FR')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveId(s.id)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 rounded-md cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" />
                Consulter
              </button>
            </div>
          ))
        )}
      </div>

      {activeId !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4">
          <div className="w-full max-w-3xl max-h-[85vh] overflow-hidden bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-2xl flex flex-col animate-modal-in">
            <div className="px-5 py-3.5 border-b border-[#E5E2D9] dark:border-[#232B3B] flex items-center justify-between">
              <h3 className="font-display text-base font-bold">
                {detailQuery.data?.snapshot.label ?? 'Instantané archivé'}
              </h3>
              <button type="button" onClick={() => setActiveId(null)} className="text-slate-400 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="overflow-auto p-5">
              <table className="w-full text-xs">
                <thead className="bg-[#FAF9F5] dark:bg-[#181F2C] font-mono uppercase text-slate-500">
                  <tr>
                    <th className="text-left px-3 py-2">#</th>
                    <th className="text-left px-3 py-2">Matricule</th>
                    <th className="text-left px-3 py-2">Élève</th>
                    <th className="text-right px-3 py-2">Moy.</th>
                    <th className="text-right px-3 py-2">Rg cl.</th>
                    <th className="text-right px-3 py-2">Rg niv.</th>
                    <th className="text-left px-3 py-2">Décision</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E2D9] dark:divide-[#232B3B]">
                  {(detailQuery.data?.entries ?? []).map((e) => (
                    <tr key={e.id}>
                      <td className="px-3 py-2 font-mono tabular-nums">{e.classOrderNumber ?? '—'}</td>
                      <td className="px-3 py-2 font-mono">{e.studentMatricule}</td>
                      <td className="px-3 py-2 font-medium">{e.studentFullName}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{e.generalAverage ?? '—'}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{e.classRank ?? '—'}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{e.levelRank ?? '—'}</td>
                      <td className="px-3 py-2">{e.promotionDecision}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
