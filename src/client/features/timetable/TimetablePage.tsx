import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Building2,
  CalendarClock,
  CheckCircle2,
  Clock,
  Copy,
  Edit3,
  GraduationCap,
  Layers,
  Plus,
  Printer,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AppLayout } from '../../components/layout/AppLayout.tsx';
import { ClassContextTabs } from '../../components/ui/ClassContextTabs.tsx';
import { TimetableBreaksPanel } from './TimetableBreaksPanel.tsx';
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

const GRID_START_HOUR = 7; // 07:00
const GRID_END_HOUR = 19; // 19:00
const DEFAULT_UNIT_MINUTES = 45;
const HOUR_HEIGHT_PX = 68; // Comfortable vertical scale for 45-min blocks (~51px each)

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

function getContrastingTextColor(color: string): string {
  const match = color.trim().match(/^#([\da-f]{3}|[\da-f]{6})$/i);
  if (!match) return '#0f172a';

  const hex = match[1].length === 3
    ? match[1].split('').map((part) => part + part).join('')
    : match[1];
  const channels = [0, 2, 4].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16) / 255);
  const [red, green, blue] = channels.map((channel) =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
  );
  const luminance = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  const contrastWithWhite = 1.05 / (luminance + 0.05);
  const contrastWithDark = (luminance + 0.05) / 0.058;

  return contrastWithWhite >= contrastWithDark ? '#ffffff' : '#0f172a';
}

function getDepartmentPalette(department: string): {
  card: string;
  accent: string;
  codeText: string;
  typeBadge: string;
} {
  const norm = department.toLowerCase();
  if (norm.includes('science') && !norm.includes('humaine')) return {
    card: 'bg-transparent border-indigo-200/80 dark:border-indigo-900/80 hover:border-indigo-400 dark:hover:border-indigo-600',
    accent: 'bg-indigo-600 dark:bg-indigo-400',
    codeText: 'text-indigo-700 dark:text-indigo-300',
    typeBadge: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300',
  };
  if (norm.includes('lettre') || norm.includes('langue')) return {
    card: 'bg-transparent border-emerald-200/80 dark:border-emerald-900/80 hover:border-emerald-400 dark:hover:border-emerald-600',
    accent: 'bg-emerald-600 dark:bg-emerald-400',
    codeText: 'text-emerald-700 dark:text-emerald-300',
    typeBadge: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',
  };
  if (norm.includes('humaine') || norm.includes('histoire') || norm.includes('philo')) return {
    card: 'bg-transparent border-amber-200/80 dark:border-amber-900/80 hover:border-amber-400 dark:hover:border-amber-600',
    accent: 'bg-amber-600 dark:bg-amber-400',
    codeText: 'text-amber-700 dark:text-amber-300',
    typeBadge: 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300',
  };
  if (norm.includes('art') || norm.includes('sport') || norm.includes('eps')) return {
    card: 'bg-transparent border-rose-200/80 dark:border-rose-900/80 hover:border-rose-400 dark:hover:border-rose-600',
    accent: 'bg-rose-600 dark:bg-rose-400',
    codeText: 'text-rose-700 dark:text-rose-300',
    typeBadge: 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300',
  };
  if (norm.includes('tech') || norm.includes('info')) return {
    card: 'bg-transparent border-sky-200/80 dark:border-sky-900/80 hover:border-sky-400 dark:hover:border-sky-600',
    accent: 'bg-sky-600 dark:bg-sky-400',
    codeText: 'text-sky-700 dark:text-sky-300',
    typeBadge: 'bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300',
  };
  return {
    card: 'bg-transparent border-slate-200 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-500',
    accent: 'bg-slate-600 dark:bg-slate-400',
    codeText: 'text-slate-700 dark:text-slate-300',
    typeBadge: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  };
}

function getSlotTypeBadge(slotType: SlotType): string {
  switch (slotType) {
    case 'LAB': return 'bg-cyan-100 text-cyan-800 dark:bg-cyan-950 dark:text-cyan-200';
    case 'TUTORIAL': return 'bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200';
    case 'EXAM_PREP': return 'bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-200';
    default: return 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300';
  }
}

