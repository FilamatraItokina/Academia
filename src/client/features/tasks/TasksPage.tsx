import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  Bell,
  CalendarClock,
  CheckCheck,
  CheckCircle2,
  Circle,
  Clock,
  Edit3,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { AppLayout } from '../../components/layout/AppLayout.tsx';
import { EmptyState, ErrorBanner, TableSkeleton } from '../../components/ui/States.tsx';
import { useAuth } from '../../context/AuthContext.tsx';
import { useToast } from '../../context/ToastContext.tsx';
import { apiFetch } from '../../services/apiClient.ts';

type TaskStatus = 'TODO' | 'IN_PROGRESS' | 'DONE' | 'CANCELLED';
type TaskPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
type TaskFilterTab = 'ALL' | 'UPCOMING' | 'OVERDUE' | 'SCHEDULED' | 'TODO' | 'IN_PROGRESS' | 'DONE';

interface TaskRow {
  id: number;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: string | null;
  scheduledAt: string | null;
  isOverdue?: boolean;
  isUpcoming?: boolean;
  isScheduled?: boolean;
  assigneeUserId: number | null;
  assigneeName: string | null;
  creatorName: string | null;
}

interface AssigneeOption {
  id: number;
  fullName: string;
  email: string;
}

interface InboxNotif {
  id: number;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

const INPUT_CLS =
  'w-full px-3 py-2 text-sm bg-[#FAF9F5] dark:bg-[#181F2C] border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500';

const PRIORITY_STYLE: Record<TaskPriority, string> = {
  LOW: 'text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700',
  MEDIUM: 'text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-900',
  HIGH: 'text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-900',
  URGENT: 'text-rose-700 dark:text-rose-400 border-rose-200 dark:border-rose-900',
};

const PRIORITY_LABEL: Record<TaskPriority, string> = {
  LOW: 'Faible',
  MEDIUM: 'Normale',
  HIGH: 'Haute',
  URGENT: 'Urgente',
};

const STATUS_STYLE: Record<TaskStatus, string> = {
  TODO: 'text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800/80',
  IN_PROGRESS: 'text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60',
  DONE: 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60',
  CANCELLED: 'text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800/40',
};

const STATUS_LABEL: Record<TaskStatus, string> = {
  TODO: 'À faire',
  IN_PROGRESS: 'En cours',
  DONE: 'Terminée',
  CANCELLED: 'Annulée',
};

function splitScheduledAt(raw: string | null): { date: string; time: string } {
  if (!raw) return { date: '', time: '' };
  const [datePart, timePart] = raw.split(/[T ]/);
  return {
    date: datePart?.slice(0, 10) ?? '',
    time: timePart ? timePart.slice(0, 5) : '',
  };
}

function combineScheduledAt(date: string, time: string): string | null {
  const cleanDate = date.trim();
  if (!cleanDate) return null;
  const cleanTime = time.trim();
  return cleanTime ? `${cleanDate}T${cleanTime}` : cleanDate;
}

function formatScheduledLabel(raw: string): string {
  const { date, time } = splitScheduledAt(raw);
  return time ? `${date} à ${time}` : date;
}

function buildFilterQuery(tab: TaskFilterTab): string {
  if (tab === 'UPCOMING') return '/tasks?view=upcoming';
  if (tab === 'OVERDUE') return '/tasks?view=overdue';
  if (tab === 'SCHEDULED') return '/tasks?view=scheduled';
  if (tab === 'TODO' || tab === 'IN_PROGRESS' || tab === 'DONE') return `/tasks?status=${tab}`;
  return '/tasks';
}

export function TasksPage() {
  const { hasPermission } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const canManage = hasPermission('tasks:manage');

  const [filterTab, setFilterTab] = useState<TaskFilterTab>('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<TaskRow | null>(null);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<TaskStatus>('TODO');
  const [priority, setPriority] = useState<TaskPriority>('MEDIUM');
  const [scheduledDate, setScheduledDate] = useState('');
  const [scheduledTime, setScheduledTime] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [assigneeUserId, setAssigneeUserId] = useState('');

  const tasksQuery = useQuery({
    queryKey: ['tasks', filterTab],
    queryFn: () =>
      apiFetch<{ items: TaskRow[]; assignees: AssigneeOption[] }>(buildFilterQuery(filterTab)),
  });

  const inboxQuery = useQuery({
    queryKey: ['internal-inbox'],
    queryFn: () => apiFetch<{ items: InboxNotif[]; unreadCount: number }>('/tasks/inbox'),
  });

  const resetForm = () => {
    setEditingTask(null);
    setTitle('');
    setDescription('');
    setStatus('TODO');
    setPriority('MEDIUM');
    setScheduledDate('');
    setScheduledTime('');
    setDueDate('');
    setAssigneeUserId('');
  };

  const openCreateModal = () => {
    resetForm();
    setModalOpen(true);
  };

  const openEditModal = (t: TaskRow) => {
    const sched = splitScheduledAt(t.scheduledAt);
    setEditingTask(t);
    setTitle(t.title);
    setDescription(t.description ?? '');
    setStatus(t.status);
    setPriority(t.priority);
    setScheduledDate(sched.date);
    setScheduledTime(sched.time);
    setDueDate(t.dueDate ?? '');
    setAssigneeUserId(t.assigneeUserId ? String(t.assigneeUserId) : '');
    setModalOpen(true);
  };

  const saveTask = useMutation({
    mutationFn: () => {
      const payload: Record<string, unknown> = {
        title: title.trim(),
        description: description.trim(),
        status,
        priority,
        dueDate: dueDate.trim() || null,
        scheduledAt: combineScheduledAt(scheduledDate, scheduledTime),
      };
      if (canManage) {
        payload.assigneeUserId = assigneeUserId ? Number(assigneeUserId) : null;
      }
      if (editingTask) {
        return apiFetch(`/tasks/${editingTask.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      }
      return apiFetch('/tasks', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      toast.success(
        editingTask
          ? 'Tâche mise à jour.'
          : 'Tâche créée et notification interne envoyée.'
      );
      setModalOpen(false);
      resetForm();
      void queryClient.invalidateQueries({ queryKey: ['tasks'] });
      void queryClient.invalidateQueries({ queryKey: ['internal-inbox'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const toggleDone = useMutation({
    mutationFn: (t: TaskRow) =>
      apiFetch(`/tasks/${t.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: t.status === 'DONE' ? 'TODO' : 'DONE' }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['tasks'] });
      void queryClient.invalidateQueries({ queryKey: ['internal-inbox'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const deleteTask = useMutation({
    mutationFn: (id: number) => apiFetch(`/tasks/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Tâche supprimée');
      void queryClient.invalidateQueries({ queryKey: ['tasks'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const markRead = useMutation({
    mutationFn: (id: number) => apiFetch(`/tasks/inbox/${id}/read`, { method: 'PATCH' }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['internal-inbox'] }),
  });

  const markAllRead = useMutation({
    mutationFn: () => apiFetch('/tasks/inbox/read-all', { method: 'POST' }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['internal-inbox'] }),
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (scheduledTime.trim() && !scheduledDate.trim()) {
      toast.error('Sélectionnez une date planifiée avant de préciser une heure.');
      return;
    }
    saveTask.mutate();
  };

  return (
    <AppLayout
      headerAction={
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          Nouvelle tâche
        </button>
      }
    >
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
            Tâches &amp; Notifications internes
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Planifiez vos actions (date et heure optionnelle), suivez les échéances et consultez votre boîte de réception locale (100 % hors ligne).
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Tasks list */}
          <div className="lg:col-span-8 space-y-4">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['ALL', 'Toutes'],
                  ['UPCOMING', 'À venir'],
                  ['OVERDUE', 'En retard'],
                  ['SCHEDULED', 'Planifiées'],
                  ['TODO', 'À faire'],
                  ['IN_PROGRESS', 'En cours'],
                  ['DONE', 'Terminées'],
                ] as Array<[TaskFilterTab, string]>
              ).map(([val, lbl]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setFilterTab(val)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
                    filterTab === val
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-white dark:bg-[#121721] border-[#E5E2D9] dark:border-[#232B3B] text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            {tasksQuery.isLoading ? (
              <TableSkeleton rows={4} cols={3} />
            ) : tasksQuery.error ? (
              <ErrorBanner message={(tasksQuery.error as Error).message} />
            ) : (tasksQuery.data?.items ?? []).length === 0 ? (
              <EmptyState
                title="Aucune tâche"
                description="Aucune tâche ne correspond à ce filtre. Créez une nouvelle tâche ou changez de vue."
              />
            ) : (
              <div className="bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-xl divide-y divide-[#E5E2D9] dark:divide-[#232B3B]">
                {(tasksQuery.data?.items ?? []).map((t) => {
                  const done = t.status === 'DONE';
                  return (
                    <div key={t.id} className="p-4 flex items-start gap-3">
                      <button
                        type="button"
                        onClick={() => toggleDone.mutate(t)}
                        aria-label={done ? 'Marquer à faire' : 'Marquer terminée'}
                        className="mt-0.5 text-slate-400 hover:text-indigo-600 cursor-pointer shrink-0"
                      >
                        {done ? (
                          <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <Circle className="w-5 h-5" />
                        )}
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p
                            className={`text-sm font-semibold ${
                              done
                                ? 'line-through text-slate-400'
                                : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {t.title}
                          </p>
                          <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${STATUS_STYLE[t.status]}`}>
                            {STATUS_LABEL[t.status]}
                          </span>
                          <span className={`text-[10px] font-mono uppercase px-1.5 py-0.5 rounded border ${PRIORITY_STYLE[t.priority]}`}>
                            {PRIORITY_LABEL[t.priority]}
                          </span>
                          {t.isOverdue && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/70 px-1.5 py-0.5 rounded">
                              <AlertCircle className="w-3 h-3" />
                              En retard
                            </span>
                          )}
                        </div>
                        {t.description && (
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                            {t.description}
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {t.scheduledAt && (
                            <span className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300">
                              <CalendarClock className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                              Planifiée : {formatScheduledLabel(t.scheduledAt)}
                            </span>
                          )}
                          {t.dueDate && (
                            <span className={`inline-flex items-center gap-1 ${t.isOverdue ? 'text-rose-600 dark:text-rose-400 font-medium' : ''}`}>
                              <Clock className="w-3.5 h-3.5" />
                              Échéance : {t.dueDate}
                            </span>
                          )}
                          {t.assigneeName && <span>Assignée à : {t.assigneeName}</span>}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditModal(t)}
                          aria-label="Modifier la tâche"
                          title="Modifier la tâche"
                          className="p-1 text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteTask.mutate(t.id)}
                          aria-label="Supprimer la tâche"
                          title="Supprimer la tâche"
                          className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Internal inbox */}
          <div className="lg:col-span-4 bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-xl overflow-hidden self-start">
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#E5E2D9] dark:border-[#232B3B]">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <h2 className="font-display text-sm font-bold">
                  Boîte de réception ({inboxQuery.data?.unreadCount ?? 0})
                </h2>
              </div>
              {(inboxQuery.data?.unreadCount ?? 0) > 0 && (
                <button
                  type="button"
                  onClick={() => markAllRead.mutate()}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                >
                  <CheckCheck className="w-3 h-3" />
                  Tout lire
                </button>
              )}
            </div>
            <div className="divide-y divide-[#E5E2D9] dark:divide-[#232B3B] max-h-[500px] overflow-y-auto">
              {(inboxQuery.data?.items ?? []).length === 0 ? (
                <p className="p-6 text-xs text-slate-500 text-center">
                  Aucune notification interne.
                </p>
              ) : (
                (inboxQuery.data?.items ?? []).map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => !n.isRead && markRead.mutate(n.id)}
                    className={`w-full text-left p-3.5 hover:bg-[#FAF9F5] dark:hover:bg-[#181F2C] cursor-pointer ${
                      n.isRead ? 'opacity-60' : ''
                    }`}
                  >
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {!n.isRead && <span className="inline-block w-1.5 h-1.5 rounded-full bg-indigo-600 mr-1.5 align-middle" />}
                      {n.title}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {n.message}
                    </p>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4">
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-md bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-2xl p-6 space-y-4 animate-modal-in"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold">
                {editingTask ? 'Modifier la tâche' : 'Nouvelle tâche'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setModalOpen(false);
                  resetForm();
                }}
                aria-label="Fermer"
                className="text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <label className="block space-y-1">
              <span className="text-xs font-medium">Titre *</span>
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex. Finaliser les bulletins T2"
                className={INPUT_CLS}
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium">Description</span>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className={INPUT_CLS}
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium">Statut</span>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as TaskStatus)}
                  className={INPUT_CLS}
                >
                  <option value="TODO">À faire</option>
                  <option value="IN_PROGRESS">En cours</option>
                  <option value="DONE">Terminée</option>
                  <option value="CANCELLED">Annulée</option>
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium">Priorité</span>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as TaskPriority)}
                  className={INPUT_CLS}
                >
                  <option value="LOW">Faible</option>
                  <option value="MEDIUM">Normale</option>
                  <option value="HIGH">Haute</option>
                  <option value="URGENT">Urgente</option>
                </select>
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium">Date planifiée</span>
                <input
                  type="date"
                  value={scheduledDate}
                  onChange={(e) => {
                    setScheduledDate(e.target.value);
                    if (!e.target.value) setScheduledTime('');
                  }}
                  className={INPUT_CLS}
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium">Heure (optionnelle)</span>
                <input
                  type="time"
                  value={scheduledTime}
                  disabled={!scheduledDate}
                  onChange={(e) => setScheduledTime(e.target.value)}
                  className={`${INPUT_CLS} disabled:opacity-50`}
                />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="text-xs font-medium">Échéance</span>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className={INPUT_CLS}
              />
            </label>
            {canManage && (
              <label className="block space-y-1">
                <span className="text-xs font-medium">Assigner à</span>
                <select
                  value={assigneeUserId}
                  onChange={(e) => setAssigneeUserId(e.target.value)}
                  className={INPUT_CLS}
                >
                  <option value="">Moi-même</option>
                  {(tasksQuery.data?.assignees ?? []).map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.fullName} ({a.email})
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setModalOpen(false);
                  resetForm();
                }}
                className="px-3.5 py-2 text-xs font-medium border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={saveTask.isPending}
                className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg cursor-pointer disabled:opacity-60"
              >
                {saveTask.isPending
                  ? 'Enregistrement...'
                  : editingTask
                    ? 'Enregistrer'
                    : 'Créer'}
              </button>
            </div>
          </form>
        </div>
      )}
    </AppLayout>
  );
}
