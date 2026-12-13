import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  Phone,
  Radio,
  RefreshCw,
  Search,
  Trash2,
  TrendingUp,
  UserCheck,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AppLayout } from '../../components/layout/AppLayout.tsx';
import {
  Avatar,
  Badge,
  Button,
  Card,
  ConfirmModal,
  DataTable,
  DetailDrawer,
  EmptyState,
  ErrorBanner,
  FormField,
  Input,
  Modal,
  Select,
  type DataTableColumn,
} from '../../components/ui/index.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useTheme } from '../../context/ThemeContext.tsx';
import { useToast } from '../../context/ToastContext.tsx';
import { initBackendBaseUrl, isTauri } from '../../lib/tauri.ts';
import { apiFetch, apiUrl, ApiClientError, getAccessToken } from '../../services/apiClient.ts';
import type {
  AcademicYearItem,
  AttendanceClassAnalyticsItem,
  AttendanceClassAnalyticsResponse,
  AttendanceStatus,
  AttendanceTrendPoint,
  ClassItem,
  ClassRollStudentItem,
  DailyAbsenteeItem,
  DailyAttendanceSummary,
  PaginatedResponse,
} from '../../types/api.ts';
import {
  ChartScrollContainer,
  ChartTooltipCard,
  getChartTheme,
} from '../dashboard/ChartPrimitives.tsx';

function getTodayDateString(): string {
  return new Date().toISOString().slice(0, 10);
}

function formatShortDate(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}`;
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const text = String(value ?? '');
  if (/[",\n;]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function exportAbsenteesToCsv(rows: DailyAbsenteeItem[], date: string) {
  const headers = [
    'Date',
    'Matricule',
    'Nom',
    'Prénom',
    'Classe',
    'Niveau',
    'Statut',
    'Justifié',
    'Motif',
    'Responsable',
    'Téléphone responsable',
  ];
  const lines = [
    headers.join(';'),
    ...rows.map((item) =>
      [
        date,
        item.matricule,
        item.lastName,
        item.firstName,
        item.className,
        item.levelName,
        item.status === 'EXCUSED' ? 'Excusé' : 'Absent',
        item.isJustified || item.status === 'EXCUSED' ? 'Oui' : 'Non',
        item.reason || '',
        item.primaryGuardianName || '',
        item.primaryGuardianPhone || '',
      ]
        .map(escapeCsvCell)
        .join(';')
    ),
  ];

  const blob = new Blob([`\uFEFF${lines.join('\n')}`], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `absences-${date}.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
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

const ATTENDANCE_SERIES = [
  { key: 'presentCount', label: 'Présents', color: '#16A34A' },
  { key: 'lateCount', label: 'Retards', color: '#F59E0B' },
  { key: 'excusedCount', label: 'Justifiés', color: '#2563EB' },
  { key: 'absentCount', label: 'Absents', color: '#DC2626' },
] as const;

