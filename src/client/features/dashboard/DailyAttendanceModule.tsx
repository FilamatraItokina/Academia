import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Phone,
  Radio,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Badge,
  Button,
  Card,
  ConfirmModal,
  DetailDrawer,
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
import { initBackendBaseUrl, isTauri } from '../../lib/tauri.ts';
import { apiFetch, apiUrl, ApiClientError, getAccessToken } from '../../services/apiClient.ts';
import type {
  AttendanceStatus,
  ClassItem,
  ClassRollStudentItem,
  DailyAbsenteeItem,
  DailyAttendanceSummary,
} from '../../types/api.ts';

function getTodayDateString(): string {
  return new Date().toISOString().slice(0, 10);
}

const STATUS_BUTTONS: Array<{
  value: AttendanceStatus;
  label: string;
  activeClass: string;
}> = [
  {
    value: 'PRESENT',
    label: 'Présent',
    activeClass: 'bg-emerald-600 text-white border-emerald-600',
  },
  {
    value: 'ABSENT',
    label: 'Absent',
    activeClass: 'bg-red-600 text-white border-red-600',
  },
  {
    value: 'LATE',
    label: 'Retard',
    activeClass: 'bg-amber-600 text-white border-amber-600',
  },
  {
    value: 'EXCUSED',
    label: 'Justifié',
    activeClass: 'bg-slate-800 dark:bg-slate-600 text-white border-slate-800 dark:border-slate-600',
  },
];

