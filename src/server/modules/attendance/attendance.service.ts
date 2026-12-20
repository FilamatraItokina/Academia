import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../shared/errors.ts';
import { recordAuditEvent } from '../audit/audit.service.ts';
import * as classRepo from '../classes/class.repository.ts';
import { emitAttendanceChanged } from './attendance.events.ts';
import * as repo from './attendance.repository.ts';
import {
  getTodayIsoDate,
  type AttendanceRecordsQuery,
  type BulkMarkAttendanceInput,
  type ClassAnalyticsQuery,
  type ClassRollQuery,
  type DailySummaryQuery,
  type UpdateAttendanceInput,
} from './attendance.schema.ts';
import type {
  AttendanceClassAnalyticsItem,
  AttendanceClassAnalyticsResponse,
  AttendanceRecordItem,
  AttendanceTrendPoint,
  ClassRollStudentItem,
  DailyAttendanceSummary,
} from './attendance.types.ts';

interface ActorContext {
  id: number;
  email: string;
  ipAddress?: string;
}

export function computeAbsenteeismRate(absentCount: number, totalEnrolled: number): number {
  if (totalEnrolled <= 0 || absentCount <= 0) return 0;
  return Math.round((absentCount / totalEnrolled) * 1000) / 10;
}

export function computeAttendanceRate(
  presentCount: number,
  lateCount: number,
  totalRecorded: number
): number | null {
  if (totalRecorded <= 0) return null;
  return Math.round(((presentCount + lateCount) / totalRecorded) * 1000) / 10;
}

function buildIsoDateWindow(endDateIso: string, days: number): string[] {
  const dates: string[] = [];
  const end = new Date(`${endDateIso}T00:00:00Z`);
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(end.getTime() - i * 86_400_000);
    dates.push(d.toISOString().slice(0, 10));
  }
  return dates;
}

const STAFF_ANALYTICS_ROLES = new Set([
  'ADMIN',
  'PRINCIPAL',
  'SECRETARY',
  'SUPERVISOR',
]);

export function assertStaffAnalyticsRole(roleCodes: string[]): void {
  if (!roleCodes.some((code) => STAFF_ANALYTICS_ROLES.has(code))) {
    throw new ForbiddenError('Accès réservé aux membres du personnel de l’établissement.');
  }
}

