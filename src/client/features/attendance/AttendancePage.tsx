import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Clock,
  Pencil,
  Save,
  Search,
  Trash2,
  UserCheck,
  UserMinus,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AppLayout } from '../../components/layout/AppLayout.tsx';
import { ClassContextTabs } from '../../components/ui/ClassContextTabs.tsx';
import {
  ConfirmModal,
  EmptyState,
  ErrorBanner,
  TableSkeleton,
} from '../../components/ui/States.tsx';
import { useAuth } from '../../context/AuthContext.tsx';
import { useToast } from '../../context/ToastContext.tsx';
import { useWorkspace } from '../../context/WorkspaceContext.tsx';
import { apiFetch, ApiClientError } from '../../services/apiClient.ts';
import type {
  AcademicYearItem,
  AttendanceRecordItem,
  AttendanceStatus,
  ClassItem,
  ClassRollStudentItem,
  DailyAttendanceSummary,
  PaginatedResponse,
} from '../../types/api.ts';

type AttendanceTab = 'roll' | 'daily' | 'history';

interface RollDraftEntry {
  status: AttendanceStatus;
  reason: string;
  isJustified: boolean;
}

const STATUS_META: Record<
  AttendanceStatus,
  { label: string; short: string; activeClass: string; badgeClass: string }