export function AttendancePage() {
  const { hasPermission, profile } = useAuth();
  const { isDark, paletteOption } = useTheme();
  const toast = useToast();
  const queryClient = useQueryClient();

  const canRead = hasPermission('attendance:read') && hasPermission('students:read');
  const canWrite = hasPermission('attendance:write') && hasPermission('students:read');
  const canReadClasses = hasPermission('classes:read');
  const canReadAcademicYears = hasPermission('academic_years:read');

  const [selectedDate, setSelectedDate] = useState(getTodayDateString);
  const [classFilter, setClassFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'unjustified' | 'justified'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedKeys, setSelectedKeys] = useState<Array<string | number>>([]);
  const [streamConnected, setStreamConnected] = useState(false);

  const [analyticsDays, setAnalyticsDays] = useState<1 | 7 | 30>(7);
  const [analyticsYearId, setAnalyticsYearId] = useState<number | null>(null);
  const [chartView, setChartView] = useState<'classes' | 'trend'>('classes');

  const [rollDrawerOpen, setRollDrawerOpen] = useState(false);
  const [rollClassId, setRollClassId] = useState<number>(0);
  const [rollDraft, setRollDraft] = useState<
    Record<number, { status: AttendanceStatus; reason: string }>
  >({});

  const [justifyTarget, setJustifyTarget] = useState<DailyAbsenteeItem | null>(null);
  const [justifyReason, setJustifyReason] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<DailyAbsenteeItem | null>(null);

  const primaryAccent = isDark ? paletteOption.darkSwatch : paletteOption.swatch;
  const chartTheme = getChartTheme(isDark, primaryAccent);

  const classesQuery = useQuery({
    queryKey: ['classes', 'attendance-page'],
    queryFn: () => apiFetch<PaginatedResponse<ClassItem>>('/classes?limit=100'),
    enabled: canReadClasses,
  });

  const academicYearsQuery = useQuery({
    queryKey: ['academic-years', 'attendance-page'],
    queryFn: () => apiFetch<{ items: AcademicYearItem[] }>('/academic-years'),
    enabled: canReadAcademicYears,
  });

  const classes = classesQuery.data?.items ?? [];
  const openClasses = useMemo(
    () => classes.filter((c) => !c.isArchived && c.academicYearStatus !== 'CLOSED'),
    [classes]
  );

  const summaryParams = new URLSearchParams({ date: selectedDate });
  if (classFilter) summaryParams.set('classId', classFilter);

  const summaryQuery = useQuery({
    queryKey: ['attendance-daily', selectedDate, classFilter],
    queryFn: () =>
      apiFetch<DailyAttendanceSummary>(`/attendance/daily-summary?${summaryParams.toString()}`),
    enabled: canRead,
    refetchInterval: 30_000,
  });

  const analyticsQuery = useQuery({
    queryKey: ['attendance-page-analytics', analyticsDays, analyticsYearId],
    queryFn: () => {
      const params = new URLSearchParams({ days: String(analyticsDays) });
      if (analyticsYearId) {
        params.set('academicYearId', String(analyticsYearId));
      }
      return apiFetch<AttendanceClassAnalyticsResponse>(
        `/attendance/class-analytics?${params.toString()}`
      );
    },
    enabled: canRead && canReadClasses,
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
            const dataLine = frame.split('\n').find((l) => l.startsWith('data:'));
            if (!dataLine) continue;
            try {
              const payload = JSON.parse(dataLine.slice(5).trim()) as { type?: string };
              if (payload.type === 'attendance:updated') {
                queryClient.invalidateQueries({ queryKey: ['attendance-daily'] });
                queryClient.invalidateQueries({ queryKey: ['attendance-roll'] });
                queryClient.invalidateQueries({ queryKey: ['attendance-page-analytics'] });
                queryClient.invalidateQueries({ queryKey: ['dashboard-attendance-analytics'] });
                queryClient.invalidateQueries({ queryKey: ['header-attendance-alerts'] });
              }
            } catch {
              // Ignore malformed frames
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

  const invalidateAttendanceQueries = () => {
    queryClient.invalidateQueries({ queryKey: ['attendance-daily'] });
    queryClient.invalidateQueries({ queryKey: ['attendance-roll'] });
    queryClient.invalidateQueries({ queryKey: ['attendance-page-analytics'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard-attendance-analytics'] });
    queryClient.invalidateQueries({ queryKey: ['header-attendance-alerts'] });
  };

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
      invalidateAttendanceQueries();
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
      invalidateAttendanceQueries();
      setJustifyTarget(null);
      setJustifyReason('');
      toast.success('Statut de présence mis à jour.');
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Mise à jour refusée.');
    },
  });

  const bulkJustifyMutation = useMutation({
    mutationFn: async (items: DailyAbsenteeItem[]) => {
      const targets = items.filter((item) => !item.isJustified && item.status !== 'EXCUSED');
      await Promise.all(
        targets.map((item) =>
          apiFetch(`/attendance/${item.attendanceId}`, {
            method: 'PATCH',
            body: JSON.stringify({
              status: 'EXCUSED',
              isJustified: true,
              reason: item.reason || 'Absence justifiée',
            }),
          })
        )
      );
      return targets.length;
    },
    onSuccess: (count) => {
      invalidateAttendanceQueries();
      setSelectedKeys([]);
      toast.success(
        count > 0
          ? `${count} absence(s) marquée(s) comme justifiée(s).`
          : 'Toutes les absences sélectionnées étaient déjà justifiées.'
      );
    },
    onError: (err) => {
      toast.error(
        err instanceof ApiClientError ? err.message : 'Impossible de justifier la sélection.'
      );
    },
  });

  const deleteAttendanceMutation = useMutation({
    mutationFn: (attendanceId: number) =>
      apiFetch<void>(`/attendance/${attendanceId}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      invalidateAttendanceQueries();
      setDeleteTarget(null);
      toast.success('Pointage supprimé.');
    },
    onError: (err) => {
      setDeleteTarget(null);
      toast.error(err instanceof ApiClientError ? err.message : 'Suppression impossible.');
    },
  });

  const summary = summaryQuery.data;
  const allAbsentees = summary?.absentees ?? [];
  const filteredAbsentees = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allAbsentees.filter((item) => {
      if (statusFilter === 'unjustified' && (item.isJustified || item.status === 'EXCUSED')) {
        return false;
      }
      if (statusFilter === 'justified' && !item.isJustified && item.status !== 'EXCUSED') {
        return false;
      }
      if (!q) return true;
      return (
        `${item.firstName} ${item.lastName}`.toLowerCase().includes(q) ||
        item.matricule.toLowerCase().includes(q) ||
        item.className.toLowerCase().includes(q) ||
        (item.primaryGuardianName ?? '').toLowerCase().includes(q) ||
        (item.reason ?? '').toLowerCase().includes(q)
      );
    });
  }, [allAbsentees, statusFilter, searchQuery]);

  const analyticsData = analyticsQuery.data;
  const analyticsClasses = analyticsData?.classes ?? [];
  const analyticsTrend = useMemo(
    () =>
      (analyticsData?.trend ?? []).map((pt) => ({
        ...pt,
        shortDate: formatShortDate(pt.date),
      })),
    [analyticsData?.trend]
  );

  const attendanceRateToday = useMemo(() => {
    if (!summary || summary.recordedCount === 0) return null;
    const attended = summary.presentCount + summary.lateCount;
    return Number(((attended / summary.recordedCount) * 100).toFixed(1));
  }, [summary]);

  const columns = useMemo<DataTableColumn<DailyAbsenteeItem>[]>(() => {
    const cols: DataTableColumn<DailyAbsenteeItem>[] = [
      {
        key: 'student',
        header: 'Élève',
        sortValue: (row) => `${row.lastName} ${row.firstName}`,
        render: (row) => (
          <div className="flex items-center gap-3 min-w-0">
            <Avatar name={`${row.firstName} ${row.lastName}`} size="sm" />
            <div className="min-w-0">
              <Link
                to={`/students?studentId=${row.studentId}`}
                className="font-medium text-[var(--ui-text)] hover:text-indigo-600 dark:hover:text-indigo-400 truncate block"
              >
                {row.lastName} {row.firstName}
              </Link>
              <p className="text-xs font-mono text-[var(--ui-text-secondary)]">{row.matricule}</p>
            </div>
          </div>
        ),
      },
      {
        key: 'class',
        header: 'Classe',
        sortValue: (row) => row.className,
        render: (row) => (
          <div className="whitespace-nowrap">
            <span className="font-medium text-[var(--ui-text)]">{row.className}</span>
            <p className="text-xs text-[var(--ui-text-secondary)]">{row.levelName}</p>
          </div>
        ),
      },
      {
        key: 'status',
        header: 'Statut',
        sortValue: (row) => (row.isJustified || row.status === 'EXCUSED' ? 1 : 0),
        render: (row) =>
          row.isJustified || row.status === 'EXCUSED' ? (
            <Badge variant="success" icon={<CheckCircle2 className="w-3 h-3" />}>
              Justifiée
            </Badge>
          ) : (
            <Badge variant="danger" icon={<AlertCircle className="w-3 h-3" />}>
              Non justifiée
            </Badge>
          ),
      },
      {
        key: 'reason',
        header: 'Motif',
        sortValue: (row) => row.reason || '',
        render: (row) => (
          <span className="text-xs text-[var(--ui-text-secondary)] max-w-[220px] truncate block">
            {row.reason || 'Aucun motif précisé'}
          </span>
        ),
      },
      {
        key: 'guardian',
        header: 'Responsable légal',
        sortValue: (row) => row.primaryGuardianName || '',
        render: (row) =>
          row.primaryGuardianPhone ? (
            <div className="text-xs">
              <p className="font-medium text-[var(--ui-text)]">
                {row.primaryGuardianName || 'Responsable'}
              </p>
              <p className="font-mono tabular-nums text-[var(--ui-text-secondary)] inline-flex items-center gap-1 mt-0.5">
                <Phone className="w-3 h-3" />
                {row.primaryGuardianPhone}
              </p>
            </div>
          ) : (
            <span className="text-xs text-[var(--ui-text-secondary)]">Non renseigné</span>
          ),
      },
    ];

    if (canWrite) {
      cols.push({
        key: 'actions',
        header: 'Actions',
        align: 'right',
        render: (row) => (
          <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
            {!row.isJustified && row.status !== 'EXCUSED' && (
              <Button
                variant="secondary"
                size="xs"
                onClick={() => {
                  setJustifyTarget(row);
                  setJustifyReason(row.reason || '');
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
                  attendanceId: row.attendanceId,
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
              aria-label={`Supprimer le pointage de ${row.firstName} ${row.lastName}`}
              onClick={() => setDeleteTarget(row)}
              className="text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </Button>
          </div>
        ),
      });
    }

    return cols;
  }, [canWrite, updateAttendanceMutation]);

  const markAllPresentInRoll = () => {
    if (!rollQuery.data) return;
    const next: Record<number, { status: AttendanceStatus; reason: string }> = {};
    for (const st of rollQuery.data.students) {
      next[st.studentId] = { status: 'PRESENT', reason: '' };
    }
    setRollDraft(next);
  };

  return (
    <AppLayout
      title="Absences et retards"
      subtitle="Appel quotidien en temps réel, justification des absences et assiduité par classe"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={streamConnected ? 'success' : 'neutral'} icon={<Radio className="w-3 h-3" />}>
            {streamConnected ? 'Temps réel actif' : 'Actualisation auto'}
          </Badge>
          {filteredAbsentees.length > 0 && (
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Download className="w-3.5 h-3.5" />}
              onClick={() => exportAbsenteesToCsv(filteredAbsentees, selectedDate)}
            >
              Exporter CSV
            </Button>
          )}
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
      }
    >
      <div className="space-y-6">
        {!canRead ? (
          <ErrorBanner message="Permissions insuffisantes pour consulter les présences et les élèves." />
        ) : (
          <>
            {/* Daily KPI Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <Card className="p-5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-mono uppercase tracking-[0.06em] text-[var(--ui-text-secondary)]">
                    Assiduité du jour
                  </p>
                  <UserCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                </div>
                <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-[var(--ui-text)]">
                  {summaryQuery.isLoading
                    ? '—'
                    : attendanceRateToday !== null
                      ? `${attendanceRateToday.toFixed(1)} %`
                      : 'Non saisi'}
                </p>
                <p className="mt-1 text-xs text-[var(--ui-text-secondary)] font-mono tabular-nums">
                  {summary?.recordedCount ?? 0} / {summary?.totalEnrolledStudents ?? 0} pointés
                </p>
              </Card>

              <Card className="p-5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-mono uppercase tracking-[0.06em] text-[var(--ui-text-secondary)]">
                    Absents du jour
                  </p>
                  <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400" />
                </div>
                <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-[var(--ui-text)]">
                  {summaryQuery.isLoading ? '—' : summary?.absentCount ?? 0}
                </p>
                <p className="mt-1 text-xs text-[var(--ui-text-secondary)] font-mono tabular-nums">
                  {summary?.unjustifiedAbsentCount ?? 0} non justifié(s) ·{' '}
                  {summary?.excusedCount ?? 0} justifié(s)
                </p>
              </Card>

              <Card className="p-5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-mono uppercase tracking-[0.06em] text-[var(--ui-text-secondary)]">
                    Retards enregistrés
                  </p>
                  <Clock className="w-4 h-4 text-amber-500" />
                </div>
                <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-[var(--ui-text)]">
                  {summaryQuery.isLoading ? '—' : summary?.lateCount ?? 0}
                </p>
                <p className="mt-1 text-xs text-[var(--ui-text-secondary)]">
                  Arrivées tardives du {selectedDate}
                </p>
              </Card>

              <Card className="p-5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-mono uppercase tracking-[0.06em] text-[var(--ui-text-secondary)]">
                    Présents pointés
                  </p>
                  <CheckCircle2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                </div>
                <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                  {summaryQuery.isLoading ? '—' : summary?.presentCount ?? 0}
                </p>
                <p className="mt-1 text-xs text-[var(--ui-text-secondary)] font-mono tabular-nums">
                  {summary?.academicYearName ?? 'Année en cours'}
                </p>
              </Card>
            </div>

            {/* Daily Absentees Filter Toolbar + DataTable */}
            <div className="space-y-3">
              <Card className="p-4">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1">
                    <div className="sm:max-w-xs flex-1">
                      <Input
                        controlSize="sm"
                        type="search"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        leftIcon={<Search className="w-3.5 h-3.5" />}
                        placeholder="Rechercher élève, matricule, motif..."
                        aria-label="Rechercher dans la liste des absents"
                      />
                    </div>

                    <Input
                      controlSize="sm"
                      type="date"
                      aria-label="Date du relevé"
                      value={selectedDate}
                      onChange={(e) => {
                        if (e.target.value) {
                          setSelectedDate(e.target.value);
                          setSelectedKeys([]);
                        }
                      }}
                      className="sm:w-auto font-mono"
                    />

                    {canReadClasses && (
                      <Select
                        controlSize="sm"
                        aria-label="Filtrer par classe"
                        value={classFilter}
                        onChange={(e) => {
                          setClassFilter(e.target.value);
                          setSelectedKeys([]);
                        }}
                        className="sm:w-auto min-w-[170px]"
                      >
                        <option value="">Toutes les classes</option>
                        {openClasses.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </Select>
                    )}

                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => summaryQuery.refetch()}
                      aria-label="Actualiser les présences"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${summaryQuery.isFetching ? 'animate-spin' : ''}`}
                      />
                    </Button>
                  </div>

                  <div className="flex items-center gap-1 p-0.5 bg-[var(--ui-surface-subtle)] border border-[var(--ui-border)] rounded-lg overflow-x-auto no-scrollbar self-start lg:self-auto">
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
              </Card>

              {summaryQuery.isError ? (
                <ErrorBanner
                  message="Impossible de charger la liste des absences pour cette date."
                  onRetry={() => summaryQuery.refetch()}
                />
              ) : (
                <DataTable
                  rows={filteredAbsentees}
                  columns={columns}
                  getRowKey={(row) => row.attendanceId}
                  isLoading={summaryQuery.isLoading}
                  skeletonRows={5}
                  selectable
                  selectedKeys={selectedKeys}
                  onSelectedKeysChange={setSelectedKeys}
                  bulkActions={(selectedRows, clearSelection) => (
                    <>
                      <Button
                        variant="secondary"
                        size="xs"
                        leftIcon={<Download className="w-3.5 h-3.5" />}
                        onClick={() => exportAbsenteesToCsv(selectedRows, selectedDate)}
                      >
                        Exporter ({selectedRows.length})
                      </Button>
                      {canWrite && (
                        <Button
                          variant="primary"
                          size="xs"
                          loading={bulkJustifyMutation.isPending}
                          onClick={() => bulkJustifyMutation.mutate(selectedRows)}
                        >
                          Marquer justifiés
                        </Button>
                      )}
                      <Button variant="ghost" size="xs" onClick={clearSelection}>
                        Tout désélectionner
                      </Button>
                    </>
                  )}
                  emptyTitle={
                    summary && summary.recordedCount === 0
                      ? 'Aucun appel saisi pour cette date'
                      : 'Aucun absent correspondant aux filtres'
                  }
                  emptyDescription={
                    summary && summary.recordedCount === 0
                      ? 'Lancez la feuille d’appel d’une classe pour enregistrer les présences et absences du jour.'
                      : 'Tous les élèves correspondant aux critères sélectionnés sont présents ou en règle.'
                  }
                  emptyAction={
                    canWrite && openClasses.length > 0 ? (
                      <Button
                        variant="primary"
                        size="sm"
                        leftIcon={<ClipboardCheck className="w-3.5 h-3.5" />}
                        onClick={() => setRollDrawerOpen(true)}
                      >
                        Faire l’appel d’une classe
                      </Button>
                    ) : undefined
                  }
                  renderMobileCard={(row, { isSelected, toggleSelect }) => (
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={toggleSelect}
                            aria-label={`Sélectionner ${row.firstName} ${row.lastName}`}
                            className="mt-1 w-4 h-4 rounded border-[var(--ui-border)] accent-indigo-600 cursor-pointer"
                          />
                          <div className="min-w-0">
                            <Link
                              to={`/students?studentId=${row.studentId}`}
                              className="text-sm font-semibold text-[var(--ui-text)] hover:text-indigo-600 dark:hover:text-indigo-400 truncate block"
                            >
                              {row.lastName} {row.firstName}
                            </Link>
                            <p className="text-xs font-mono text-[var(--ui-text-secondary)]">
                              {row.matricule} · {row.className}
                            </p>
                          </div>
                        </div>
                        <Badge
                          variant={row.isJustified || row.status === 'EXCUSED' ? 'success' : 'danger'}
                        >
                          {row.isJustified || row.status === 'EXCUSED'
                            ? 'Justifiée'
                            : 'Non justifiée'}
                        </Badge>
                      </div>

                      {row.reason && (
                        <p className="text-xs text-[var(--ui-text-secondary)]">Motif : {row.reason}</p>
                      )}

                      {row.primaryGuardianPhone && (
                        <p className="text-xs text-[var(--ui-text-secondary)] inline-flex items-center gap-1.5 font-mono tabular-nums">
                          <Phone className="w-3 h-3 shrink-0" />
                          <span className="font-sans">{row.primaryGuardianName} ·</span>
                          {row.primaryGuardianPhone}
                        </p>
                      )}

                      {canWrite && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {!row.isJustified && row.status !== 'EXCUSED' && (
                            <Button
                              variant="secondary"
                              size="sm"
                              className="flex-1"
                              onClick={() => {
                                setJustifyTarget(row);
                                setJustifyReason(row.reason || '');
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
                                attendanceId: row.attendanceId,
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
                            onClick={() => setDeleteTarget(row)}
                            aria-label={`Supprimer le pointage de ${row.firstName} ${row.lastName}`}
                            className="text-red-600 dark:text-red-400"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      )}
                    </div>
                  )}
                />
              )}
            </div>

            {/* Period Analytics Section */}
            {canReadClasses && (
              <Card className="p-5 space-y-5">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <TrendingUp className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                      <h2 className="font-display text-[15px] font-semibold text-[var(--ui-text)]">
                        Analyse d’assiduité sur la période
                      </h2>
                    </div>
                    <p className="text-xs text-[var(--ui-text-secondary)] mt-0.5 font-mono tabular-nums">
                      {analyticsData?.academicYearName ?? 'Année en cours'} ·{' '}
                      {analyticsData?.totals.overallAttendanceRatePct !== null &&
                      analyticsData?.totals.overallAttendanceRatePct !== undefined
                        ? `${analyticsData.totals.overallAttendanceRatePct}% de présence globale`
                        : 'Aucune donnée sur la période'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {canReadAcademicYears && (academicYearsQuery.data?.items?.length ?? 0) > 0 && (
                      <Select
                        controlSize="sm"
                        aria-label="Année scolaire pour l'analyse"
                        value={analyticsYearId ?? ''}
                        onChange={(e) =>
                          setAnalyticsYearId(e.target.value ? Number(e.target.value) : null)
                        }
                        className="w-auto min-w-[165px]"
                      >
                        <option value="">Année active</option>
                        {academicYearsQuery.data?.items.map((y) => (
                          <option key={y.id} value={y.id}>
                            {y.name}
                          </option>
                        ))}
                      </Select>
                    )}

                    <div className="flex items-center gap-0.5 p-0.5 bg-[var(--ui-surface-subtle)] border border-[var(--ui-border)] rounded-lg">
                      {([1, 7, 30] as const).map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setAnalyticsDays(d)}
                          className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                            analyticsDays === d
                              ? 'bg-[var(--ui-surface)] text-[var(--ui-text)] shadow-xs'
                              : 'text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)]'
                          }`}
                        >
                          {d === 1 ? "Aujourd'hui" : `${d}j`}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-0.5 p-0.5 bg-[var(--ui-surface-subtle)] border border-[var(--ui-border)] rounded-lg">
                      <button
                        type="button"
                        onClick={() => setChartView('classes')}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                          chartView === 'classes'
                            ? 'bg-[var(--ui-surface)] text-[var(--ui-text)] shadow-xs'
                            : 'text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)]'
                        }`}
                      >
                        Par classe
                      </button>
                      <button
                        type="button"
                        onClick={() => setChartView('trend')}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                          chartView === 'trend'
                            ? 'bg-[var(--ui-surface)] text-[var(--ui-text)] shadow-xs'
                            : 'text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)]'
                        }`}
                      >
                        Évolution
                      </button>
                    </div>
                  </div>
                </div>

                {analyticsData && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--ui-border-subtle)] border border-[var(--ui-border)] bg-[var(--ui-surface-subtle)]/45 rounded-xl overflow-hidden">
                    {ATTENDANCE_SERIES.map((series) => {
                      const count = analyticsData.totals[series.key];
                      const total = analyticsData.totals.totalRecorded;
                      const pct = total > 0 ? Math.round((count / total) * 100) : 0;
                      return (
                        <div key={series.key} className="px-4 py-3">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="w-2 h-2 rounded-xs shrink-0"
                              style={{ backgroundColor: series.color }}
                              aria-hidden="true"
                            />
                            <span className="text-xs text-[var(--ui-text-secondary)]">
                              {series.label}
                            </span>
                          </div>
                          <div className="mt-1 flex items-baseline justify-between gap-2">
                            <span className="text-base font-bold font-mono tabular-nums text-[var(--ui-text)]">
                              {count}
                            </span>
                            <span className="text-xs font-mono tabular-nums text-[var(--ui-text-secondary)]">
                              {pct}%
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {analyticsQuery.isLoading ? (
                  <div className="h-64 bg-[var(--ui-surface-subtle)] rounded-xl animate-pulse border border-[var(--ui-border)]" />
                ) : analyticsQuery.isError ? (
                  <ErrorBanner
                    message="Impossible de charger les graphiques d’assiduité."
                    onRetry={() => analyticsQuery.refetch()}
                  />
                ) : (analyticsData?.totals.totalRecorded ?? 0) === 0 ? (
                  <EmptyState
                    title="Aucun pointage enregistré sur cette période"
                    description="Les graphiques d’assiduité se rempliront automatiquement dès le premier appel enregistré."
                  />
                ) : chartView === 'classes' ? (
                  <ChartScrollContainer itemCount={analyticsClasses.length} heightClassName="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={analyticsClasses}
                        margin={{ top: 8, right: 8, left: -18, bottom: 4 }}
                        barCategoryGap="24%"
                      >
                        <CartesianGrid
                          strokeDasharray="3 3"
                          stroke={chartTheme.grid}
                          vertical={false}
                        />
                        <XAxis
                          dataKey="className"
                          tick={{ fontSize: 11, fill: chartTheme.tick }}
                          axisLine={{ stroke: chartTheme.axis }}
                          tickLine={false}
                          interval={0}
                          angle={analyticsClasses.length > 5 ? -20 : 0}
                          textAnchor={analyticsClasses.length > 5 ? 'end' : 'middle'}
                          height={analyticsClasses.length > 5 ? 44 : 28}
                        />
                        <YAxis
                          allowDecimals={false}
                          tick={{ fontSize: 11, fill: chartTheme.tick }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip
                          cursor={{ fill: chartTheme.cursor }}
                          content={({ active, payload }) => {
                            if (!active || !payload?.length) return null;
                            const row = payload[0]?.payload as
                              | AttendanceClassAnalyticsItem
                              | undefined;
                            if (!row) return null;
                            return (
                              <ChartTooltipCard
                                title={row.className}
                                subtitle={row.levelName}
                                rows={ATTENDANCE_SERIES.map((s) => ({
                                  label: s.label,
                                  value: String(row[s.key]),
                                  color: s.color,
                                }))}
                                footer={{
                                  label: 'Assiduité',
                                  value:
                                    row.attendanceRatePct !== null
                                      ? `${row.attendanceRatePct}%`
                                      : 'Non saisi',
                                }}
                              />
                            );
                          }}
                        />
                        {ATTENDANCE_SERIES.map((series, idx) => (
                          <Bar
                            key={series.key}
                            dataKey={series.key}
                            name={series.label}
                            stackId="att"
                            fill={series.color}
                            maxBarSize={38}
                            radius={
                              idx === ATTENDANCE_SERIES.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]
                            }
                          />
                        ))}
                      </BarChart>
                    </ResponsiveContainer>
                  </ChartScrollContainer>
                ) : (
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart
                        data={analyticsTrend}
                        margin={{ top: 10, right: 12, left: -14, bottom: 4 }}
                      >
                        <defs>
                          <linearGradient id="attendancePageGradient" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#16A34A" stopOpacity={0.28} />
                            <stop offset="95%" stopColor="#16A34A" stopOpacity={0.02} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid
                          strokeDasharray="3 3"
                          stroke={chartTheme.grid}
                          vertical={false}
                        />
                        <XAxis
                          dataKey="shortDate"
                          tick={{ fontSize: 11, fill: chartTheme.tick }}
                          axisLine={{ stroke: chartTheme.axis }}
                          tickLine={false}
                        />
                        <YAxis
                          domain={[0, 100]}
                          unit="%"
                          tick={{ fontSize: 11, fill: chartTheme.tick }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <ReferenceLine
                          y={90}
                          stroke="#F59E0B"
                          strokeDasharray="4 4"
                          strokeWidth={1.5}
                        />
                        <Tooltip
                          cursor={{
                            stroke: chartTheme.axis,
                            strokeWidth: 1,
                            strokeDasharray: '3 3',
                          }}
                          content={({ active, payload }) => {
                            if (!active || !payload?.length) return null;
                            const pt = payload[0]?.payload as
                              | (AttendanceTrendPoint & { shortDate: string })
                              | undefined;
                            if (!pt) return null;
                            return (
                              <ChartTooltipCard
                                title={`Appel du ${pt.date}`}
                                rows={[
                                  {
                                    label: 'Présents',
                                    value: String(pt.presentCount),
                                    color: '#16A34A',
                                  },
                                  { label: 'Retards', value: String(pt.lateCount), color: '#F59E0B' },
                                  {
                                    label: 'Justifiés',
                                    value: String(pt.excusedCount),
                                    color: '#2563EB',
                                  },
                                  { label: 'Absents', value: String(pt.absentCount), color: '#DC2626' },
                                ]}
                                footer={{
                                  label: 'Taux de présence',
                                  value:
                                    pt.attendanceRatePct !== null
                                      ? `${pt.attendanceRatePct}%`
                                      : 'Aucun appel',
                                }}
                              />
                            );
                          }}
                        />
                        <Area
                          type="monotone"
                          dataKey="attendanceRatePct"
                          name="Taux de présence (%)"
                          stroke="#16A34A"
                          strokeWidth={2.5}
                          fill="url(#attendancePageGradient)"
                          connectNulls
                          dot={{ r: 3, fill: '#16A34A', strokeWidth: 1.5, stroke: chartTheme.cardBg }}
                          activeDot={{
                            r: 5,
                            fill: '#16A34A',
                            strokeWidth: 2,
                            stroke: chartTheme.cardBg,
                          }}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </Card>
            )}
          </>
        )}
      </div>

      {/* Roll Call Drawer */}
      <DetailDrawer
        open={rollDrawerOpen}
        onClose={() => setRollDrawerOpen(false)}
        title="Feuille d’appel de classe"
        subtitle={`Relevé du ${selectedDate}`}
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
            <FormField label="Classe" htmlFor="att-roll-class">
              <Select
                id="att-roll-class"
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
            <FormField label="Date de l’appel" htmlFor="att-roll-date">
              <Input
                id="att-roll-date"
                type="date"
                value={selectedDate}
                onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
                className="font-mono"
              />
            </FormField>
          </div>

          {rollQuery.data && rollQuery.data.students.length > 0 && (
            <div className="flex items-center justify-between gap-2 px-3 py-2 bg-[var(--ui-surface-subtle)] border border-[var(--ui-border)] rounded-lg">
              <span className="text-xs text-[var(--ui-text-secondary)] font-mono tabular-nums">
                {rollQuery.data.students.length} élève(s) inscrit(s)
              </span>
              <Button variant="ghost" size="xs" onClick={markAllPresentInRoll}>
                Tout marquer présent
              </Button>
            </div>
          )}

          {rollQuery.isLoading ? (
            <div className="space-y-2.5">
              {Array.from({ length: 5 }).map((_, i) => (
                <div
                  key={i}
                  className="h-16 bg-[var(--ui-surface-subtle)] border border-[var(--ui-border)] rounded-xl animate-pulse"
                />
              ))}
            </div>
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
                        placeholder="Motif ou observation (certificat médical, retard bus...)"
                      />
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </DetailDrawer>

      {/* Justify Modal */}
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
        <FormField label="Motif du justificatif" htmlFor="att-justify-reason">
          <Input
            id="att-justify-reason"
            type="text"
            value={justifyReason}
            onChange={(e) => setJustifyReason(e.target.value)}
            leftIcon={<Clock className="w-3.5 h-3.5" />}
            placeholder="ex: Certificat médical, convocation administrative..."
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
        description={`Cette action effacera l’absence enregistrée pour le ${selectedDate} et recalculera automatiquement les indicateurs.`}
        confirmLabel="Supprimer le pointage"
        danger
        isPending={deleteAttendanceMutation.isPending}
        onConfirm={() => deleteTarget && deleteAttendanceMutation.mutate(deleteTarget.attendanceId)}
        onCancel={() => setDeleteTarget(null)}
      />
    </AppLayout>
  );
}
