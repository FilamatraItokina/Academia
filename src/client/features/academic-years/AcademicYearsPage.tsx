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
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { AppLayout } from '../../components/layout/AppLayout.tsx';
import {
  ConfirmModal,
  EmptyState,
  ErrorBanner,
  TableSkeleton,
} from '../../components/ui/States.tsx';
import { useAuth } from '../../context/AuthContext.tsx';
import { useToast } from '../../context/ToastContext.tsx';
import { apiFetch, ApiClientError } from '../../services/apiClient.ts';
import type { AcademicYearItem, TermItem } from '../../types/api.ts';

const yearFormSchema = z
  .object({
    name: z.string().trim().min(4, 'Libellé requis (ex: 2026-2027).').max(40),
    slogan: z.string().trim().max(160, 'Le slogan doit faire au maximum 160 caractères.'),
    startDate: z.string().min(10, 'Date de début requise.'),
    endDate: z.string().min(10, 'Date de fin requise.'),
    autoGeneratePeriods: z.enum(['TRIMESTER', 'SEMESTER', 'BIMESTER', 'NONE']),
  })
  .refine((d) => d.startDate < d.endDate, {
    message: 'La date de fin doit être postérieure à la date de début.',
    path: ['endDate'],
  });

type YearFormValues = z.infer<typeof yearFormSchema>;

