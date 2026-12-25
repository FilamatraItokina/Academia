import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { AppLayout } from '../../components/layout/AppLayout.tsx';
import { EmptyState, ErrorBanner, TableSkeleton } from '../../components/ui/States.tsx';
import { useAuth } from '../../context/AuthContext.tsx';
import { useToast } from '../../context/ToastContext.tsx';
import { useWorkspace } from '../../context/WorkspaceContext.tsx';
import { apiFetch } from '../../services/apiClient.ts';

interface CalendarItem {
  uid: string;
  sourceId: number;
  sourceType: 'EVENT' | 'ADMIN_DATE' | 'TERM' | 'EXAM_SESSION';
  title: string;
  category: string;
  description: string;
  startDate: string;
  endDate: string;
  startTime: string;
  location: string;
  color: string;
  isAdministrative: boolean;
  editable: boolean;
}

const SOURCE_LABELS: Record<CalendarItem['sourceType'], string> = {
  TERM: 'Période académique',
  EXAM_SESSION: 'Session d’examen',
  EVENT: 'Événement scolaire',
  ADMIN_DATE: 'Échéance administrative',
};

const INPUT_CLS =
  'w-full px-3 py-2 text-sm bg-[#FAF9F5] dark:bg-[#181F2C] border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500';

const WEEKDAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];

