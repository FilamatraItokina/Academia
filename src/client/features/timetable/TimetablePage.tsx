import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Building2,
  CalendarClock,
  CheckCircle2,
  Clock,
  Copy,
  Edit3,
  Layers,
  Plus,
  Printer,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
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
import type {
  AcademicYearItem,
  ClassItem,
  ClassroomItem,
  ClassroomTimetableResponse,
  ClassTimetableResponse,
  MyTimetableResponse,
  PaginatedResponse,
  SlotType,
  TeacherItem,
  TeacherTimetableResponse,
  TimetableSlotItem,
} from '../../types/api.ts';

const DAYS = [
  { value: 1, label: 'Lundi', short: 'Lun' },
  { value: 2, label: 'Mardi', short: 'Mar' },
  { value: 3, label: 'Mercredi', short: 'Mer' },
  { value: 4, label: 'Jeudi', short: 'Jeu' },
  { value: 5, label: 'Vendredi', short: 'Ven' },
  { value: 6, label: 'Samedi', short: 'Sam' },
] as const;

const SLOT_TYPE_LABELS: Record<SlotType, string> = {
  COURSE: 'Cours',
  LAB: 'TP / Labo',
  TUTORIAL: 'TD',
  EXAM_PREP: 'Révision',
};

const GRID_START_HOUR = 7;
const GRID_END_HOUR = 19;
const HOUR_HEIGHT_PX = 62;

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
  return h * 60 + m;
}