const termFormSchema = z
  .object({
    name: z.string().trim().min(2, 'Nom requis.').max(60),
    termType: z.enum(['TRIMESTER', 'SEMESTER', 'BIMESTER']),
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
    slogan: z.string().trim().max(160, 'Le slogan doit faire au maximum 160 caractères.'),
    startDate: z.string().min(10, 'Date de rentrée requise.'),
    endDate: z.string().min(10, 'Date de fin requise.'),
    periodMode: z.enum(['COPY_SHIFTED', 'TRIMESTER', 'SEMESTER', 'BIMESTER', 'NONE']),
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

function YearStatusLabel({ status }: { status: AcademicYearItem['status'] }) {
  if (status === 'ACTIVE') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
        Active
      </span>
    );
  }
  if (status === 'CLOSED') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 whitespace-nowrap">
        <Lock className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
        Clôturée
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300 whitespace-nowrap">
      <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
      Préparation
    </span>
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
    <div className="px-4 sm:px-5 py-3 bg-[#FAF9F5]/75 dark:bg-[#161D29]/60 border-b border-[#E5E2D9] dark:border-[#232B3B]">
      <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums mb-1.5">
        <span>{formatDisplayDate(year.startDate)}</span>
        <span className="font-sans text-[11px] font-medium text-slate-600 dark:text-slate-300">
          {formatDurationLabel(year.startDate, year.endDate)}
        </span>
        <span>{formatDisplayDate(year.endDate)}</span>
      </div>

      <div className="relative h-7 rounded-lg bg-[#EAE7DF] dark:bg-[#1E2636] overflow-hidden border border-[#DED9CD] dark:border-[#2A3347]">
        {sortedTerms.map((term, idx) => {
          const tStart = Math.max(yearStart, parseUtcDayMs(term.startDate));
          const tEnd = Math.min(yearEnd, parseUtcDayMs(term.endDate));
          if (tEnd <= tStart) return null;
          const leftPct = ((tStart - yearStart) / totalSpan) * 100;
          const widthPct = Math.max(2, ((tEnd - tStart) / totalSpan) * 100);
          const tone = term.isCurrent
            ? 'bg-indigo-600 dark:bg-indigo-500 text-white'
            : SEGMENT_TONES[idx % SEGMENT_TONES.length];

          return (
            <div
              key={term.id}
              title={`${term.name} (${formatDisplayDate(term.startDate)} → ${formatDisplayDate(term.endDate)})`}
              style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
              className={`absolute inset-y-0 flex items-center justify-center px-2 text-[11px] font-medium truncate border-r border-white/25 dark:border-[#121721]/40 ${tone}`}
            >
              <span className="truncate">{term.name}</span>
            </div>
          );
        })}

        {todayPct !== null && (
          <div
            title={`Aujourd’hui (${formatDisplayDate(todayIso)})`}
            style={{ left: `${todayPct}%` }}
            className="absolute inset-y-0 w-0.5 bg-slate-950 dark:bg-white z-10 pointer-events-none"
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
  const [generateMode, setGenerateMode] = useState<'TRIMESTER' | 'SEMESTER' | 'BIMESTER'>('TRIMESTER');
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
      slogan: '',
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
      slogan: '',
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
      slogan: '',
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
      slogan: year.slogan ?? '',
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
      name: `${inferredType === 'SEMESTER' ? 'Semestre' : inferredType === 'BIMESTER' ? 'Bimestre' : 'Trimestre'} ${nextOrder}`,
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
      slogan: year.slogan ?? '',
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
            slogan: values.slogan,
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

  return (
    <AppLayout
      headerAction={
        canManage ? (
          <button
            type="button"
            onClick={openCreateYear}
            className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] sm:min-h-0 text-xs font-semibold text-white bg-[#11151D] hover:bg-[#1C2331] dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4 shrink-0" />
            Nouvelle année scolaire
          </button>
        ) : undefined
      }
    >
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400">
              Calendrier institutionnel
            </p>
            <h1 className="mt-1 font-display text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Années scolaires & Périodes
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Pilotez le cycle des années, dupliquez vos structures de classes, réouvrez ou purgez les exercices passés.
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#EAE7DF] dark:bg-[#1A212E] border border-[#DFDBD0] dark:border-[#263044] rounded-xl shrink-0 self-start sm:self-auto overflow-x-auto no-scrollbar max-w-full">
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
                className={`px-3 py-1.5 min-h-[36px] sm:min-h-0 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  statusFilter === tab.id
                    ? 'bg-white dark:bg-[#121721] text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Summary KPI Strip */}
        {!yearsQuery.isLoading && !yearsQuery.isError && allYears.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-2xl p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Exercice actif
              </p>
              <p className="mt-1.5 font-display text-xl font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                {activeYear ? activeYear.name : 'Aucune année active'}
              </p>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                {activeYear
                  ? `${activeYearProgress ?? 0}% écoulé · ${activeRemainingDays ?? 0} j. restants`
                  : 'Activez une année en préparation'}
              </p>
            </div>

            <div className="bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-2xl p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Période courante
              </p>
              <p className="mt-1.5 font-display text-xl font-semibold text-slate-900 dark:text-slate-100 truncate">
                {currentTerm ? currentTerm.name : 'Non définie'}
              </p>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                {currentTerm
                  ? `${formatDisplayDate(currentTerm.startDate)} → ${formatDisplayDate(currentTerm.endDate)}`
                  : 'Sélectionnez la période active'}
              </p>
            </div>

            <div className="bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-2xl p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Structure année active
              </p>
              <p className="mt-1.5 font-display text-xl font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                {activeYear?.stats?.classesCount ?? 0} classe(s)
              </p>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                {activeYear?.stats?.enrollmentsCount ?? 0} inscription(s) ·{' '}
                {activeYear?.stats?.assessmentsCount ?? 0} éval.
              </p>
            </div>

            <div className="bg-white dark:bg-[#121721] border border-[#E5E2D9] dark:border-[#232B3B] rounded-2xl p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Historique académique
              </p>
              <p className="mt-1.5 font-display text-xl font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                {counts.all} exercice(s)
              </p>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                {counts.draft} préparation · {counts.closed} clôturée(s)
              </p>
            </div>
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
                <button
                  type="button"
                  onClick={openCreateYear}
                  className="px-4 py-2 text-sm font-semibold text-white bg-[#11151D] hover:bg-[#1C2331] dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg cursor-pointer"
                >
                  Créer une année scolaire
                </button>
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
                <section
                  key={year.id}
                  className={`bg-white dark:bg-[#121721] border rounded-2xl overflow-hidden transition-colors ${
                    isActive
                      ? 'border-indigo-300 dark:border-indigo-700/70 shadow-sm'
                      : 'border-[#E5E2D9] dark:border-[#232B3B]'
                  }`}
                >
                  <div className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#E5E2D9] dark:border-[#232B3B]">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-3">
                        <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                          {year.name}
                        </h2>
                        <YearStatusLabel status={year.status} />
                        {year.closedAt && isClosed && (
                          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                            Clôturée le {formatDisplayDate(year.closedAt.slice(0, 10))}
                          </span>
                        )}
                      </div>

                      {year.slogan && (
                        <p className="text-xs italic text-indigo-700 dark:text-indigo-300">
                          {year.slogan}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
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
                            <button
                              type="button"
                              onClick={() => openEditYear(year)}
                              className="inline-flex items-center gap-1.5 px-3 py-2 sm:py-1.5 min-h-[42px] sm:min-h-0 text-xs font-medium text-slate-700 dark:text-slate-200 bg-[#FAF9F5] dark:bg-[#181F2C] border border-[#E5E2D9] dark:border-[#252E3F] hover:bg-[#F0EEE8] dark:hover:bg-[#1E2738] rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              Modifier
                            </button>
                            <button
                              type="button"
                              onClick={() => openAddTerm(year)}
                              className="inline-flex items-center gap-1.5 px-3 py-2 sm:py-1.5 min-h-[42px] sm:min-h-0 text-xs font-medium text-slate-700 dark:text-slate-200 bg-[#FAF9F5] dark:bg-[#181F2C] border border-[#E5E2D9] dark:border-[#252E3F] hover:bg-[#F0EEE8] dark:hover:bg-[#1E2738] rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              Ajouter période
                            </button>
                            <button
                              type="button"
                              onClick={() => openGenerateTermsModal(year)}
                              className="inline-flex items-center gap-1.5 px-3 py-2 sm:py-1.5 min-h-[42px] sm:min-h-0 text-xs font-medium text-slate-700 dark:text-slate-200 bg-[#FAF9F5] dark:bg-[#181F2C] border border-[#E5E2D9] dark:border-[#252E3F] hover:bg-[#F0EEE8] dark:hover:bg-[#1E2738] rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <Sparkles className="w-3.5 h-3.5" />
                              Générer périodes
                            </button>
                          </>
                        )}

                        <button
                          type="button"
                          onClick={() => openDuplicateModal(year)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 sm:py-1.5 min-h-[42px] sm:min-h-0 text-xs font-medium text-slate-700 dark:text-slate-200 bg-[#FAF9F5] dark:bg-[#181F2C] border border-[#E5E2D9] dark:border-[#252E3F] hover:bg-[#F0EEE8] dark:hover:bg-[#1E2738] rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          Dupliquer
                        </button>

                        {year.status === 'DRAFT' && (
                          <button
                            type="button"
                            onClick={() => setConfirmAction({ type: 'activate', year })}
                            className="inline-flex items-center gap-1.5 px-3 py-2 sm:py-1.5 min-h-[42px] sm:min-h-0 text-xs font-semibold text-white bg-[#11151D] hover:bg-[#1C2331] dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <CalendarCheck className="w-3.5 h-3.5" />
                            Activer l’année
                          </button>
                        )}

                        {year.status === 'ACTIVE' && (
                          <button
                            type="button"
                            onClick={() => setConfirmAction({ type: 'close', year })}
                            className="inline-flex items-center gap-1.5 px-3 py-2 sm:py-1.5 min-h-[42px] sm:min-h-0 text-xs font-medium text-amber-800 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 hover:bg-amber-100/80 dark:hover:bg-amber-950/70 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Archive className="w-3.5 h-3.5" />
                            Clôturer
                          </button>
                        )}

                        {isClosed && (
                          <button
                            type="button"
                            onClick={() => openReopenModal(year)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 sm:py-1.5 min-h-[42px] sm:min-h-0 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50/80 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-100/80 dark:hover:bg-indigo-950/80 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Réouvrir
                          </button>
                        )}

                        {!isActive && (
                          <button
                            type="button"
                            onClick={() => openDeleteYearModal(year)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 sm:py-1.5 min-h-[42px] sm:min-h-0 text-xs font-medium text-red-700 dark:text-red-400 bg-white dark:bg-[#121721] border border-red-200 dark:border-red-800/70 hover:bg-red-50 dark:hover:bg-red-950/50 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Supprimer
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Proportional year timeline */}
                  <YearTimelineBar year={year} todayIso={todayIso} />

                  {year.terms.length > 0 ? (
                    <>
                      {/* Mobile stacked term cards */}
                      <div className="md:hidden divide-y divide-[#F0EEE8] dark:divide-[#1D2432]">
                        {year.terms.map((term) => (
                          <div key={term.id} className="p-4 space-y-2.5">
                            <div className="flex items-start justify-between gap-3">
                              <div>
                                <div className="flex items-center gap-2">
                                  <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                                    #{term.orderIndex}
                                  </span>
                                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                                    {term.name}
                                  </span>
                                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                    ({term.termType === 'SEMESTER' ? 'Semestre' : term.termType === 'BIMESTER' ? 'Bimestre' : 'Trimestre'})
                                  </span>
                                </div>
                                <p className="mt-0.5 text-xs font-mono text-slate-600 dark:text-slate-400 tabular-nums">
                                  {formatDisplayDate(term.startDate)} → {formatDisplayDate(term.endDate)} ·{' '}
                                  {formatDurationLabel(term.startDate, term.endDate)}
                                </p>
                              </div>
                              <div className="text-xs shrink-0">
                                {term.isCurrent ? (
                                  <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-300">
                                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                    En cours
                                  </span>
                                ) : (
                                  <span className="text-slate-500 dark:text-slate-400">Planifiée</span>
                                )}
                              </div>
                            </div>

                            {canManage && !isClosed && (
                              <div className="flex flex-wrap items-center gap-2 pt-1">
                                {!term.isCurrent && (
                                  <button
                                    type="button"
                                    onClick={() => setCurrentTermMutation.mutate(term.id)}
                                    disabled={setCurrentTermMutation.isPending}
                                    className="px-3 py-1.5 min-h-[40px] text-xs font-medium text-indigo-700 dark:text-indigo-300 bg-white dark:bg-[#121721] border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 rounded-lg whitespace-nowrap cursor-pointer"
                                  >
                                    Activer période
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => openEditTerm(year, term)}
                                  className="px-3 py-1.5 min-h-[40px] text-xs font-medium text-slate-700 dark:text-slate-200 border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg hover:bg-[#FAF9F5] dark:hover:bg-[#181F2C] whitespace-nowrap cursor-pointer"
                                >
                                  Modifier
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Supprimer ${term.name}`}
                                  onClick={() =>
                                    setConfirmAction({ type: 'delete-term', year, term })
                                  }
                                  className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center text-red-600 dark:text-red-400 border border-red-200 dark:border-red-800/60 hover:bg-red-50 dark:hover:bg-red-950/50 rounded-lg cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>

                      {/* Desktop term table */}
                      <div className="hidden md:block overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="bg-[#FAF9F5]/80 dark:bg-[#161D29]/80 border-b border-[#E5E2D9] dark:border-[#232B3B] text-xs font-semibold text-slate-500 dark:text-slate-400">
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
                          <tbody className="divide-y divide-[#F0EEE8] dark:divide-[#1D2432] text-sm">
                            {year.terms.map((term) => (
                              <tr
                                key={term.id}
                                className="hover:bg-[#FAF9F5]/60 dark:hover:bg-[#181F2C]/60 transition-colors"
                              >
                                <td className="py-2.5 px-5 font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                                  #{term.orderIndex}
                                </td>
                                <td className="py-2.5 px-5 font-semibold text-slate-900 dark:text-slate-100">
                                  {term.name}
                                </td>
                                <td className="py-2.5 px-5 text-xs text-slate-600 dark:text-slate-400">
                                  {term.termType === 'SEMESTER' ? 'Semestre' : term.termType === 'BIMESTER' ? 'Bimestre' : 'Trimestre'}
                                </td>
                                <td className="py-2.5 px-5 text-xs font-mono text-slate-600 dark:text-slate-400 tabular-nums">
                                  {formatDisplayDate(term.startDate)} → {formatDisplayDate(term.endDate)}
                                </td>
                                <td className="py-2.5 px-5 text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                                  {formatDurationLabel(term.startDate, term.endDate)}
                                </td>
                                <td className="py-2.5 px-5 text-xs">
                                  {term.isCurrent ? (
                                    <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-300">
                                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                      Période en cours
                                    </span>
                                  ) : (
                                    <span className="text-slate-500 dark:text-slate-400">Planifiée</span>
                                  )}
                                </td>
                                {canManage && !isClosed && (
                                  <td className="py-2.5 px-5 text-right whitespace-nowrap">
                                    <div className="inline-flex items-center gap-2">
                                      {!term.isCurrent && (
                                        <button
                                          type="button"
                                          onClick={() => setCurrentTermMutation.mutate(term.id)}
                                          disabled={setCurrentTermMutation.isPending}
                                          className="px-2.5 py-1 text-xs font-medium text-indigo-700 dark:text-indigo-300 bg-white dark:bg-[#121721] border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 rounded-lg whitespace-nowrap cursor-pointer"
                                        >
                                          Activer période
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => openEditTerm(year, term)}
                                        className="px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg hover:bg-[#FAF9F5] dark:hover:bg-[#181F2C] whitespace-nowrap cursor-pointer"
                                      >
                                        Modifier
                                      </button>
                                      <button
                                        type="button"
                                        aria-label={`Supprimer ${term.name}`}
                                        onClick={() =>
                                          setConfirmAction({ type: 'delete-term', year, term })
                                        }
                                        className="p-1.5 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 rounded-lg cursor-pointer"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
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
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Aucune période configurée pour cette année scolaire.
                      </p>
                      {canManage && !isClosed && (
                        <button
                          type="button"
                          onClick={() => openGenerateTermsModal(year)}
                          className="self-start sm:self-auto inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 rounded-lg cursor-pointer"
                        >
                          <CalendarRange className="w-3.5 h-3.5" />
                          Générer automatiquement
                        </button>
                      )}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </div>

      {/* Create / Edit Year Modal */}
      {yearModalOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/65 backdrop-blur-[2px] p-0 sm:p-4 animate-fade-in">
          <div className="w-full max-w-md bg-white dark:bg-[#121721] border-t sm:border border-[#E5E2D9] dark:border-[#232B3B] rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden max-h-[92dvh] flex flex-col animate-slide-up">
            <div className="px-5 sm:px-6 py-4 border-b border-[#E5E2D9] dark:border-[#232B3B] flex items-center justify-between shrink-0">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                {editingYear ? 'Modifier l’année scolaire' : 'Nouvelle année scolaire'}
              </h2>
              <button
                type="button"
                onClick={() => setYearModalOpen(false)}
                aria-label="Fermer"
                className="min-w-[40px] min-h-[40px] sm:min-w-0 sm:min-h-0 flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-1.5 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              onSubmit={yearForm.handleSubmit((vals) => saveYearMutation.mutate(vals))}
              className="p-5 sm:p-6 space-y-4 overflow-y-auto pb-[max(1.25rem,env(safe-area-inset-bottom))]"
            >
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Libellé de l’année (ex: 2026-2027)
                </label>
                <input
                  type="text"
                  {...yearForm.register('name')}
                  className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm font-mono bg-white dark:bg-[#161D29] text-slate-900 dark:text-slate-100 border border-[#DFDBD0] dark:border-[#252E3F] rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                {yearForm.formState.errors.name && (
                  <p className="mt-1 text-xs text-red-700 dark:text-red-400">
                    {yearForm.formState.errors.name.message}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Slogan de l’année (facultatif)
                </label>
                <input
                  type="text"
                  maxLength={160}
                  placeholder="Ex. : Ensemble vers la réussite"
                  {...yearForm.register('slogan')}
                  className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-[#161D29] text-slate-900 dark:text-slate-100 border border-[#DFDBD0] dark:border-[#252E3F] rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                {yearForm.formState.errors.slogan && (
                  <p className="mt-1 text-xs text-red-700 dark:text-red-400">
                    {yearForm.formState.errors.slogan.message}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Date de rentrée
                  </label>
                  <input
                    type="date"
                    {...yearForm.register('startDate')}
                    className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm font-mono bg-white dark:bg-[#161D29] text-slate-900 dark:text-slate-100 border border-[#DFDBD0] dark:border-[#252E3F] rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Date de fin
                  </label>
                  <input
                    type="date"
                    {...yearForm.register('endDate')}
                    className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm font-mono bg-white dark:bg-[#161D29] text-slate-900 dark:text-slate-100 border border-[#DFDBD0] dark:border-[#252E3F] rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>
              {yearForm.formState.errors.endDate && (
                <p className="text-xs text-red-700 dark:text-red-400">
                  {yearForm.formState.errors.endDate.message}
                </p>
              )}

              {!editingYear && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Génération automatique des périodes
                  </label>
                  <select
                    {...yearForm.register('autoGeneratePeriods')}
                    className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-[#161D29] text-slate-900 dark:text-slate-100 border border-[#DFDBD0] dark:border-[#252E3F] rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="TRIMESTER">3 Trimestres automatiques</option>
                    <option value="SEMESTER">2 Semestres automatiques</option>
                    <option value="BIMESTER">Bimestres automatiques (2 mois)</option>
                    <option value="NONE">Aucune (configurer manuellement)</option>
                  </select>
                </div>
              )}

              <div className="pt-4 border-t border-[#E5E2D9] dark:border-[#232B3B] flex flex-col-reverse sm:flex-row sm:justify-end gap-2 sm:gap-3">
                <button
                  type="button"
                  onClick={() => setYearModalOpen(false)}
                  className="px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-sm font-medium text-slate-700 dark:text-slate-200 bg-[#FAF9F5] dark:bg-[#181F2C] border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg hover:bg-[#F0EEE8] dark:hover:bg-[#1E2738] cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saveYearMutation.isPending}
                  className="px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-sm font-semibold text-white bg-[#11151D] hover:bg-[#1C2331] dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg disabled:opacity-60 cursor-pointer"
                >
                  {saveYearMutation.isPending ? 'Enregistrement...' : 'Enregistrer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create / Edit Term Modal */}
      {termModalYear && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/65 backdrop-blur-[2px] p-0 sm:p-4 animate-fade-in">
          <div className="w-full max-w-md bg-white dark:bg-[#121721] border-t sm:border border-[#E5E2D9] dark:border-[#232B3B] rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden max-h-[92dvh] flex flex-col animate-slide-up">
            <div className="px-5 sm:px-6 py-4 border-b border-[#E5E2D9] dark:border-[#232B3B] flex items-center justify-between shrink-0">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                {editingTerm
                  ? `Modifier ${editingTerm.name}`
                  : `Ajouter une période (${termModalYear.name})`}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setTermModalYear(null);
                  setEditingTerm(null);
                }}
                aria-label="Fermer"
                className="min-w-[40px] min-h-[40px] sm:min-w-0 sm:min-h-0 flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-1.5 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={termForm.handleSubmit((vals) => saveTermMutation.mutate(vals))}
              className="p-5 sm:p-6 space-y-4 overflow-y-auto pb-[max(1.25rem,env(safe-area-inset-bottom))]"
            >
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Nom de la période
                  </label>
                  <input
                    type="text"
                    {...termForm.register('name')}
                    className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-[#161D29] text-slate-900 dark:text-slate-100 border border-[#DFDBD0] dark:border-[#252E3F] rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Ordre
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={6}
                    {...termForm.register('orderIndex', { valueAsNumber: true })}
                    className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm font-mono bg-white dark:bg-[#161D29] text-slate-900 dark:text-slate-100 border border-[#DFDBD0] dark:border-[#252E3F] rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Type de période
                </label>
                <select
                  {...termForm.register('termType')}
                  className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-[#161D29] text-slate-900 dark:text-slate-100 border border-[#DFDBD0] dark:border-[#252E3F] rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="TRIMESTER">Trimestre</option>
                  <option value="SEMESTER">Semestre</option>
                  <option value="BIMESTER">Bimestre (2 mois)</option>
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Début
                  </label>
                  <input
                    type="date"
                    {...termForm.register('startDate')}
                    className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm font-mono bg-white dark:bg-[#161D29] text-slate-900 dark:text-slate-100 border border-[#DFDBD0] dark:border-[#252E3F] rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Fin
                  </label>
                  <input
                    type="date"
                    {...termForm.register('endDate')}
                    className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm font-mono bg-white dark:bg-[#161D29] text-slate-900 dark:text-slate-100 border border-[#DFDBD0] dark:border-[#252E3F] rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>
              {termForm.formState.errors.endDate && (
                <p className="text-xs text-red-700 dark:text-red-400">
                  {termForm.formState.errors.endDate.message}
                </p>
              )}

              <div className="pt-4 border-t border-[#E5E2D9] dark:border-[#232B3B] flex flex-col-reverse sm:flex-row sm:justify-end gap-2 sm:gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setTermModalYear(null);
                    setEditingTerm(null);
                  }}
                  className="px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-sm font-medium text-slate-700 dark:text-slate-200 bg-[#FAF9F5] dark:bg-[#181F2C] border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg hover:bg-[#F0EEE8] dark:hover:bg-[#1E2738] cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saveTermMutation.isPending}
                  className="px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-sm font-semibold text-white bg-[#11151D] hover:bg-[#1C2331] dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg disabled:opacity-60 cursor-pointer"
                >
                  {saveTermMutation.isPending ? 'Enregistrement...' : 'Enregistrer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reopen Closed Academic Year Modal */}
      {reopenTargetYear && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/65 backdrop-blur-[2px] p-0 sm:p-4 animate-fade-in">
          <div className="w-full max-w-md bg-white dark:bg-[#121721] border-t sm:border border-[#E5E2D9] dark:border-[#232B3B] rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden max-h-[92dvh] flex flex-col animate-slide-up">
            <div className="px-5 sm:px-6 py-4 border-b border-[#E5E2D9] dark:border-[#232B3B] flex items-center justify-between shrink-0">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Réouvrir l’année {reopenTargetYear.name}
              </h2>
              <button
                type="button"
                onClick={() => setReopenTargetYear(null)}
                disabled={reopenMutation.isPending}
                aria-label="Fermer"
                className="min-w-[40px] min-h-[40px] sm:min-w-0 sm:min-h-0 flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-1.5 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-4 overflow-y-auto pb-[max(1.25rem,env(safe-area-inset-bottom))]">
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Choisissez l’état cible après réouverture pour autoriser à nouveau les modifications sur les périodes et les données associées.
              </p>

              <div className="space-y-2.5">
                <label
                  className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition-colors ${
                    reopenTargetStatus === 'DRAFT'
                      ? 'border-indigo-500 bg-indigo-50/50 dark:bg-indigo-950/30'
                      : 'border-[#E5E2D9] dark:border-[#252E3F] hover:bg-[#FAF9F5] dark:hover:bg-[#181F2C]'
                  }`}
                >
                  <input
                    type="radio"
                    name="reopenStatus"
                    value="DRAFT"
                    checked={reopenTargetStatus === 'DRAFT'}
                    onChange={() => setReopenTargetStatus('DRAFT')}
                    className="mt-1 accent-indigo-600"
                  />
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Remettre en préparation (brouillon)
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                      Ne modifie pas l’année actuellement active. Idéal pour des ajustements ciblés.
                    </p>
                  </div>
                </label>

                <label
                  className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition-colors ${
                    reopenTargetStatus === 'ACTIVE'
                      ? 'border-indigo-500 bg-indigo-50/50 dark:bg-indigo-950/30'
                      : 'border-[#E5E2D9] dark:border-[#252E3F] hover:bg-[#FAF9F5] dark:hover:bg-[#181F2C]'
                  }`}
                >
                  <input
                    type="radio"
                    name="reopenStatus"
                    value="ACTIVE"
                    checked={reopenTargetStatus === 'ACTIVE'}
                    onChange={() => setReopenTargetStatus('ACTIVE')}
                    className="mt-1 accent-indigo-600"
                  />
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Réouvrir et activer immédiatement
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                      Redevient l’exercice courant de l’établissement.
                      {activeYear && activeYear.id !== reopenTargetYear.id
                        ? ` L’année « ${activeYear.name} » actuellement active sera clôturée automatiquement.`
                        : ''}
                    </p>
                  </div>
                </label>
              </div>

              <div className="pt-4 border-t border-[#E5E2D9] dark:border-[#232B3B] flex flex-col-reverse sm:flex-row sm:justify-end gap-2 sm:gap-3">
                <button
                  type="button"
                  onClick={() => setReopenTargetYear(null)}
                  disabled={reopenMutation.isPending}
                  className="px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-sm font-medium text-slate-700 dark:text-slate-200 bg-[#FAF9F5] dark:bg-[#181F2C] border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg hover:bg-[#F0EEE8] dark:hover:bg-[#1E2738] cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  onClick={() => reopenMutation.mutate()}
                  disabled={reopenMutation.isPending}
                  className="px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-sm font-semibold text-white bg-[#11151D] hover:bg-[#1C2331] dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg disabled:opacity-60 cursor-pointer"
                >
                  {reopenMutation.isPending ? 'Réouverture...' : 'Confirmer la réouverture'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Academic Year Modal */}
      {deleteTargetYear && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/65 backdrop-blur-[2px] p-0 sm:p-4 animate-fade-in">
          <div className="w-full max-w-md bg-white dark:bg-[#121721] border-t sm:border border-[#E5E2D9] dark:border-[#232B3B] rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden max-h-[92dvh] flex flex-col animate-slide-up">
            <div className="px-5 sm:px-6 py-4 border-b border-[#E5E2D9] dark:border-[#232B3B] flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2 text-red-700 dark:text-red-400">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <h2 className="font-display text-base font-semibold">
                  Supprimer l’année {deleteTargetYear.name} ?
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setDeleteTargetYear(null)}
                disabled={deleteYearMutation.isPending}
                aria-label="Fermer"
                className="min-w-[40px] min-h-[40px] sm:min-w-0 sm:min-h-0 flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-1.5 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-4 overflow-y-auto pb-[max(1.25rem,env(safe-area-inset-bottom))]">
              {deleteLinkedTotal > 0 ? (
                <>
                  <div className="p-3.5 rounded-xl bg-red-50/90 dark:bg-red-950/40 border border-red-200 dark:border-red-800/70 text-xs text-red-900 dark:text-red-200 space-y-2">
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

                  <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={deleteForceConfirmed}
                      onChange={(e) => setDeleteForceConfirmed(e.target.checked)}
                      className="mt-0.5 accent-red-700"
                    />
                    <span>
                      Je comprends que toutes les données liées à l’année{' '}
                      <strong className="font-mono">{deleteTargetYear.name}</strong> seront
                      définitivement supprimées.
                    </span>
                  </label>
                </>
              ) : (
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  Cette année scolaire et ses {deleteTargetYear.terms.length} période(s) ne
                  contiennent aucune classe ni note rattachée. Elle sera définitivement supprimée.
                </p>
              )}

              <div className="pt-4 border-t border-[#E5E2D9] dark:border-[#232B3B] flex flex-col-reverse sm:flex-row sm:justify-end gap-2 sm:gap-3">
                <button
                  type="button"
                  onClick={() => setDeleteTargetYear(null)}
                  disabled={deleteYearMutation.isPending}
                  className="px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-sm font-medium text-slate-700 dark:text-slate-200 bg-[#FAF9F5] dark:bg-[#181F2C] border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg hover:bg-[#F0EEE8] dark:hover:bg-[#1E2738] cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  disabled={
                    deleteYearMutation.isPending ||
                    (deleteLinkedTotal > 0 && !deleteForceConfirmed)
                  }
                  onClick={() =>
                    deleteYearMutation.mutate({
                      id: deleteTargetYear.id,
                      force: deleteLinkedTotal > 0,
                    })
                  }
                  className="px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-sm font-semibold text-white bg-red-700 hover:bg-red-800 rounded-lg disabled:opacity-50 cursor-pointer"
                >
                  {deleteYearMutation.isPending ? 'Suppression...' : 'Supprimer définitivement'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Duplicate / Carry-over Academic Year Modal */}
      {duplicateSourceYear && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/65 backdrop-blur-[2px] p-0 sm:p-4 animate-fade-in">
          <div className="w-full max-w-lg bg-white dark:bg-[#121721] border-t sm:border border-[#E5E2D9] dark:border-[#232B3B] rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden max-h-[92dvh] flex flex-col animate-slide-up">
            <div className="px-5 sm:px-6 py-4 border-b border-[#E5E2D9] dark:border-[#232B3B] flex items-center justify-between shrink-0">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Dupliquer l’année {duplicateSourceYear.name}
              </h2>
              <button
                type="button"
                onClick={() => setDuplicateSourceYear(null)}
                aria-label="Fermer"
                className="min-w-[40px] min-h-[40px] sm:min-w-0 sm:min-h-0 flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-1.5 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={duplicateForm.handleSubmit((vals) => duplicateYearMutation.mutate(vals))}
              className="p-5 sm:p-6 space-y-4 overflow-y-auto pb-[max(1.25rem,env(safe-area-inset-bottom))]"
            >
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Préparez rapidement la rentrée suivante en reprenant le calendrier, les classes et les maquettes de matières sans reprendre les notes ni les absences.
              </p>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Libellé de la nouvelle année
                </label>
                <input
                  type="text"
                  {...duplicateForm.register('name')}
                  className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm font-mono bg-white dark:bg-[#161D29] text-slate-900 dark:text-slate-100 border border-[#DFDBD0] dark:border-[#252E3F] rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                {duplicateForm.formState.errors.name && (
                  <p className="mt-1 text-xs text-red-700 dark:text-red-400">
                    {duplicateForm.formState.errors.name.message}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Slogan de la nouvelle année (facultatif)
                </label>
                <input
                  type="text"
                  maxLength={160}
                  placeholder="Ex. : Ensemble vers la réussite"
                  {...duplicateForm.register('slogan')}
                  className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-[#161D29] text-slate-900 dark:text-slate-100 border border-[#DFDBD0] dark:border-[#252E3F] rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                {duplicateForm.formState.errors.slogan && (
                  <p className="mt-1 text-xs text-red-700 dark:text-red-400">
                    {duplicateForm.formState.errors.slogan.message}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Date de rentrée
                  </label>
                  <input
                    type="date"
                    {...duplicateForm.register('startDate')}
                    className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm font-mono bg-white dark:bg-[#161D29] text-slate-900 dark:text-slate-100 border border-[#DFDBD0] dark:border-[#252E3F] rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Date de fin
                  </label>
                  <input
                    type="date"
                    {...duplicateForm.register('endDate')}
                    className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm font-mono bg-white dark:bg-[#161D29] text-slate-900 dark:text-slate-100 border border-[#DFDBD0] dark:border-[#252E3F] rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>
              {duplicateForm.formState.errors.endDate && (
                <p className="text-xs text-red-700 dark:text-red-400">
                  {duplicateForm.formState.errors.endDate.message}
                </p>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Découpage des périodes
                </label>
                <select
                  {...duplicateForm.register('periodMode')}
                  className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-[#161D29] text-slate-900 dark:text-slate-100 border border-[#DFDBD0] dark:border-[#252E3F] rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="COPY_SHIFTED">
                    Transposer les périodes existantes (+1 an)
                  </option>
                  <option value="TRIMESTER">Générer 3 Trimestres équilibrés</option>
                  <option value="SEMESTER">Générer 2 Semestres équilibrés</option>
                  <option value="BIMESTER">Générer des Bimestres (2 mois)</option>
                  <option value="NONE">Aucune période</option>
                </select>
              </div>

              <div className="space-y-2 pt-1">
                <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    {...duplicateForm.register('copyClasses')}
                    className="mt-0.5 accent-indigo-600"
                  />
                  <span>
                    Reconduire les classes actives ({duplicateSourceYear.stats?.classesCount ?? 0}{' '}
                    classe(s) dans l’année source)
                  </span>
                </label>
                <label
                  className={`flex items-start gap-2.5 text-xs cursor-pointer ${
                    copyClassesWatch
                      ? 'text-slate-700 dark:text-slate-300'
                      : 'text-slate-400 dark:text-slate-500 cursor-not-allowed'
                  }`}
                >
                  <input
                    type="checkbox"
                    disabled={!copyClassesWatch}
                    {...duplicateForm.register('copyCurriculum')}
                    className="mt-0.5 accent-indigo-600"
                  />
                  <span>
                    Reprendre aussi les matières, coefficients et enseignants assignés par classe
                  </span>
                </label>
              </div>

              <div className="pt-4 border-t border-[#E5E2D9] dark:border-[#232B3B] flex flex-col-reverse sm:flex-row sm:justify-end gap-2 sm:gap-3">
                <button
                  type="button"
                  onClick={() => setDuplicateSourceYear(null)}
                  className="px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-sm font-medium text-slate-700 dark:text-slate-200 bg-[#FAF9F5] dark:bg-[#181F2C] border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg hover:bg-[#F0EEE8] dark:hover:bg-[#1E2738] cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={duplicateYearMutation.isPending}
                  className="px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-sm font-semibold text-white bg-[#11151D] hover:bg-[#1C2331] dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg disabled:opacity-60 cursor-pointer"
                >
                  {duplicateYearMutation.isPending ? 'Création...' : 'Créer la copie en brouillon'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Generate Terms Modal */}
      {generateTermsYear && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/65 backdrop-blur-[2px] p-0 sm:p-4 animate-fade-in">
          <div className="w-full max-w-md bg-white dark:bg-[#121721] border-t sm:border border-[#E5E2D9] dark:border-[#232B3B] rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden max-h-[92dvh] flex flex-col animate-slide-up">
            <div className="px-5 sm:px-6 py-4 border-b border-[#E5E2D9] dark:border-[#232B3B] flex items-center justify-between shrink-0">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Générer les périodes ({generateTermsYear.name})
              </h2>
              <button
                type="button"
                onClick={() => setGenerateTermsYear(null)}
                aria-label="Fermer"
                className="min-w-[40px] min-h-[40px] sm:min-w-0 sm:min-h-0 flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-1.5 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-4 overflow-y-auto pb-[max(1.25rem,env(safe-area-inset-bottom))]">
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Découpe automatiquement l’intervalle du {formatDisplayDate(generateTermsYear.startDate)} au{' '}
                {formatDisplayDate(generateTermsYear.endDate)} en périodes égales sans chevauchement.
              </p>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Modèle de découpage
                </label>
                <select
                  value={generateMode}
                  onChange={(e) => setGenerateMode(e.target.value as 'TRIMESTER' | 'SEMESTER' | 'BIMESTER')}
                  className="w-full px-3 py-2 min-h-[42px] sm:min-h-0 text-sm bg-white dark:bg-[#161D29] text-slate-900 dark:text-slate-100 border border-[#DFDBD0] dark:border-[#252E3F] rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="TRIMESTER">3 Trimestres (Trimestre 1, 2 et 3)</option>
                  <option value="SEMESTER">2 Semestres (Semestre 1 et 2)</option>
                  <option value="BIMESTER">Bimestres (périodes de 2 mois)</option>
                </select>
              </div>

              {generateTermsYear.terms.length > 0 && (
                <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={generateReplaceExisting}
                    onChange={(e) => setGenerateReplaceExisting(e.target.checked)}
                    className="mt-0.5 accent-indigo-600"
                  />
                  <span>
                    Remplacer les {generateTermsYear.terms.length} période(s) existante(s) (autorisé uniquement s’il n’y a aucune évaluation ni bulletin rattaché).
                  </span>
                </label>
              )}

              <div className="pt-4 border-t border-[#E5E2D9] dark:border-[#232B3B] flex flex-col-reverse sm:flex-row sm:justify-end gap-2 sm:gap-3">
                <button
                  type="button"
                  onClick={() => setGenerateTermsYear(null)}
                  className="px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-sm font-medium text-slate-700 dark:text-slate-200 bg-[#FAF9F5] dark:bg-[#181F2C] border border-[#E5E2D9] dark:border-[#252E3F] rounded-lg hover:bg-[#F0EEE8] dark:hover:bg-[#1E2738] cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  disabled={
                    generateTermsMutation.isPending ||
                    (generateTermsYear.terms.length > 0 && !generateReplaceExisting)
                  }
                  onClick={() => generateTermsMutation.mutate()}
                  className="px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-sm font-semibold text-white bg-[#11151D] hover:bg-[#1C2331] dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg disabled:opacity-50 cursor-pointer"
                >
                  {generateTermsMutation.isPending ? 'Génération...' : 'Générer les périodes'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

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