export async function getClassAnalytics(
  query: ClassAnalyticsQuery,
  actorRoleCodes: string[]
): Promise<AttendanceClassAnalyticsResponse> {
  assertStaffAnalyticsRole(actorRoleCodes);

  const days = query.days ?? 7;
  const endDate = getTodayIsoDate();
  const dateWindow = buildIsoDateWindow(endDate, days);
  const startDate = dateWindow[0];

  const raw = await repo.getClassAttendanceAnalyticsData({
    startDate,
    endDate,
    academicYearId: query.academicYearId,
  });

  const byClass = new Map<
    number,
    { presentCount: number; lateCount: number; absentCount: number; excusedCount: number }
  >();
  const byDate = new Map<
    string,
    { presentCount: number; lateCount: number; absentCount: number; excusedCount: number }
  >();

  for (const d of dateWindow) {
    byDate.set(d, { presentCount: 0, lateCount: 0, absentCount: 0, excusedCount: 0 });
  }

  let totalPresent = 0;
  let totalLate = 0;
  let totalAbsent = 0;
  let totalExcused = 0;

  for (const row of raw.attendanceRows) {
    let clsBucket = byClass.get(row.classId);
    if (!clsBucket) {
      clsBucket = { presentCount: 0, lateCount: 0, absentCount: 0, excusedCount: 0 };
      byClass.set(row.classId, clsBucket);
    }
    const dateBucket = byDate.get(row.attendanceDate);

    if (row.status === 'PRESENT') {
      clsBucket.presentCount += 1;
      if (dateBucket) dateBucket.presentCount += 1;
      totalPresent += 1;
    } else if (row.status === 'LATE') {
      clsBucket.lateCount += 1;
      if (dateBucket) dateBucket.lateCount += 1;
      totalLate += 1;
    } else if (row.status === 'ABSENT') {
      clsBucket.absentCount += 1;
      if (dateBucket) dateBucket.absentCount += 1;
      totalAbsent += 1;
    } else if (row.status === 'EXCUSED') {
      clsBucket.excusedCount += 1;
      if (dateBucket) dateBucket.excusedCount += 1;
      totalExcused += 1;
    }
  }

  const classesStats: AttendanceClassAnalyticsItem[] = raw.classes.map((c) => {
    const counts = byClass.get(c.classId) ?? {
      presentCount: 0,
      lateCount: 0,
      absentCount: 0,
      excusedCount: 0,
    };
    const totalRecorded =
      counts.presentCount + counts.lateCount + counts.absentCount + counts.excusedCount;

    return {
      classId: c.classId,
      className: c.className,
      levelName: c.levelName,
      enrolledStudents: c.enrolledStudents,
      presentCount: counts.presentCount,
      lateCount: counts.lateCount,
      absentCount: counts.absentCount,
      excusedCount: counts.excusedCount,
      totalRecorded,
      attendanceRatePct: computeAttendanceRate(
        counts.presentCount,
        counts.lateCount,
        totalRecorded
      ),
    };
  });

  const trend: AttendanceTrendPoint[] = dateWindow.map((date) => {
    const counts = byDate.get(date) ?? {
      presentCount: 0,
      lateCount: 0,
      absentCount: 0,
      excusedCount: 0,
    };
    const totalRecorded =
      counts.presentCount + counts.lateCount + counts.absentCount + counts.excusedCount;
    return {
      date,
      presentCount: counts.presentCount,
      lateCount: counts.lateCount,
      absentCount: counts.absentCount,
      excusedCount: counts.excusedCount,
      totalRecorded,
      attendanceRatePct: computeAttendanceRate(
        counts.presentCount,
        counts.lateCount,
        totalRecorded
      ),
    };
  });

  const totalRecorded = totalPresent + totalLate + totalAbsent + totalExcused;

  return {
    days,
    startDate,
    endDate,
    academicYearId: raw.academicYear?.id ?? null,
    academicYearName: raw.academicYear?.name ?? null,
    totals: {
      totalRecorded,
      presentCount: totalPresent,
      lateCount: totalLate,
      absentCount: totalAbsent,
      excusedCount: totalExcused,
      overallAttendanceRatePct: computeAttendanceRate(
        totalPresent,
        totalLate,
        totalRecorded
      ),
    },
    classes: classesStats,
    trend,
  };
}

export async function getDailySummary(
  query: DailySummaryQuery
): Promise<DailyAttendanceSummary> {
  const date = query.date ?? getTodayIsoDate();
  return repo.getDailyAttendanceSummary(date, query.classId);
}

export async function listAttendanceRecords(
  query: AttendanceRecordsQuery
): Promise<{ startDate: string; endDate: string; items: AttendanceRecordItem[] }> {
  const today = getTodayIsoDate();
  const endDate = query.endDate ?? today;
  const startDate =
    query.startDate ??
    new Date(Date.parse(`${endDate}T00:00:00Z`) - 29 * 86_400_000).toISOString().slice(0, 10);

  if (startDate > endDate) {
    throw new ValidationError('La date de début doit être antérieure ou égale à la date de fin.');
  }

  const items = await repo.listAttendanceRecords({
    startDate,
    endDate,
    classId: query.classId,
    status: query.status,
    search: query.search,
    limit: query.limit,
  });

  return { startDate, endDate, items };
}

