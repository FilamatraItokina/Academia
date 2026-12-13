import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  Calendar,
  CalendarClock,
  Edit3,
  FileSpreadsheet,
  MapPin,
  Palmtree,
  Plus,
  Trash2,
  Users,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import {
  Button,
  Card,
  ConfirmModal,
  EmptyState,
  ErrorBanner,
  FormField,
  Input,
  Modal,
  Select,
  TableSkeleton,
  Textarea,
} from '../../components/ui/index.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useToast } from '../../context/ToastContext.tsx';
import { apiFetch, ApiClientError } from '../../services/apiClient.ts';
import type {
  AcademicYearItem,
  EventTargetAudience,
  SchoolEventCategory,
  SchoolEventItem,
  UpcomingEventsResponse,
} from '../../types/api.ts';

const eventFormSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(3, 'Le titre doit contenir au moins 3 caractères.')
      .max(140, '140 caractères maximum.'),
    category: z.enum(['EXAM', 'MEETING', 'HOLIDAY', 'OTHER']),
    description: z.string().max(1000, '1000 caractères maximum.'),
    startDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date de début requise (AAAA-MM-JJ).'),
    endDate: z
      .string()
      .refine(
        (v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v),
        'Format de date invalide.'
      ),
    startTime: z
      .string()
      .refine(
        (v) => v === '' || /^([01]\d|2[0-3]):[0-5]\d$/.test(v),
        'Format HH:MM attendu.'
      ),
    location: z.string().max(120, '120 caractères maximum.'),
    targetAudience: z.enum(['ALL', 'STAFF', 'TEACHERS', 'STUDENTS_PARENTS']),
    academicYearId: z.string(),
  })
  .refine((data) => !data.endDate || data.endDate >= data.startDate, {
    message: 'La date de fin doit être postérieure ou égale au début.',
    path: ['endDate'],
  });

type EventFormValues = z.infer<typeof eventFormSchema>;

const CATEGORY_META: Record<
  SchoolEventCategory,
  { label: string; accent: string; Icon: typeof FileSpreadsheet }
> = {
  EXAM: {
    label: 'Examen',
    accent: 'text-red-600 dark:text-red-400',
    Icon: FileSpreadsheet,
  },
  MEETING: {
    label: 'Réunion',
    accent: 'text-indigo-600 dark:text-indigo-400',
    Icon: Users,
  },
  HOLIDAY: {
    label: 'Vacances',
    accent: 'text-emerald-600 dark:text-emerald-400',
    Icon: Palmtree,
  },
  OTHER: {
    label: 'Événement',
    accent: 'text-[var(--ui-text-secondary)]',
    Icon: CalendarClock,
  },
};

const AUDIENCE_LABELS: Record<EventTargetAudience, string> = {
  ALL: 'Toute l’école',
  STAFF: 'Personnel & direction',
  TEACHERS: 'Enseignants',
  STUDENTS_PARENTS: 'Élèves & parents',
};

function formatShortDateParts(isoDate: string): { day: string; month: string; full: string } {
  const parsed = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) {
    return { day: '—', month: '', full: isoDate };
  }
  const day = new Intl.DateTimeFormat('fr-FR', { day: '2-digit' }).format(parsed);
  const month = new Intl.DateTimeFormat('fr-FR', { month: 'short' })
    .format(parsed)
    .replace('.', '');
  const full = new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(parsed);
  return { day, month, full };
}

function formatCountdown(event: SchoolEventItem): { label: string; toneClass: string } {
  if (event.isOngoing) {
    return { label: 'En cours', toneClass: 'text-indigo-600 dark:text-indigo-400 font-semibold' };
  }
  if (event.daysUntil === 0) {
    return { label: 'Aujourd’hui', toneClass: 'text-red-600 dark:text-red-400 font-semibold' };
  }
  if (event.daysUntil === 1) {
    return { label: 'Demain', toneClass: 'text-amber-600 dark:text-amber-400 font-semibold' };
  }
  if (event.daysUntil <= 3) {
    return {
      label: `Dans ${event.daysUntil} jours`,
      toneClass: 'text-amber-600 dark:text-amber-400 font-semibold',
    };
  }
  if (event.daysUntil <= 7) {
    return { label: `Dans ${event.daysUntil} jours`, toneClass: 'text-[var(--ui-text)] font-medium' };
  }
  return { label: `Dans ${event.daysUntil} jours`, toneClass: 'text-[var(--ui-text-secondary)]' };
}