> = {
  PRESENT: {
    label: 'Présent',
    short: 'Prés.',
    activeClass: 'bg-emerald-600 text-white border-emerald-600',
    badgeClass:
      'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800/70',
  },
  ABSENT: {
    label: 'Absent',
    short: 'Abs.',
    activeClass: 'bg-red-600 text-white border-red-600',
    badgeClass:
      'text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/60 border-red-200 dark:border-red-800/70',
  },
  LATE: {
    label: 'Retard',
    short: 'Ret.',
    activeClass: 'bg-amber-500 text-white border-amber-500',
    badgeClass:
      'text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800/70',
  },
  EXCUSED: {
    label: 'Excusé',
    short: 'Exc.',
    activeClass: 'bg-sky-600 text-white border-sky-600',
    badgeClass:
      'text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/60 border-sky-200 dark:border-sky-800/70',
  },
};

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function shiftDaysIso(isoDate: string, deltaDays: number): string {
  const ms = Date.parse(`${isoDate}T00:00:00Z`) + deltaDays * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

export function AttendancePage() {
  const { hasPermission } = useAuth();
  const {
    classId: selectedClassId,
    setClassId: setSelectedClassId,
    yearId: workspaceYearId,
  } = useWorkspace();
  const [searchParams] = useSearchParams();
  const toast = useToast();
  const queryClient = useQueryClient();

  const canWrite = hasPermission('attendance:write');
  const canReadClasses = hasPermission('classes:read');
  const canReadYears = hasPermission('academic_years:read');

  const [activeTab, setActiveTab] = useState<AttendanceTab>(() => {
    const param = searchParams.get('tab');
    return param === 'daily' || param === 'history' || param === 'roll' ? param : 'roll';
  });
  const [rollDate, setRollDate] = useState<string>(todayIso());
  const [rollDraft, setRollDraft] = useState<Record<number, RollDraftEntry>>({});
  const [rollDirty, setRollDirty] = useState(false);

  useEffect(() => {
    const param = searchParams.get('tab');
    if (param === 'daily' || param === 'history' || param === 'roll') {
      setActiveTab(param);
    }
  }, [searchParams]);

  // Daily summary state
  const [dailyDate, setDailyDate] = useState<string>(todayIso());
  const [dailyClassFilter, setDailyClassFilter] = useState<number>(0);
  const [dailyStatusFilter, setDailyStatusFilter] = useState<'ALL' | 'ABSENT' | 'EXCUSED' | 'LATE'>('ALL');

  // History state
  const [histStartDate, setHistStartDate] = useState<string>(shiftDaysIso(todayIso(), -29));
  const [histEndDate, setHistEndDate] = useState<string>(todayIso());
  const [histClassFilter, setHistClassFilter] = useState<number>(0);
  const [histStatusFilter, setHistStatusFilter] = useState<'INCIDENTS' | 'ABSENT' | 'LATE' | 'EXCUSED' | 'ALL'>('INCIDENTS');
  const [histSearch, setHistSearch] = useState('');

  // Edit / Delete modal state
  const [editingRecord, setEditingRecord] = useState<AttendanceRecordItem | null>(null);
  const [editStatus, setEditStatus] = useState<AttendanceStatus>('ABSENT');
  const [editReason, setEditReason] = useState('');
  const [editJustified, setEditJustified] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<AttendanceRecordItem | null>(null);

  const yearsQuery = useQuery({
    queryKey: ['academic-years'],
    queryFn: () => apiFetch<{ items: AcademicYearItem[] }>('/academic-years'),
    enabled: canReadYears,
  });

  const classesQuery = useQuery({
    queryKey: ['classes', 'attendance-module'],
    queryFn: () => apiFetch<PaginatedResponse<ClassItem>>('/classes?page=1&limit=100'),
    enabled: canReadClasses,
  });

  const activeYear = useMemo(() => {
    const years = yearsQuery.data?.items ?? [];
    return years.find((y) => y.status === 'ACTIVE') ?? years[0] ?? null;
  }, [yearsQuery.data]);

  const classesList = useMemo(() => {
    const items = (classesQuery.data?.items ?? []).filter((c) => !c.isArchived);
    const targetYearId = workspaceYearId > 0 ? workspaceYearId : activeYear?.id ?? 0;
    if (!targetYearId) return items;
    const forYear = items.filter((c) => c.academicYearId === targetYearId);
    return forYear.length > 0 ? forYear : items;
  }, [classesQuery.data, activeYear, workspaceYearId]);

  const rollQuery = useQuery({
    queryKey: ['attendance-roll', selectedClassId, rollDate],
    queryFn: () =>
      apiFetch<{
        classId: number;
        className: string;
        date: string;
        students: ClassRollStudentItem[];
      }>(`/attendance/roll?classId=${selectedClassId}&date=${rollDate}`),
    enabled: selectedClassId > 0 && Boolean(rollDate),
  });

  useEffect(() => {
    if (!rollQuery.data) return;
    const nextDraft: Record<number, RollDraftEntry> = {};
    for (const st of rollQuery.data.students) {
      nextDraft[st.studentId] = {
        status: st.status ?? 'PRESENT',
        reason: st.reason ?? '',
        isJustified: st.isJustified ?? false,
      };
    }
    setRollDraft(nextDraft);
    setRollDirty(false);
  }, [rollQuery.data]);

  const dailyQuery = useQuery({
    queryKey: ['attendance-daily', dailyDate, dailyClassFilter],
    queryFn: () => {
      const qs = new URLSearchParams({ date: dailyDate });
      if (dailyClassFilter > 0) qs.set('classId', String(dailyClassFilter));
      return apiFetch<DailyAttendanceSummary>(`/attendance/daily-summary?${qs.toString()}`);
    },
    enabled: activeTab === 'daily',
  });

  const historyQuery = useQuery({
    queryKey: [
      'attendance-records',
      histStartDate,
      histEndDate,
      histClassFilter,
      histStatusFilter,
      histSearch,
    ],
    queryFn: () => {
      const qs = new URLSearchParams({
        startDate: histStartDate,
        endDate: histEndDate,
        status: histStatusFilter,
      });
      if (histClassFilter > 0) qs.set('classId', String(histClassFilter));
      if (histSearch.trim()) qs.set('search', histSearch.trim());
      return apiFetch<{ startDate: string; endDate: string; items: AttendanceRecordItem[] }>(
        `/attendance/records?${qs.toString()}`
      );
    },
    enabled: activeTab === 'history',
  });

  const invalidateAttendanceAndCards = () => {
    queryClient.invalidateQueries({ queryKey: ['attendance-roll'] });
    queryClient.invalidateQueries({ queryKey: ['attendance-daily'] });
    queryClient.invalidateQueries({ queryKey: ['attendance-records'] });
    queryClient.invalidateQueries({ queryKey: ['attendance-analytics'] });
    queryClient.invalidateQueries({ queryKey: ['report-cards-class'] });
    queryClient.invalidateQueries({ queryKey: ['report-card-detail'] });
  };

  const saveBulkMutation = useMutation({
    mutationFn: () => {
      const students = rollQuery.data?.students ?? [];
      return apiFetch<{ savedCount: number }>('/attendance/bulk', {
        method: 'POST',
        body: JSON.stringify({
          classId: selectedClassId,
          date: rollDate,
          entries: students.map((st) => {
            const draft = rollDraft[st.studentId] ?? {
              status: 'PRESENT' as AttendanceStatus,
              reason: '',
              isJustified: false,
            };
            return {
              studentId: st.studentId,
              status: draft.status,
              reason: draft.reason.trim(),
              isJustified:
                draft.status === 'EXCUSED'
                  ? true
                  : draft.status === 'PRESENT'
                    ? false
                    : draft.isJustified,
            };
          }),
        }),
      });
    },
    onSuccess: (res) => {
      setRollDirty(false);
      invalidateAttendanceAndCards();
      toast.success(`Appel enregistré pour ${res.savedCount} élève(s).`);
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Échec de l’enregistrement.');
    },
  });

  const updateRecordMutation = useMutation({
    mutationFn: (payload: {
      id: number;
      status?: AttendanceStatus;
      reason?: string;
      isJustified?: boolean;
    }) =>
      apiFetch(`/attendance/${payload.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          ...(payload.status !== undefined ? { status: payload.status } : {}),
          ...(payload.reason !== undefined ? { reason: payload.reason } : {}),
          ...(payload.isJustified !== undefined ? { isJustified: payload.isJustified } : {}),
        }),
      }),
    onSuccess: () => {
      setEditingRecord(null);
      invalidateAttendanceAndCards();
      toast.success('Enregistrement mis à jour.');
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Échec de la mise à jour.');
    },
  });

  const deleteRecordMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/attendance/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setDeleteTarget(null);
      invalidateAttendanceAndCards();
      toast.success('Enregistrement supprimé.');
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Échec de la suppression.');
    },
  });

  const rollCounts = useMemo(() => {
    const students = rollQuery.data?.students ?? [];
    let present = 0;
    let absent = 0;
    let late = 0;
    let excused = 0;
    for (const st of students) {
      const s = rollDraft[st.studentId]?.status ?? 'PRESENT';
      if (s === 'PRESENT') present += 1;
      else if (s === 'ABSENT') absent += 1;
      else if (s === 'LATE') late += 1;
      else if (s === 'EXCUSED') excused += 1;
    }
    return { present, absent, late, excused, total: students.length };
  }, [rollQuery.data, rollDraft]);

  const dailyRecords = useMemo<AttendanceRecordItem[]>(() => {
    const sum = dailyQuery.data;
    if (!sum) return [];
    const absItems: AttendanceRecordItem[] = sum.absentees.map((a) => ({
      ...a,
      attendanceDate: sum.date,
    }));
    const lateItems: AttendanceRecordItem[] = sum.lateRecords ?? [];
    const combined = [...absItems, ...lateItems];
    if (dailyStatusFilter === 'ALL') return combined;
    return combined.filter((r) => r.status === dailyStatusFilter);
  }, [dailyQuery.data, dailyStatusFilter]);

  const setStudentDraft = (studentId: number, patch: Partial<RollDraftEntry>) => {
    setRollDraft((prev) => {
      const current = prev[studentId] ?? { status: 'PRESENT', reason: '', isJustified: false };
      const nextStatus = patch.status ?? current.status;
      return {
        ...prev,
        [studentId]: {
          ...current,
          ...patch,
          isJustified:
            nextStatus === 'EXCUSED'
              ? true
              : nextStatus === 'PRESENT'
                ? false
                : patch.isJustified ?? current.isJustified,
        },
      };
    });
    setRollDirty(true);
  };

  const markAllPresent = () => {
    const students = rollQuery.data?.students ?? [];
    const next: Record<number, RollDraftEntry> = {};
    for (const st of students) {
      next[st.studentId] = { status: 'PRESENT', reason: '', isJustified: false };
    }
    setRollDraft(next);
    setRollDirty(true);
  };

  const openEditModal = (rec: AttendanceRecordItem) => {
    setEditingRecord(rec);
    setEditStatus(rec.status);
    setEditReason(rec.reason);
    setEditJustified(rec.isJustified);
  };

  return (
    <AppLayout
      headerAction={
        activeTab === 'roll' && canWrite && rollQuery.data && rollQuery.data.students.length > 0 ? (
          <button
            type="button"
            disabled={saveBulkMutation.isPending}
            onClick={() => saveBulkMutation.mutate()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-md cursor-pointer disabled:opacity-60"
          >
            <Save className="w-3.5 h-3.5" />
            {saveBulkMutation.isPending ? 'Enregistrement...' : 'Enregistrer l’appel'}
          </button>
        ) : undefined
      }
    >
      <div className="space-y-6">
        <ClassContextTabs
          active="attendance"
          classIdOverride={selectedClassId}
          yearIdOverride={workspaceYearId}
          classNameLabel={rollQuery.data?.className}
        />
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
              Absences &amp; Retards
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Enregistrez l’appel quotidien, justifiez les absences ou retards et actualisez les bulletins scolaires.
            </p>
          </div>
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg self-start sm:self-auto">
            {(
              [
                { id: 'roll', label: 'Appel par classe', icon: UserCheck },
                { id: 'daily', label: 'Suivi du jour', icon: Clock },
                { id: 'history', label: 'Historique', icon: UserMinus },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer transition-colors ${
                  activeTab === id
                    ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* ONGLET 1 : APPEL PAR CLASSE */}
        {activeTab === 'roll' && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg overflow-hidden">
            <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-700/80 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    Date de l’appel
                  </label>
                  <input
                    type="date"
                    value={rollDate}
                    onChange={(e) => setRollDate(e.target.value)}
                    className="px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700/80 rounded-md text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    Classe
                  </label>
                  <select
                    value={selectedClassId}
                    onChange={(e) => setSelectedClassId(Number(e.target.value))}
                    className="px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700/80 rounded-md text-slate-900 dark:text-slate-100 min-w-[200px]"
                  >
                    {classesList.length === 0 && <option value={0}>Aucune classe active</option>}
                    {classesList.map((cls) => (
                      <option key={cls.id} value={cls.id}>
                        {cls.name} ({cls.levelName})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums">
                <span className="px-2 py-1 rounded border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300">
                  {rollCounts.present} prés.
                </span>
                <span className="px-2 py-1 rounded border border-red-200 dark:border-red-800/70 bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300">
                  {rollCounts.absent} abs.
                </span>
                <span className="px-2 py-1 rounded border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300">
                  {rollCounts.late} ret.
                </span>
                <span className="px-2 py-1 rounded border border-sky-200 dark:border-sky-800/70 bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300">
                  {rollCounts.excused} exc.
                </span>
                {canWrite && rollQuery.data && rollQuery.data.students.length > 0 && (
                  <button
                    type="button"
                    onClick={markAllPresent}
                    className="font-sans px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800/70 rounded cursor-pointer"
                  >
                    Tout marquer présent
                  </button>
                )}
              </div>
            </div>

            {selectedClassId === 0 ? (
              <EmptyState
                title="Aucune classe sélectionnée"
                description="Créez d’abord une classe active et inscrivez-y des élèves pour saisir l’appel."
              />
            ) : rollQuery.isLoading ? (
              <div className="p-6">
                <TableSkeleton rows={6} cols={4} />
              </div>
            ) : rollQuery.isError ? (
              <div className="p-6">
                <ErrorBanner message="Impossible de charger la feuille d’appel de cette classe." />
              </div>
            ) : (rollQuery.data?.students.length ?? 0) === 0 ? (
              <EmptyState
                title="Aucun élève inscrit"
                description="Cette classe ne contient aucun élève actif pour le moment."
              />
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/50 text-xs font-medium text-slate-600 dark:text-slate-400">
                        <th className="py-3 px-5">Élève</th>
                        <th className="py-3 px-4">Statut du jour</th>
                        <th className="py-3 px-4">Motif / durée du retard</th>
                        <th className="py-3 px-4 text-center">Justifié</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                      {rollQuery.data!.students.map((st) => {
                        const draft = rollDraft[st.studentId] ?? {
                          status: 'PRESENT' as AttendanceStatus,
                          reason: '',
                          isJustified: false,
                        };
                        const showReason = draft.status !== 'PRESENT';
                        return (
                          <tr key={st.studentId} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40">
                            <td className="py-3 px-5 whitespace-nowrap">
                              <p className="font-medium text-slate-900 dark:text-slate-100">
                                {st.lastName} {st.firstName}
                              </p>
                              <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                {st.matricule}
                              </p>
                            </td>
                            <td className="py-3 px-4">
                              <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-700/80 overflow-hidden">
                                {(['PRESENT', 'ABSENT', 'LATE', 'EXCUSED'] as AttendanceStatus[]).map(
                                  (statusOpt) => {
                                    const active = draft.status === statusOpt;
                                    return (
                                      <button
                                        key={statusOpt}
                                        type="button"
                                        disabled={!canWrite}
                                        onClick={() =>
                                          setStudentDraft(st.studentId, { status: statusOpt })
                                        }
                                        className={`px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer disabled:cursor-not-allowed ${
                                          active
                                            ? STATUS_META[statusOpt].activeClass
                                            : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                                        }`}
                                      >
                                        {STATUS_META[statusOpt].label}
                                      </button>
                                    );
                                  }
                                )}
                              </div>
                            </td>
                            <td className="py-3 px-4 min-w-[220px]">
                              <input
                                type="text"
                                disabled={!canWrite || !showReason}
                                value={draft.reason}
                                onChange={(e) =>
                                  setStudentDraft(st.studentId, { reason: e.target.value })
                                }
                                placeholder={
                                  draft.status === 'LATE'
                                    ? 'Ex. : Retard 15 min (transport)...'
                                    : draft.status === 'PRESENT'
                                      ? '—'
                                      : 'Motif de l’absence...'
                                }
                                className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700/80 rounded text-slate-900 dark:text-slate-100 disabled:bg-slate-50 dark:disabled:bg-slate-800/40 disabled:text-slate-400"
                              />
                            </td>
                            <td className="py-3 px-4 text-center">
                              <input
                                type="checkbox"
                                disabled={!canWrite || !showReason || draft.status === 'EXCUSED'}
                                checked={draft.status === 'EXCUSED' ? true : draft.isJustified}
                                onChange={(e) =>
                                  setStudentDraft(st.studentId, { isJustified: e.target.checked })
                                }
                                className="w-4 h-4 accent-indigo-600 cursor-pointer disabled:opacity-40"
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {canWrite && (
                  <div className="px-6 py-3.5 border-t border-slate-200 dark:border-slate-700/80 bg-slate-50/60 dark:bg-slate-800/40 flex flex-wrap items-center justify-between gap-3">
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      {rollDirty
                        ? 'Des modifications ne sont pas encore enregistrées.'
                        : 'Les absences et retards enregistrés sont automatiquement repris lors de la génération des bulletins.'}
                    </p>
                    <button
                      type="button"
                      disabled={saveBulkMutation.isPending}
                      onClick={() => saveBulkMutation.mutate()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-md cursor-pointer disabled:opacity-60"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {saveBulkMutation.isPending ? 'Enregistrement...' : 'Enregistrer l’appel'}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* ONGLET 2 : SUIVI DU JOUR */}
        {activeTab === 'daily' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">Inscrits</p>
                <p className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {dailyQuery.data?.totalEnrolledStudents ?? '—'}
                </p>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">Présents</p>
                <p className="mt-1 text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                  {dailyQuery.data?.presentCount ?? '—'}
                </p>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">Absents</p>
                <p className="mt-1 text-xl font-bold font-mono tabular-nums text-red-700 dark:text-red-400">
                  {dailyQuery.data?.absentCount ?? '—'}
                </p>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">Retards</p>
                <p className="mt-1 text-xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400">
                  {dailyQuery.data?.lateCount ?? '—'}
                </p>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">Taux d’absence</p>
                <p className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {dailyQuery.data ? `${dailyQuery.data.absenteeismRate.toFixed(1)} %` : '—'}
                </p>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg overflow-hidden">
              <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-end gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    Date
                  </label>
                  <input
                    type="date"
                    value={dailyDate}
                    onChange={(e) => setDailyDate(e.target.value)}
                    className="px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700/80 rounded-md text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    Classe
                  </label>
                  <select
                    value={dailyClassFilter}
                    onChange={(e) => setDailyClassFilter(Number(e.target.value))}
                    className="px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700/80 rounded-md text-slate-900 dark:text-slate-100"
                  >
                    <option value={0}>Toutes les classes</option>
                    {classesList.map((cls) => (
                      <option key={cls.id} value={cls.id}>
                        {cls.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    Type
                  </label>
                  <select
                    value={dailyStatusFilter}
                    onChange={(e) =>
                      setDailyStatusFilter(e.target.value as 'ALL' | 'ABSENT' | 'EXCUSED' | 'LATE')
                    }
                    className="px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700/80 rounded-md text-slate-900 dark:text-slate-100"
                  >
                    <option value="ALL">Absences &amp; Retards</option>
                    <option value="ABSENT">Absents non justifiés</option>
                    <option value="EXCUSED">Excusés</option>
                    <option value="LATE">Retards uniquement</option>
                  </select>
                </div>
              </div>

              {dailyQuery.isLoading ? (
                <div className="p-6">
                  <TableSkeleton rows={4} cols={5} />
                </div>
              ) : dailyQuery.isError ? (
                <div className="p-6">
                  <ErrorBanner message="Impossible de charger le suivi du jour." />
                </div>
              ) : dailyRecords.length === 0 ? (
                <EmptyState
                  title="Aucune absence ni retard"
                  description="Aucun incident d’assiduité n’a été signalé pour cette sélection."
                />
              ) : (
                <RecordsTable
                  records={dailyRecords}
                  canWrite={canWrite}
                  showDate={false}
                  onQuickJustify={(rec) =>
                    updateRecordMutation.mutate({ id: rec.attendanceId, isJustified: !rec.isJustified })
                  }
                  onEdit={openEditModal}
                  onDelete={setDeleteTarget}
                />
              )}
            </div>
          </div>
        )}

        {/* ONGLET 3 : HISTORIQUE */}
        {activeTab === 'history' && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg overflow-hidden">
            <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                  Du
                </label>
                <input
                  type="date"
                  value={histStartDate}
                  onChange={(e) => setHistStartDate(e.target.value)}
                  className="px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700/80 rounded-md text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                  Au
                </label>
                <input
                  type="date"
                  value={histEndDate}
                  onChange={(e) => setHistEndDate(e.target.value)}
                  className="px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700/80 rounded-md text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                  Classe
                </label>
                <select
                  value={histClassFilter}
                  onChange={(e) => setHistClassFilter(Number(e.target.value))}
                  className="px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700/80 rounded-md text-slate-900 dark:text-slate-100"
                >
                  <option value={0}>Toutes les classes</option>
                  {classesList.map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      {cls.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                  Statut
                </label>
                <select
                  value={histStatusFilter}
                  onChange={(e) =>
                    setHistStatusFilter(
                      e.target.value as 'INCIDENTS' | 'ABSENT' | 'LATE' | 'EXCUSED' | 'ALL'
                    )
                  }
                  className="px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700/80 rounded-md text-slate-900 dark:text-slate-100"
                >
                  <option value="INCIDENTS">Absences &amp; Retards</option>
                  <option value="ABSENT">Absents</option>
                  <option value="LATE">Retards</option>
                  <option value="EXCUSED">Excusés</option>
                  <option value="ALL">Tous les statuts</option>
                </select>
              </div>
              <div className="flex-1 min-w-[200px]">
                <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                  Recherche
                </label>
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={histSearch}
                    onChange={(e) => setHistSearch(e.target.value)}
                    placeholder="Nom, matricule, motif..."
                    className="w-full pl-9 pr-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700/80 rounded-md text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            </div>

            {historyQuery.isLoading ? (
              <div className="p-6">
                <TableSkeleton rows={5} cols={6} />
              </div>
            ) : historyQuery.isError ? (
              <div className="p-6">
                <ErrorBanner message="Impossible de charger l’historique des absences et retards." />
              </div>
            ) : (historyQuery.data?.items.length ?? 0) === 0 ? (
              <EmptyState
                title="Aucun résultat"
                description="Aucune absence ni retard trouvé sur la période sélectionnée."
              />
            ) : (
              <RecordsTable
                records={historyQuery.data!.items}
                canWrite={canWrite}
                showDate
                onQuickJustify={(rec) =>
                  updateRecordMutation.mutate({ id: rec.attendanceId, isJustified: !rec.isJustified })
                }
                onEdit={openEditModal}
                onDelete={setDeleteTarget}
              />
            )}
          </div>
        )}
      </div>

      {/* Modal d'édition d'une absence ou d'un retard */}
      {editingRecord && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl shadow-xl p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Modifier la présence
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {editingRecord.lastName} {editingRecord.firstName} · {editingRecord.className} ·{' '}
                  {editingRecord.attendanceDate}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingRecord(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Statut
                </label>
                <select
                  value={editStatus}
                  onChange={(e) => {
                    const next = e.target.value as AttendanceStatus;
                    setEditStatus(next);
                    if (next === 'EXCUSED') setEditJustified(true);
                    if (next === 'PRESENT') setEditJustified(false);
                  }}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700/80 rounded-md text-slate-900 dark:text-slate-100"
                >
                  <option value="PRESENT">Présent</option>
                  <option value="ABSENT">Absent</option>
                  <option value="LATE">Retard</option>
                  <option value="EXCUSED">Excusé</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Motif / durée du retard
                </label>
                <textarea
                  rows={2}
                  value={editReason}
                  onChange={(e) => setEditReason(e.target.value)}
                  placeholder="Ex. : Retard 10 min, certificat médical..."
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700/80 rounded-md text-slate-900 dark:text-slate-100"
                />
              </div>

              {editStatus !== 'PRESENT' && (
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={editStatus === 'EXCUSED'}
                    checked={editStatus === 'EXCUSED' ? true : editJustified}
                    onChange={(e) => setEditJustified(e.target.checked)}
                    className="w-4 h-4 accent-indigo-600"
                  />
                  Absence ou retard justifié
                </label>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingRecord(null)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={updateRecordMutation.isPending}
                onClick={() =>
                  updateRecordMutation.mutate({
                    id: editingRecord.attendanceId,
                    status: editStatus,
                    reason: editReason.trim(),
                    isJustified: editStatus === 'EXCUSED' ? true : editStatus === 'PRESENT' ? false : editJustified,
                  })
                }
                className="px-4 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-md cursor-pointer disabled:opacity-60"
              >
                {updateRecordMutation.isPending ? 'Enregistrement...' : 'Enregistrer'}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Supprimer cet enregistrement ?"
        description={
          deleteTarget
            ? `La fiche de présence de ${deleteTarget.firstName} ${deleteTarget.lastName} du ${deleteTarget.attendanceDate} sera supprimée définitivement.`
            : ''
        }
        confirmLabel="Supprimer"
        danger
        isPending={deleteRecordMutation.isPending}
        onConfirm={() => deleteTarget && deleteRecordMutation.mutate(deleteTarget.attendanceId)}
        onCancel={() => setDeleteTarget(null)}
      />
    </AppLayout>
  );
}

function RecordsTable({
  records,
  canWrite,
  showDate,
  onQuickJustify,
  onEdit,
  onDelete,
}: {
  records: AttendanceRecordItem[];
  canWrite: boolean;
  showDate: boolean;
  onQuickJustify: (rec: AttendanceRecordItem) => void;
  onEdit: (rec: AttendanceRecordItem) => void;
  onDelete: (rec: AttendanceRecordItem) => void;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left border-collapse">
        <thead>
          <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/50 text-xs font-medium text-slate-600 dark:text-slate-400">
            {showDate && <th className="py-3 px-4">Date</th>}
            <th className="py-3 px-5">Élève</th>
            <th className="py-3 px-4">Classe</th>
            <th className="py-3 px-4">Statut</th>
            <th className="py-3 px-4">Motif</th>
            <th className="py-3 px-4">Parent / Contact</th>
            {canWrite && <th className="py-3 px-5 text-right">Actions</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
          {records.map((rec) => (
            <tr key={rec.attendanceId} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
              {showDate && (
                <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                  {rec.attendanceDate}
                </td>
              )}
              <td className="py-3 px-5 whitespace-nowrap">
                <p className="font-medium text-slate-900 dark:text-slate-100">
                  {rec.lastName} {rec.firstName}
                </p>
                <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  {rec.matricule}
                </p>
              </td>
              <td className="py-3 px-4 text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
                {rec.className}
              </td>
              <td className="py-3 px-4 whitespace-nowrap">
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium border rounded ${
                    STATUS_META[rec.status].badgeClass
                  }`}
                >
                  {STATUS_META[rec.status].label}
                  {rec.status !== 'PRESENT' && rec.isJustified ? ' · Just.' : ''}
                </span>
              </td>
              <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 max-w-[240px] truncate">
                {rec.reason || '—'}
              </td>
              <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                {rec.primaryGuardianName ? (
                  <>
                    <p className="text-slate-800 dark:text-slate-200">{rec.primaryGuardianName}</p>
                    <p className="font-mono text-[11px]">{rec.primaryGuardianPhone || '—'}</p>
                  </>
                ) : (
                  '—'
                )}
              </td>
              {canWrite && (
                <td className="py-3 px-5 text-right whitespace-nowrap">
                  <div className="inline-flex items-center gap-1">
                    {rec.status !== 'PRESENT' && rec.status !== 'EXCUSED' && (
                      <button
                        type="button"
                        onClick={() => onQuickJustify(rec)}
                        title={rec.isJustified ? 'Marquer non justifié' : 'Marquer justifié'}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 rounded hover:bg-emerald-100 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        {rec.isJustified ? 'Injustifier' : 'Justifier'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onEdit(rec)}
                      aria-label="Modifier"
                      className="p-1.5 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDelete(rec)}
                      aria-label="Supprimer"
                      className="p-1.5 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 rounded cursor-pointer"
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
  );
}