export async function getClassRoll(
  query: ClassRollQuery
): Promise<{ classId: number; className: string; date: string; students: ClassRollStudentItem[] }> {
  const cls = await classRepo.findClassById(query.classId);
  if (!cls) throw new NotFoundError('Classe introuvable.');
  const date = query.date ?? getTodayIsoDate();
  const students = await repo.getClassRoll(query.classId, date);
  return {
    classId: cls.id,
    className: cls.name,
    date,
    students,
  };
}

export async function saveBulkAttendance(
  input: BulkMarkAttendanceInput,
  actor: ActorContext
): Promise<{ savedCount: number; date: string; classId: number }> {
  const cls = await classRepo.findClassById(input.classId);
  if (!cls) throw new NotFoundError('Classe introuvable.');
  if (cls.academicYearStatus === 'CLOSED') {
    throw new ForbiddenError('Impossible de modifier les présences sur une année scolaire clôturée.');
  }

  const enrolledIds = new Set(await repo.findActiveStudentIdsInClass(input.classId));
  for (const entry of input.entries) {
    if (!enrolledIds.has(entry.studentId)) {
      throw new ValidationError(
        `L’élève #${entry.studentId} n’est pas inscrit activement dans la classe ${cls.name}.`
      );
    }
  }

  const savedCount = await repo.upsertBulkAttendance({
    classId: cls.id,
    academicYearId: cls.academicYearId,
    date: input.date,
    recordedByUserId: actor.id,
    entries: input.entries,
  });

  const absentsCount = input.entries.filter(
    (e) => e.status === 'ABSENT' || e.status === 'EXCUSED'
  ).length;

  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: 'ATTENDANCE_BULK_SAVED',
    entityType: 'CLASS',
    entityId: String(cls.id),
    details: { date: input.date, savedCount, absentsCount },
    ipAddress: actor.ipAddress,
  });

  emitAttendanceChanged(input.date, cls.id);

  return {
    savedCount,
    date: input.date,
    classId: cls.id,
  };
}

export async function updateAttendance(
  id: number,
  input: UpdateAttendanceInput,
  actor: ActorContext
) {
  const existing = await repo.findAttendanceById(id);
  if (!existing) throw new NotFoundError('Enregistrement de présence introuvable.');

  const cls = await classRepo.findClassById(existing.classId);
  if (cls?.academicYearStatus === 'CLOSED') {
    throw new ForbiddenError('Année scolaire clôturée : modification impossible.');
  }

  const nextStatus = input.status ?? (existing.status as 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED');
  const nextJustified =
    nextStatus === 'EXCUSED'
      ? true
      : input.isJustified !== undefined
        ? input.isJustified
        : existing.isJustified;

  const updated = await repo.updateAttendanceRecord(id, {
    status: input.status,
    reason: input.reason,
    isJustified: nextJustified,
    recordedByUserId: actor.id,
  });

  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: 'ATTENDANCE_UPDATED',
    entityType: 'STUDENT_ATTENDANCE',
    entityId: String(id),
    details: { status: updated.status, isJustified: updated.isJustified },
    ipAddress: actor.ipAddress,
  });

  emitAttendanceChanged(existing.attendanceDate, existing.classId);
  return updated;
}

export async function deleteAttendance(
  id: number,
  actor: ActorContext
): Promise<void> {
  const existing = await repo.findAttendanceById(id);
  if (!existing) throw new NotFoundError('Enregistrement de présence introuvable.');

  const cls = await classRepo.findClassById(existing.classId);
  if (cls?.academicYearStatus === 'CLOSED') {
    throw new ForbiddenError('Année scolaire clôturée : suppression impossible.');
  }

  await repo.deleteAttendanceRecord(id);

  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: 'ATTENDANCE_DELETED',
    entityType: 'STUDENT_ATTENDANCE',
    entityId: String(id),
    details: {
      studentId: existing.studentId,
      classId: existing.classId,
      attendanceDate: existing.attendanceDate,
      previousStatus: existing.status,
    },
    ipAddress: actor.ipAddress,
  });

  emitAttendanceChanged(existing.attendanceDate, existing.classId);
}

