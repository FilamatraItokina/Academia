import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Archive,
  CalendarCheck,
  CalendarRange,
  CheckCircle2,
  Clock,
  Copy,
  Edit3,
  Lock,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { AppLayout } from '../../components/layout/AppLayout.tsx';
import {
  Badge,
  Button,
  Card,
  CardContent,
  ConfirmModal,
  EmptyState,
  ErrorBanner,
  FormField,
  Input,
  Modal,
  Select,
  TableSkeleton,
} from '../../components/ui/index.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useToast } from '../../context/ToastContext.tsx';
import { apiFetch, ApiClientError } from '../../services/apiClient.ts';
import type { AcademicYearItem, TermItem } from '../../types/api.ts';

const yearFormSchema = z
  .object({
    name: z.string().trim().min(4, 'Libellé requis (ex: 2026-2027).').max(40),
    startDate: z.string().min(10, 'Date de début requise.'),
    endDate: z.string().min(10, 'Date de fin requise.'),
    autoGeneratePeriods: z.enum(['TRIMESTER', 'SEMESTER', 'NONE']),
  })
  .refine((d) => d.startDate < d.endDate, {
    message: 'La date de fin doit être postérieure à la date de début.',
    path: ['endDate'],
  });

type YearFormValues = z.infer<typeof yearFormSchema>;

const termFormSchema = z
  .object({
    name: z.string().trim().min(2, 'Nom requis.').max(60),
    termType: z.enum(['TRIMESTER', 'SEMESTER']),
    orderIndex: z.number().int().min(1).max(6),
    startDate: z.string().min(10, 'Date de début requise.'),
    endDate: z.string().min(10, 'Date de fin requise.'),
  })
  .refine((d) => d.startDate < d.endDate, {
    message: 'La date de fin doit être postérieure à la date de début.',
    path: ['endDate'],
  });

type TermFormValues = z.infer<typeof termFormSchema>;

const duplicateFormSchema = z
  .object({
    name: z.string().trim().min(4, 'Libellé requis (ex: 2027-2028).').max(40),
    startDate: z.string().min(10, 'Date de rentrée requise.'),
    endDate: z.string().min(10, 'Date de fin requise.'),
    periodMode: z.enum(['COPY_SHIFTED', 'TRIMESTER', 'SEMESTER', 'NONE']),
    copyClasses: z.boolean(),
    copyCurriculum: z.boolean(),
  })
  .refine((d) => d.startDate < d.endDate, {
    message: 'La date de fin doit être postérieure à la date de début.',
    path: ['endDate'],
  });

type DuplicateFormValues = z.infer<typeof duplicateFormSchema>;

function parseUtcDayMs(isoDate: string): number {
  return Date.parse(`${isoDate}T00:00:00Z`);
}

function diffDaysInclusive(startDate: string, endDate: string): number {
  const diff = Math.round((parseUtcDayMs(endDate) - parseUtcDayMs(startDate)) / 86_400_000) + 1;
  return Math.max(1, diff);
}

function formatDurationLabel(startDate: string, endDate: string): string {
  const days = diffDaysInclusive(startDate, endDate);
  const weeks = Math.round(days / 7);
  return `${weeks} sem. · ${days} j.`;
}

function formatDisplayDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-');
  if (!y || !m || !d) return isoDate;
  return `${d}/${m}/${y}`;
}