export function UpcomingEventsModule({
  academicYears,
}: {
  academicYears: AcademicYearItem[];
}) {
  const { hasPermission } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();

  const canRead = hasPermission('announcements:read');
  const canWrite = hasPermission('announcements:write');

  const [categoryFilter, setCategoryFilter] = useState<'ALL' | SchoolEventCategory>('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<SchoolEventItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SchoolEventItem | null>(null);

  const activeYear = academicYears.find((y) => y.status === 'ACTIVE');

  const eventsQuery = useQuery({
    queryKey: ['upcoming-events', categoryFilter],
    queryFn: () => {
      const params = new URLSearchParams({ limit: '15' });
      if (categoryFilter !== 'ALL') {
        params.set('category', categoryFilter);
      }
      return apiFetch<UpcomingEventsResponse>(`/events/upcoming?${params.toString()}`);
    },
    enabled: canRead,
    refetchInterval: 60_000,
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<EventFormValues>({
    resolver: zodResolver(eventFormSchema),
    defaultValues: {
      title: '',
      category: 'EXAM',
      description: '',
      startDate: new Date().toISOString().slice(0, 10),
      endDate: '',
      startTime: '',
      location: '',
      targetAudience: 'ALL',
      academicYearId: activeYear ? String(activeYear.id) : '',
    },
  });

  useEffect(() => {
    if (!modalOpen) return;
    if (editingEvent) {
      reset({
        title: editingEvent.title,
        category: editingEvent.category,
        description: editingEvent.description,
        startDate: editingEvent.startDate,
        endDate: editingEvent.endDate ?? '',
        startTime: editingEvent.startTime,
        location: editingEvent.location,
        targetAudience: editingEvent.targetAudience,
        academicYearId: editingEvent.academicYearId ? String(editingEvent.academicYearId) : '',
      });
    } else {
      reset({
        title: '',
        category: 'EXAM',
        description: '',
        startDate: new Date().toISOString().slice(0, 10),
        endDate: '',
        startTime: '',
        location: '',
        targetAudience: 'ALL',
        academicYearId: activeYear ? String(activeYear.id) : '',
      });
    }
  }, [modalOpen, editingEvent, activeYear, reset]);

  const saveMutation = useMutation({
    mutationFn: (values: EventFormValues) => {
      const payload = {
        title: values.title.trim(),
        category: values.category,
        description: values.description.trim(),
        startDate: values.startDate,
        endDate: values.endDate ? values.endDate : null,
        startTime: values.startTime.trim(),
        location: values.location.trim(),
        targetAudience: values.targetAudience,
        academicYearId: values.academicYearId ? Number(values.academicYearId) : null,
      };
      if (editingEvent) {
        return apiFetch<SchoolEventItem>(`/events/${editingEvent.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      }
      return apiFetch<SchoolEventItem>('/events', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['upcoming-events'] });
      queryClient.invalidateQueries({ queryKey: ['header-upcoming-events'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-audit-recent'] });
      setModalOpen(false);
      setEditingEvent(null);
      toast.success(
        editingEvent ? 'Événement mis à jour.' : 'Événement publié dans les notifications.'
      );
    },
    onError: (err) => {
      toast.error(
        err instanceof ApiClientError ? err.message : 'Impossible d’enregistrer l’événement.'
      );
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) =>
      apiFetch<void>(`/events/${id}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['upcoming-events'] });
      queryClient.invalidateQueries({ queryKey: ['header-upcoming-events'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-audit-recent'] });
      setDeleteTarget(null);
      toast.success('Événement supprimé.');
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Échec de la suppression.');
    },
  });

  if (!canRead) {
    return null;
  }

  const summary = eventsQuery.data?.summary;
  const items = eventsQuery.data?.items ?? [];

  return (
    <Card className="overflow-hidden">
      <div className="px-5 py-4 border-b border-[var(--ui-border-subtle)] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <h2 className="font-display text-[15px] font-semibold text-[var(--ui-text)]">
              Notifications &amp; Événements à venir
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-[var(--ui-text-secondary)] font-mono tabular-nums">
            {summary
              ? `${summary.totalUpcoming} événement(s) programmé(s) · ${summary.withinSevenDays} dans les 7 prochains jours`
              : 'Chargement du calendrier de l’établissement...'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-0.5 bg-[var(--ui-surface-subtle)] border border-[var(--ui-border)] rounded-lg overflow-x-auto no-scrollbar max-w-full">
            {(
              [
                { id: 'ALL', label: `Tous (${summary?.totalUpcoming ?? 0})` },
                { id: 'EXAM', label: `Examens (${summary?.examCount ?? 0})` },
                { id: 'MEETING', label: `Réunions (${summary?.meetingCount ?? 0})` },
                { id: 'HOLIDAY', label: `Vacances (${summary?.holidayCount ?? 0})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategoryFilter(tab.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  categoryFilter === tab.id
                    ? 'bg-[var(--ui-surface)] text-[var(--ui-text)] shadow-xs'
                    : 'text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {canWrite && (
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Plus className="w-3.5 h-3.5" />}
              onClick={() => {
                setEditingEvent(null);
                setModalOpen(true);
              }}
            >
              Nouvel événement
            </Button>
          )}
        </div>
      </div>

      {eventsQuery.isLoading ? (
        <div className="p-5">
          <TableSkeleton rows={3} cols={4} />
        </div>
      ) : eventsQuery.isError ? (
        <div className="p-5">
          <ErrorBanner
            message="Impossible de récupérer les événements scolaires à venir."
            onRetry={() => eventsQuery.refetch()}
          />
        </div>
      ) : items.length === 0 ? (
        <div className="p-5">
          <EmptyState
            icon={<Calendar className="w-5 h-5" />}
            title="Aucun événement à venir sur ce filtre"
            description={
              categoryFilter === 'ALL'
                ? 'Les examens, réunions pédagogiques et périodes de vacances programmés apparaîtront automatiquement ici.'
                : 'Aucun événement programmé pour cette catégorie. Essayez de consulter tous les événements.'
            }
            action={
              canWrite ? (
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Plus className="w-3.5 h-3.5" />}
                  onClick={() => {
                    setEditingEvent(null);
                    setModalOpen(true);
                  }}
                >
                  Planifier un événement
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <ul className="divide-y divide-[var(--ui-border-subtle)]">
          {items.map((ev) => {
            const meta = CATEGORY_META[ev.category] ?? CATEGORY_META.OTHER;
            const CategoryIcon = meta.Icon;
            const dateParts = formatShortDateParts(ev.startDate);
            const endParts = ev.endDate ? formatShortDateParts(ev.endDate) : null;
            const countdown = formatCountdown(ev);

            return (
              <li
                key={ev.id}
                className="px-5 py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3 sm:gap-4 hover:bg-[var(--ui-surface-subtle)]/60 transition-colors"
              >
                <div className="flex items-start gap-4 min-w-0">
                  <div className="w-12 shrink-0 text-center pt-0.5 border-r border-[var(--ui-border)] pr-3">
                    <p className="font-mono text-lg font-bold leading-none text-[var(--ui-text)] tabular-nums">
                      {dateParts.day}
                    </p>
                    <p className="mt-1 text-[11px] font-mono font-medium uppercase tracking-wide text-[var(--ui-text-secondary)]">
                      {dateParts.month}
                    </p>
                  </div>

                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className={`inline-flex items-center gap-1 text-xs font-semibold ${meta.accent}`}>
                        <CategoryIcon className="w-3.5 h-3.5 shrink-0" />
                        {meta.label}
                      </span>
                      <span className="text-[var(--ui-border)]" aria-hidden="true">
                        ·
                      </span>
                      <span className={`text-xs font-mono tabular-nums ${countdown.toneClass}`}>
                        {countdown.label}
                      </span>
                      <span className="text-[var(--ui-border)]" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-xs text-[var(--ui-text-secondary)]">
                        {AUDIENCE_LABELS[ev.targetAudience]}
                      </span>
                    </div>

                    <h3 className="text-sm font-semibold text-[var(--ui-text)] leading-snug">
                      {ev.title}
                    </h3>

                    {ev.description && (
                      <p className="text-xs text-[var(--ui-text-secondary)] line-clamp-2 leading-relaxed">
                        {ev.description}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--ui-text-secondary)] font-mono tabular-nums pt-0.5">
                      <span>
                        {endParts && ev.endDate !== ev.startDate
                          ? `Du ${dateParts.full} au ${endParts.full}`
                          : dateParts.full}
                      </span>
                      {ev.startTime && <span>à {ev.startTime}</span>}
                      {ev.location && (
                        <span className="inline-flex items-center gap-1 font-sans">
                          <MapPin className="w-3 h-3 shrink-0" />
                          {ev.location}
                        </span>
                      )}
                      {ev.academicYearName && (
                        <span className="font-sans">· {ev.academicYearName}</span>
                      )}
                    </div>
                  </div>
                </div>

                {canWrite && (
                  <div className="flex items-center justify-end gap-1 shrink-0 sm:pt-0.5">
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => {
                        setEditingEvent(ev);
                        setModalOpen(true);
                      }}
                      aria-label={`Modifier ${ev.title}`}
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => setDeleteTarget(ev)}
                      aria-label={`Supprimer ${ev.title}`}
                      className="hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {/* Event Create / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setEditingEvent(null);
        }}
        title={editingEvent ? 'Modifier l’événement scolaire' : 'Planifier un événement scolaire'}
        subtitle="Visible instantanément dans le flux de notifications et le panneau d’alertes."
        size="lg"
      >
        <form
          onSubmit={handleSubmit((values) => saveMutation.mutate(values))}
          className="space-y-4"
        >
          <FormField
            label="Titre de l’événement"
            htmlFor="event-title"
            required
            error={errors.title?.message}
          >
            <Input
              id="event-title"
              hasError={Boolean(errors.title)}
              {...register('title')}
              placeholder="ex: Conseils de classe du 1er trimestre, Bac blanc..."
            />
          </FormField>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Catégorie" htmlFor="event-category" required>
              <Select id="event-category" {...register('category')}>
                <option value="EXAM">Examen / Évaluation</option>
                <option value="MEETING">Réunion / Conseil</option>
                <option value="HOLIDAY">Vacances / Jour férié</option>
                <option value="OTHER">Autre événement</option>
              </Select>
            </FormField>

            <FormField label="Public cible" htmlFor="event-audience" required>
              <Select id="event-audience" {...register('targetAudience')}>
                <option value="ALL">Toute l’école</option>
                <option value="STAFF">Personnel &amp; direction</option>
                <option value="TEACHERS">Enseignants</option>
                <option value="STUDENTS_PARENTS">Élèves &amp; parents</option>
              </Select>
            </FormField>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <FormField
              label="Date de début"
              htmlFor="event-start-date"
              required
              error={errors.startDate?.message}
            >
              <Input
                id="event-start-date"
                type="date"
                className="font-mono"
                hasError={Boolean(errors.startDate)}
                {...register('startDate')}
              />
            </FormField>

            <FormField
              label="Date de fin"
              htmlFor="event-end-date"
              error={errors.endDate?.message}
            >
              <Input
                id="event-end-date"
                type="date"
                className="font-mono"
                hasError={Boolean(errors.endDate)}
                {...register('endDate')}
              />
            </FormField>

            <FormField label="Heure" htmlFor="event-time" error={errors.startTime?.message}>
              <Input
                id="event-time"
                type="time"
                className="font-mono"
                hasError={Boolean(errors.startTime)}
                {...register('startTime')}
              />
            </FormField>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Lieu / Salle" htmlFor="event-location">
              <Input
                id="event-location"
                type="text"
                {...register('location')}
                placeholder="ex: Amphithéâtre, Salle B12..."
              />
            </FormField>

            <FormField label="Année scolaire" htmlFor="event-year">
              <Select id="event-year" {...register('academicYearId')}>
                <option value="">Non rattachée</option>
                {academicYears.map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.name}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>

          <FormField
            label="Détails complémentaires"
            htmlFor="event-description"
            error={errors.description?.message}
          >
            <Textarea
              id="event-description"
              rows={3}
              hasError={Boolean(errors.description)}
              {...register('description')}
              placeholder="Consignes, classes concernées ou documents à prévoir..."
            />
          </FormField>

          <div className="pt-3 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 border-t border-[var(--ui-border-subtle)]">
            <Button
              variant="secondary"
              onClick={() => {
                setModalOpen(false);
                setEditingEvent(null);
              }}
            >
              Annuler
            </Button>
            <Button type="submit" variant="primary" loading={saveMutation.isPending}>
              {editingEvent ? 'Mettre à jour' : 'Publier l’événement'}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Supprimer l’événement ?"
        description={
          deleteTarget
            ? `L’événement « ${deleteTarget.title} » sera retiré du calendrier et des notifications du tableau de bord.`
            : ''
        }
        confirmLabel="Supprimer"
        danger
        isPending={deleteMutation.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            deleteMutation.mutate(deleteTarget.id);
          }
        }}
      />
    </Card>
  );
}