export function TimetablePage() {
  const { profile } = useAuth();
  const roleCodes = profile?.roles.map((r) => r.code) ?? [];
  const isStaffOrTeacher = roleCodes.some((c) =>
    ['ADMIN', 'PRINCIPAL', 'SECRETARY', 'SUPERVISOR'].includes(c)
  );

  if (!isStaffOrTeacher) {
    return (
      <AppLayout>
        <EmptyState
          title="Accès réservé au personnel"
          description="La consultation des emplois du temps est réservée à l’équipe pédagogique et administrative."
        />
      </AppLayout>
    );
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
    const today = new Date().getDay(); // 0=Sun, 1=Mon...6=Sat
    return today >= 1 && today <= 6 ? today : 1;
  });

  const timeSlots = useMemo(() => {
    const list: Array<{ startMinutes: number; hhmm: string }> = [];
    const startMin = GRID_START_HOUR * 60;
    const endMin = GRID_END_HOUR * 60;
    for (let m = startMin; m < endMin; m += DEFAULT_UNIT_MINUTES) {
      const h = Math.floor(m / 60);
      const mins = m % 60;
      list.push({
        startMinutes: m,
        hhmm: `${String(h).padStart(2, '0')}:${String(mins).padStart(2, '0')}`,
      });
    }
    return list;
  }, []);

  const totalHeightPx = (GRID_END_HOUR - GRID_START_HOUR) * HOUR_HEIGHT_PX;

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
      {/* Mobile Day Selector (< lg) */}
      <div className="lg:hidden space-y-3">
        <div className="grid grid-cols-6 gap-1.5 bg-[#F7F6F2] dark:bg-[#0D1119] p-1.5 rounded-xl border border-[#E5E2D9] dark:border-[#232B3B]">
          {DAYS.map((day) => {
            const count = slotsByDay.get(day.value)?.length ?? 0;
            const active = mobileDay === day.value;
            return (
              <button
                key={day.value}
                type="button"
                onClick={() => setMobileDay(day.value)}
                className={`min-h-[44px] flex flex-col items-center justify-center rounded-lg text-xs font-medium transition-all cursor-pointer ${
                  active
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
                }`}
              >
                <span>{day.short}</span>
                <span
                  className={`text-[10px] font-mono tabular-nums ${
                    active ? 'text-indigo-100' : 'text-slate-400 dark:text-slate-500'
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
            <div className="rounded-2xl border border-dashed border-[#D8D3C6] dark:border-[#2A3346] bg-[#FFFFFF] dark:bg-[#121721] p-6 text-center">
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Aucun cours planifié le {DAYS.find((d) => d.value === mobileDay)?.label.toLowerCase()}.
              </p>
              {canManage && onEmptyCellClick && (
                <button
                  type="button"
                  onClick={() => onEmptyCellClick(mobileDay, '08:00')}
                  className="mt-3 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Ajouter un créneau
                </button>
              )}
            </div>
          ) : (
            mobileDaySlots.map((slot) => {
              const palette = getDepartmentPalette(slot.subjectDepartment);
              const subjectStyle = slot.subjectColor
                ? { backgroundColor: slot.subjectColor, color: getContrastingTextColor(slot.subjectColor) }
                : undefined;
              return (
                <button
                  key={slot.id}
                  type="button"
                  onClick={() => onSelectSlot?.(slot)}
                  style={subjectStyle}
                  className={`group w-full overflow-hidden rounded-2xl border p-4 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-950 cursor-pointer ${palette.card}`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className={`inline-flex items-center rounded-md px-2 py-1 text-[10px] font-bold uppercase tracking-wide ${getSlotTypeBadge(slot.slotType)}`}>
                      {SLOT_TYPE_LABELS[slot.slotType]}
                    </span>
                    <span className={`font-mono text-xs font-semibold tabular-nums ${slot.subjectColor ? 'text-inherit' : 'text-slate-500 dark:text-slate-400'}`}>
                      {slot.startTime} – {slot.endTime}
                    </span>
                  </div>
                  <div className="mt-3 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className={`text-base font-bold leading-snug tracking-tight ${slot.subjectColor ? 'text-inherit' : 'text-slate-950 dark:text-white'}`}>
                        {slot.subjectName}
                      </p>
                      <p className={`mt-1 text-[11px] font-mono font-bold tracking-wide ${slot.subjectColor ? 'text-inherit' : palette.codeText}`}>
                        {slot.subjectCode}
                      </p>
                    </div>
                    <span className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${palette.accent}`} />
                  </div>
                  <div className={`mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs ${slot.subjectColor ? 'text-inherit' : 'text-slate-600 dark:text-slate-300'}`}>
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

      {/* Desktop Weekly Grid (lg+) */}
      <div className="hidden lg:block rounded-2xl border border-[#E5E2D9] dark:border-[#232B3B] bg-[#FFFFFF] dark:bg-[#121721] overflow-hidden shadow-xs">
        {/* Header Row */}
        <div className="grid grid-cols-[68px_repeat(6,minmax(0,1fr))] border-b border-[#E5E2D9] dark:border-[#232B3B] bg-[#FAF9F5] dark:bg-[#0D1119]">
          <div className="px-2 py-3 text-[10px] font-mono uppercase tracking-wider text-slate-400 dark:text-slate-500 flex items-center justify-center border-r border-[#E5E2D9] dark:border-[#232B3B]">
            Heure
          </div>
          {DAYS.map((day) => {
            const count = slotsByDay.get(day.value)?.length ?? 0;
            return (
              <div
                key={day.value}
                className="px-3 py-3 border-r last:border-r-0 border-[#E5E2D9] dark:border-[#232B3B] flex items-center justify-between"
              >
                <span className="text-xs font-display font-semibold text-slate-900 dark:text-slate-100">
                  {day.label}
                </span>
                <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
                  {count}
                </span>
              </div>
            );
          })}
        </div>

        {/* Time Grid Body */}
        <div
          className="grid grid-cols-[68px_repeat(6,minmax(0,1fr))] relative"
          style={{ height: `${totalHeightPx}px` }}
        >
          {/* Left 45-min Unit Axis */}
          <div className="relative border-r border-[#E5E2D9] dark:border-[#232B3B] bg-[#FAF9F5]/60 dark:bg-[#0D1119]/60">
            {timeSlots.map((unit) => {
              const topPx = ((unit.startMinutes - GRID_START_HOUR * 60) / 60) * HOUR_HEIGHT_PX;
              const blockHeight = (DEFAULT_UNIT_MINUTES / 60) * HOUR_HEIGHT_PX;
              return (
                <div
                  key={unit.hhmm}
                  className="absolute inset-x-0 border-b border-[#EFECE4] dark:border-[#1D2433] flex items-start justify-center pt-1"
                  style={{ top: `${topPx}px`, height: `${blockHeight}px` }}
                >
                  <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {unit.hhmm}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Day Columns */}
          {DAYS.map((day) => {
            const daySlots = slotsByDay.get(day.value) ?? [];
            return (
              <div
                key={day.value}
                className="relative border-r last:border-r-0 border-[#E5E2D9] dark:border-[#232B3B]"
              >
                {/* 45-min Grid Cells (clickable when canManage) */}
                {timeSlots.map((unit) => {
                  const topPx = ((unit.startMinutes - GRID_START_HOUR * 60) / 60) * HOUR_HEIGHT_PX;
                  const blockHeight = (DEFAULT_UNIT_MINUTES / 60) * HOUR_HEIGHT_PX;
                  const endHhmm = addMinutesToTime(unit.hhmm, DEFAULT_UNIT_MINUTES);
                  return (
                    <div
                      key={unit.hhmm}
                      onClick={() => {
                        if (canManage && onEmptyCellClick) {
                          onEmptyCellClick(day.value, unit.hhmm);
                        }
                      }}
                      title={
                        canManage
                          ? `Cliquer pour ajouter un cours le ${day.label} (${unit.hhmm}–${endHhmm})`
                          : undefined
                      }
                      className={`absolute inset-x-0 border-b border-[#EFECE4] dark:border-[#1D2433] transition-colors ${
                        canManage
                          ? 'hover:bg-indigo-50/45 dark:hover:bg-indigo-950/25 cursor-pointer group'
                          : ''
                      }`}
                      style={{ top: `${topPx}px`, height: `${blockHeight}px` }}
                    >
                      {canManage && (
                        <span className="opacity-0 group-hover:opacity-100 transition-opacity absolute right-1.5 top-1 text-[10px] font-mono text-indigo-500 dark:text-indigo-400">
                          + {unit.hhmm} ({DEFAULT_UNIT_MINUTES}m)
                        </span>
                      )}
                    </div>
                  );
                })}

                {/* Positioned Slots */}
                {daySlots.map((slot) => {
                  const startMin = Math.max(GRID_START_HOUR * 60, toMinutes(slot.startTime));
                  const endMin = Math.min(GRID_END_HOUR * 60, toMinutes(slot.endTime));
                  const topPx = ((startMin - GRID_START_HOUR * 60) / 60) * HOUR_HEIGHT_PX + 2;
                  const rawHeight = ((endMin - startMin) / 60) * HOUR_HEIGHT_PX - 4;
                  const heightPx = Math.max(36, rawHeight);
                  const isCompact = heightPx < 58;
                  const palette = getDepartmentPalette(slot.subjectDepartment);
                  const subjectStyle = slot.subjectColor
                    ? { backgroundColor: slot.subjectColor, color: getContrastingTextColor(slot.subjectColor) }
                    : undefined;

                  return (
                    <button
                      key={slot.id}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectSlot?.(slot);
                      }}
                      title={`${slot.subjectName} · ${SLOT_TYPE_LABELS[slot.slotType]} · ${slot.startTime}–${slot.endTime}`}
                      style={{
                        top: `${topPx}px`,
                        height: `${heightPx}px`,
                        ...subjectStyle,
                      }}
                      className={`group absolute left-1.5 right-1.5 z-10 flex cursor-pointer flex-col justify-between overflow-hidden rounded-xl border border-white/70 ${slot.subjectColor ? '' : 'bg-gradient-to-br from-white via-slate-50 to-indigo-50/80 dark:from-[#1B2A45] dark:via-[#172640] dark:to-[#111D33]'} px-2.5 py-2 text-left shadow-[0_3px_10px_rgba(15,23,42,0.10)] ring-1 ring-slate-900/[0.03] transition-all duration-200 hover:z-20 hover:-translate-y-0.5 hover:shadow-[0_8px_20px_rgba(15,23,42,0.18)] focus-visible:z-20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-white/10 dark:shadow-[0_4px_14px_rgba(0,0,0,0.25)] ${palette.card}`}
                    >
                      <div className="min-w-0">
                        <div className="flex min-w-0 items-center justify-between gap-1.5">
                          <span className={`inline-flex min-w-0 items-center gap-1 truncate rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${slot.subjectColor ? 'text-inherit' : 'bg-slate-900/[0.045] text-slate-600 dark:bg-white/[0.07] dark:text-slate-300'}`}>
                            <Clock className="h-3 w-3 shrink-0 opacity-70" />
                            <span className="truncate">{slot.startTime}–{slot.endTime}</span>
                          </span>
                          {isCompact ? (
                            <span className={`shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[9px] font-extrabold tracking-wide ${slot.subjectColor ? 'text-inherit' : `bg-white/70 ${palette.codeText} dark:bg-white/[0.07]`}`}>
                              {slot.subjectCode}
                            </span>
                          ) : (
                            <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wider ${getSlotTypeBadge(slot.slotType)}`}>
                              {slot.slotType === 'COURSE' ? 'Cours' : slot.slotType === 'EXAM_PREP' ? 'Révision' : SLOT_TYPE_LABELS[slot.slotType]}
                            </span>
                          )}
                        </div>
                        <p className={`mt-1.5 line-clamp-2 break-words text-[12px] font-extrabold leading-[1.15] tracking-tight ${slot.subjectColor ? 'text-inherit' : 'text-slate-900 dark:text-slate-50'}`} title={slot.subjectName}>
                          {slot.subjectName}
                        </p>
                      </div>
                      {!isCompact && (
                        <div className={`flex min-w-0 items-center justify-between gap-1 border-t pt-1.5 ${slot.subjectColor ? 'border-current/20' : 'border-slate-200/70 dark:border-white/10'}`}>
                          <span className={`min-w-0 truncate text-[10px] font-medium ${slot.subjectColor ? 'text-inherit opacity-80' : 'text-slate-600 dark:text-slate-300'}`}>
                            {perspective === 'teacher'
                              ? slot.className
                              : perspective === 'classroom'
                              ? `${slot.className}${slot.teacherFullName ? ` · ${slot.teacherFullName}` : ''}`
                              : slot.teacherFullName ?? 'Prof. à affecter'}
                          </span>
                          <span className={`shrink-0 font-mono text-[9px] font-bold ${slot.subjectColor ? 'text-inherit' : palette.codeText}`}>
                            {slot.subjectCode}
                            {perspective !== 'classroom' && slot.effectiveClassroomCode
                              ? ` · ${slot.effectiveClassroomCode}`
                              : ''}
                          </span>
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
  const { hasPermission } = useAuth();
  const {
    yearId: selectedYearId,
    classId: selectedClassId,
    setYearId: setSelectedYearId,
    setClassId: setSelectedClassId,
  } = useWorkspace();
  const toast = useToast();
  const queryClient = useQueryClient();

  const canManage = hasPermission('timetables:manage');
  const canReadClasses = hasPermission('classes:read');
  const canReadTeachers = hasPermission('teachers:read');
  const canReadYears = hasPermission('academic_years:read');

  const [mode, setMode] = useState<'class' | 'teacher' | 'classroom' | 'mine'>(() => {
    if (canReadClasses) return 'class';
    if (canReadTeachers) return 'teacher';
    return 'classroom';
  });

  const [selectedTeacherId, setSelectedTeacherId] = useState<number>(0);
  const [selectedClassroomId, setSelectedClassroomId] = useState<number>(0);

  // Slot Modal state
  const [slotModalOpen, setSlotModalOpen] = useState(false);
  const [editingSlot, setEditingSlot] = useState<TimetableSlotItem | null>(null);
  const [slotError, setSlotError] = useState<string | null>(null);
  const [formClassSubjectId, setFormClassSubjectId] = useState<number>(0);
  const [formClassroomId, setFormClassroomId] = useState<string>('');
  const [formDayOfWeek, setFormDayOfWeek] = useState<number>(1);
  const [formStartTime, setFormStartTime] = useState<string>('08:00');
  const [formEndTime, setFormEndTime] = useState<string>('08:45');
  const [formSlotType, setFormSlotType] = useState<SlotType>('COURSE');
  const [formNotes, setFormNotes] = useState<string>('');

  // Copy & Clear Modals
  const [copyModalOpen, setCopyModalOpen] = useState(false);
  const [copySourceClassId, setCopySourceClassId] = useState<number>(0);
  const [copyReplaceExisting, setCopyReplaceExisting] = useState<boolean>(false);
  const [deleteSlotTarget, setDeleteSlotTarget] = useState<TimetableSlotItem | null>(null);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);

  // Read-only detail drawer for viewers
  const [inspectSlot, setInspectSlot] = useState<TimetableSlotItem | null>(null);

  const yearsQuery = useQuery({
    queryKey: ['academic-years'],
    queryFn: () => apiFetch<{ items: AcademicYearItem[] }>('/academic-years'),
    enabled: canReadYears,
  });

  const years = yearsQuery.data?.items ?? [];

  const classesQuery = useQuery({
    queryKey: ['timetable-classes', selectedYearId],
    queryFn: () => {
      const qs = selectedYearId > 0 ? `&academicYearId=${selectedYearId}` : '';
      return apiFetch<PaginatedResponse<ClassItem>>(`/classes?limit=100${qs}`);
    },
    enabled: canReadClasses,
  });

  const classes = classesQuery.data?.items ?? [];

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

  // Main timetable queries depending on mode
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
  const canEditCurrentClass = mode === 'class' && canManage && Boolean(activeClassTimetable) && !isClosedYear;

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
    const end = addMinutesToTime(start, DEFAULT_UNIT_MINUTES);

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
        err instanceof ApiClientError
          ? err.message
          : 'Impossible d’enregistrer ce créneau.';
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

  return (
    <AppLayout
      headerAction={
        <div className="flex items-center gap-2 print:hidden">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium border border-[#E5E2D9] dark:border-[#232B3B] bg-[#FFFFFF] dark:bg-[#121721] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Imprimer</span>
          </button>
          {canEditCurrentClass && (
            <button
              type="button"
              onClick={() => openCreateModal()}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Planifier un créneau</span>
            </button>
          )}
        </div>
      }
    >
      <div className="space-y-6">
        <div className="print:hidden">
          <ClassContextTabs
            active="timetable"
            classIdOverride={selectedClassId}
            yearIdOverride={selectedYearId}
            classNameLabel={activeClassTimetable?.classInfo.name}
          />
        </div>
        {/* Top Page Title & Mode Switcher */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 print:hidden">
          <div>
            <h1 className="text-2xl sm:text-[26px] font-display font-bold tracking-tight text-slate-900 dark:text-white">
              Emplois du temps
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Planification hebdomadaire avec détection automatique des conflits de classe, d’enseignant et de salle.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 bg-[#FFFFFF] dark:bg-[#121721] p-1 rounded-xl border border-[#E5E2D9] dark:border-[#232B3B]">
            {canReadClasses && (
              <button
                type="button"
                onClick={() => setMode('class')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  mode === 'class'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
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
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  mode === 'teacher'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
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
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  mode === 'classroom'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Building2 className="w-3.5 h-3.5" />
                Par salle
              </button>
            )}
          </div>
        </div>

        {/* Filter Bar */}
        <div className="rounded-2xl border border-[#E5E2D9] dark:border-[#232B3B] bg-[#FFFFFF] dark:bg-[#121721] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 print:hidden">
          <div className="flex flex-wrap items-center gap-3">
            {canReadYears && years.length > 0 && (
              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Année scolaire
                </label>
                <select
                  value={selectedYearId}
                  onChange={(e) => setSelectedYearId(Number(e.target.value))}
                  className="h-10 rounded-xl border border-[#E5E2D9] dark:border-[#232B3B] bg-[#FAF9F5] dark:bg-[#0D1119] px-3 text-sm text-slate-900 dark:text-slate-100"
                >
                  {years.map((y) => (
                    <option key={y.id} value={y.id}>
                      {y.name} {y.status === 'ACTIVE' ? '(Active)' : y.status === 'CLOSED' ? '(Clôturée)' : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {mode === 'class' && (
              <div className="flex flex-col gap-1 min-w-[210px]">
                <label className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Classe
                </label>
                <select
                  value={selectedClassId}
                  onChange={(e) => setSelectedClassId(Number(e.target.value))}
                  className="h-10 rounded-xl border border-[#E5E2D9] dark:border-[#232B3B] bg-[#FAF9F5] dark:bg-[#0D1119] px-3 text-sm text-slate-900 dark:text-slate-100"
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
                </select>
              </div>
            )}

            {mode === 'teacher' && (
              <div className="flex flex-col gap-1 min-w-[230px]">
                <label className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Enseignant
                </label>
                <select
                  value={selectedTeacherId}
                  onChange={(e) => setSelectedTeacherId(Number(e.target.value))}
                  className="h-10 rounded-xl border border-[#E5E2D9] dark:border-[#232B3B] bg-[#FAF9F5] dark:bg-[#0D1119] px-3 text-sm text-slate-900 dark:text-slate-100"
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
                </select>
              </div>
            )}

            {mode === 'classroom' && (
              <div className="flex flex-col gap-1 min-w-[230px]">
                <label className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Salle / Laboratoire
                </label>
                <select
                  value={selectedClassroomId}
                  onChange={(e) => setSelectedClassroomId(Number(e.target.value))}
                  className="h-10 rounded-xl border border-[#E5E2D9] dark:border-[#232B3B] bg-[#FAF9F5] dark:bg-[#0D1119] px-3 text-sm text-slate-900 dark:text-slate-100"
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
                </select>
              </div>
            )}
          </div>

          {canEditCurrentClass && (
            <div className="flex flex-wrap items-center gap-2">
              {classes.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    const other = classes.find((c) => c.id !== selectedClassId);
                    setCopySourceClassId(other?.id ?? 0);
                    setCopyReplaceExisting(false);
                    setCopyModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border border-[#E5E2D9] dark:border-[#232B3B] bg-[#FAF9F5] dark:bg-[#0D1119] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Copier depuis une classe
                </button>
              )}
              {activeSlots.length > 0 && (
                <button
                  type="button"
                  onClick={() => setClearConfirmOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-950/50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Réinitialiser
                </button>
              )}
            </div>
          )}
        </div>

        {/* Error */}
        {activeError && (
          <ErrorBanner
            message={
              activeError instanceof ApiClientError
                ? activeError.message
                : 'Impossible de charger cet emploi du temps.'
            }
          />
        )}

        {/* Loading */}
        {isLoadingActive && <TableSkeleton rows={6} cols={5} />}

        {/* CLASS VIEW CONTENT */}
        {!isLoadingActive && mode === 'class' && activeClassTimetable && (
          <>
            {/* Summary Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div className="rounded-2xl border border-[#E5E2D9] dark:border-[#232B3B] bg-[#FFFFFF] dark:bg-[#121721] p-4">
                <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Volume hebdomadaire
                </p>
                <p className="mt-1.5 text-xl font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                  {formatHours(activeClassTimetable.summary.totalPlannedHours)}
                  <span className="text-xs font-normal text-slate-400 ml-1">
                    / {formatHours(activeClassTimetable.summary.totalTargetHours)}
                  </span>
                </p>
                <div className="mt-2.5 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-indigo-600 dark:bg-indigo-400 rounded-full transition-all"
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
              </div>

              <div className="rounded-2xl border border-[#E5E2D9] dark:border-[#232B3B] bg-[#FFFFFF] dark:bg-[#121721] p-4">
                <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Séances planifiées
                </p>
                <p className="mt-1.5 text-xl font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                  {activeClassTimetable.summary.totalSlots}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Du lundi au samedi
                </p>
              </div>

              <div className="rounded-2xl border border-[#E5E2D9] dark:border-[#232B3B] bg-[#FFFFFF] dark:bg-[#121721] p-4">
                <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Couverture programme
                </p>
                <p className="mt-1.5 text-xl font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                  {activeClassTimetable.summary.unassignedSubjectsCount === 0
                    ? 'Complète'
                    : `${activeClassTimetable.summary.unassignedSubjectsCount} à placer`}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {activeClassTimetable.allocations.length} matière(s) au programme
                </p>
              </div>

              <div className="rounded-2xl border border-[#E5E2D9] dark:border-[#232B3B] bg-[#FFFFFF] dark:bg-[#121721] p-4">
                <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Salle principale
                </p>
                <p className="mt-1.5 text-base font-display font-semibold text-slate-900 dark:text-white truncate">
                  {activeClassTimetable.classInfo.homeroomName ?? 'Non rattachée'}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono">
                  {activeClassTimetable.classInfo.homeroomCode ?? 'Salle par séance'}
                </p>
              </div>
            </div>

            {activeClassTimetable.allocations.length === 0 ? (
              <EmptyState
                title="Programme pédagogique vide"
                description="Affectez d’abord les matières et enseignants de cette classe dans Matières & Programmes avant de construire son emploi du temps."
                action={
                  <Link
                    to="/subjects"
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700"
                  >
                    Configurer les matières
                  </Link>
                }
              />
            ) : (
              <div className="space-y-4">
                <TimetableBreaksPanel
                  academicYearId={selectedYearId || null}
                  canManage={canEditCurrentClass}
                />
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

                {/* Subject Quota Progress Panel */}
                <aside className="rounded-2xl border border-[#E5E2D9] dark:border-[#232B3B] bg-[#FFFFFF] dark:bg-[#121721] p-4 space-y-3.5 print:hidden">
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-white">
                        Quotas horaires
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Planifié vs. programme officiel
                      </p>
                    </div>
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
                          className="rounded-xl border border-[#EFECE4] dark:border-[#1E2534] bg-[#FAF9F5]/60 dark:bg-[#0D1119]/70 p-3 space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${palette.accent}`} />
                                <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                                  {alloc.subjectName}
                                </p>
                              </div>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                {alloc.teacherFullName ?? 'Aucun enseignant affecté'}
                              </p>
                            </div>
                            <span
                              className={`text-[11px] font-mono font-semibold tabular-nums shrink-0 ${
                                isOver
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : isMet
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              {formatHours(alloc.plannedHours)} / {formatHours(alloc.targetHours)}
                            </span>
                          </div>

                          <div className="h-1.5 w-full rounded-full bg-slate-200/70 dark:bg-slate-800 overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all ${
                                isOver
                                  ? 'bg-amber-500'
                                  : isMet
                                  ? 'bg-emerald-500'
                                  : 'bg-indigo-600 dark:bg-indigo-400'
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>

                          {canEditCurrentClass && (
                            <div className="flex items-center justify-between pt-0.5">
                              <span className="text-[10.5px] font-mono text-slate-400">
                                {alloc.slotCount} séance(s)
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  openCreateModal({ classSubjectId: alloc.classSubjectId })
                                }
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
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
                </aside>
                </div>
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

        {/* TEACHER VIEW CONTENT */}
        {!isLoadingActive && mode === 'teacher' && teacherTimetableQuery.data && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div className="rounded-2xl border border-[#E5E2D9] dark:border-[#232B3B] bg-[#FFFFFF] dark:bg-[#121721] p-4">
                <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Enseignant
                </p>
                <p className="mt-1 text-base font-display font-semibold text-slate-900 dark:text-white">
                  {teacherTimetableQuery.data.teacherInfo.fullName}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {teacherTimetableQuery.data.teacherInfo.specialty}
                </p>
              </div>
              <div className="rounded-2xl border border-[#E5E2D9] dark:border-[#232B3B] bg-[#FFFFFF] dark:bg-[#121721] p-4">
                <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Charge hebdomadaire
                </p>
                <p className="mt-1 text-xl font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                  {formatHours(teacherTimetableQuery.data.summary.totalPlannedHours)}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {teacherTimetableQuery.data.summary.totalSlots} séance(s)
                </p>
              </div>
              <div className="rounded-2xl border border-[#E5E2D9] dark:border-[#232B3B] bg-[#FFFFFF] dark:bg-[#121721] p-4">
                <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Classes suivies
                </p>
                <p className="mt-1 text-xl font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                  {teacherTimetableQuery.data.summary.classesCount}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {teacherTimetableQuery.data.academicYear?.name ?? ''}
                </p>
              </div>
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

        {/* CLASSROOM VIEW CONTENT */}
        {!isLoadingActive && mode === 'classroom' && classroomTimetableQuery.data && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div className="rounded-2xl border border-[#E5E2D9] dark:border-[#232B3B] bg-[#FFFFFF] dark:bg-[#121721] p-4">
                <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Salle sélectionnée
                </p>
                <p className="mt-1 text-base font-display font-semibold text-slate-900 dark:text-white">
                  {classroomTimetableQuery.data.classroomInfo.name}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {classroomTimetableQuery.data.classroomInfo.building} •{' '}
                  {classroomTimetableQuery.data.classroomInfo.capacity} places
                </p>
              </div>
              <div className="rounded-2xl border border-[#E5E2D9] dark:border-[#232B3B] bg-[#FFFFFF] dark:bg-[#121721] p-4">
                <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Occupation hebdomadaire
                </p>
                <p className="mt-1 text-xl font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                  {formatHours(classroomTimetableQuery.data.summary.totalPlannedHours)}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {classroomTimetableQuery.data.summary.totalSlots} créneau(x)
                </p>
              </div>
              <div className="rounded-2xl border border-[#E5E2D9] dark:border-[#232B3B] bg-[#FFFFFF] dark:bg-[#121721] p-4">
                <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Taux d’utilisation
                </p>
                <p className="mt-1 text-xl font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                  {classroomTimetableQuery.data.summary.occupancyRatePct}%
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Base 44h / semaine
                </p>
              </div>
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

        {/* MY SCHEDULE (TEACHER SELF VIEW) */}
        {!isLoadingActive && mode === 'mine' && myTimetableQuery.data && (
          <div className="space-y-4">
            {myTimetableQuery.data.slots.length === 0 ? (
              <EmptyState
                title="Aucun cours planifié sur votre planning"
                description="Vos séances apparaîtront ici dès que l’administration aura planifié vos créneaux."
              />
            ) : (
              <>
                <div className="rounded-2xl border border-[#E5E2D9] dark:border-[#232B3B] bg-[#FFFFFF] dark:bg-[#121721] p-4 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <p className="text-xs uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Mon planning d’enseignement
                    </p>
                    <p className="text-base font-display font-semibold text-slate-900 dark:text-white mt-0.5">
                      {myTimetableQuery.data.teacherInfo?.fullName ?? 'Enseignant'}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-slate-500 dark:text-slate-400">Total hebdomadaire</p>
                    <p className="text-lg font-mono font-bold tabular-nums text-indigo-600 dark:text-indigo-400">
                      {formatHours(myTimetableQuery.data.totalPlannedHours)} ({myTimetableQuery.data.slots.length} séances)
                    </p>
                  </div>
                </div>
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
      {slotModalOpen && activeClassTimetable && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]">
          <div className="w-full max-w-lg rounded-2xl border border-[#E5E2D9] dark:border-[#232B3B] bg-[#FFFFFF] dark:bg-[#121721] shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#E5E2D9] dark:border-[#232B3B]">
              <div>
                <h2 className="text-base font-display font-bold text-slate-900 dark:text-white">
                  {editingSlot ? 'Modifier le créneau' : 'Planifier un créneau'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {activeClassTimetable.classInfo.name} — {activeClassTimetable.classInfo.academicYearName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSlotModalOpen(false)}
                className="p-2 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                setSlotError(null);
                saveSlotMutation.mutate();
              }}
              className="p-5 space-y-4 max-h-[82vh] overflow-y-auto"
            >
              {slotError && (
                <div className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-rose-800 dark:text-rose-200">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                  <span>{slotError}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Matière & Enseignant *
                </label>
                <select
                  value={formClassSubjectId}
                  onChange={(e) => setFormClassSubjectId(Number(e.target.value))}
                  required
                  className="w-full h-10 rounded-xl border border-[#E5E2D9] dark:border-[#232B3B] bg-[#FAF9F5] dark:bg-[#0D1119] px-3 text-sm text-slate-900 dark:text-slate-100"
                >
                  {activeClassTimetable.allocations.map((alloc) => (
                    <option key={alloc.classSubjectId} value={alloc.classSubjectId}>
                      {alloc.subjectName} — {alloc.teacherFullName ?? 'Sans prof.'} ({formatHours(alloc.plannedHours)}/{formatHours(alloc.targetHours)})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Jour de la semaine *
                  </label>
                  <select
                    value={formDayOfWeek}
                    onChange={(e) => setFormDayOfWeek(Number(e.target.value))}
                    className="w-full h-10 rounded-xl border border-[#E5E2D9] dark:border-[#232B3B] bg-[#FAF9F5] dark:bg-[#0D1119] px-3 text-sm text-slate-900 dark:text-slate-100"
                  >
                    {DAYS.map((d) => (
                      <option key={d.value} value={d.value}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Type de séance
                  </label>
                  <select
                    value={formSlotType}
                    onChange={(e) => setFormSlotType(e.target.value as SlotType)}
                    className="w-full h-10 rounded-xl border border-[#E5E2D9] dark:border-[#232B3B] bg-[#FAF9F5] dark:bg-[#0D1119] px-3 text-sm text-slate-900 dark:text-slate-100"
                  >
                    <option value="COURSE">Cours magistral</option>
                    <option value="LAB">Travaux pratiques / Labo</option>
                    <option value="TUTORIAL">Travaux dirigés (TD)</option>
                    <option value="EXAM_PREP">Préparation examen</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Heure de début *
                  </label>
                  <input
                    type="time"
                    min="06:00"
                    max="20:30"
                    step="900"
                    value={formStartTime}
                    onChange={(e) => setFormStartTime(e.target.value)}
                    required
                    className="w-full h-10 rounded-xl border border-[#E5E2D9] dark:border-[#232B3B] bg-[#FAF9F5] dark:bg-[#0D1119] px-3 text-sm font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Heure de fin *
                  </label>
                  <input
                    type="time"
                    min="06:15"
                    max="21:00"
                    step="900"
                    value={formEndTime}
                    onChange={(e) => setFormEndTime(e.target.value)}
                    required
                    className="w-full h-10 rounded-xl border border-[#E5E2D9] dark:border-[#232B3B] bg-[#FAF9F5] dark:bg-[#0D1119] px-3 text-sm font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Durée rapide (unité : {DEFAULT_UNIT_MINUTES} min) :
                </span>
                {[
                  { label: '45 min', mins: 45 },
                  { label: '1h30 (2×)', mins: 90 },
                  { label: '2h15 (3×)', mins: 135 },
                  { label: '1h', mins: 60 },
                  { label: '2h', mins: 120 },
                ].map((preset) => {
                  const isActive =
                    toMinutes(formEndTime) - toMinutes(formStartTime) === preset.mins;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => setFormEndTime(addMinutesToTime(formStartTime, preset.mins))}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-medium border cursor-pointer transition-colors ${
                        isActive
                          ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:border-indigo-500 dark:text-indigo-300'
                          : 'border-[#E5E2D9] dark:border-[#232B3B] bg-[#FAF9F5] dark:bg-[#0D1119] text-slate-700 dark:text-slate-300 hover:border-indigo-400'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Salle de cours
                </label>
                <select
                  value={formClassroomId}
                  onChange={(e) => setFormClassroomId(e.target.value)}
                  className="w-full h-10 rounded-xl border border-[#E5E2D9] dark:border-[#232B3B] bg-[#FAF9F5] dark:bg-[#0D1119] px-3 text-sm text-slate-900 dark:text-slate-100"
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
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Précisions (optionnel)
                </label>
                <input
                  type="text"
                  maxLength={300}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="Ex. Demi-groupe A, matériel informatique..."
                  className="w-full h-10 rounded-xl border border-[#E5E2D9] dark:border-[#232B3B] bg-[#FAF9F5] dark:bg-[#0D1119] px-3 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="pt-2 flex items-center justify-between gap-3 border-t border-[#EFECE4] dark:border-[#1E2534]">
                {editingSlot ? (
                  <button
                    type="button"
                    onClick={() => setDeleteSlotTarget(editingSlot)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Supprimer
                  </button>
                ) : (
                  <span />
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSlotModalOpen(false)}
                    className="px-4 py-2 rounded-xl text-xs font-medium border border-[#E5E2D9] dark:border-[#232B3B] text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={saveSlotMutation.isPending}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {saveSlotMutation.isPending
                      ? 'Enregistrement...'
                      : editingSlot
                      ? 'Mettre à jour'
                      : 'Enregistrer'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Read-only Slot Detail Modal (for Viewer / Teacher / Classroom tabs) */}
      {inspectSlot && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]">
          <div className="w-full max-w-md rounded-2xl border border-[#E5E2D9] dark:border-[#232B3B] bg-[#FFFFFF] dark:bg-[#121721] p-5 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-mono font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                  {inspectSlot.subjectCode} • {SLOT_TYPE_LABELS[inspectSlot.slotType]}
                </p>
                <h3 className="text-lg font-display font-bold text-slate-900 dark:text-white mt-0.5">
                  {inspectSlot.subjectName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setInspectSlot(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5 text-sm text-slate-700 dark:text-slate-300">
              <div className="flex items-center gap-2.5">
                <Clock className="w-4 h-4 text-slate-400 shrink-0" />
                <span>
                  {DAYS.find((d) => d.value === inspectSlot.dayOfWeek)?.label},{' '}
                  <strong className="font-mono">
                    {inspectSlot.startTime} – {inspectSlot.endTime}
                  </strong>
                </span>
              </div>
              <div className="flex items-center gap-2.5">
                <Layers className="w-4 h-4 text-slate-400 shrink-0" />
                <span>
                  {inspectSlot.className} ({inspectSlot.levelName})
                </span>
              </div>
              <div className="flex items-center gap-2.5">
                <UserCheck className="w-4 h-4 text-slate-400 shrink-0" />
                <span>{inspectSlot.teacherFullName ?? 'Enseignant non affecté'}</span>
              </div>
              <div className="flex items-center gap-2.5">
                <Building2 className="w-4 h-4 text-slate-400 shrink-0" />
                <span>
                  {inspectSlot.effectiveClassroomName
                    ? `${inspectSlot.effectiveClassroomCode ?? ''} ${inspectSlot.effectiveClassroomName}`.trim()
                    : 'Salle non renseignée'}
                </span>
              </div>
              {inspectSlot.notes && (
                <p className="text-xs rounded-xl bg-[#FAF9F5] dark:bg-[#0D1119] p-3 border border-[#E5E2D9] dark:border-[#232B3B]">
                  {inspectSlot.notes}
                </p>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#EFECE4] dark:border-[#1E2534]">
              {canManage && inspectSlot.academicYearStatus !== 'CLOSED' && mode === 'class' && (
                <button
                  type="button"
                  onClick={() => {
                    const target = inspectSlot;
                    setInspectSlot(null);
                    openEditModal(target);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  Modifier
                </button>
              )}
              <button
                type="button"
                onClick={() => setInspectSlot(null)}
                className="px-4 py-2 rounded-xl text-xs font-medium border border-[#E5E2D9] dark:border-[#232B3B] text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Copy Timetable Modal */}
      {copyModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]">
          <div className="w-full max-w-md rounded-2xl border border-[#E5E2D9] dark:border-[#232B3B] bg-[#FFFFFF] dark:bg-[#121721] p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-display font-bold text-slate-900 dark:text-white">
                Copier un emploi du temps
              </h2>
              <button
                type="button"
                onClick={() => setCopyModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Les créneaux des matières communes seront copiés vers la classe cible si aucun conflit d’enseignant ou de salle n’est détecté.
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Classe source
              </label>
              <select
                value={copySourceClassId}
                onChange={(e) => setCopySourceClassId(Number(e.target.value))}
                className="w-full h-10 rounded-xl border border-[#E5E2D9] dark:border-[#232B3B] bg-[#FAF9F5] dark:bg-[#0D1119] px-3 text-sm text-slate-900 dark:text-slate-100"
              >
                {classes
                  .filter((c) => c.id !== selectedClassId)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} — {c.levelName}
                    </option>
                  ))}
              </select>
            </div>
            <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={copyReplaceExisting}
                onChange={(e) => setCopyReplaceExisting(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600"
              />
              <span>Remplacer les créneaux existants de la classe cible</span>
            </label>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#EFECE4] dark:border-[#1E2534]">
              <button
                type="button"
                onClick={() => setCopyModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-medium border border-[#E5E2D9] dark:border-[#232B3B] text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={copySourceClassId <= 0 || copyTimetableMutation.isPending}
                onClick={() => copyTimetableMutation.mutate()}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white cursor-pointer"
              >
                {copyTimetableMutation.isPending ? 'Copie en cours...' : 'Lancer la copie'}
              </button>
            </div>
          </div>
        </div>
      )}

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