function shiftIsoDateClient(isoDate: string, deltaYears = 1): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return isoDate;
  const targetYear = y + deltaYears;
  const maxDay = new Date(Date.UTC(targetYear, m, 0)).getUTCDate();
  const safeDay = Math.min(d, maxDay);
  return `${targetYear}-${String(m).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
}

function suggestNextYearNameClient(currentName: string): string {
  const match = /(\d{4})\s*[-/]\s*(\d{4})/.exec(currentName);
  if (match) {
    return `${Number(match[1]) + 1}-${Number(match[2]) + 1}`;
  }
  return `${currentName} (suite)`;
}

function computeProgressPct(startDate: string, endDate: string, refIso: string): number | null {
  const start = parseUtcDayMs(startDate);
  const end = parseUtcDayMs(endDate);
  const ref = parseUtcDayMs(refIso);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  if (ref < start) return 0;
  if (ref > end) return 100;
  return Math.round(((ref - start) / (end - start)) * 100);
}

function YearStatusBadge({ status }: { status: AcademicYearItem['status'] }) {
  if (status === 'ACTIVE') {
    return (
      <Badge variant="success" icon={<CheckCircle2 className="w-3 h-3" />}>
        Active
      </Badge>
    );
  }
  if (status === 'CLOSED') {
    return (
      <Badge variant="neutral" icon={<Lock className="w-3 h-3" />}>
        Clôturée
      </Badge>
    );
  }
  return (
    <Badge variant="warning" icon={<Clock className="w-3 h-3" />}>
      Préparation
    </Badge>
  );
}

const SEGMENT_TONES = [
  'bg-indigo-500/85 dark:bg-indigo-500/80 text-white',
  'bg-emerald-600/85 dark:bg-emerald-500/80 text-white',
  'bg-amber-600/85 dark:bg-amber-500/80 text-white',
  'bg-sky-600/85 dark:bg-sky-500/80 text-white',
  'bg-violet-600/85 dark:bg-violet-500/80 text-white',
  'bg-rose-600/85 dark:bg-rose-500/80 text-white',
];

function YearTimelineBar({
  year,
  todayIso,
}: {
  year: AcademicYearItem;
  todayIso: string;
}) {
  const yearStart = parseUtcDayMs(year.startDate);
  const yearEnd = parseUtcDayMs(year.endDate);
  const totalSpan = Math.max(1, yearEnd - yearStart);
  const todayMs = parseUtcDayMs(todayIso);
  const todayPct =
    todayMs >= yearStart && todayMs <= yearEnd
      ? Math.max(0, Math.min(100, ((todayMs - yearStart) / totalSpan) * 100))
      : null;

  const sortedTerms = [...year.terms].sort((a, b) => a.orderIndex - b.orderIndex);

  return (
    <div className="px-4 sm:px-5 py-3 bg-[var(--ui-surface-subtle)] border-b border-[var(--ui-border)]">
      <div className="flex items-center justify-between text-[11px] font-mono text-[var(--ui-text-secondary)] tabular-nums mb-1.5">
        <span>{formatDisplayDate(year.startDate)}</span>
        <span className="font-sans text-[11px] font-medium text-[var(--ui-text)]">
          {formatDurationLabel(year.startDate, year.endDate)}
        </span>
        <span>{formatDisplayDate(year.endDate)}</span>
      </div>

      <div className="relative h-7 rounded-[var(--radius-md)] bg-[var(--ui-canvas)] overflow-hidden border border-[var(--ui-border)]">
        {sortedTerms.map((term, idx) => {
          const tStart = Math.max(yearStart, parseUtcDayMs(term.startDate));
          const tEnd = Math.min(yearEnd, parseUtcDayMs(term.endDate));
          if (tEnd <= tStart) return null;
          const leftPct = ((tStart - yearStart) / totalSpan) * 100;
          const widthPct = Math.max(2, ((tEnd - tStart) / totalSpan) * 100);
          const tone = term.isCurrent
            ? 'bg-[var(--ui-accent)] text-white'
            : SEGMENT_TONES[idx % SEGMENT_TONES.length];

          return (
            <div
              key={term.id}
              title={`${term.name} (${formatDisplayDate(term.startDate)} → ${formatDisplayDate(term.endDate)})`}
              style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
              className={`absolute inset-y-0 flex items-center justify-center px-2 text-[11px] font-medium truncate border-r border-white/25 dark:border-slate-900/40 ${tone}`}
            >
              <span className="truncate">{term.name}</span>
            </div>
          );
        })}

        {todayPct !== null && (
          <div
            title={`Aujourd’hui (${formatDisplayDate(todayIso)})`}
            style={{ left: `${todayPct}%` }}
            className="absolute inset-y-0 w-0.5 bg-[var(--ui-text)] z-10 pointer-events-none"
          >
            <span className="sr-only">Aujourd’hui</span>
          </div>
        )}
      </div>
    </div>
  );
}

export function AcademicYearsPage() {
  const { hasPermission } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const canManage = hasPermission('academic_years:manage');

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'DRAFT' | 'CLOSED'>('ALL');
  const [yearModalOpen, setYearModalOpen] = useState(false);
  const [editingYear, setEditingYear] = useState<AcademicYearItem | null>(null);

  const [termModalYear, setTermModalYear] = useState<AcademicYearItem | null>(null);
  const [editingTerm, setEditingTerm] = useState<TermItem | null>(null);

  const [reopenTargetYear, setReopenTargetYear] = useState<AcademicYearItem | null>(null);
  const [reopenTargetStatus, setReopenTargetStatus] = useState<'DRAFT' | 'ACTIVE'>('DRAFT');

  const [deleteTargetYear, setDeleteTargetYear] = useState<AcademicYearItem | null>(null);
  const [deleteForceConfirmed, setDeleteForceConfirmed] = useState(false);

  const [duplicateSourceYear, setDuplicateSourceYear] = useState<AcademicYearItem | null>(null);

  const [generateTermsYear, setGenerateTermsYear] = useState<AcademicYearItem | null>(null);
  const [generateMode, setGenerateMode] = useState<'TRIMESTER' | 'SEMESTER'>('TRIMESTER');
  const [generateReplaceExisting, setGenerateReplaceExisting] = useState(false);

  const [confirmAction, setConfirmAction] = useState<{
    type: 'activate' | 'close' | 'delete-term';
    year?: AcademicYearItem;
    term?: TermItem;
  } | null>(null);

  const yearsQuery = useQuery({
    queryKey: ['academic-years'],
    queryFn: () => apiFetch<{ items: AcademicYearItem[] }>('/academic-years'),
  });

  const invalidateAcademicGraph = () => {
    queryClient.invalidateQueries({ queryKey: ['academic-years'] });
    queryClient.invalidateQueries({ queryKey: ['classes'] });
    queryClient.invalidateQueries({ queryKey: ['palette-classes'] });
    queryClient.invalidateQueries({ queryKey: ['report-cards'] });
    queryClient.invalidateQueries({ queryKey: ['grades'] });
    queryClient.invalidateQueries({ queryKey: ['students'] });
    queryClient.invalidateQueries({ queryKey: ['timetable'] });
  };

  const yearForm = useForm<YearFormValues>({
    resolver: zodResolver(yearFormSchema),
    defaultValues: {
      name: '2026-2027',
      startDate: '2026-09-01',
      endDate: '2027-06-30',
      autoGeneratePeriods: 'TRIMESTER',
    },
  });

  const termForm = useForm<TermFormValues>({
    resolver: zodResolver(termFormSchema),
    defaultValues: {
      name: 'Trimestre 1',
      termType: 'TRIMESTER',
      orderIndex: 1,
      startDate: '',
      endDate: '',
    },
  });

  const duplicateForm = useForm<DuplicateFormValues>({
    resolver: zodResolver(duplicateFormSchema),
    defaultValues: {
      name: '',
      startDate: '',
      endDate: '',
      periodMode: 'COPY_SHIFTED',
      copyClasses: true,
      copyCurriculum: true,
    },
  });

  const copyClassesWatch = duplicateForm.watch('copyClasses');

  const openCreateYear = () => {
    setEditingYear(null);
    const latestYear = yearsQuery.data?.items[0];
    yearForm.reset({
      name: latestYear ? suggestNextYearNameClient(latestYear.name) : '2026-2027',
      startDate: latestYear ? shiftIsoDateClient(latestYear.startDate, 1) : '2026-09-01',
      endDate: latestYear ? shiftIsoDateClient(latestYear.endDate, 1) : '2027-06-30',
      autoGeneratePeriods: 'TRIMESTER',
    });
    setYearModalOpen(true);
  };

  const openEditYear = (year: AcademicYearItem) => {
    setEditingYear(year);
    yearForm.reset({
      name: year.name,
      startDate: year.startDate,
      endDate: year.endDate,
      autoGeneratePeriods: 'NONE',
    });
    setYearModalOpen(true);
  };

  const openAddTerm = (year: AcademicYearItem) => {
    setTermModalYear(year);
    setEditingTerm(null);
    const maxOrder = year.terms.reduce((max, t) => Math.max(max, t.orderIndex), 0);
    const nextOrder = Math.min(6, maxOrder + 1);
    const inferredType = year.terms[0]?.termType ?? 'TRIMESTER';
    const lastTermEnd = year.terms[year.terms.length - 1]?.endDate;
    termForm.reset({
      name: `${inferredType === 'SEMESTER' ? 'Semestre' : 'Trimestre'} ${nextOrder}`,
      termType: inferredType,
      orderIndex: nextOrder,
      startDate: lastTermEnd && lastTermEnd < year.endDate ? lastTermEnd : year.startDate,
      endDate: year.endDate,
    });
  };

  const openEditTerm = (year: AcademicYearItem, term: TermItem) => {
    setTermModalYear(year);
    setEditingTerm(term);
    termForm.reset({
      name: term.name,
      termType: term.termType,
      orderIndex: term.orderIndex,
      startDate: term.startDate,
      endDate: term.endDate,
    });
  };

  const openReopenModal = (year: AcademicYearItem) => {
    setReopenTargetYear(year);
    setReopenTargetStatus('DRAFT');
  };

  const openDeleteYearModal = (year: AcademicYearItem) => {
    setDeleteTargetYear(year);
    setDeleteForceConfirmed(false);
  };

  const openDuplicateModal = (year: AcademicYearItem) => {
    setDuplicateSourceYear(year);
    duplicateForm.reset({
      name: suggestNextYearNameClient(year.name),
      startDate: shiftIsoDateClient(year.startDate, 1),
      endDate: shiftIsoDateClient(year.endDate, 1),
      periodMode: year.terms.length > 0 ? 'COPY_SHIFTED' : 'TRIMESTER',
      copyClasses: (year.stats?.classesCount ?? 0) > 0,
      copyCurriculum: (year.stats?.classesCount ?? 0) > 0,
    });
  };

  const openGenerateTermsModal = (year: AcademicYearItem) => {
    setGenerateTermsYear(year);
    setGenerateMode(year.terms[0]?.termType ?? 'TRIMESTER');
    setGenerateReplaceExisting(year.terms.length > 0);
  };

  const saveYearMutation = useMutation({
    mutationFn: (values: YearFormValues) => {
      if (editingYear) {
        return apiFetch<AcademicYearItem>(`/academic-years/${editingYear.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: values.name,
            startDate: values.startDate,
            endDate: values.endDate,
          }),
        });
      }
      return apiFetch<AcademicYearItem>('/academic-years', {
        method: 'POST',
        body: JSON.stringify(values),
      });
    },
    onSuccess: () => {
      invalidateAcademicGraph();
      setYearModalOpen(false);
      toast.success(editingYear ? 'Année scolaire mise à jour.' : 'Année scolaire créée.');
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Erreur lors de l’enregistrement.');
    },
  });

  const saveTermMutation = useMutation({
    mutationFn: (values: TermFormValues) => {
      if (editingTerm) {
        return apiFetch<TermItem>(`/academic-years/terms/${editingTerm.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: values.name,
            termType: values.termType,
            orderIndex: values.orderIndex,
            startDate: values.startDate,
            endDate: values.endDate,
          }),
        });
      }
      return apiFetch<TermItem>(`/academic-years/${termModalYear!.id}/terms`, {
        method: 'POST',
        body: JSON.stringify(values),
      });
    },
    onSuccess: () => {
      invalidateAcademicGraph();
      setTermModalYear(null);
      setEditingTerm(null);
      toast.success(editingTerm ? 'Période scolaire mise à jour.' : 'Période scolaire ajoutée.');
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Erreur lors de l’enregistrement.');
    },
  });

  const setCurrentTermMutation = useMutation({
    mutationFn: (termId: number) =>
      apiFetch<TermItem>(`/academic-years/terms/${termId}/set-current`, {
        method: 'POST',
      }),
    onSuccess: (term) => {
      invalidateAcademicGraph();
      toast.success(`« ${term.name} » est désormais la période courante.`);
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Action refusée.');
    },
  });

  const reopenMutation = useMutation({
    mutationFn: () =>
      apiFetch<AcademicYearItem>(`/academic-years/${reopenTargetYear!.id}/reopen`, {
        method: 'POST',
        body: JSON.stringify({ targetStatus: reopenTargetStatus }),
      }),
    onSuccess: (year) => {
      invalidateAcademicGraph();
      setReopenTargetYear(null);
      toast.success(
        year.status === 'ACTIVE'
          ? `Année ${year.name} réouverte et activée.`
          : `Année ${year.name} remise en préparation.`
      );
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Réouverture impossible.');
    },
  });

  const deleteYearMutation = useMutation({
    mutationFn: (params: { id: number; force: boolean }) =>
      apiFetch<void>(`/academic-years/${params.id}?force=${params.force ? 'true' : 'false'}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      invalidateAcademicGraph();
      const deletedName = deleteTargetYear?.name;
      setDeleteTargetYear(null);
      setDeleteForceConfirmed(false);
      toast.success(`Année scolaire ${deletedName ?? ''} supprimée.`);
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Suppression impossible.');
    },
  });

  const duplicateYearMutation = useMutation({
    mutationFn: (values: DuplicateFormValues) =>
      apiFetch<{
        year: AcademicYearItem;
        copiedClassesCount: number;
        copiedSubjectsCount: number;
      }>(`/academic-years/${duplicateSourceYear!.id}/duplicate`, {
        method: 'POST',
        body: JSON.stringify({
          ...values,
          copyCurriculum: values.copyClasses ? values.copyCurriculum : false,
        }),
      }),
    onSuccess: (res) => {
      invalidateAcademicGraph();
      setDuplicateSourceYear(null);
      toast.success(
        `Année ${res.year.name} créée (${res.copiedClassesCount} classe(s) et ${res.copiedSubjectsCount} matière(s) reprises).`
      );
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Duplication impossible.');
    },
  });

  const generateTermsMutation = useMutation({
    mutationFn: () =>
      apiFetch<AcademicYearItem>(`/academic-years/${generateTermsYear!.id}/generate-terms`, {
        method: 'POST',
        body: JSON.stringify({
          mode: generateMode,
          replaceExisting: generateReplaceExisting,
        }),
      }),
    onSuccess: (year) => {
      invalidateAcademicGraph();
      setGenerateTermsYear(null);
      toast.success(`${year.terms.length} période(s) générée(s) pour ${year.name}.`);
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Génération impossible.');
    },
  });

  const lifecycleMutation = useMutation({
    mutationFn: async () => {
      if (!confirmAction) return;
      if (confirmAction.type === 'activate' && confirmAction.year) {
        return apiFetch(`/academic-years/${confirmAction.year.id}/activate`, {
          method: 'POST',
        });
      }
      if (confirmAction.type === 'close' && confirmAction.year) {
        return apiFetch(`/academic-years/${confirmAction.year.id}/close`, {
          method: 'POST',
        });
      }
      if (confirmAction.type === 'delete-term' && confirmAction.term) {
        return apiFetch(`/academic-years/terms/${confirmAction.term.id}`, {
          method: 'DELETE',
        });
      }
    },
    onSuccess: () => {
      invalidateAcademicGraph();
      const type = confirmAction?.type;
      setConfirmAction(null);
      toast.success(
        type === 'activate'
          ? 'Année scolaire activée.'
          : type === 'close'
            ? 'Année scolaire clôturée et archivée.'
            : 'Période supprimée.'
      );
    },
    onError: (err) => {
      setConfirmAction(null);
      toast.error(err instanceof ApiClientError ? err.message : 'Opération impossible.');
    },
  });

  const allYears = yearsQuery.data?.items ?? [];
  const activeYear = allYears.find((y) => y.status === 'ACTIVE') ?? null;
  const currentTerm = activeYear?.terms.find((t) => t.isCurrent) ?? null;

  const counts = useMemo(() => {
    let active = 0;
    let draft = 0;
    let closed = 0;
    for (const y of allYears) {
      if (y.status === 'ACTIVE') active += 1;
      else if (y.status === 'DRAFT') draft += 1;
      else if (y.status === 'CLOSED') closed += 1;
    }
    return { all: allYears.length, active, draft, closed };
  }, [allYears]);

  const filteredYears = useMemo(
    () => allYears.filter((y) => (statusFilter === 'ALL' ? true : y.status === statusFilter)),
    [allYears, statusFilter]
  );

  const activeYearProgress = activeYear
    ? computeProgressPct(activeYear.startDate, activeYear.endDate, todayIso)
    : null;
  const activeRemainingDays = activeYear
    ? Math.max(0, Math.round((parseUtcDayMs(activeYear.endDate) - parseUtcDayMs(todayIso)) / 86_400_000))
    : null;

  const deleteLinkedTotal = deleteTargetYear?.stats
    ? deleteTargetYear.stats.classesCount +
      deleteTargetYear.stats.enrollmentsCount +
      deleteTargetYear.stats.assessmentsCount +
      deleteTargetYear.stats.reportCardsCount +
      deleteTargetYear.stats.attendanceCount
    : 0;

  const headerActions = (
    <div className="flex flex-wrap items-center gap-2.5">
      <div className="inline-flex items-center gap-1 p-1 bg-[var(--ui-surface-subtle)] border border-[var(--ui-border)] rounded-[var(--radius-md)] overflow-x-auto no-scrollbar max-w-full">
        {(
          [
            { id: 'ALL', label: `Toutes (${counts.all})` },
            { id: 'ACTIVE', label: `Active (${counts.active})` },
            { id: 'DRAFT', label: `Préparation (${counts.draft})` },
            { id: 'CLOSED', label: `Clôturées (${counts.closed})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setStatusFilter(tab.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-[calc(var(--radius-md)-2px)] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              statusFilter === tab.id
                ? 'bg-[var(--ui-surface)] text-[var(--ui-text)] shadow-xs'
                : 'text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {canManage && (
        <Button size="sm" leftIcon={<Plus className="w-4 h-4" />} onClick={openCreateYear}>
          Nouvelle année scolaire
        </Button>
      )}
    </div>
  );

  return (
    <AppLayout
      title="Années scolaires & Périodes"
      subtitle="Pilotez le cycle des années, dupliquez vos structures de classes, réouvrez ou purgez les exercices passés."
      actions={headerActions}
    >
      <div className="space-y-6">
        {!yearsQuery.isLoading && !yearsQuery.isError && allYears.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <Card>
              <CardContent className="p-4">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ui-text-secondary)]">
                  Exercice actif
                </p>
                <p className="mt-1.5 text-xl font-semibold text-[var(--ui-text)] font-mono tabular-nums">
                  {activeYear ? activeYear.name : 'Aucune année active'}
                </p>
                <p className="mt-1 text-xs text-[var(--ui-text-secondary)] font-mono tabular-nums">
                  {activeYear
                    ? `${activeYearProgress ?? 0}% écoulé · ${activeRemainingDays ?? 0} j. restants`
                    : 'Activez une année en préparation'}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ui-text-secondary)]">
                  Période courante
                </p>
                <p className="mt-1.5 text-xl font-semibold text-[var(--ui-text)] truncate">
                  {currentTerm ? currentTerm.name : 'Non définie'}
                </p>
                <p className="mt-1 text-xs text-[var(--ui-text-secondary)] font-mono tabular-nums">
                  {currentTerm
                    ? `${formatDisplayDate(currentTerm.startDate)} → ${formatDisplayDate(currentTerm.endDate)}`
                    : 'Sélectionnez la période active'}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ui-text-secondary)]">
                  Structure année active
                </p>
                <p className="mt-1.5 text-xl font-semibold text-[var(--ui-text)] font-mono tabular-nums">
                  {activeYear?.stats?.classesCount ?? 0} classe(s)
                </p>
                <p className="mt-1 text-xs text-[var(--ui-text-secondary)] font-mono tabular-nums">
                  {activeYear?.stats?.enrollmentsCount ?? 0} inscription(s) ·{' '}
                  {activeYear?.stats?.assessmentsCount ?? 0} éval.
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ui-text-secondary)]">
                  Historique académique
                </p>
                <p className="mt-1.5 text-xl font-semibold text-[var(--ui-text)] font-mono tabular-nums">
                  {counts.all} exercice(s)
                </p>
                <p className="mt-1 text-xs text-[var(--ui-text-secondary)] font-mono tabular-nums">
                  {counts.draft} préparation · {counts.closed} clôturée(s)
                </p>
              </CardContent>
            </Card>
          </div>
        )}

        {yearsQuery.isLoading ? (
          <TableSkeleton rows={4} cols={4} />
        ) : yearsQuery.isError ? (
          <ErrorBanner
            message="Impossible de charger les années scolaires."
            onRetry={() => yearsQuery.refetch()}
          />
        ) : filteredYears.length === 0 ? (
          <EmptyState
            title="Aucune année scolaire trouvée"
            description="Créez votre première année scolaire (ex. 2026-2027) avec ses trimestres ou semestres, ou changez le filtre d’état."
            action={
              canManage && statusFilter === 'ALL' ? (
                <Button size="sm" onClick={openCreateYear}>
                  Créer une année scolaire
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="space-y-5">
            {filteredYears.map((year) => {
              const yearStats = year.stats ?? {
                classesCount: 0,
                enrollmentsCount: 0,
                assessmentsCount: 0,
                reportCardsCount: 0,
                attendanceCount: 0,
              };
              const isClosed = year.status === 'CLOSED';
              const isActive = year.status === 'ACTIVE';

              return (
                <Card
                  key={year.id}
                  className={isActive ? 'ring-1 ring-[var(--ui-accent)]/30 border-[var(--ui-accent)]/50' : ''}
                >
                  <div className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[var(--ui-border)]">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-3">
                        <h2 className="text-xl font-semibold text-[var(--ui-text)] font-mono tabular-nums">
                          {year.name}
                        </h2>
                        <YearStatusBadge status={year.status} />
                        {year.closedAt && isClosed && (
                          <span className="text-[11px] font-mono text-[var(--ui-text-secondary)] tabular-nums">
                            Clôturée le {formatDisplayDate(year.closedAt.slice(0, 10))}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--ui-text-secondary)] font-mono tabular-nums">
                        <span>
                          {formatDisplayDate(year.startDate)} → {formatDisplayDate(year.endDate)}
                        </span>
                        <span>{year.terms.length} période(s)</span>
                        <span>{yearStats.classesCount} classe(s)</span>
                        <span>{yearStats.enrollmentsCount} inscription(s)</span>
                        <span>{yearStats.assessmentsCount} éval.</span>
                        <span>{yearStats.reportCardsCount} bulletin(s)</span>
                      </div>
                    </div>

                    {canManage && (
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {!isClosed && (
                          <>
                            <Button
                              size="xs"
                              variant="outline"
                              leftIcon={<Edit3 className="w-3.5 h-3.5" />}
                              onClick={() => openEditYear(year)}
                            >
                              Modifier
                            </Button>
                            <Button
                              size="xs"
                              variant="outline"
                              leftIcon={<Plus className="w-3.5 h-3.5" />}
                              onClick={() => openAddTerm(year)}
                            >
                              Ajouter période
                            </Button>
                            <Button
                              size="xs"
                              variant="outline"
                              leftIcon={<Sparkles className="w-3.5 h-3.5" />}
                              onClick={() => openGenerateTermsModal(year)}
                            >
                              Générer périodes
                            </Button>
                          </>
                        )}

                        <Button
                          size="xs"
                          variant="outline"
                          leftIcon={<Copy className="w-3.5 h-3.5" />}
                          onClick={() => openDuplicateModal(year)}
                        >
                          Dupliquer
                        </Button>

                        {year.status === 'DRAFT' && (
                          <Button
                            size="xs"
                            variant="primary"
                            leftIcon={<CalendarCheck className="w-3.5 h-3.5" />}
                            onClick={() => setConfirmAction({ type: 'activate', year })}
                          >
                            Activer l’année
                          </Button>
                        )}

                        {year.status === 'ACTIVE' && (
                          <Button
                            size="xs"
                            variant="outline"
                            className="text-amber-700 dark:text-amber-300 border-amber-500/30 bg-amber-500/10"
                            leftIcon={<Archive className="w-3.5 h-3.5" />}
                            onClick={() => setConfirmAction({ type: 'close', year })}
                          >
                            Clôturer
                          </Button>
                        )}

                        {isClosed && (
                          <Button
                            size="xs"
                            variant="secondary"
                            leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
                            onClick={() => openReopenModal(year)}
                          >
                            Réouvrir
                          </Button>
                        )}

                        {!isActive && (
                          <Button
                            size="xs"
                            variant="outline"
                            className="text-red-600 dark:text-red-400"
                            leftIcon={<Trash2 className="w-3.5 h-3.5" />}
                            onClick={() => openDeleteYearModal(year)}
                          >
                            Supprimer
                          </Button>
                        )}
                      </div>
                    )}
                  </div>

                  <YearTimelineBar year={year} todayIso={todayIso} />

                  {year.terms.length > 0 ? (
                    <>
                      <div className="md:hidden divide-y divide-[var(--ui-border-subtle)]">
                        {year.terms.map((term) => (
                          <div key={term.id} className="p-4 space-y-2.5">
                            <div className="flex items-start justify-between gap-3">
                              <div>
                                <div className="flex items-center gap-2">
                                  <span className="font-mono text-xs text-[var(--ui-text-secondary)] tabular-nums">
                                    #{term.orderIndex}
                                  </span>
                                  <span className="text-sm font-semibold text-[var(--ui-text)]">
                                    {term.name}
                                  </span>
                                  <span className="text-[11px] text-[var(--ui-text-secondary)]">
                                    ({term.termType === 'SEMESTER' ? 'Semestre' : 'Trimestre'})
                                  </span>
                                </div>
                                <p className="mt-0.5 text-xs font-mono text-[var(--ui-text-secondary)] tabular-nums">
                                  {formatDisplayDate(term.startDate)} →{' '}
                                  {formatDisplayDate(term.endDate)} ·{' '}
                                  {formatDurationLabel(term.startDate, term.endDate)}
                                </p>
                              </div>
                              {term.isCurrent ? (
                                <Badge variant="success" icon={<CheckCircle2 className="w-3 h-3" />}>
                                  En cours
                                </Badge>
                              ) : (
                                <Badge variant="neutral">Planifiée</Badge>
                              )}
                            </div>

                            {canManage && !isClosed && (
                              <div className="flex flex-wrap items-center gap-2 pt-1">
                                {!term.isCurrent && (
                                  <Button
                                    size="xs"
                                    variant="secondary"
                                    disabled={setCurrentTermMutation.isPending}
                                    onClick={() => setCurrentTermMutation.mutate(term.id)}
                                  >
                                    Activer période
                                  </Button>
                                )}
                                <Button
                                  size="xs"
                                  variant="outline"
                                  onClick={() => openEditTerm(year, term)}
                                >
                                  Modifier
                                </Button>
                                <Button
                                  size="xs"
                                  variant="ghost"
                                  className="text-red-600 dark:text-red-400"
                                  aria-label={`Supprimer ${term.name}`}
                                  onClick={() =>
                                    setConfirmAction({ type: 'delete-term', year, term })
                                  }
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </Button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>

                      <div className="hidden md:block overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="bg-[var(--ui-surface-subtle)] border-b border-[var(--ui-border)] text-xs font-semibold text-[var(--ui-text-secondary)]">
                              <th className="py-2.5 px-5">Ordre</th>
                              <th className="py-2.5 px-5">Période</th>
                              <th className="py-2.5 px-5">Type</th>
                              <th className="py-2.5 px-5">Dates</th>
                              <th className="py-2.5 px-5">Durée</th>
                              <th className="py-2.5 px-5">État</th>
                              {canManage && !isClosed && (
                                <th className="py-2.5 px-5 text-right">Actions</th>
                              )}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--ui-border-subtle)] text-sm">
                            {year.terms.map((term) => (
                              <tr
                                key={term.id}
                                className="hover:bg-[var(--ui-surface-subtle)]/60 transition-colors"
                              >
                                <td className="py-2.5 px-5 font-mono text-xs text-[var(--ui-text-secondary)] tabular-nums">
                                  #{term.orderIndex}
                                </td>
                                <td className="py-2.5 px-5 font-semibold text-[var(--ui-text)]">
                                  {term.name}
                                </td>
                                <td className="py-2.5 px-5 text-xs text-[var(--ui-text-secondary)]">
                                  {term.termType === 'SEMESTER' ? 'Semestre' : 'Trimestre'}
                                </td>
                                <td className="py-2.5 px-5 text-xs font-mono text-[var(--ui-text-secondary)] tabular-nums">
                                  {formatDisplayDate(term.startDate)} →{' '}
                                  {formatDisplayDate(term.endDate)}
                                </td>
                                <td className="py-2.5 px-5 text-xs font-mono text-[var(--ui-text-secondary)] tabular-nums">
                                  {formatDurationLabel(term.startDate, term.endDate)}
                                </td>
                                <td className="py-2.5 px-5">
                                  {term.isCurrent ? (
                                    <Badge
                                      variant="success"
                                      icon={<CheckCircle2 className="w-3 h-3" />}
                                    >
                                      Période en cours
                                    </Badge>
                                  ) : (
                                    <Badge variant="neutral">Planifiée</Badge>
                                  )}
                                </td>
                                {canManage && !isClosed && (
                                  <td className="py-2.5 px-5 text-right whitespace-nowrap">
                                    <div className="inline-flex items-center gap-1.5">
                                      {!term.isCurrent && (
                                        <Button
                                          size="xs"
                                          variant="secondary"
                                          disabled={setCurrentTermMutation.isPending}
                                          onClick={() => setCurrentTermMutation.mutate(term.id)}
                                        >
                                          Activer période
                                        </Button>
                                      )}
                                      <Button
                                        size="xs"
                                        variant="outline"
                                        onClick={() => openEditTerm(year, term)}
                                      >
                                        Modifier
                                      </Button>
                                      <Button
                                        size="xs"
                                        variant="ghost"
                                        className="text-red-600 dark:text-red-400 hover:bg-red-500/10"
                                        aria-label={`Supprimer ${term.name}`}
                                        onClick={() =>
                                          setConfirmAction({ type: 'delete-term', year, term })
                                        }
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </Button>
                                    </div>
                                  </td>
                                )}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  ) : (
                    <div className="px-4 sm:px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <p className="text-xs text-[var(--ui-text-secondary)]">
                        Aucune période configurée pour cette année scolaire.
                      </p>
                      {canManage && !isClosed && (
                        <Button
                          size="xs"
                          variant="secondary"
                          leftIcon={<CalendarRange className="w-3.5 h-3.5" />}
                          onClick={() => openGenerateTermsModal(year)}
                        >
                          Générer automatiquement
                        </Button>
                      )}
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        )}
      </div>

      {/* Create / Edit Year Modal */}
      <Modal
        open={yearModalOpen}
        onClose={() => setYearModalOpen(false)}
        title={editingYear ? 'Modifier l’année scolaire' : 'Nouvelle année scolaire'}
        size="md"
        footer={
          <>
            <Button variant="outline" onClick={() => setYearModalOpen(false)}>
              Annuler
            </Button>
            <Button type="submit" form="year-form" loading={saveYearMutation.isPending}>
              Enregistrer
            </Button>
          </>
        }
      >
        <form
          id="year-form"
          onSubmit={yearForm.handleSubmit((vals) => saveYearMutation.mutate(vals))}
          className="space-y-4"
        >
          <FormField
            label="Libellé de l’année (ex: 2026-2027)"
            htmlFor="yr-name"
            required
            error={yearForm.formState.errors.name?.message}
          >
            <Input
              id="yr-name"
              className="font-mono"
              hasError={Boolean(yearForm.formState.errors.name)}
              {...yearForm.register('name')}
            />
          </FormField>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Date de rentrée" htmlFor="yr-start" required>
              <Input
                id="yr-start"
                type="date"
                className="font-mono"
                {...yearForm.register('startDate')}
              />
            </FormField>
            <FormField
              label="Date de fin"
              htmlFor="yr-end"
              required
              error={yearForm.formState.errors.endDate?.message}
            >
              <Input
                id="yr-end"
                type="date"
                className="font-mono"
                hasError={Boolean(yearForm.formState.errors.endDate)}
                {...yearForm.register('endDate')}
              />
            </FormField>
          </div>

          {!editingYear && (
            <FormField label="Génération automatique des périodes" htmlFor="yr-gen">
              <Select id="yr-gen" {...yearForm.register('autoGeneratePeriods')}>
                <option value="TRIMESTER">3 Trimestres automatiques</option>
                <option value="SEMESTER">2 Semestres automatiques</option>
                <option value="NONE">Aucune (configurer manuellement)</option>
              </Select>
            </FormField>
          )}
        </form>
      </Modal>

      {/* Create / Edit Term Modal */}
      <Modal
        open={Boolean(termModalYear)}
        onClose={() => {
          setTermModalYear(null);
          setEditingTerm(null);
        }}
        title={
          editingTerm
            ? `Modifier ${editingTerm.name}`
            : `Ajouter une période (${termModalYear?.name ?? ''})`
        }
        size="md"
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => {
                setTermModalYear(null);
                setEditingTerm(null);
              }}
            >
              Annuler
            </Button>
            <Button type="submit" form="term-form" loading={saveTermMutation.isPending}>
              Enregistrer
            </Button>
          </>
        }
      >
        <form
          id="term-form"
          onSubmit={termForm.handleSubmit((vals) => saveTermMutation.mutate(vals))}
          className="space-y-4"
        >
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <FormField label="Nom de la période" htmlFor="tr-name" required>
                <Input id="tr-name" {...termForm.register('name')} />
              </FormField>
            </div>
            <FormField label="Ordre" htmlFor="tr-order" required>
              <Input
                id="tr-order"
                type="number"
                min={1}
                max={6}
                className="font-mono"
                {...termForm.register('orderIndex', { valueAsNumber: true })}
              />
            </FormField>
          </div>

          <FormField label="Type de période" htmlFor="tr-type" required>
            <Select id="tr-type" {...termForm.register('termType')}>
              <option value="TRIMESTER">Trimestre</option>
              <option value="SEMESTER">Semestre</option>
            </Select>
          </FormField>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Début" htmlFor="tr-start" required>
              <Input
                id="tr-start"
                type="date"
                className="font-mono"
                {...termForm.register('startDate')}
              />
            </FormField>
            <FormField
              label="Fin"
              htmlFor="tr-end"
              required
              error={termForm.formState.errors.endDate?.message}
            >
              <Input
                id="tr-end"
                type="date"
                className="font-mono"
                hasError={Boolean(termForm.formState.errors.endDate)}
                {...termForm.register('endDate')}
              />
            </FormField>
          </div>
        </form>
      </Modal>

      {/* Reopen Closed Academic Year Modal */}
      <Modal
        open={Boolean(reopenTargetYear)}
        onClose={() => {
          if (!reopenMutation.isPending) setReopenTargetYear(null);
        }}
        title={reopenTargetYear ? `Réouvrir l’année ${reopenTargetYear.name}` : ''}
        subtitle="Choisissez l’état cible après réouverture pour autoriser à nouveau les modifications sur les périodes et les données associées."
        size="md"
        footer={
          <>
            <Button
              variant="outline"
              disabled={reopenMutation.isPending}
              onClick={() => setReopenTargetYear(null)}
            >
              Annuler
            </Button>
            <Button loading={reopenMutation.isPending} onClick={() => reopenMutation.mutate()}>
              Confirmer la réouverture
            </Button>
          </>
        }
      >
        <div className="space-y-2.5">
          <label
            className={`flex items-start gap-3 p-3.5 rounded-[var(--radius-md)] border cursor-pointer transition-colors ${
              reopenTargetStatus === 'DRAFT'
                ? 'border-[var(--ui-accent)] bg-[var(--ui-accent-soft)]'
                : 'border-[var(--ui-border)] hover:bg-[var(--ui-surface-subtle)]'
            }`}
          >
            <input
              type="radio"
              name="reopenStatus"
              value="DRAFT"
              checked={reopenTargetStatus === 'DRAFT'}
              onChange={() => setReopenTargetStatus('DRAFT')}
              className="mt-1 accent-[var(--ui-accent)]"
            />
            <div>
              <p className="text-sm font-semibold text-[var(--ui-text)]">
                Remettre en préparation (brouillon)
              </p>
              <p className="text-xs text-[var(--ui-text-secondary)] mt-0.5">
                Ne modifie pas l’année actuellement active. Idéal pour des ajustements ciblés.
              </p>
            </div>
          </label>

          <label
            className={`flex items-start gap-3 p-3.5 rounded-[var(--radius-md)] border cursor-pointer transition-colors ${
              reopenTargetStatus === 'ACTIVE'
                ? 'border-[var(--ui-accent)] bg-[var(--ui-accent-soft)]'
                : 'border-[var(--ui-border)] hover:bg-[var(--ui-surface-subtle)]'
            }`}
          >
            <input
              type="radio"
              name="reopenStatus"
              value="ACTIVE"
              checked={reopenTargetStatus === 'ACTIVE'}
              onChange={() => setReopenTargetStatus('ACTIVE')}
              className="mt-1 accent-[var(--ui-accent)]"
            />
            <div>
              <p className="text-sm font-semibold text-[var(--ui-text)]">
                Réouvrir et activer immédiatement
              </p>
              <p className="text-xs text-[var(--ui-text-secondary)] mt-0.5">
                Redevient l’exercice courant de l’établissement.
                {activeYear && reopenTargetYear && activeYear.id !== reopenTargetYear.id
                  ? ` L’année « ${activeYear.name} » actuellement active sera clôturée automatiquement.`
                  : ''}
              </p>
            </div>
          </label>
        </div>
      </Modal>

      {/* Delete Academic Year Modal */}
      <Modal
        open={Boolean(deleteTargetYear)}
        onClose={() => {
          if (!deleteYearMutation.isPending) setDeleteTargetYear(null);
        }}
        title={deleteTargetYear ? `Supprimer l’année ${deleteTargetYear.name} ?` : ''}
        size="md"
        footer={
          <>
            <Button
              variant="outline"
              disabled={deleteYearMutation.isPending}
              onClick={() => setDeleteTargetYear(null)}
            >
              Annuler
            </Button>
            <Button
              variant="danger"
              loading={deleteYearMutation.isPending}
              disabled={deleteLinkedTotal > 0 && !deleteForceConfirmed}
              onClick={() =>
                deleteTargetYear &&
                deleteYearMutation.mutate({
                  id: deleteTargetYear.id,
                  force: deleteLinkedTotal > 0,
                })
              }
            >
              Supprimer définitivement
            </Button>
          </>
        }
      >
        {deleteTargetYear && (
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-red-600 dark:text-red-400">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span className="text-xs font-semibold uppercase tracking-wider">
                Suppression définitive
              </span>
            </div>

            {deleteLinkedTotal > 0 ? (
              <>
                <div className="p-3.5 rounded-[var(--radius-md)] bg-red-500/10 border border-red-500/25 text-xs text-red-700 dark:text-red-300 space-y-2">
                  <p className="font-semibold">
                    Attention : cette année contient des données scolaires rattachées qui seront définitivement effacées :
                  </p>
                  <ul className="grid grid-cols-2 gap-1 font-mono tabular-nums">
                    <li>• {deleteTargetYear.stats?.classesCount ?? 0} classe(s)</li>
                    <li>• {deleteTargetYear.stats?.enrollmentsCount ?? 0} inscription(s)</li>
                    <li>• {deleteTargetYear.stats?.assessmentsCount ?? 0} évaluation(s)</li>
                    <li>• {deleteTargetYear.stats?.reportCardsCount ?? 0} bulletin(s)</li>
                    <li>• {deleteTargetYear.stats?.attendanceCount ?? 0} présence(s)</li>
                    <li>• {deleteTargetYear.terms.length} période(s)</li>
                  </ul>
                </div>

                <label className="flex items-start gap-2.5 text-xs text-[var(--ui-text)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={deleteForceConfirmed}
                    onChange={(e) => setDeleteForceConfirmed(e.target.checked)}
                    className="mt-0.5 accent-red-600"
                  />
                  <span>
                    Je comprends que toutes les données liées à l’année{' '}
                    <strong className="font-mono">{deleteTargetYear.name}</strong> seront
                    définitivement supprimées.
                  </span>
                </label>
              </>
            ) : (
              <p className="text-sm text-[var(--ui-text-secondary)] leading-relaxed">
                Cette année scolaire et ses {deleteTargetYear.terms.length} période(s) ne
                contiennent aucune classe ni note rattachée. Elle sera définitivement supprimée.
              </p>
            )}
          </div>
        )}
      </Modal>

      {/* Duplicate / Carry-over Academic Year Modal */}
      <Modal
        open={Boolean(duplicateSourceYear)}
        onClose={() => setDuplicateSourceYear(null)}
        title={
          duplicateSourceYear ? `Dupliquer l’année ${duplicateSourceYear.name}` : 'Dupliquer'
        }
        subtitle="Préparez rapidement la rentrée suivante en reprenant le calendrier, les classes et les maquettes de matières sans reprendre les notes ni les absences."
        size="lg"
        footer={
          <>
            <Button variant="outline" onClick={() => setDuplicateSourceYear(null)}>
              Annuler
            </Button>
            <Button
              type="submit"
              form="duplicate-year-form"
              loading={duplicateYearMutation.isPending}
            >
              Créer la copie en brouillon
            </Button>
          </>
        }
      >
        {duplicateSourceYear && (
          <form
            id="duplicate-year-form"
            onSubmit={duplicateForm.handleSubmit((vals) => duplicateYearMutation.mutate(vals))}
            className="space-y-4"
          >
            <FormField
              label="Libellé de la nouvelle année"
              htmlFor="dup-name"
              required
              error={duplicateForm.formState.errors.name?.message}
            >
              <Input
                id="dup-name"
                className="font-mono"
                hasError={Boolean(duplicateForm.formState.errors.name)}
                {...duplicateForm.register('name')}
              />
            </FormField>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField label="Date de rentrée" htmlFor="dup-start" required>
                <Input
                  id="dup-start"
                  type="date"
                  className="font-mono"
                  {...duplicateForm.register('startDate')}
                />
              </FormField>
              <FormField
                label="Date de fin"
                htmlFor="dup-end"
                required
                error={duplicateForm.formState.errors.endDate?.message}
              >
                <Input
                  id="dup-end"
                  type="date"
                  className="font-mono"
                  hasError={Boolean(duplicateForm.formState.errors.endDate)}
                  {...duplicateForm.register('endDate')}
                />
              </FormField>
            </div>

            <FormField label="Découpage des périodes" htmlFor="dup-mode">
              <Select id="dup-mode" {...duplicateForm.register('periodMode')}>
                <option value="COPY_SHIFTED">Transposer les périodes existantes (+1 an)</option>
                <option value="TRIMESTER">Générer 3 Trimestres équilibrés</option>
                <option value="SEMESTER">Générer 2 Semestres équilibrés</option>
                <option value="NONE">Aucune période</option>
              </Select>
            </FormField>

            <div className="space-y-2 pt-1">
              <label className="flex items-start gap-2.5 text-xs text-[var(--ui-text)] cursor-pointer">
                <input
                  type="checkbox"
                  {...duplicateForm.register('copyClasses')}
                  className="mt-0.5 accent-[var(--ui-accent)]"
                />
                <span>
                  Reconduire les classes actives ({duplicateSourceYear.stats?.classesCount ?? 0}{' '}
                  classe(s) dans l’année source)
                </span>
              </label>
              <label
                className={`flex items-start gap-2.5 text-xs ${
                  copyClassesWatch
                    ? 'text-[var(--ui-text)] cursor-pointer'
                    : 'text-[var(--ui-text-secondary)] opacity-60 cursor-not-allowed'
                }`}
              >
                <input
                  type="checkbox"
                  disabled={!copyClassesWatch}
                  {...duplicateForm.register('copyCurriculum')}
                  className="mt-0.5 accent-[var(--ui-accent)]"
                />
                <span>
                  Reprendre aussi les matières, coefficients et enseignants assignés par classe
                </span>
              </label>
            </div>
          </form>
        )}
      </Modal>

      {/* Generate Terms Modal */}
      <Modal
        open={Boolean(generateTermsYear)}
        onClose={() => setGenerateTermsYear(null)}
        title={
          generateTermsYear
            ? `Générer les périodes (${generateTermsYear.name})`
            : 'Générer les périodes'
        }
        size="md"
        footer={
          <>
            <Button variant="outline" onClick={() => setGenerateTermsYear(null)}>
              Annuler
            </Button>
            <Button
              loading={generateTermsMutation.isPending}
              disabled={
                Boolean(generateTermsYear && generateTermsYear.terms.length > 0) &&
                !generateReplaceExisting
              }
              onClick={() => generateTermsMutation.mutate()}
            >
              Générer les périodes
            </Button>
          </>
        }
      >
        {generateTermsYear && (
          <div className="space-y-4">
            <p className="text-xs text-[var(--ui-text-secondary)]">
              Découpe automatiquement l’intervalle du{' '}
              {formatDisplayDate(generateTermsYear.startDate)} au{' '}
              {formatDisplayDate(generateTermsYear.endDate)} en périodes égales sans chevauchement.
            </p>

            <FormField label="Modèle de découpage" htmlFor="gen-mode">
              <Select
                id="gen-mode"
                value={generateMode}
                onChange={(e) => setGenerateMode(e.target.value as 'TRIMESTER' | 'SEMESTER')}
              >
                <option value="TRIMESTER">3 Trimestres (Trimestre 1, 2 et 3)</option>
                <option value="SEMESTER">2 Semestres (Semestre 1 et 2)</option>
              </Select>
            </FormField>

            {generateTermsYear.terms.length > 0 && (
              <label className="flex items-start gap-2.5 text-xs text-[var(--ui-text)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={generateReplaceExisting}
                  onChange={(e) => setGenerateReplaceExisting(e.target.checked)}
                  className="mt-0.5 accent-[var(--ui-accent)]"
                />
                <span>
                  Remplacer les {generateTermsYear.terms.length} période(s) existante(s) (autorisé uniquement s’il n’y a aucune évaluation ni bulletin rattaché).
                </span>
              </label>
            )}
          </div>
        )}
      </Modal>

      <ConfirmModal
        open={Boolean(confirmAction)}
        title={
          confirmAction?.type === 'activate'
            ? `Activer l’année ${confirmAction.year?.name} ?`
            : confirmAction?.type === 'close'
              ? `Clôturer l’année ${confirmAction.year?.name} ?`
              : `Supprimer la période ${confirmAction?.term?.name} ?`
        }
        description={
          confirmAction?.type === 'activate'
            ? 'Cette année deviendra l’année scolaire courante. Toute autre année actuellement active sera automatiquement clôturée.'
            : confirmAction?.type === 'close'
              ? 'Une année clôturée est verrouillée en lecture seule afin de préserver l’historique scolaire. Vous pourrez toutefois la réouvrir ultérieurement si nécessaire.'
              : 'Cette période sera retirée du calendrier de l’année scolaire (action bloquée si des évaluations ou bulletins y sont rattachés).'
        }
        confirmLabel={
          confirmAction?.type === 'activate'
            ? 'Activer cette année'
            : confirmAction?.type === 'close'
              ? 'Clôturer l’année'
              : 'Supprimer'
        }
        danger={confirmAction?.type !== 'activate'}
        isPending={lifecycleMutation.isPending}
        onConfirm={() => lifecycleMutation.mutate()}
        onCancel={() => setConfirmAction(null)}
      />
    </AppLayout>
  );
}