function addMinutesToTime(hhmm: string, deltaMinutes: number): string {
  const total = Math.min(20 * 60 + 30, Math.max(6 * 60, toMinutes(hhmm) + deltaMinutes));
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function formatHours(hours: number): string {
  const rounded = Math.round(hours * 100) / 100;
  return Number.isInteger(rounded) ? `${rounded}h` : `${rounded.toFixed(1).replace('.0', '')}h`;
}

function getDepartmentPalette(department: string): {
  card: string;
  accent: string;
  codeText: string;
} {
  const norm = department.toLowerCase();
  if (norm.includes('science') && !norm.includes('humaine')) {
    return {
      card: 'bg-indigo-50/90 dark:bg-indigo-950/55 border-indigo-200/80 dark:border-indigo-800/70 hover:border-indigo-400 dark:hover:border-indigo-600',
      accent: 'bg-indigo-600 dark:bg-indigo-400',
      codeText: 'text-indigo-700 dark:text-indigo-300',
    };
  }
  if (norm.includes('lettre') || norm.includes('langue')) {
    return {
      card: 'bg-emerald-50/90 dark:bg-emerald-950/50 border-emerald-200/80 dark:border-emerald-800/70 hover:border-emerald-400 dark:hover:border-emerald-600',
      accent: 'bg-emerald-600 dark:bg-emerald-400',
      codeText: 'text-emerald-700 dark:text-emerald-300',
    };
  }
  if (norm.includes('humaine') || norm.includes('histoire') || norm.includes('philo')) {
    return {
      card: 'bg-amber-50/90 dark:bg-amber-950/45 border-amber-200/80 dark:border-amber-800/70 hover:border-amber-400 dark:hover:border-amber-600',
      accent: 'bg-amber-600 dark:bg-amber-400',
      codeText: 'text-amber-700 dark:text-amber-300',
    };
  }
  if (norm.includes('art') || norm.includes('sport') || norm.includes('eps')) {
    return {
      card: 'bg-rose-50/90 dark:bg-rose-950/45 border-rose-200/80 dark:border-rose-800/70 hover:border-rose-400 dark:hover:border-rose-600',
      accent: 'bg-rose-600 dark:bg-rose-400',
      codeText: 'text-rose-700 dark:text-rose-300',
    };
  }
  if (norm.includes('tech') || norm.includes('info')) {
    return {
      card: 'bg-sky-50/90 dark:bg-sky-950/50 border-sky-200/80 dark:border-sky-800/70 hover:border-sky-400 dark:hover:border-sky-600',
      accent: 'bg-sky-600 dark:bg-sky-400',
      codeText: 'text-sky-700 dark:text-sky-300',
    };
  }
  return {
    card: 'bg-[var(--ui-surface-subtle)] border-[var(--ui-border)] hover:border-[var(--ui-accent)]/60',
    accent: 'bg-[var(--ui-text-secondary)]',
    codeText: 'text-[var(--ui-text-secondary)]',
  };
}

export function TimetablePage() {
  const { profile } = useAuth();
  const roleCodes = profile?.roles.map((r) => r.code) ?? [];
  const isStaffOrTeacher = roleCodes.some((c) =>
    ['ADMIN', 'PRINCIPAL', 'SECRETARY', 'TEACHER', 'SUPERVISOR'].includes(c)
  );

  if (!isStaffOrTeacher) {
    return <StudentParentTimetableView />;
  }

  return <StaffTimetableView />;
}

interface WeeklyGridProps {
  slots: TimetableSlotItem[];
  perspective: 'class' | 'teacher' | 'classroom';
  canManage?: boolean;
  onSelectSlot?: (slot: TimetableSlotItem) => void;
  onEmptyCellClick?: (dayOfWeek: number, startTime: string) => void;
}

function WeeklyScheduleGrid({
  slots,
  perspective,
  canManage = false,
  onSelectSlot,
  onEmptyCellClick,
}: WeeklyGridProps) {
  const [mobileDay, setMobileDay] = useState<number>(() => {
    const today = new Date().getDay();
    return today >= 1 && today <= 6 ? today : 1;
  });

  const hours = useMemo(() => {
    const list: number[] = [];
    for (let h = GRID_START_HOUR; h < GRID_END_HOUR; h += 1) {
      list.push(h);
    }
    return list;
  }, []);

  const totalHeightPx = hours.length * HOUR_HEIGHT_PX;

  const slotsByDay = useMemo(() => {
    const map = new Map<number, TimetableSlotItem[]>();
    for (const d of DAYS) map.set(d.value, []);
    for (const s of slots) {
      const list = map.get(s.dayOfWeek) ?? [];
      list.push(s);
      map.set(s.dayOfWeek, list);
    }
    return map;
  }, [slots]);

  const mobileDaySlots = slotsByDay.get(mobileDay) ?? [];

  return (
    <div className="space-y-4">
      <div className="lg:hidden space-y-3">
        <div className="grid grid-cols-6 gap-1.5 bg-[var(--ui-surface-subtle)] p-1.5 rounded-[var(--radius-lg)] border border-[var(--ui-border)]">
          {DAYS.map((day) => {
            const count = slotsByDay.get(day.value)?.length ?? 0;
            const active = mobileDay === day.value;
            return (
              <button
                key={day.value}
                type="button"
                onClick={() => setMobileDay(day.value)}
                className={`min-h-[44px] flex flex-col items-center justify-center rounded-[var(--radius-md)] text-xs font-medium transition-all cursor-pointer ${
                  active
                    ? 'bg-[var(--ui-accent)] text-white shadow-xs'
                    : 'text-[var(--ui-text-secondary)] hover:bg-[var(--ui-surface)]'
                }`}
              >
                <span>{day.short}</span>
                <span
                  className={`text-[10px] font-mono tabular-nums ${
                    active ? 'text-white/80' : 'text-[var(--ui-text-secondary)]/70'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="space-y-2.5">
          {mobileDaySlots.length === 0 ? (
            <div className="rounded-[var(--radius-lg)] border border-dashed border-[var(--ui-border)] bg-[var(--ui-surface)] p-6 text-center">
              <p className="text-sm text-[var(--ui-text-secondary)]">
                Aucun cours planifié le {DAYS.find((d) => d.value === mobileDay)?.label.toLowerCase()}.
              </p>
              {canManage && onEmptyCellClick && (
                <Button
                  size="sm"
                  className="mt-3"
                  leftIcon={<Plus className="w-3.5 h-3.5" />}
                  onClick={() => onEmptyCellClick(mobileDay, '08:00')}
                >
                  Ajouter un créneau
                </Button>
              )}
            </div>
          ) : (
            mobileDaySlots.map((slot) => {
              const palette = getDepartmentPalette(slot.subjectDepartment);
              return (
                <button
                  key={slot.id}
                  type="button"
                  onClick={() => onSelectSlot?.(slot)}
                  className={`w-full text-left rounded-[var(--radius-md)] border p-3.5 transition-all cursor-pointer ${palette.card}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className={`w-1.5 h-4 rounded-full shrink-0 ${palette.accent}`} />
                      <span className="font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {slot.startTime} – {slot.endTime}
                      </span>
                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        • {SLOT_TYPE_LABELS[slot.slotType]}
                      </span>
                    </div>
                    <span className={`text-[11px] font-mono font-bold shrink-0 ${palette.codeText}`}>
                      {slot.subjectCode}
                    </span>
                  </div>

                  <p className="mt-1.5 text-sm font-semibold text-slate-900 dark:text-white">
                    {slot.subjectName}
                  </p>

                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
                    {perspective !== 'class' && (
                      <span className="inline-flex items-center gap-1">
                        <Layers className="w-3.5 h-3.5 text-slate-400" />
                        {slot.className}
                      </span>
                    )}
                    {perspective !== 'teacher' && (
                      <span className="inline-flex items-center gap-1">
                        <UserCheck className="w-3.5 h-3.5 text-slate-400" />
                        {slot.teacherFullName ?? 'Enseignant non affecté'}
                      </span>
                    )}
                    {perspective !== 'classroom' && slot.effectiveClassroomName && (
                      <span className="inline-flex items-center gap-1">
                        <Building2 className="w-3.5 h-3.5 text-slate-400" />
                        {slot.effectiveClassroomCode
                          ? `${slot.effectiveClassroomCode} — ${slot.effectiveClassroomName}`
                          : slot.effectiveClassroomName}
                      </span>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      <div className="hidden lg:block rounded-[var(--radius-lg)] border border-[var(--ui-border)] bg-[var(--ui-surface)] overflow-hidden shadow-xs">
        <div className="grid grid-cols-[68px_repeat(6,minmax(0,1fr))] border-b border-[var(--ui-border)] bg-[var(--ui-surface-subtle)]">
          <div className="px-2 py-3 text-[10px] font-mono uppercase tracking-wider text-[var(--ui-text-secondary)] flex items-center justify-center border-r border-[var(--ui-border)]">
            Heure
          </div>
          {DAYS.map((day) => {
            const count = slotsByDay.get(day.value)?.length ?? 0;
            return (
              <div
                key={day.value}
                className="px-3 py-3 border-r last:border-r-0 border-[var(--ui-border)] flex items-center justify-between"
              >
                <span className="text-xs font-semibold text-[var(--ui-text)]">{day.label}</span>
                <span className="text-[11px] font-mono tabular-nums text-[var(--ui-text-secondary)]">
                  {count}
                </span>
              </div>
            );
          })}
        </div>

        <div
          className="grid grid-cols-[68px_repeat(6,minmax(0,1fr))] relative"
          style={{ height: `${totalHeightPx}px` }}
        >
          <div className="relative border-r border-[var(--ui-border)] bg-[var(--ui-surface-subtle)]/60">
            {hours.map((hour, idx) => (
              <div
                key={hour}
                className="absolute inset-x-0 border-b border-[var(--ui-border-subtle)] flex items-start justify-center pt-1.5"
                style={{ top: `${idx * HOUR_HEIGHT_PX}px`, height: `${HOUR_HEIGHT_PX}px` }}
              >
                <span className="text-[11px] font-mono tabular-nums text-[var(--ui-text-secondary)]">
                  {`${String(hour).padStart(2, '0')}:00`}
                </span>
              </div>
            ))}
          </div>

          {DAYS.map((day) => {
            const daySlots = slotsByDay.get(day.value) ?? [];
            return (
              <div
                key={day.value}
                className="relative border-r last:border-r-0 border-[var(--ui-border)]"
              >
                {hours.map((hour, idx) => {
                  const hhmm = `${String(hour).padStart(2, '0')}:00`;
                  return (
                    <div
                      key={hour}
                      onClick={() => {
                        if (canManage && onEmptyCellClick) {
                          onEmptyCellClick(day.value, hhmm);
                        }
                      }}
                      title={
                        canManage
                          ? `Cliquer pour ajouter un cours le ${day.label} à ${hhmm}`
                          : undefined
                      }
                      className={`absolute inset-x-0 border-b border-[var(--ui-border-subtle)] transition-colors ${
                        canManage ? 'hover:bg-[var(--ui-accent-soft)]/70 cursor-pointer group' : ''
                      }`}
                      style={{ top: `${idx * HOUR_HEIGHT_PX}px`, height: `${HOUR_HEIGHT_PX}px` }}
                    >
                      {canManage && (
                        <span className="opacity-0 group-hover:opacity-100 transition-opacity absolute right-1.5 top-1 text-[10px] font-mono text-[var(--ui-accent)]">
                          + {hhmm}
                        </span>
                      )}
                    </div>
                  );
                })}

                {daySlots.map((slot) => {
                  const startMin = Math.max(GRID_START_HOUR * 60, toMinutes(slot.startTime));
                  const endMin = Math.min(GRID_END_HOUR * 60, toMinutes(slot.endTime));
                  const topPx = ((startMin - GRID_START_HOUR * 60) / 60) * HOUR_HEIGHT_PX + 2;
                  const rawHeight = ((endMin - startMin) / 60) * HOUR_HEIGHT_PX - 4;
                  const heightPx = Math.max(36, rawHeight);
                  const isCompact = heightPx < 58;
                  const palette = getDepartmentPalette(slot.subjectDepartment);

                  return (
                    <button
                      key={slot.id}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectSlot?.(slot);
                      }}
                      style={{ top: `${topPx}px`, height: `${heightPx}px` }}
                      className={`absolute left-1 right-1 rounded-[var(--radius-md)] border px-2 py-1.5 text-left transition-all overflow-hidden flex flex-col justify-between shadow-xs z-10 cursor-pointer ${palette.card}`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-mono text-[10px] font-semibold tabular-nums text-slate-600 dark:text-slate-300 truncate">
                            {slot.startTime}–{slot.endTime}
                          </span>
                          <span className={`text-[10px] font-mono font-bold shrink-0 ${palette.codeText}`}>
                            {slot.subjectCode}
                          </span>
                        </div>
                        <p className="text-[12px] font-semibold text-slate-900 dark:text-white leading-tight truncate mt-0.5">
                          {slot.subjectName}
                        </p>
                      </div>

                      {!isCompact && (
                        <div className="flex items-center justify-between gap-1 text-[10.5px] text-slate-600 dark:text-slate-300 truncate">
                          <span className="truncate">
                            {perspective === 'teacher'
                              ? slot.className
                              : perspective === 'classroom'
                                ? `${slot.className}${slot.teacherFullName ? ` · ${slot.teacherFullName}` : ''}`
                                : slot.teacherFullName ?? 'Prof. à affecter'}
                          </span>
                          {perspective !== 'classroom' && slot.effectiveClassroomCode && (
                            <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 shrink-0">
                              {slot.effectiveClassroomCode}
                            </span>
                          )}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function StaffTimetableView() {
  const { profile, hasPermission } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();

  const roleCodes = profile?.roles.map((r) => r.code) ?? [];
  const canManage = hasPermission('timetables:manage');
  const isTeacherRole = roleCodes.includes('TEACHER');
  const canReadClasses = hasPermission('classes:read');
  const canReadTeachers = hasPermission('teachers:read');
  const canReadYears = hasPermission('academic_years:read');

  const [mode, setMode] = useState<'class' | 'teacher' | 'classroom' | 'mine'>(() => {
    if (isTeacherRole && !canManage) return 'mine';
    if (canReadClasses) return 'class';
    return 'mine';
  });

  const [selectedYearId, setSelectedYearId] = useState<number>(0);
  const [selectedClassId, setSelectedClassId] = useState<number>(0);
  const [selectedTeacherId, setSelectedTeacherId] = useState<number>(0);
  const [selectedClassroomId, setSelectedClassroomId] = useState<number>(0);

  const [slotModalOpen, setSlotModalOpen] = useState(false);
  const [editingSlot, setEditingSlot] = useState<TimetableSlotItem | null>(null);
  const [slotError, setSlotError] = useState<string | null>(null);
  const [formClassSubjectId, setFormClassSubjectId] = useState<number>(0);
  const [formClassroomId, setFormClassroomId] = useState<string>('');
  const [formDayOfWeek, setFormDayOfWeek] = useState<number>(1);
  const [formStartTime, setFormStartTime] = useState<string>('08:00');
  const [formEndTime, setFormEndTime] = useState<string>('10:00');
  const [formSlotType, setFormSlotType] = useState<SlotType>('COURSE');
  const [formNotes, setFormNotes] = useState<string>('');

  const [copyModalOpen, setCopyModalOpen] = useState(false);
  const [copySourceClassId, setCopySourceClassId] = useState<number>(0);
  const [copyReplaceExisting, setCopyReplaceExisting] = useState<boolean>(false);
  const [deleteSlotTarget, setDeleteSlotTarget] = useState<TimetableSlotItem | null>(null);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);

  const [inspectSlot, setInspectSlot] = useState<TimetableSlotItem | null>(null);

  const yearsQuery = useQuery({
    queryKey: ['academic-years'],
    queryFn: () => apiFetch<{ items: AcademicYearItem[] }>('/academic-years'),
    enabled: canReadYears,
  });

  const years = yearsQuery.data?.items ?? [];

  useEffect(() => {
    if (selectedYearId === 0 && years.length > 0) {
      const active = years.find((y) => y.status === 'ACTIVE') ?? years[0];
      setSelectedYearId(active.id);
    }
  }, [years, selectedYearId]);

  const classesQuery = useQuery({
    queryKey: ['timetable-classes', selectedYearId],
    queryFn: () => {
      const qs = selectedYearId > 0 ? `&academicYearId=${selectedYearId}` : '';
      return apiFetch<PaginatedResponse<ClassItem>>(`/classes?limit=100${qs}`);
    },
    enabled: canReadClasses,
  });

  const classes = classesQuery.data?.items ?? [];

  useEffect(() => {
    if (classes.length > 0 && !classes.some((c) => c.id === selectedClassId)) {
      setSelectedClassId(classes[0].id);
    } else if (classes.length === 0) {
      setSelectedClassId(0);
    }
  }, [classes, selectedClassId]);

  const teachersQuery = useQuery({
    queryKey: ['timetable-teachers'],
    queryFn: () => apiFetch<PaginatedResponse<TeacherItem>>('/teachers?limit=100&isActive=true'),
    enabled: canReadTeachers && (mode === 'teacher' || canManage),
  });

  const teachersList = teachersQuery.data?.items ?? [];

  useEffect(() => {
    if (teachersList.length > 0 && !teachersList.some((t) => t.id === selectedTeacherId)) {
      setSelectedTeacherId(teachersList[0].id);
    }
  }, [teachersList, selectedTeacherId]);

  const classroomsQuery = useQuery({
    queryKey: ['classrooms'],
    queryFn: () => apiFetch<{ items: ClassroomItem[] }>('/classes/classrooms'),
    enabled: canReadClasses,
  });

  const classroomsList = (classroomsQuery.data?.items ?? []).filter((r) => r.isActive);

  useEffect(() => {
    if (classroomsList.length > 0 && !classroomsList.some((r) => r.id === selectedClassroomId)) {
      setSelectedClassroomId(classroomsList[0].id);
    }
  }, [classroomsList, selectedClassroomId]);

  const classTimetableQuery = useQuery({
    queryKey: ['timetable-class', selectedClassId],
    queryFn: () => apiFetch<ClassTimetableResponse>(`/timetable/classes/${selectedClassId}`),
    enabled: mode === 'class' && selectedClassId > 0,
  });

  const teacherTimetableQuery = useQuery({
    queryKey: ['timetable-teacher', selectedTeacherId, selectedYearId],
    queryFn: () => {
      const yr = selectedYearId > 0 ? `&academicYearId=${selectedYearId}` : '';
      return apiFetch<TeacherTimetableResponse>(
        `/timetable/teacher?teacherId=${selectedTeacherId}${yr}`
      );
    },
    enabled: mode === 'teacher' && selectedTeacherId > 0,
  });

  const classroomTimetableQuery = useQuery({
    queryKey: ['timetable-classroom', selectedClassroomId, selectedYearId],
    queryFn: () => {
      const yr = selectedYearId > 0 ? `&academicYearId=${selectedYearId}` : '';
      return apiFetch<ClassroomTimetableResponse>(
        `/timetable/classroom?classroomId=${selectedClassroomId}${yr}`
      );
    },
    enabled: mode === 'classroom' && selectedClassroomId > 0,
  });

  const myTimetableQuery = useQuery({
    queryKey: ['timetable-my-schedule', selectedYearId],
    queryFn: () => {
      const yr = selectedYearId > 0 ? `?academicYearId=${selectedYearId}` : '';
      return apiFetch<MyTimetableResponse>(`/timetable/my-schedule${yr}`);
    },
    enabled: mode === 'mine',
  });

  const activeClassTimetable = classTimetableQuery.data;
  const isClosedYear = activeClassTimetable?.classInfo.academicYearStatus === 'CLOSED';
  const canEditCurrentClass =
    mode === 'class' && canManage && Boolean(activeClassTimetable) && !isClosedYear;

  const invalidateAllTimetables = () => {
    void queryClient.invalidateQueries({ queryKey: ['timetable-class'] });
    void queryClient.invalidateQueries({ queryKey: ['timetable-teacher'] });
    void queryClient.invalidateQueries({ queryKey: ['timetable-classroom'] });
    void queryClient.invalidateQueries({ queryKey: ['timetable-my-schedule'] });
  };

  const openCreateModal = (opts?: {
    dayOfWeek?: number;
    startTime?: string;
    classSubjectId?: number;
  }) => {
    if (!activeClassTimetable || activeClassTimetable.allocations.length === 0) {
      toast.error('Affectez d’abord des matières au programme de cette classe.');
      return;
    }
    const defaultAlloc =
      (opts?.classSubjectId
        ? activeClassTimetable.allocations.find((a) => a.classSubjectId === opts.classSubjectId)
        : undefined) ??
      activeClassTimetable.allocations.find((a) => a.remainingHours > 0) ??
      activeClassTimetable.allocations[0];

    const start = opts?.startTime ?? '08:00';
    const end = addMinutesToTime(start, 120);

    setEditingSlot(null);
    setSlotError(null);
    setFormClassSubjectId(defaultAlloc.classSubjectId);
    setFormClassroomId('');
    setFormDayOfWeek(opts?.dayOfWeek ?? 1);
    setFormStartTime(start);
    setFormEndTime(end);
    setFormSlotType('COURSE');
    setFormNotes('');
    setSlotModalOpen(true);
  };

  const openEditModal = (slot: TimetableSlotItem) => {
    setEditingSlot(slot);
    setSlotError(null);
    setFormClassSubjectId(slot.classSubjectId);
    setFormClassroomId(slot.classroomId !== null ? String(slot.classroomId) : '');
    setFormDayOfWeek(slot.dayOfWeek);
    setFormStartTime(slot.startTime);
    setFormEndTime(slot.endTime);
    setFormSlotType(slot.slotType);
    setFormNotes(slot.notes);
    setSlotModalOpen(true);
  };

  const saveSlotMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        classSubjectId: formClassSubjectId,
        classroomId: formClassroomId ? Number(formClassroomId) : null,
        dayOfWeek: formDayOfWeek,
        startTime: formStartTime,
        endTime: formEndTime,
        slotType: formSlotType,
        notes: formNotes.trim(),
      };
      if (editingSlot) {
        return apiFetch<TimetableSlotItem>(`/timetable/slots/${editingSlot.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      }
      return apiFetch<TimetableSlotItem>('/timetable/slots', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      toast.success(editingSlot ? 'Créneau mis à jour.' : 'Créneau planifié.');
      setSlotModalOpen(false);
      setSlotError(null);
      invalidateAllTimetables();
    },
    onError: (err) => {
      const msg =
        err instanceof ApiClientError ? err.message : 'Impossible d’enregistrer ce créneau.';
      setSlotError(msg);
      toast.error(msg);
    },
  });

  const deleteSlotMutation = useMutation({
    mutationFn: (id: number) =>
      apiFetch<void>(`/timetable/slots/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Créneau supprimé.');
      setDeleteSlotTarget(null);
      setSlotModalOpen(false);
      invalidateAllTimetables();
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Erreur lors de la suppression.');
    },
  });

  const copyTimetableMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ copiedCount: number; skippedCount: number; skippedReasons: string[] }>(
        `/timetable/classes/${selectedClassId}/copy-from`,
        {
          method: 'POST',
          body: JSON.stringify({
            sourceClassId: copySourceClassId,
            replaceExisting: copyReplaceExisting,
          }),
        }
      ),
    onSuccess: (res) => {
      setCopyModalOpen(false);
      if (res.skippedCount > 0) {
        toast.info(
          `${res.copiedCount} créneau(x) copié(s), ${res.skippedCount} ignoré(s) pour conflit ou matière absente.`
        );
      } else {
        toast.success(`${res.copiedCount} créneau(x) copié(s) avec succès.`);
      }
      invalidateAllTimetables();
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Erreur lors de la copie.');
    },
  });

  const clearClassMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ deletedCount: number }>(`/timetable/classes/${selectedClassId}/slots`, {
        method: 'DELETE',
      }),
    onSuccess: (res) => {
      setClearConfirmOpen(false);
      toast.success(`${res.deletedCount} créneau(x) supprimé(s).`);
      invalidateAllTimetables();
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Erreur lors de la réinitialisation.');
    },
  });

  const activeSlots =
    mode === 'class'
      ? activeClassTimetable?.slots ?? []
      : mode === 'teacher'
        ? teacherTimetableQuery.data?.slots ?? []
        : mode === 'classroom'
          ? classroomTimetableQuery.data?.slots ?? []
          : myTimetableQuery.data?.slots ?? [];

  const isLoadingActive =
    (mode === 'class' && (classesQuery.isLoading || classTimetableQuery.isLoading)) ||
    (mode === 'teacher' && (teachersQuery.isLoading || teacherTimetableQuery.isLoading)) ||
    (mode === 'classroom' && (classroomsQuery.isLoading || classroomTimetableQuery.isLoading)) ||
    (mode === 'mine' && myTimetableQuery.isLoading);

  const activeError =
    (mode === 'class' && classTimetableQuery.error) ||
    (mode === 'teacher' && teacherTimetableQuery.error) ||
    (mode === 'classroom' && classroomTimetableQuery.error) ||
    (mode === 'mine' && myTimetableQuery.error);

  const headerActions = (
    <div className="flex flex-wrap items-center gap-2.5 print:hidden">
      <div className="inline-flex flex-wrap items-center gap-1 bg-[var(--ui-surface-subtle)] p-1 rounded-[var(--radius-md)] border border-[var(--ui-border)]">
        {canReadClasses && (
          <button
            type="button"
            onClick={() => setMode('class')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[calc(var(--radius-md)-2px)] text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              mode === 'class'
                ? 'bg-[var(--ui-surface)] text-[var(--ui-text)] shadow-xs'
                : 'text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Par classe
          </button>
        )}
        {canReadTeachers && (
          <button
            type="button"
            onClick={() => setMode('teacher')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[calc(var(--radius-md)-2px)] text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              mode === 'teacher'
                ? 'bg-[var(--ui-surface)] text-[var(--ui-text)] shadow-xs'
                : 'text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)]'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            Par enseignant
          </button>
        )}
        {canReadClasses && (
          <button
            type="button"
            onClick={() => setMode('classroom')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[calc(var(--radius-md)-2px)] text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              mode === 'classroom'
                ? 'bg-[var(--ui-surface)] text-[var(--ui-text)] shadow-xs'
                : 'text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)]'
            }`}
          >
            <Building2 className="w-3.5 h-3.5" />
            Par salle
          </button>
        )}
        {isTeacherRole && (
          <button
            type="button"
            onClick={() => setMode('mine')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[calc(var(--radius-md)-2px)] text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              mode === 'mine'
                ? 'bg-[var(--ui-surface)] text-[var(--ui-text)] shadow-xs'
                : 'text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)]'
            }`}
          >
            <CalendarClock className="w-3.5 h-3.5" />
            Mon planning
          </button>
        )}
      </div>

      <Button
        size="sm"
        variant="outline"
        leftIcon={<Printer className="w-3.5 h-3.5" />}
        onClick={() => window.print()}
      >
        <span className="hidden sm:inline">Imprimer</span>
      </Button>

      {canEditCurrentClass && (
        <Button size="sm" leftIcon={<Plus className="w-4 h-4" />} onClick={() => openCreateModal()}>
          Planifier un créneau
        </Button>
      )}
    </div>
  );

  return (
    <AppLayout
      title="Emplois du temps"
      subtitle="Planification hebdomadaire avec détection automatique des conflits de classe, d’enseignant et de salle."
      actions={headerActions}
    >
      <div className="space-y-5">
        <Card className="print:hidden">
          <CardContent className="p-4 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div className="flex flex-wrap items-end gap-3.5">
              {canReadYears && years.length > 0 && (
                <FormField label="Année scolaire" htmlFor="tt-year" className="min-w-[170px]">
                  <Select
                    id="tt-year"
                    controlSize="sm"
                    value={selectedYearId}
                    onChange={(e) => setSelectedYearId(Number(e.target.value))}
                  >
                    {years.map((y) => (
                      <option key={y.id} value={y.id}>
                        {y.name}{' '}
                        {y.status === 'ACTIVE'
                          ? '(Active)'
                          : y.status === 'CLOSED'
                            ? '(Clôturée)'
                            : ''}
                      </option>
                    ))}
                  </Select>
                </FormField>
              )}

              {mode === 'class' && (
                <FormField label="Classe" htmlFor="tt-class" className="min-w-[210px]">
                  <Select
                    id="tt-class"
                    controlSize="sm"
                    value={selectedClassId}
                    onChange={(e) => setSelectedClassId(Number(e.target.value))}
                  >
                    {classes.length === 0 ? (
                      <option value={0}>Aucune classe disponible</option>
                    ) : (
                      classes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} — {c.levelName}
                        </option>
                      ))
                    )}
                  </Select>
                </FormField>
              )}

              {mode === 'teacher' && (
                <FormField label="Enseignant" htmlFor="tt-teacher" className="min-w-[230px]">
                  <Select
                    id="tt-teacher"
                    controlSize="sm"
                    value={selectedTeacherId}
                    onChange={(e) => setSelectedTeacherId(Number(e.target.value))}
                  >
                    {teachersList.length === 0 ? (
                      <option value={0}>Aucun enseignant actif</option>
                    ) : (
                      teachersList.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.lastName} {t.firstName} ({t.specialty})
                        </option>
                      ))
                    )}
                  </Select>
                </FormField>
              )}

              {mode === 'classroom' && (
                <FormField label="Salle / Laboratoire" htmlFor="tt-room" className="min-w-[230px]">
                  <Select
                    id="tt-room"
                    controlSize="sm"
                    value={selectedClassroomId}
                    onChange={(e) => setSelectedClassroomId(Number(e.target.value))}
                  >
                    {classroomsList.length === 0 ? (
                      <option value={0}>Aucune salle active</option>
                    ) : (
                      classroomsList.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.code} — {r.name} ({r.capacity} places)
                        </option>
                      ))
                    )}
                  </Select>
                </FormField>
              )}
            </div>

            {canEditCurrentClass && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {classes.length > 1 && (
                  <Button
                    size="sm"
                    variant="outline"
                    leftIcon={<Copy className="w-3.5 h-3.5" />}
                    onClick={() => {
                      const other = classes.find((c) => c.id !== selectedClassId);
                      setCopySourceClassId(other?.id ?? 0);
                      setCopyReplaceExisting(false);
                      setCopyModalOpen(true);
                    }}
                  >
                    Copier depuis une classe
                  </Button>
                )}
                {activeSlots.length > 0 && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="text-red-600 dark:text-red-400"
                    leftIcon={<Trash2 className="w-3.5 h-3.5" />}
                    onClick={() => setClearConfirmOpen(true)}
                  >
                    Réinitialiser
                  </Button>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        {activeError && (
          <ErrorBanner
            message={
              activeError instanceof ApiClientError
                ? activeError.message
                : 'Impossible de charger cet emploi du temps.'
            }
          />
        )}

        {isLoadingActive && <TableSkeleton rows={6} cols={5} />}

        {!isLoadingActive && mode === 'class' && activeClassTimetable && (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              <Card>
                <CardContent className="p-4">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--ui-text-secondary)]">
                    Volume hebdomadaire
                  </p>
                  <p className="mt-1.5 text-xl font-mono font-bold tabular-nums text-[var(--ui-text)]">
                    {formatHours(activeClassTimetable.summary.totalPlannedHours)}
                    <span className="text-xs font-normal text-[var(--ui-text-secondary)] ml-1">
                      / {formatHours(activeClassTimetable.summary.totalTargetHours)}
                    </span>
                  </p>
                  <div className="mt-2.5 h-1.5 w-full rounded-full bg-[var(--ui-surface-subtle)] overflow-hidden">
                    <div
                      className="h-full bg-[var(--ui-accent)] rounded-full transition-all"
                      style={{
                        width: `${Math.min(
                          100,
                          activeClassTimetable.summary.totalTargetHours > 0
                            ? (activeClassTimetable.summary.totalPlannedHours /
                                activeClassTimetable.summary.totalTargetHours) *
                                100
                            : 0
                        )}%`,
                      }}
                    />
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="p-4">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--ui-text-secondary)]">
                    Séances planifiées
                  </p>
                  <p className="mt-1.5 text-xl font-mono font-bold tabular-nums text-[var(--ui-text)]">
                    {activeClassTimetable.summary.totalSlots}
                  </p>
                  <p className="mt-1 text-xs text-[var(--ui-text-secondary)]">Du lundi au samedi</p>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="p-4">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--ui-text-secondary)]">
                    Couverture programme
                  </p>
                  <p className="mt-1.5 text-xl font-mono font-bold tabular-nums text-[var(--ui-text)]">
                    {activeClassTimetable.summary.unassignedSubjectsCount === 0
                      ? 'Complète'
                      : `${activeClassTimetable.summary.unassignedSubjectsCount} à placer`}
                  </p>
                  <p className="mt-1 text-xs text-[var(--ui-text-secondary)]">
                    {activeClassTimetable.allocations.length} matière(s) au programme
                  </p>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="p-4">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--ui-text-secondary)]">
                    Salle principale
                  </p>
                  <p className="mt-1.5 text-base font-semibold text-[var(--ui-text)] truncate">
                    {activeClassTimetable.classInfo.homeroomName ?? 'Non rattachée'}
                  </p>
                  <p className="mt-1 text-xs text-[var(--ui-text-secondary)] font-mono">
                    {activeClassTimetable.classInfo.homeroomCode ?? 'Salle par séance'}
                  </p>
                </CardContent>
              </Card>
            </div>

            {activeClassTimetable.allocations.length === 0 ? (
              <EmptyState
                title="Programme pédagogique vide"
                description="Affectez d’abord les matières et enseignants de cette classe dans Matières & Programmes avant de construire son emploi du temps."
                action={
                  <Link
                    to="/subjects"
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-[var(--radius-md)] text-xs font-semibold bg-[var(--ui-accent)] text-white hover:bg-[var(--ui-accent-hover)]"
                  >
                    Configurer les matières
                  </Link>
                }
              />
            ) : (
              <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_310px] gap-5 items-start">
                <div>
                  <WeeklyScheduleGrid
                    slots={activeClassTimetable.slots}
                    perspective="class"
                    canManage={canEditCurrentClass}
                    onSelectSlot={(slot) => {
                      if (canEditCurrentClass) {
                        openEditModal(slot);
                      } else {
                        setInspectSlot(slot);
                      }
                    }}
                    onEmptyCellClick={(dayOfWeek, startTime) =>
                      openCreateModal({ dayOfWeek, startTime })
                    }
                  />
                </div>

                <Card className="print:hidden">
                  <CardContent className="p-4 space-y-3.5">
                    <div>
                      <h2 className="text-sm font-semibold text-[var(--ui-text)]">Quotas horaires</h2>
                      <p className="text-xs text-[var(--ui-text-secondary)]">
                        Planifié vs. programme officiel
                      </p>
                    </div>

                    <div className="space-y-2.5 max-h-[600px] overflow-y-auto pr-1">
                      {activeClassTimetable.allocations.map((alloc) => {
                        const pct =
                          alloc.targetHours > 0
                            ? Math.min(100, (alloc.plannedHours / alloc.targetHours) * 100)
                            : 0;
                        const isMet = alloc.plannedHours >= alloc.targetHours;
                        const isOver = alloc.plannedHours > alloc.targetHours + 0.01;
                        const palette = getDepartmentPalette(alloc.subjectDepartment);

                        return (
                          <div
                            key={alloc.classSubjectId}
                            className="rounded-[var(--radius-md)] border border-[var(--ui-border-subtle)] bg-[var(--ui-surface-subtle)]/70 p-3 space-y-2"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${palette.accent}`}
                                  />
                                  <p className="text-xs font-semibold text-[var(--ui-text)] truncate">
                                    {alloc.subjectName}
                                  </p>
                                </div>
                                <p className="text-[11px] text-[var(--ui-text-secondary)] truncate mt-0.5">
                                  {alloc.teacherFullName ?? 'Aucun enseignant affecté'}
                                </p>
                              </div>
                              <span
                                className={`text-[11px] font-mono font-semibold tabular-nums shrink-0 ${
                                  isOver
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : isMet
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-[var(--ui-text)]'
                                }`}
                              >
                                {formatHours(alloc.plannedHours)} / {formatHours(alloc.targetHours)}
                              </span>
                            </div>

                            <div className="h-1.5 w-full rounded-full bg-[var(--ui-border)] overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all ${
                                  isOver
                                    ? 'bg-amber-500'
                                    : isMet
                                      ? 'bg-emerald-500'
                                      : 'bg-[var(--ui-accent)]'
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>

                            {canEditCurrentClass && (
                              <div className="flex items-center justify-between pt-0.5">
                                <span className="text-[10.5px] font-mono text-[var(--ui-text-secondary)]">
                                  {alloc.slotCount} séance(s)
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    openCreateModal({ classSubjectId: alloc.classSubjectId })
                                  }
                                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--ui-accent)] hover:underline cursor-pointer"
                                >
                                  <Plus className="w-3 h-3" />
                                  Planifier
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </CardContent>
                </Card>
              </div>
            )}
          </>
        )}

        {!isLoadingActive && mode === 'class' && !activeClassTimetable && classes.length === 0 && (
          <EmptyState
            title="Aucune classe enregistrée"
            description="Créez d’abord vos classes pour cette année scolaire afin de gérer les emplois du temps."
          />
        )}

        {!isLoadingActive && mode === 'teacher' && teacherTimetableQuery.data && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <Card>
                <CardContent className="p-4">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--ui-text-secondary)]">
                    Enseignant
                  </p>
                  <p className="mt-1 text-base font-semibold text-[var(--ui-text)]">
                    {teacherTimetableQuery.data.teacherInfo.fullName}
                  </p>
                  <p className="text-xs text-[var(--ui-text-secondary)]">
                    {teacherTimetableQuery.data.teacherInfo.specialty}
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--ui-text-secondary)]">
                    Charge hebdomadaire
                  </p>
                  <p className="mt-1 text-xl font-mono font-bold tabular-nums text-[var(--ui-text)]">
                    {formatHours(teacherTimetableQuery.data.summary.totalPlannedHours)}
                  </p>
                  <p className="text-xs text-[var(--ui-text-secondary)]">
                    {teacherTimetableQuery.data.summary.totalSlots} séance(s)
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--ui-text-secondary)]">
                    Classes suivies
                  </p>
                  <p className="mt-1 text-xl font-mono font-bold tabular-nums text-[var(--ui-text)]">
                    {teacherTimetableQuery.data.summary.classesCount}
                  </p>
                  <p className="text-xs text-[var(--ui-text-secondary)]">
                    {teacherTimetableQuery.data.academicYear?.name ?? ''}
                  </p>
                </CardContent>
              </Card>
            </div>

            {teacherTimetableQuery.data.slots.length === 0 ? (
              <EmptyState
                title="Aucun cours planifié pour cet enseignant"
                description="Planifiez des créneaux dans les classes où cet enseignant est affecté."
              />
            ) : (
              <WeeklyScheduleGrid
                slots={teacherTimetableQuery.data.slots}
                perspective="teacher"
                onSelectSlot={(slot) => setInspectSlot(slot)}
              />
            )}
          </div>
        )}

        {!isLoadingActive && mode === 'classroom' && classroomTimetableQuery.data && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <Card>
                <CardContent className="p-4">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--ui-text-secondary)]">
                    Salle sélectionnée
                  </p>
                  <p className="mt-1 text-base font-semibold text-[var(--ui-text)]">
                    {classroomTimetableQuery.data.classroomInfo.name}
                  </p>
                  <p className="text-xs text-[var(--ui-text-secondary)]">
                    {classroomTimetableQuery.data.classroomInfo.building} •{' '}
                    {classroomTimetableQuery.data.classroomInfo.capacity} places
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--ui-text-secondary)]">
                    Occupation hebdomadaire
                  </p>
                  <p className="mt-1 text-xl font-mono font-bold tabular-nums text-[var(--ui-text)]">
                    {formatHours(classroomTimetableQuery.data.summary.totalPlannedHours)}
                  </p>
                  <p className="text-xs text-[var(--ui-text-secondary)]">
                    {classroomTimetableQuery.data.summary.totalSlots} créneau(x)
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--ui-text-secondary)]">
                    Taux d’utilisation
                  </p>
                  <p className="mt-1 text-xl font-mono font-bold tabular-nums text-[var(--ui-text)]">
                    {classroomTimetableQuery.data.summary.occupancyRatePct}%
                  </p>
                  <p className="text-xs text-[var(--ui-text-secondary)]">Base 44h / semaine</p>
                </CardContent>
              </Card>
            </div>

            {classroomTimetableQuery.data.slots.length === 0 ? (
              <EmptyState
                title="Salle entièrement disponible"
                description="Aucun créneau horaire n’occupe cette salle pour l’année scolaire sélectionnée."
              />
            ) : (
              <WeeklyScheduleGrid
                slots={classroomTimetableQuery.data.slots}
                perspective="classroom"
                onSelectSlot={(slot) => setInspectSlot(slot)}
              />
            )}
          </div>
        )}

        {!isLoadingActive && mode === 'mine' && myTimetableQuery.data && (
          <div className="space-y-4">
            {myTimetableQuery.data.slots.length === 0 ? (
              <EmptyState
                title="Aucun cours planifié sur votre planning"
                description="Vos séances apparaîtront ici dès que l’administration aura planifié vos créneaux."
              />
            ) : (
              <>
                <Card>
                  <CardContent className="p-4 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <p className="text-xs uppercase tracking-wider text-[var(--ui-text-secondary)]">
                        Mon planning d’enseignement
                      </p>
                      <p className="text-base font-semibold text-[var(--ui-text)] mt-0.5">
                        {myTimetableQuery.data.teacherInfo?.fullName ?? 'Enseignant'}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-xs text-[var(--ui-text-secondary)]">Total hebdomadaire</p>
                      <p className="text-lg font-mono font-bold tabular-nums text-[var(--ui-accent)]">
                        {formatHours(myTimetableQuery.data.totalPlannedHours)} (
                        {myTimetableQuery.data.slots.length} séances)
                      </p>
                    </div>
                  </CardContent>
                </Card>
                <WeeklyScheduleGrid
                  slots={myTimetableQuery.data.slots}
                  perspective="teacher"
                  onSelectSlot={(slot) => setInspectSlot(slot)}
                />
              </>
            )}
          </div>
        )}
      </div>

      {/* Create / Edit Slot Modal */}
      <Modal
        open={slotModalOpen && Boolean(activeClassTimetable)}
        onClose={() => setSlotModalOpen(false)}
        title={editingSlot ? 'Modifier le créneau' : 'Planifier un créneau'}
        subtitle={
          activeClassTimetable
            ? `${activeClassTimetable.classInfo.name} — ${activeClassTimetable.classInfo.academicYearName}`
            : undefined
        }
        size="lg"
        footer={
          <div className="w-full flex items-center justify-between gap-3">
            {editingSlot ? (
              <Button
                variant="ghost"
                size="sm"
                className="text-red-600 dark:text-red-400 hover:bg-red-500/10"
                leftIcon={<Trash2 className="w-3.5 h-3.5" />}
                onClick={() => setDeleteSlotTarget(editingSlot)}
              >
                Supprimer
              </Button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2">
              <Button variant="outline" onClick={() => setSlotModalOpen(false)}>
                Annuler
              </Button>
              <Button
                type="submit"
                form="timetable-slot-form"
                loading={saveSlotMutation.isPending}
                leftIcon={<CheckCircle2 className="w-3.5 h-3.5" />}
              >
                {editingSlot ? 'Mettre à jour' : 'Enregistrer'}
              </Button>
            </div>
          </div>
        }
      >
        {activeClassTimetable && (
          <form
            id="timetable-slot-form"
            onSubmit={(e) => {
              e.preventDefault();
              setSlotError(null);
              saveSlotMutation.mutate();
            }}
            className="space-y-4"
          >
            {slotError && (
              <div className="rounded-[var(--radius-md)] border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-red-700 dark:text-red-300">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{slotError}</span>
              </div>
            )}

            <FormField label="Matière & Enseignant" htmlFor="slot-subj" required>
              <Select
                id="slot-subj"
                value={formClassSubjectId}
                onChange={(e) => setFormClassSubjectId(Number(e.target.value))}
                required
              >
                {activeClassTimetable.allocations.map((alloc) => (
                  <option key={alloc.classSubjectId} value={alloc.classSubjectId}>
                    {alloc.subjectName} — {alloc.teacherFullName ?? 'Sans prof.'} (
                    {formatHours(alloc.plannedHours)}/{formatHours(alloc.targetHours)})
                  </option>
                ))}
              </Select>
            </FormField>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <FormField label="Jour de la semaine" htmlFor="slot-day" required>
                <Select
                  id="slot-day"
                  value={formDayOfWeek}
                  onChange={(e) => setFormDayOfWeek(Number(e.target.value))}
                >
                  {DAYS.map((d) => (
                    <option key={d.value} value={d.value}>
                      {d.label}
                    </option>
                  ))}
                </Select>
              </FormField>

              <FormField label="Type de séance" htmlFor="slot-type">
                <Select
                  id="slot-type"
                  value={formSlotType}
                  onChange={(e) => setFormSlotType(e.target.value as SlotType)}
                >
                  <option value="COURSE">Cours magistral</option>
                  <option value="LAB">Travaux pratiques / Labo</option>
                  <option value="TUTORIAL">Travaux dirigés (TD)</option>
                  <option value="EXAM_PREP">Préparation examen</option>
                </Select>
              </FormField>
            </div>

            <div className="grid grid-cols-2 gap-3.5">
              <FormField label="Heure de début" htmlFor="slot-start" required>
                <Input
                  id="slot-start"
                  type="time"
                  min="06:00"
                  max="20:30"
                  step="900"
                  value={formStartTime}
                  onChange={(e) => setFormStartTime(e.target.value)}
                  required
                  className="font-mono"
                />
              </FormField>
              <FormField label="Heure de fin" htmlFor="slot-end" required>
                <Input
                  id="slot-end"
                  type="time"
                  min="06:15"
                  max="21:00"
                  step="900"
                  value={formEndTime}
                  onChange={(e) => setFormEndTime(e.target.value)}
                  required
                  className="font-mono"
                />
              </FormField>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] text-[var(--ui-text-secondary)]">Durée rapide :</span>
              {[
                { label: '1h', mins: 60 },
                { label: '1h30', mins: 90 },
                { label: '2h', mins: 120 },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => setFormEndTime(addMinutesToTime(formStartTime, preset.mins))}
                  className="px-2.5 py-1 rounded-[var(--radius-sm)] text-[11px] font-mono font-medium border border-[var(--ui-border)] bg-[var(--ui-surface-subtle)] text-[var(--ui-text)] hover:border-[var(--ui-accent)] cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <FormField label="Salle de cours" htmlFor="slot-room">
              <Select
                id="slot-room"
                value={formClassroomId}
                onChange={(e) => setFormClassroomId(e.target.value)}
              >
                <option value="">
                  {activeClassTimetable.classInfo.homeroomName
                    ? `Salle principale (${activeClassTimetable.classInfo.homeroomName})`
                    : 'Aucune salle spécifique'}
                </option>
                {classroomsList.map((room) => (
                  <option key={room.id} value={room.id}>
                    {room.code} — {room.name} ({room.capacity} places)
                  </option>
                ))}
              </Select>
            </FormField>

            <FormField label="Précisions (optionnel)" htmlFor="slot-notes">
              <Input
                id="slot-notes"
                maxLength={300}
                value={formNotes}
                onChange={(e) => setFormNotes(e.target.value)}
                placeholder="Ex. Demi-groupe A, matériel informatique..."
              />
            </FormField>
          </form>
        )}
      </Modal>

      {/* Read-only Slot Detail Modal */}
      <Modal
        open={Boolean(inspectSlot)}
        onClose={() => setInspectSlot(null)}
        title={inspectSlot?.subjectName ?? ''}
        subtitle={
          inspectSlot
            ? `${inspectSlot.subjectCode} • ${SLOT_TYPE_LABELS[inspectSlot.slotType]}`
            : undefined
        }
        size="md"
        footer={
          <>
            {canManage && inspectSlot?.academicYearStatus !== 'CLOSED' && mode === 'class' && (
              <Button
                size="sm"
                leftIcon={<Edit3 className="w-3.5 h-3.5" />}
                onClick={() => {
                  if (!inspectSlot) return;
                  const target = inspectSlot;
                  setInspectSlot(null);
                  openEditModal(target);
                }}
              >
                Modifier
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={() => setInspectSlot(null)}>
              Fermer
            </Button>
          </>
        }
      >
        {inspectSlot && (
          <div className="space-y-3 text-sm text-[var(--ui-text)]">
            <div className="flex items-center gap-2.5">
              <Clock className="w-4 h-4 text-[var(--ui-text-secondary)] shrink-0" />
              <span>
                {DAYS.find((d) => d.value === inspectSlot.dayOfWeek)?.label},{' '}
                <strong className="font-mono">
                  {inspectSlot.startTime} – {inspectSlot.endTime}
                </strong>
              </span>
            </div>
            <div className="flex items-center gap-2.5">
              <Layers className="w-4 h-4 text-[var(--ui-text-secondary)] shrink-0" />
              <span>
                {inspectSlot.className} ({inspectSlot.levelName})
              </span>
            </div>
            <div className="flex items-center gap-2.5">
              <UserCheck className="w-4 h-4 text-[var(--ui-text-secondary)] shrink-0" />
              <span>{inspectSlot.teacherFullName ?? 'Enseignant non affecté'}</span>
            </div>
            <div className="flex items-center gap-2.5">
              <Building2 className="w-4 h-4 text-[var(--ui-text-secondary)] shrink-0" />
              <span>
                {inspectSlot.effectiveClassroomName
                  ? `${inspectSlot.effectiveClassroomCode ?? ''} ${inspectSlot.effectiveClassroomName}`.trim()
                  : 'Salle non renseignée'}
              </span>
            </div>
            {inspectSlot.notes && (
              <p className="text-xs rounded-[var(--radius-md)] bg-[var(--ui-surface-subtle)] p-3 border border-[var(--ui-border)]">
                {inspectSlot.notes}
              </p>
            )}
          </div>
        )}
      </Modal>

      {/* Copy Timetable Modal */}
      <Modal
        open={copyModalOpen}
        onClose={() => setCopyModalOpen(false)}
        title="Copier un emploi du temps"
        subtitle="Les créneaux des matières communes seront copiés vers la classe cible si aucun conflit d’enseignant ou de salle n’est détecté."
        size="md"
        footer={
          <>
            <Button variant="outline" onClick={() => setCopyModalOpen(false)}>
              Annuler
            </Button>
            <Button
              loading={copyTimetableMutation.isPending}
              disabled={copySourceClassId <= 0}
              onClick={() => copyTimetableMutation.mutate()}
            >
              Lancer la copie
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <FormField label="Classe source" htmlFor="copy-src">
            <Select
              id="copy-src"
              value={copySourceClassId}
              onChange={(e) => setCopySourceClassId(Number(e.target.value))}
            >
              {classes
                .filter((c) => c.id !== selectedClassId)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} — {c.levelName}
                  </option>
                ))}
            </Select>
          </FormField>

          <label className="flex items-center gap-2.5 text-xs text-[var(--ui-text)] cursor-pointer">
            <input
              type="checkbox"
              checked={copyReplaceExisting}
              onChange={(e) => setCopyReplaceExisting(e.target.checked)}
              className="rounded border-[var(--ui-border)] accent-[var(--ui-accent)]"
            />
            <span>Remplacer les créneaux existants de la classe cible</span>
          </label>
        </div>
      </Modal>

      <ConfirmModal
        open={Boolean(deleteSlotTarget)}
        title="Supprimer ce créneau horaire ?"
        description={
          deleteSlotTarget
            ? `Le cours de ${deleteSlotTarget.subjectName} (${deleteSlotTarget.startTime}–${deleteSlotTarget.endTime}) sera retiré de l’emploi du temps.`
            : ''
        }
        confirmLabel="Supprimer"
        danger
        isPending={deleteSlotMutation.isPending}
        onCancel={() => setDeleteSlotTarget(null)}
        onConfirm={() => {
          if (deleteSlotTarget) deleteSlotMutation.mutate(deleteSlotTarget.id);
        }}
      />

      <ConfirmModal
        open={clearConfirmOpen}
        title="Réinitialiser l’emploi du temps ?"
        description="Tous les créneaux horaires de cette classe seront définitivement supprimés."
        confirmLabel="Tout supprimer"
        danger
        isPending={clearClassMutation.isPending}
        onCancel={() => setClearConfirmOpen(false)}
        onConfirm={() => clearClassMutation.mutate()}
      />
    </AppLayout>
  );
}

function StudentParentTimetableView() {
  const [selectedStudentId, setSelectedStudentId] = useState<number>(0);
  const [inspectSlot, setInspectSlot] = useState<TimetableSlotItem | null>(null);

  const scheduleQuery = useQuery({
    queryKey: ['my-timetable', selectedStudentId],
    queryFn: () => {
      const qs = selectedStudentId > 0 ? `?studentId=${selectedStudentId}` : '';
      return apiFetch<MyTimetableResponse>(`/timetable/my-schedule${qs}`);
    },
  });

  const data = scheduleQuery.data;

  useEffect(() => {
    if (data?.selectedStudentId && selectedStudentId === 0) {
      setSelectedStudentId(data.selectedStudentId);
    }
  }, [data?.selectedStudentId, selectedStudentId]);

  const actions = (
    <div className="flex flex-wrap items-center gap-2.5 print:hidden">
      {data && data.students.length > 1 && (
        <Select
          controlSize="sm"
          value={selectedStudentId || data.selectedStudentId || 0}
          onChange={(e) => setSelectedStudentId(Number(e.target.value))}
          className="w-auto"
        >
          {data.students.map((st) => (
            <option key={st.id} value={st.id}>
              {st.lastName} {st.firstName} {st.className ? `(${st.className})` : ''}
            </option>
          ))}
        </Select>
      )}
      <Button
        size="sm"
        variant="outline"
        leftIcon={<Printer className="w-3.5 h-3.5" />}
        onClick={() => window.print()}
      >
        Imprimer
      </Button>
    </div>
  );

  return (
    <AppLayout
      title="Mon emploi du temps"
      subtitle="Consultez l’horaire hebdomadaire des cours, les enseignants et les salles associées."
      actions={actions}
    >
      <div className="space-y-5">
        {scheduleQuery.isLoading && <TableSkeleton rows={6} cols={5} />}

        {scheduleQuery.error && (
          <ErrorBanner
            message={
              scheduleQuery.error instanceof ApiClientError
                ? scheduleQuery.error.message
                : 'Impossible de charger votre emploi du temps.'
            }
          />
        )}

        {!scheduleQuery.isLoading && data && !data.classInfo && (
          <EmptyState
            title="Aucune inscription active trouvée"
            description="Votre compte n’est pas encore rattaché à une classe active pour l’année scolaire en cours."
          />
        )}

        {!scheduleQuery.isLoading && data && data.classInfo && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <Card>
                <CardContent className="p-4">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--ui-text-secondary)]">
                    Classe
                  </p>
                  <p className="mt-1 text-lg font-bold text-[var(--ui-text)]">
                    {data.classInfo.name}
                  </p>
                  <p className="text-xs text-[var(--ui-text-secondary)]">
                    {data.classInfo.levelName} • {data.classInfo.academicYearName}
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--ui-text-secondary)]">
                    Volume hebdomadaire
                  </p>
                  <p className="mt-1 text-xl font-mono font-bold tabular-nums text-[var(--ui-accent)]">
                    {formatHours(data.totalPlannedHours)}
                  </p>
                  <p className="text-xs text-[var(--ui-text-secondary)]">
                    {data.slots.length} séance(s) par semaine
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--ui-text-secondary)]">
                    Salle de référence
                  </p>
                  <p className="mt-1 text-base font-semibold text-[var(--ui-text)]">
                    {data.classInfo.homeroomName ?? 'Selon les séances'}
                  </p>
                </CardContent>
              </Card>
            </div>

            {data.slots.length === 0 ? (
              <EmptyState
                title="Emploi du temps en cours de préparation"
                description="Aucun cours n’a encore été publié pour votre classe."
              />
            ) : (
              <WeeklyScheduleGrid
                slots={data.slots}
                perspective="class"
                onSelectSlot={(slot) => setInspectSlot(slot)}
              />
            )}
          </>
        )}
      </div>

      <Modal
        open={Boolean(inspectSlot)}
        onClose={() => setInspectSlot(null)}
        title={inspectSlot?.subjectName ?? ''}
        subtitle={
          inspectSlot
            ? `${inspectSlot.subjectCode} • ${SLOT_TYPE_LABELS[inspectSlot.slotType]}`
            : undefined
        }
        size="md"
        footer={
          <Button variant="outline" size="sm" onClick={() => setInspectSlot(null)}>
            Fermer
          </Button>
        }
      >
        {inspectSlot && (
          <div className="space-y-3 text-sm text-[var(--ui-text)]">
            <div className="flex items-center gap-2.5">
              <Clock className="w-4 h-4 text-[var(--ui-text-secondary)] shrink-0" />
              <span>
                {DAYS.find((d) => d.value === inspectSlot.dayOfWeek)?.label},{' '}
                <strong className="font-mono">
                  {inspectSlot.startTime} – {inspectSlot.endTime}
                </strong>
              </span>
            </div>
            <div className="flex items-center gap-2.5">
              <UserCheck className="w-4 h-4 text-[var(--ui-text-secondary)] shrink-0" />
              <span>{inspectSlot.teacherFullName ?? 'Enseignant à confirmer'}</span>
            </div>
            <div className="flex items-center gap-2.5">
              <Building2 className="w-4 h-4 text-[var(--ui-text-secondary)] shrink-0" />
              <span>{inspectSlot.effectiveClassroomName ?? 'Salle à confirmer'}</span>
            </div>
            {inspectSlot.notes && (
              <p className="text-xs rounded-[var(--radius-md)] bg-[var(--ui-surface-subtle)] p-3 border border-[var(--ui-border)]">
                {inspectSlot.notes}
              </p>
            )}
          </div>
        )}
      </Modal>
    </AppLayout>
  );
}
