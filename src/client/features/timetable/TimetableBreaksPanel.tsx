import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Coffee, Plus, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useToast } from '../../context/ToastContext.tsx';
import { apiFetch } from '../../services/apiClient.ts';

interface BreakItem {
  id: number;
  label: string;
  breakType: 'RECESS' | 'LUNCH' | 'OTHER';
  dayOfWeek: number | null;
  startTime: string;
  endTime: string;
}

const BREAK_LABELS: Record<BreakItem['breakType'], string> = {
  RECESS: 'Récréation',
  LUNCH: 'Pause déjeuner',
  OTHER: 'Pause',
};

export function TimetableBreaksPanel({
  academicYearId,
  canManage,
}: {
  academicYearId?: number | null;
  canManage: boolean;
}) {
  const toast = useToast();
  const queryClient = useQueryClient();

  const [label, setLabel] = useState('Récréation matin');
  const [breakType, setBreakType] = useState<BreakItem['breakType']>('RECESS');
  const [startTime, setStartTime] = useState('10:00');
  const [endTime, setEndTime] = useState('10:15');

  const query = useQuery({
    queryKey: ['timetable-breaks', academicYearId],
    queryFn: () =>
      apiFetch<{ items: BreakItem[] }>(
        academicYearId ? `/timetable/breaks?academicYearId=${academicYearId}` : '/timetable/breaks',
      ),
  });

  const createBreak = useMutation({
    mutationFn: () =>
      apiFetch('/timetable/breaks', {
        method: 'POST',
        body: JSON.stringify({
          label: label.trim(),
          breakType,
          startTime,
          endTime,
          academicYearId: academicYearId || null,
          dayOfWeek: null,
        }),
      }),
    onSuccess: () => {
      toast.success('Pause configurée');
      void queryClient.invalidateQueries({ queryKey: ['timetable-breaks'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const deleteBreak = useMutation({
    mutationFn: (id: number) => apiFetch(`/timetable/breaks/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['timetable-breaks'] });
    },
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (startTime >= endTime) {
      toast.error('L’heure de fin doit être après l’heure de début.');
      return;
    }
    createBreak.mutate();
  };

  return (
    <div className="bg-amber-50/50 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-900/60 rounded-xl p-4 space-y-3">
      <div className="flex items-center gap-2">
        <Coffee className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />
        <h3 className="text-xs font-semibold text-amber-950 dark:text-amber-200">
          Pauses &amp; récréations configurées (hors cours, sans conflit horaire)
        </h3>
      </div>

      <div className="flex flex-wrap gap-2">
        {(query.data?.items ?? []).length === 0 ? (
          <span className="text-xs text-slate-500">Aucune pause configurée.</span>
        ) : (
          (query.data?.items ?? []).map((b) => (
            <span
              key={b.id}
              className="inline-flex items-center gap-2 px-2.5 py-1 text-xs rounded-md bg-white dark:bg-[#121721] border border-amber-200 dark:border-amber-900/70 text-slate-800 dark:text-slate-200"
            >
              <span className="font-semibold">{b.label}</span>
              <span className="text-[11px] font-mono tabular-nums text-amber-700 dark:text-amber-400">
                {b.startTime}–{b.endTime}
              </span>
              <span className="text-[10px] text-slate-500">({BREAK_LABELS[b.breakType]})</span>
              {canManage && (
                <button
                  type="button"
                  onClick={() => deleteBreak.mutate(b.id)}
                  aria-label="Supprimer cette pause"
                  className="text-slate-400 hover:text-rose-600 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </span>
          ))
        )}
      </div>

      {canManage && (
        <form onSubmit={handleSubmit} className="flex flex-wrap items-end gap-2 pt-1">
          <input
            required
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Libellé"
            className="px-2.5 py-1.5 text-xs bg-white dark:bg-[#121721] border border-amber-200 dark:border-amber-900/70 rounded-md"
          />
          <select
            value={breakType}
            onChange={(e) => setBreakType(e.target.value as BreakItem['breakType'])}
            className="px-2.5 py-1.5 text-xs bg-white dark:bg-[#121721] border border-amber-200 dark:border-amber-900/70 rounded-md"
          >
            <option value="RECESS">Récréation</option>
            <option value="LUNCH">Pause déjeuner</option>
            <option value="OTHER">Autre pause</option>
          </select>
          <input
            required
            type="time"
            value={startTime}
            onChange={(e) => setStartTime(e.target.value)}
            className="px-2 py-1.5 text-xs font-mono bg-white dark:bg-[#121721] border border-amber-200 dark:border-amber-900/70 rounded-md"
          />
          <input
            required
            type="time"
            value={endTime}
            onChange={(e) => setEndTime(e.target.value)}
            className="px-2 py-1.5 text-xs font-mono bg-white dark:bg-[#121721] border border-amber-200 dark:border-amber-900/70 rounded-md"
          />
          <button
            type="submit"
            disabled={createBreak.isPending}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-md cursor-pointer"
          >
            <Plus className="w-3 h-3" />
            Ajouter pause
          </button>
        </form>
      )}
    </div>
  );
}