export function DailyAttendanceModule({ classes }: { classes: ClassItem[] }) {
  const { hasPermission, profile } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();

  const canRead = hasPermission('attendance:read') && hasPermission('students:read');
  const canWrite = hasPermission('attendance:write') && hasPermission('students:read');

  const [selectedDate, setSelectedDate] = useState(getTodayDateString);
  const [classFilter, setClassFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'unjustified' | 'justified'>('all');
  const [streamConnected, setStreamConnected] = useState(false);

  const [rollDrawerOpen, setRollDrawerOpen] = useState(false);
  const [rollClassId, setRollClassId] = useState<number>(0);
  const [rollDraft, setRollDraft] = useState<
    Record<number, { status: AttendanceStatus; reason: string }>
  >({});

  const [justifyTarget, setJustifyTarget] = useState<DailyAbsenteeItem | null>(null);
  const [justifyReason, setJustifyReason] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<DailyAbsenteeItem | null>(null);

  const summaryParams = new URLSearchParams({ date: selectedDate });
  if (classFilter) summaryParams.set('classId', classFilter);

  const summaryQuery = useQuery({
    queryKey: ['attendance-daily', selectedDate, classFilter],
    queryFn: () =>
      apiFetch<DailyAttendanceSummary>(`/attendance/daily-summary?${summaryParams.toString()}`),
    enabled: canRead,
    refetchInterval: 30_000,
  });

  useEffect(() => {
    if (!canRead) return;
    let cancelled = false;
    const controller = new AbortController();

    async function connectStream() {
      try {
        if (isTauri()) {
          await initBackendBaseUrl();
        }
        const token = await getAccessToken();
        if (!token) return;
        const response = await fetch(apiUrl('/attendance/stream'), {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (!response.ok || !response.body) {
          setStreamConnected(false);
          return;
        }
        setStreamConnected(true);
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (!cancelled) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';
          for (const frame of frames) {
            const dataLine = frame
              .split('\n')
              .find((l) => l.startsWith('data:'));
            if (!dataLine) continue;
            try {
              const payload = JSON.parse(dataLine.slice(5).trim()) as { type?: string };
              if (payload.type === 'attendance:updated') {
                queryClient.invalidateQueries({ queryKey: ['attendance-daily'] });
                queryClient.invalidateQueries({ queryKey: ['attendance-roll'] });
                queryClient.invalidateQueries({ queryKey: ['dashboard-attendance-analytics'] });
                queryClient.invalidateQueries({ queryKey: ['header-attendance-alerts'] });
              }
            } catch {
              // Ignore malformed heartbeat frames
            }
          }
        }
      } catch {
        if (!cancelled) setStreamConnected(false);
      }
    }

    connectStream();
    return () => {
      cancelled = true;
      setStreamConnected(false);
      controller.abort();
    };
  }, [canRead, profile?.id, queryClient]);

  const openClasses = classes.filter((c) => !c.isArchived && c.academicYearStatus !== 'CLOSED');
  useEffect(() => {
    if (rollDrawerOpen && rollClassId === 0 && openClasses.length > 0) {
      setRollClassId(openClasses[0].id);
    }
  }, [rollDrawerOpen, rollClassId, openClasses]);

  const rollQuery = useQuery({
    queryKey: ['attendance-roll', rollClassId, selectedDate],
    queryFn: () =>
      apiFetch<{
        classId: number;
        className: string;
        date: string;
        students: ClassRollStudentItem[];
      }>(`/attendance/class-roll?classId=${rollClassId}&date=${selectedDate}`),
    enabled: rollDrawerOpen && rollClassId > 0 && canRead,
  });

  useEffect(() => {
    if (!rollQuery.data) return;
    const initial: Record<number, { status: AttendanceStatus; reason: string }> = {};
    for (const st of rollQuery.data.students) {
      initial[st.studentId] = {
        status: st.status ?? 'PRESENT',
        reason: st.reason ?? '',
      };
    }
    setRollDraft(initial);
  }, [rollQuery.data]);

  const saveRollMutation = useMutation({
    mutationFn: () => {
      const studentsList = rollQuery.data?.students ?? [];
      const entries = studentsList.map((st) => {
        const draft = rollDraft[st.studentId] ?? { status: 'PRESENT', reason: '' };
        return {
          studentId: st.studentId,
          status: draft.status,
          reason: draft.reason,
          isJustified: draft.status === 'EXCUSED',
        };
      });
      return apiFetch<{ savedCount: number }>('/attendance/bulk', {
        method: 'POST',
        body: JSON.stringify({
          classId: rollClassId,
          date: selectedDate,
          entries,
        }),
      });
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['attendance-daily'] });
      queryClient.invalidateQueries({ queryKey: ['attendance-roll'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-attendance-analytics'] });
      queryClient.invalidateQueries({ queryKey: ['header-attendance-alerts'] });
      setRollDrawerOpen(false);
      toast.success(`Appel enregistré pour ${res.savedCount} élève(s).`);
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Échec de l’enregistrement.');
    },
  });

  const updateAttendanceMutation = useMutation({
    mutationFn: ({
      attendanceId,
      status,
      isJustified,
      reason,
    }: {
      attendanceId: number;
      status: AttendanceStatus;
      isJustified: boolean;
      reason?: string;
    }) =>
      apiFetch(`/attendance/${attendanceId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, isJustified, reason }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['attendance-daily'] });
      queryClient.invalidateQueries({ queryKey: ['attendance-roll'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-attendance-analytics'] });
      queryClient.invalidateQueries({ queryKey: ['header-attendance-alerts'] });
      setJustifyTarget(null);
      setJustifyReason('');
      toast.success('Statut d’absence mis à jour.');
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Mise à jour refusée.');
    },
  });

  const deleteAttendanceMutation = useMutation({
    mutationFn: (attendanceId: number) =>
      apiFetch<void>(`/attendance/${attendanceId}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['attendance-daily'] });
      queryClient.invalidateQueries({ queryKey: ['attendance-roll'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-attendance-analytics'] });
      queryClient.invalidateQueries({ queryKey: ['header-attendance-alerts'] });
      setDeleteTarget(null);
      toast.success('Pointage supprimé.');
    },
    onError: (err) => {
      setDeleteTarget(null);
      toast.error(err instanceof ApiClientError ? err.message : 'Suppression impossible.');
    },
  });

  if (!canRead) {
    return null;
  }

  const summary = summaryQuery.data;
  const allAbsentees = summary?.absentees ?? [];
  const filteredAbsentees = allAbsentees.filter((item) => {
    if (statusFilter === 'unjustified') return !item.isJustified && item.status === 'ABSENT';
    if (statusFilter === 'justified') return item.isJustified || item.status === 'EXCUSED';
    return true;
  });

  const rate = summary?.absenteeismRate ?? 0;
  const rateColor =
    rate >= 10
      ? 'text-red-600 dark:text-red-400'
      : rate >= 5
        ? 'text-amber-600 dark:text-amber-400'
        : 'text-[var(--ui-text)]';

  return (
    <Card className="overflow-hidden">
      <div className="px-5 py-4 border-b border-[var(--ui-border-subtle)] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="font-display text-[15px] font-semibold text-[var(--ui-text)]">
              Absentéisme &amp; Absents du jour
            </h2>
            <span className="inline-flex items-center gap-1.5 text-xs text-[var(--ui-text-secondary)]">
              <Radio
                className={`w-3.5 h-3.5 ${
                  streamConnected ? 'text-emerald-600 dark:text-emerald-400' : 'text-[var(--ui-text-secondary)]'
                }`}
              />
              {streamConnected ? 'Temps réel actif' : 'Actualisation auto'}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-[var(--ui-text-secondary)] font-mono tabular-nums">
            {summary
              ? `${summary.recordedCount} appel(s) saisi(s) sur ${summary.totalEnrolledStudents} élève(s) · Synchro ${new Date(
                  summary.lastUpdatedAt
                ).toLocaleTimeString('fr-FR', {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                })}`
              : 'Chargement du relevé journalier...'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Input
            type="date"
            controlSize="sm"
            aria-label="Date du suivi d’absentéisme"
            value={selectedDate}
            onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
            className="w-auto font-mono"
          />

          <Select
            controlSize="sm"
            aria-label="Filtrer les absents par classe"
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            className="w-auto min-w-[155px]"
          >
            <option value="">Toutes les classes</option>
            {openClasses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>

          <Button
            variant="secondary"
            size="sm"
            onClick={() => summaryQuery.refetch()}
            aria-label="Actualiser les présences"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${summaryQuery.isFetching ? 'animate-spin' : ''}`} />
          </Button>

          <Link
            to="/attendance"
            className="inline-flex items-center h-8 px-3 text-xs font-medium text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)] border border-[var(--ui-border)] rounded-lg hover:bg-[var(--ui-surface-subtle)] transition-colors whitespace-nowrap"
          >
            Vue complète
          </Link>

          {canWrite && (
            <Button
              variant="primary"
              size="sm"
              leftIcon={<ClipboardCheck className="w-3.5 h-3.5" />}
              onClick={() => setRollDrawerOpen(true)}
            >
              Saisir l’appel
            </Button>
          )}
        </div>
      </div>

      {/* Real-time KPI strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 divide-x divide-y lg:divide-y-0 divide-[var(--ui-border-subtle)] border-b border-[var(--ui-border)] bg-[var(--ui-surface-subtle)]/50">
        <div className="px-5 py-3.5">
          <p className="text-[11px] font-mono uppercase tracking-[0.06em] text-[var(--ui-text-secondary)]">
            Taux d’absentéisme
          </p>
          <p className={`mt-1 text-xl sm:text-2xl font-bold font-mono tabular-nums ${rateColor}`}>
            {summaryQuery.isLoading ? '—' : `${rate.toFixed(1)} %`}
          </p>
          <p className="mt-0.5 text-xs text-[var(--ui-text-secondary)]">
            {rate >= 10
              ? 'Seuil d’alerte dépassé'
              : rate >= 5
                ? 'Vigilance modérée'
                : 'Niveau nominal'}
          </p>
        </div>

        <div className="px-5 py-3.5">
          <p className="text-[11px] font-mono uppercase tracking-[0.06em] text-[var(--ui-text-secondary)]">
            Absents du jour
          </p>
          <p className="mt-1 text-xl sm:text-2xl font-bold text-[var(--ui-text)] font-mono tabular-nums">
            {summaryQuery.isLoading ? '—' : summary?.absentCount ?? 0}
          </p>
          <p className="mt-0.5 text-xs text-[var(--ui-text-secondary)] font-mono tabular-nums">
            {summary?.unjustifiedAbsentCount ?? 0} non justifié(s) · {summary?.excusedCount ?? 0} justifié(s)
          </p>
        </div>

        <div className="px-5 py-3.5">
          <p className="text-[11px] font-mono uppercase tracking-[0.06em] text-[var(--ui-text-secondary)]">
            Présents pointés
          </p>
          <p className="mt-1 text-xl sm:text-2xl font-bold text-emerald-600 dark:text-emerald-400 font-mono tabular-nums">
            {summaryQuery.isLoading ? '—' : summary?.presentCount ?? 0}
          </p>
          <p className="mt-0.5 text-xs text-[var(--ui-text-secondary)] font-mono tabular-nums">
            sur {summary?.totalEnrolledStudents ?? 0} élève(s) inscrit(s)
          </p>
        </div>

        <div className="px-5 py-3.5">
          <p className="text-[11px] font-mono uppercase tracking-[0.06em] text-[var(--ui-text-secondary)]">
            Retards signalés
          </p>
          <p className="mt-1 text-xl sm:text-2xl font-bold text-[var(--ui-text)] font-mono tabular-nums">
            {summaryQuery.isLoading ? '—' : summary?.lateCount ?? 0}
          </p>
          <p className="mt-0.5 text-xs text-[var(--ui-text-secondary)]">Arrivées tardives enregistrées</p>
        </div>
      </div>

      {/* Filter bar */}
      <div className="px-5 py-3 border-b border-[var(--ui-border-subtle)] flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs font-medium text-[var(--ui-text)]">
          Liste nominative des absents ({filteredAbsentees.length})
        </span>
        <div className="flex items-center gap-1 p-0.5 bg-[var(--ui-surface-subtle)] border border-[var(--ui-border)] rounded-lg overflow-x-auto no-scrollbar max-w-full">
          {(
            [
              { id: 'all', label: `Tous (${allAbsentees.length})` },
              {
                id: 'unjustified',
                label: `Non justifiés (${summary?.unjustifiedAbsentCount ?? 0})`,
              },
              { id: 'justified', label: `Justifiés (${summary?.excusedCount ?? 0})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                statusFilter === tab.id
                  ? 'bg-[var(--ui-surface)] text-[var(--ui-text)] shadow-xs'
                  : 'text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {summaryQuery.isLoading ? (
        <div className="p-5">
          <TableSkeleton rows={4} cols={5} />
        </div>
      ) : summaryQuery.isError ? (
        <div className="p-5">
          <ErrorBanner
            message="Impossible de charger le suivi d’absentéisme."
            onRetry={() => summaryQuery.refetch()}
          />
        </div>
      ) : filteredAbsentees.length === 0 ? (
        <div className="p-5">
          <EmptyState
            icon={<ClipboardCheck className="w-5 h-5" />}
            title={
              summary && summary.recordedCount === 0
                ? 'Aucun appel enregistré pour cette date'
                : 'Aucun élève absent sur ce filtre'
            }
            description={
              summary && summary.recordedCount === 0
                ? 'Démarrez l’appel d’une classe pour calculer automatiquement le taux d’absentéisme en temps réel.'
                : 'Tous les élèves pointés correspondant aux filtres sont présents ou en règle.'
            }
            action={
              canWrite && openClasses.length > 0 ? (
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<ClipboardCheck className="w-3.5 h-3.5" />}
                  onClick={() => setRollDrawerOpen(true)}
                >
                  Faire l’appel d’une classe
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <>
          <ul className="md:hidden divide-y divide-[var(--ui-border-subtle)]">
            {filteredAbsentees.map((item) => (
              <li key={item.attendanceId} className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <Link
                      to={`/students?studentId=${item.studentId}`}
                      className="text-sm font-semibold text-[var(--ui-text)] hover:text-indigo-600 dark:hover:text-indigo-400 block truncate"
                    >
                      {item.lastName} {item.firstName}
                    </Link>
                    <p className="text-xs font-mono text-[var(--ui-text-secondary)]">
                      {item.matricule} · {item.className}
                    </p>
                  </div>
                  <Badge variant={item.isJustified || item.status === 'EXCUSED' ? 'success' : 'danger'}>
                    {item.isJustified || item.status === 'EXCUSED' ? 'Justifiée' : 'Non justifiée'}
                  </Badge>
                </div>

                {item.reason && (
                  <p className="text-xs text-[var(--ui-text-secondary)]">Motif : {item.reason}</p>
                )}

                {item.primaryGuardianPhone && (
                  <p className="text-xs text-[var(--ui-text-secondary)] inline-flex items-center gap-1.5 font-mono tabular-nums">
                    <Phone className="w-3 h-3 shrink-0" />
                    <span className="font-sans">{item.primaryGuardianName} ·</span>
                    {item.primaryGuardianPhone}
                  </p>
                )}

                {canWrite && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {!item.isJustified && (
                      <Button
                        variant="secondary"
                        size="sm"
                        className="flex-1"
                        onClick={() => {
                          setJustifyTarget(item);
                          setJustifyReason(item.reason || '');
                        }}
                      >
                        Justifier
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      className="flex-1 text-emerald-700 dark:text-emerald-300"
                      disabled={updateAttendanceMutation.isPending}
                      onClick={() =>
                        updateAttendanceMutation.mutate({
                          attendanceId: item.attendanceId,
                          status: 'PRESENT',
                          isJustified: false,
                        })
                      }
                    >
                      Arrivé présent
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setDeleteTarget(item)}
                      aria-label={`Supprimer le pointage de ${item.firstName} ${item.lastName}`}
                      className="text-red-600 dark:text-red-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--ui-border)] bg-[var(--ui-surface-subtle)]/70 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--ui-text-secondary)]">
                  <th className="py-3 px-5">Élève</th>
                  <th className="py-3 px-4">Classe</th>
                  <th className="py-3 px-4">Statut</th>
                  <th className="py-3 px-4">Motif</th>
                  <th className="py-3 px-4">Responsable à contacter</th>
                  {canWrite && <th className="py-3 px-5 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--ui-border-subtle)] text-[13px]">
                {filteredAbsentees.map((item) => (
                  <tr key={item.attendanceId} className="hover:bg-[var(--ui-surface-subtle)]/60 transition-colors">
                    <td className="py-3 px-5">
                      <Link
                        to={`/students?studentId=${item.studentId}`}
                        className="font-medium text-[var(--ui-text)] hover:text-indigo-600 dark:hover:text-indigo-400"
                      >
                        {item.lastName} {item.firstName}
                      </Link>
                      <p className="text-xs font-mono text-[var(--ui-text-secondary)]">{item.matricule}</p>
                    </td>
                    <td className="py-3 px-4 text-xs whitespace-nowrap">
                      <span className="font-medium text-[var(--ui-text)]">{item.className}</span>
                      <span className="text-[var(--ui-text-secondary)]"> · {item.levelName}</span>
                    </td>
                    <td className="py-3 px-4 text-xs whitespace-nowrap">
                      {item.isJustified || item.status === 'EXCUSED' ? (
                        <Badge variant="success" icon={<CheckCircle2 className="w-3 h-3" />}>
                          Absence justifiée
                        </Badge>
                      ) : (
                        <Badge variant="danger" icon={<AlertCircle className="w-3 h-3" />}>
                          Non justifiée
                        </Badge>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs text-[var(--ui-text-secondary)] max-w-xs truncate">
                      {item.reason || '—'}
                    </td>
                    <td className="py-3 px-4 text-xs">
                      {item.primaryGuardianPhone ? (
                        <div>
                          <p className="font-medium text-[var(--ui-text)]">{item.primaryGuardianName}</p>
                          <p className="font-mono text-[var(--ui-text-secondary)] tabular-nums inline-flex items-center gap-1">
                            <Phone className="w-3 h-3" />
                            {item.primaryGuardianPhone}
                          </p>
                        </div>
                      ) : (
                        <span className="text-[var(--ui-text-secondary)]">Non renseigné</span>
                      )}
                    </td>
                    {canWrite && (
                      <td className="py-3 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {!item.isJustified && (
                            <Button
                              variant="secondary"
                              size="xs"
                              onClick={() => {
                                setJustifyTarget(item);
                                setJustifyReason(item.reason || '');
                              }}
                            >
                              Justifier
                            </Button>
                          )}
                          <Button
                            variant="outline"
                            size="xs"
                            className="text-emerald-700 dark:text-emerald-300"
                            disabled={updateAttendanceMutation.isPending}
                            onClick={() =>
                              updateAttendanceMutation.mutate({
                                attendanceId: item.attendanceId,
                                status: 'PRESENT',
                                isJustified: false,
                              })
                            }
                          >
                            Arrivé présent
                          </Button>
                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() => setDeleteTarget(item)}
                            aria-label={`Supprimer le pointage de ${item.firstName} ${item.lastName}`}
                            className="text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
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
      )}

      {/* Roll Call Drawer */}
      <DetailDrawer
        open={rollDrawerOpen}
        onClose={() => setRollDrawerOpen(false)}
        title="Feuille d’appel en temps réel"
        subtitle={`Date du relevé : ${selectedDate}`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setRollDrawerOpen(false)}>
              Fermer
            </Button>
            <Button
              variant="primary"
              loading={saveRollMutation.isPending}
              disabled={!rollQuery.data || rollQuery.data.students.length === 0}
              onClick={() => saveRollMutation.mutate()}
            >
              Valider l’appel
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Classe" htmlFor="dash-roll-class">
              <Select
                id="dash-roll-class"
                value={rollClassId}
                onChange={(e) => setRollClassId(Number(e.target.value))}
              >
                {openClasses.length === 0 && <option value={0}>Aucune classe ouverte</option>}
                {openClasses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.enrolledCount} élèves)
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Date" htmlFor="dash-roll-date">
              <Input
                id="dash-roll-date"
                type="date"
                value={selectedDate}
                onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
                className="font-mono"
              />
            </FormField>
          </div>

          {rollQuery.isLoading ? (
            <TableSkeleton rows={5} cols={3} />
          ) : rollQuery.data && rollQuery.data.students.length === 0 ? (
            <EmptyState
              title="Aucun élève inscrit dans cette classe"
              description="Affectez d’abord des élèves depuis le module Élèves."
            />
          ) : (
            <div className="divide-y divide-[var(--ui-border-subtle)] border border-[var(--ui-border)] rounded-xl overflow-hidden">
              {rollQuery.data?.students.map((st) => {
                const draft = rollDraft[st.studentId] ?? { status: 'PRESENT', reason: '' };
                return (
                  <div key={st.studentId} className="p-3.5 space-y-2.5 bg-[var(--ui-surface)]">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-[var(--ui-text)]">
                          {st.lastName} {st.firstName}
                        </p>
                        <p className="text-xs font-mono text-[var(--ui-text-secondary)]">
                          {st.matricule}
                        </p>
                      </div>
                      <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 sm:gap-1">
                        {STATUS_BUTTONS.map((btn) => (
                          <button
                            key={btn.value}
                            type="button"
                            onClick={() =>
                              setRollDraft((prev) => ({
                                ...prev,
                                [st.studentId]: { ...draft, status: btn.value },
                              }))
                            }
                            className={`min-h-[36px] sm:min-h-0 px-2.5 py-1.5 sm:py-1 text-xs font-medium border rounded-md transition-colors cursor-pointer ${
                              draft.status === btn.value
                                ? btn.activeClass
                                : 'bg-[var(--ui-surface)] text-[var(--ui-text-secondary)] border-[var(--ui-border)] hover:bg-[var(--ui-surface-subtle)]'
                            }`}
                          >
                            {btn.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    {draft.status !== 'PRESENT' && (
                      <Input
                        controlSize="sm"
                        type="text"
                        value={draft.reason}
                        onChange={(e) =>
                          setRollDraft((prev) => ({
                            ...prev,
                            [st.studentId]: { ...draft, reason: e.target.value },
                          }))
                        }
                        placeholder="Motif ou observation (ex: Certificat médical, transport...)"
                      />
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </DetailDrawer>

      {/* Quick Justify Modal */}
      <Modal
        open={Boolean(justifyTarget)}
        onClose={() => setJustifyTarget(null)}
        size="md"
        title={
          justifyTarget
            ? `Justifier l’absence de ${justifyTarget.firstName} ${justifyTarget.lastName}`
            : 'Justifier une absence'
        }
        subtitle={justifyTarget ? `${justifyTarget.className} · ${selectedDate}` : undefined}
        footer={
          <>
            <Button variant="secondary" onClick={() => setJustifyTarget(null)}>
              Annuler
            </Button>
            <Button
              variant="primary"
              loading={updateAttendanceMutation.isPending}
              onClick={() =>
                justifyTarget &&
                updateAttendanceMutation.mutate({
                  attendanceId: justifyTarget.attendanceId,
                  status: 'EXCUSED',
                  isJustified: true,
                  reason: justifyReason.trim(),
                })
              }
            >
              Enregistrer le justificatif
            </Button>
          </>
        }
      >
        <FormField label="Motif du justificatif" htmlFor="dash-justify-reason">
          <Input
            id="dash-justify-reason"
            type="text"
            value={justifyReason}
            onChange={(e) => setJustifyReason(e.target.value)}
            leftIcon={<Clock className="w-3.5 h-3.5" />}
            placeholder="ex: Certificat médical, rendez-vous familial..."
          />
        </FormField>
      </Modal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={
          deleteTarget
            ? `Supprimer le pointage de ${deleteTarget.firstName} ${deleteTarget.lastName} ?`
            : 'Supprimer le pointage ?'
        }
        description={`Cette action effacera l’absence enregistrée pour le ${selectedDate} et recalculera automatiquement les statistiques de présence.`}
        confirmLabel="Supprimer le pointage"
        danger
        isPending={deleteAttendanceMutation.isPending}
        onConfirm={() => deleteTarget && deleteAttendanceMutation.mutate(deleteTarget.attendanceId)}
        onCancel={() => setDeleteTarget(null)}
      />
    </Card>
  );
}