export function CalendarPage() {
  const { hasPermission } = useAuth();
  const toast = useToast();
  const { yearId } = useWorkspace();
  const queryClient = useQueryClient();
  const canManage = hasPermission('calendar:manage');

  const today = new Date();
  const [cursor, setCursor] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  const [modalOpen, setModalOpen] = useState(false);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<'EXAM' | 'MEETING' | 'HOLIDAY' | 'OTHER'>('MEETING');
  const [startDate, setStartDate] = useState(() => today.toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState('');
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');
  const [isAdministrative, setIsAdministrative] = useState(false);
  const [color, setColor] = useState('#1e4ed8');

  const monthStart = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-01`;
  const lastDay = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate();
  const monthEnd = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

  const calendarQuery = useQuery({
    queryKey: ['unified-calendar', monthStart, monthEnd, yearId],
    queryFn: () => {
      const params = new URLSearchParams({ start: monthStart, end: monthEnd });
      if (yearId) params.set('academicYearId', String(yearId));
      return apiFetch<{ items: CalendarItem[] }>(`/calendar?${params.toString()}`);
    },
  });

  const createEvent = useMutation({
    mutationFn: () =>
      apiFetch('/calendar/events', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          category,
          startDate,
          endDate: endDate || null,
          location: location.trim(),
          description: description.trim(),
          isAdministrative,
          color,
          academicYearId: yearId || null,
        }),
      }),
    onSuccess: () => {
      toast.success('Date ajoutée au calendrier scolaire');
      setModalOpen(false);
      setTitle('');
      setDescription('');
      setLocation('');
      setEndDate('');
      void queryClient.invalidateQueries({ queryKey: ['unified-calendar'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const deleteEvent = useMutation({
    mutationFn: (id: number) => apiFetch(`/calendar/events/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Événement supprimé');
      void queryClient.invalidateQueries({ queryKey: ['unified-calendar'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const calendarCells = useMemo(() => {
    const firstWeekday = (new Date(cursor.getFullYear(), cursor.getMonth(), 1).getDay() + 6) % 7;
    const cells: Array<{ iso: string | null; day: number | null }> = [];
    for (let i = 0; i < firstWeekday; i += 1) cells.push({ iso: null, day: null });
    for (let d = 1; d <= lastDay; d += 1) {
      cells.push({
        iso: `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
        day: d,
      });
    }
    return cells;
  }, [cursor, lastDay]);

  const items = calendarQuery.data?.items ?? [];
  const monthLabel = cursor.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
  const todayIso = today.toISOString().slice(0, 10);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    createEvent.mutate();
  };

  return (
    <AppLayout
      headerAction={
        canManage ? (
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Ajouter une date
          </button>
        ) : undefined
      }
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
              Calendrier scolaire unifié
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              Vue synchronisée sans duplication : périodes académiques, sessions d’examens, événements et échéances administratives.
            </p>
          </div>
          <div className="flex items-center gap-2 bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-lg p-1">
            <button
              type="button"
              onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))}
              className="p-1.5 rounded hover:bg-[#F0EEE8] dark:hover:bg-[#181F2C] cursor-pointer"
              aria-label="Mois précédent"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-3 text-sm font-semibold capitalize min-w-[140px] text-center">
              {monthLabel}
            </span>
            <button
              type="button"
              onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))}
              className="p-1.5 rounded hover:bg-[#F0EEE8] dark:hover:bg-[#181F2C] cursor-pointer"
              aria-label="Mois suivant"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Legend */}
        <div className="flex flex-wrap gap-4 text-xs text-slate-600 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#0f766e]" />Période académique</span>
          <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#be123c]" />Session d’examen</span>
          <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#1e4ed8]" />Événement scolaire</span>
          <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#b45309]" />Date administrative</span>
        </div>

        {calendarQuery.isLoading ? (
          <TableSkeleton rows={5} cols={7} />
        ) : calendarQuery.error ? (
          <ErrorBanner message={(calendarQuery.error as Error).message} />
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            {/* Month Grid */}
            <div className="xl:col-span-8 bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-xl overflow-hidden">
              <div className="grid grid-cols-7 border-b border-[#E5E2D9] dark:border-[#232B3B] bg-[#FAF9F5] dark:bg-[#181F2C]">
                {WEEKDAYS.map((w) => (
                  <div key={w} className="py-2 text-center text-[11px] font-mono font-semibold uppercase text-slate-500">
                    {w}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7 divide-x divide-y divide-[#EAE7DF] dark:divide-[#1E2636]">
                {calendarCells.map((cell, idx) => {
                  const dayEvents = cell.iso
                    ? items.filter((it) => it.startDate <= cell.iso! && it.endDate >= cell.iso!)
                    : [];
                  const isToday = cell.iso === todayIso;
                  return (
                    <div
                      key={idx}
                      className={`min-h-[86px] p-1.5 ${
                        cell.iso ? 'bg-white dark:bg-[#121721]' : 'bg-[#FAF9F5]/60 dark:bg-[#0E1219]/60'
                      }`}
                    >
                      {cell.day && (
                        <>
                          <div
                            className={`text-xs font-mono tabular-nums mb-1 inline-flex items-center justify-center w-6 h-6 rounded-md ${
                              isToday
                                ? 'bg-indigo-600 text-white font-bold'
                                : 'text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            {cell.day}
                          </div>
                          <div className="space-y-0.5">
                            {dayEvents.slice(0, 3).map((ev) => (
                              <div
                                key={ev.uid}
                                title={`${ev.title} (${SOURCE_LABELS[ev.sourceType]})`}
                                style={{ borderLeftColor: ev.color }}
                                className="text-[10px] leading-tight truncate px-1 py-0.5 rounded-r bg-[#F7F6F2] dark:bg-[#181F2C] border-l-2 text-slate-800 dark:text-slate-200"
                              >
                                {ev.title}
                              </div>
                            ))}
                            {dayEvents.length > 3 && (
                              <div className="text-[10px] text-slate-400 pl-1">
                                +{dayEvents.length - 3}
                              </div>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Chronological list */}
            <div className="xl:col-span-4 bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-xl p-4 space-y-3">
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                Échéances du mois ({items.length})
              </h2>
              {items.length === 0 ? (
                <EmptyState
                  title="Aucune date ce mois-ci"
                  description="Ajoutez un événement scolaire ou une échéance administrative."
                />
              ) : (
                <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
                  {items.map((ev) => (
                    <div
                      key={ev.uid}
                      style={{ borderLeftColor: ev.color }}
                      className="p-3 rounded-lg border border-[#E5E2D9] dark:border-[#232B3B] border-l-4 bg-[#FAF9F5] dark:bg-[#181F2C]"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {ev.title}
                          </p>
                          <p className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                            {ev.startDate}
                            {ev.endDate !== ev.startDate ? ` → ${ev.endDate}` : ''}
                          </p>
                          <p className="text-[11px] text-slate-500 mt-1">
                            {SOURCE_LABELS[ev.sourceType]}
                            {ev.location ? ` · ${ev.location}` : ''}
                          </p>
                        </div>
                        {canManage && ev.editable && (
                          <button
                            type="button"
                            onClick={() => deleteEvent.mutate(ev.sourceId)}
                            aria-label="Supprimer"
                            className="text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4">
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-md bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-2xl p-6 space-y-4 animate-modal-in"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold">Nouvelle date au calendrier</h3>
              <button type="button" onClick={() => setModalOpen(false)} className="text-slate-400 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <label className="block space-y-1">
              <span className="text-xs font-medium">Titre *</span>
              <input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex. Conseil de classe T1" className={INPUT_CLS} />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium">Catégorie</span>
                <select value={category} onChange={(e) => setCategory(e.target.value as typeof category)} className={INPUT_CLS}>
                  <option value="MEETING">Réunion / Conseil</option>
                  <option value="EXAM">Examen / Évaluation</option>
                  <option value="HOLIDAY">Vacances / Férié</option>
                  <option value="OTHER">Autre</option>
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium">Couleur</span>
                <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="w-full h-9 rounded-lg border border-[#E5E2D9] dark:border-[#252E3F] bg-transparent cursor-pointer" />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium">Date début *</span>
                <input required type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={INPUT_CLS} />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium">Date fin</span>
                <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className={INPUT_CLS} />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="text-xs font-medium">Lieu</span>
              <input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Salle polyvalente" className={INPUT_CLS} />
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={isAdministrative}
                onChange={(e) => {
                  setIsAdministrative(e.target.checked);
                  if (e.target.checked) setColor('#b45309');
                }}
              />
              Marquer comme échéance administrative
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium">Description</span>
              <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} className={INPUT_CLS} />
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setModalOpen(false)} className="px-3.5 py-2 text-xs font-medium border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg cursor-pointer">Annuler</button>
              <button type="submit" disabled={createEvent.isPending} className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg cursor-pointer">Enregistrer</button>
            </div>
          </form>
        </div>
      )}
    </AppLayout>
  );
}
