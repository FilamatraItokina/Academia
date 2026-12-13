import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../shared/errors.ts';
import { findAllAcademicYears } from '../academic-years/academic-year.repository.ts';
import type { AcademicYearStatus } from '../academic-years/academic-year.types.ts';
import { recordAuditEvent } from '../audit/audit.service.ts';
import * as classRepo from '../classes/class.repository.ts';
import * as gradeRepo from '../grades/grade.repository.ts';
import * as subjectRepo from '../subjects/subject.repository.ts';
import type { ClassSubjectItem } from '../subjects/subject.types.ts';
import * as teacherRepo from '../teachers/teacher.repository.ts';
import * as repo from './timetable.repository.ts';
import {
  parseTimeToMinutes,
  type ClassroomTimetableQuery,
  type CopyTimetableInput,
  type CreateTimetableSlotInput,
  type MyTimetableQuery,
  type TeacherTimetableQuery,
  type UpdateTimetableSlotInput,
} from './timetable.schema.ts';
import type {
  ClassroomTimetableResponse,
  ClassTimetableResponse,
  MyTimetableResponse,
  SlotType,
  SubjectHoursAllocation,
  TeacherTimetableResponse,
  TimetableSlotItem,
} from './timetable.types.ts';

interface ActorContext {
  id: number;
  email: string;
  roleCodes: string[];
  ipAddress?: string;
}

const STAFF_ROLES = new Set(['ADMIN', 'PRINCIPAL', 'SECRETARY', 'TEACHER', 'SUPERVISOR']);

export function isStaffOrTeacherRole(roleCodes: string[]): boolean {
  return roleCodes.some((code) => STAFF_ROLES.has(code));
}

export function slotsOverlap(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string
): boolean {
  const aStartMin = parseTimeToMinutes(aStart);
  const aEndMin = parseTimeToMinutes(aEnd);
  const bStartMin = parseTimeToMinutes(bStart);
  const bEndMin = parseTimeToMinutes(bEnd);

  if (aStartMin < 0 || aEndMin < 0 || bStartMin < 0 || bEndMin < 0) {
    return false;
  }

  return aStartMin < bEndMin && bStartMin < aEndMin;
}

export interface ConflictCandidate {
  excludeSlotId?: number;
  classId: number;
  teacherId: number | null;
  effectiveClassroomId: number | null;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
}

export interface TimetableConflictDetail {
  type: 'CLASS' | 'TEACHER' | 'CLASSROOM';
  message: string;
  conflictingSlotId: number;
}

export function detectTimetableConflicts(
  candidate: ConflictCandidate,
  existingYearSlots: TimetableSlotItem[]
): TimetableConflictDetail | null {
  for (const existing of existingYearSlots) {
    if (candidate.excludeSlotId && existing.id === candidate.excludeSlotId) {
      continue;
    }
    if (existing.dayOfWeek !== candidate.dayOfWeek) {
      continue;
    }
    if (!slotsOverlap(candidate.startTime, candidate.endTime, existing.startTime, existing.endTime)) {
      continue;
    }

    if (existing.classId === candidate.classId) {
      return {
        type: 'CLASS',
        conflictingSlotId: existing.id,
        message: `Conflit de classe : ${existing.className} a déjà « ${existing.subjectName} » de ${existing.startTime} à ${existing.endTime}.`,
      };
    }

    if (
      candidate.teacherId !== null &&
      existing.teacherId !== null &&
      existing.teacherId === candidate.teacherId
    ) {
      return {
        type: 'TEACHER',
        conflictingSlotId: existing.id,
        message: `Conflit d’enseignant : ${existing.teacherFullName ?? 'Cet enseignant'} intervient déjà en ${existing.className} (${existing.subjectName}) de ${existing.startTime} à ${existing.endTime}.`,
      };
    }

    if (
      candidate.effectiveClassroomId !== null &&
      existing.effectiveClassroomId !== null &&
      existing.effectiveClassroomId === candidate.effectiveClassroomId
    ) {
      return {
        type: 'CLASSROOM',
        conflictingSlotId: existing.id,
        message: `Conflit de salle : ${existing.effectiveClassroomName ?? 'Cette salle'} est déjà occupée par ${existing.className} (${existing.subjectName}) de ${existing.startTime} à ${existing.endTime}.`,
      };
    }
  }

  return null;
}

export function computeSubjectHoursAllocations(
  classSubjectsList: ClassSubjectItem[],
  slots: TimetableSlotItem[]
): SubjectHoursAllocation[] {
  const minutesByClassSubject = new Map<number, { minutes: number; count: number }>();

  for (const slot of slots) {
    const prev = minutesByClassSubject.get(slot.classSubjectId) ?? { minutes: 0, count: 0 };
    minutesByClassSubject.set(slot.classSubjectId, {
      minutes: prev.minutes + slot.durationMinutes,
      count: prev.count + 1,
    });
  }

  return classSubjectsList.map((cs) => {
    const stats = minutesByClassSubject.get(cs.id) ?? { minutes: 0, count: 0 };
    const plannedHours = Math.round((stats.minutes / 60) * 100) / 100;
    const remainingHours = Math.round((cs.weeklyHours - plannedHours) * 100) / 100;
    return {
      classSubjectId: cs.id,
      subjectId: cs.subjectId,
      subjectCode: cs.subjectCode,
      subjectName: cs.subjectName,
      subjectDepartment: cs.subjectDepartment,
      teacherId: cs.teacherId,
      teacherFullName: cs.teacherFullName,
      targetHours: cs.weeklyHours,
      plannedHours,
      remainingHours,
      slotCount: stats.count,
    };
  });
}

function sumPlannedHours(slots: TimetableSlotItem[]): number {
  const totalMinutes = slots.reduce((sum, s) => sum + s.durationMinutes, 0);
  return Math.round((totalMinutes / 60) * 100) / 100;
}

async function resolveSelectedAcademicYear(academicYearId?: number) {
  const years = await findAllAcademicYears();
  if (years.length === 0) return null;
  if (academicYearId) {
    const found = years.find((y) => y.id === academicYearId);
    if (!found) throw new NotFoundError('Année scolaire introuvable.');
    return found;
  }
  return years.find((y) => y.status === 'ACTIVE') ?? years[0];
}

export async function getClassTimetable(
  classId: number,
  actor: ActorContext
): Promise<ClassTimetableResponse> {
  const cls = await classRepo.findClassById(classId);
  if (!cls) {
    throw new NotFoundError('Classe introuvable.');
  }

  // Enforce student/parent ownership if caller is not staff/teacher
  if (!isStaffOrTeacherRole(actor.roleCodes)) {
    const accessibleStudents = await gradeRepo.findAccessibleStudentsForUser(
      actor.id,
      actor.roleCodes
    );
    const hasClassAccess = accessibleStudents.some((s) => s.classId === classId);
    if (!hasClassAccess) {
      throw new ForbiddenError(
        'Vous ne pouvez consulter que l’emploi du temps de votre classe.'
      );
    }
  }

  const [slots, classSubjectsList] = await Promise.all([
    repo.findTimetableSlotsByClassId(classId),
    subjectRepo.findClassSubjectsByClassId(classId),
  ]);

  const allocations = computeSubjectHoursAllocations(classSubjectsList, slots);
  const totalPlannedHours = sumPlannedHours(slots);
  const totalTargetHours =
    Math.round(classSubjectsList.reduce((acc, cs) => acc + cs.weeklyHours, 0) * 100) / 100;

  return {
    classInfo: {
      id: cls.id,
      name: cls.name,
      levelName: cls.levelName,
      academicYearId: cls.academicYearId,
      academicYearName: cls.academicYearName,
      academicYearStatus: cls.academicYearStatus as AcademicYearStatus,
      homeroomId: cls.classroomId,
      homeroomCode: cls.classroomCode,
      homeroomName: cls.classroomName,
    },
    slots,
    allocations,
    summary: {
      totalSlots: slots.length,
      totalPlannedHours,
      totalTargetHours,
      unassignedSubjectsCount: allocations.filter((a) => a.slotCount === 0).length,
    },
  };
}

export async function getTeacherTimetable(
  query: TeacherTimetableQuery,
  actor: ActorContext
): Promise<TeacherTimetableResponse> {
  if (!isStaffOrTeacherRole(actor.roleCodes)) {
    throw new ForbiddenError('Consultation réservée au personnel et aux enseignants.');
  }

  const teacher = await teacherRepo.findTeacherById(query.teacherId);
  if (!teacher) {
    throw new NotFoundError('Enseignant introuvable.');
  }

  const selectedYear = await resolveSelectedAcademicYear(query.academicYearId);
  const slots = selectedYear
    ? await repo.findTimetableSlotsByTeacherId(teacher.id, selectedYear.id)
    : [];

  const uniqueClasses = new Set(slots.map((s) => s.classId));

  return {
    teacherInfo: {
      id: teacher.id,
      employeeCode: teacher.employeeCode,
      fullName: `${teacher.lastName} ${teacher.firstName}`,
      specialty: teacher.specialty,
    },
    academicYear: selectedYear
      ? {
          id: selectedYear.id,
          name: selectedYear.name,
          status: selectedYear.status,
        }
      : null,
    slots,
    summary: {
      totalSlots: slots.length,
      totalPlannedHours: sumPlannedHours(slots),
      classesCount: uniqueClasses.size,
    },
  };
}

export async function getClassroomTimetable(
  query: ClassroomTimetableQuery,
  actor: ActorContext
): Promise<ClassroomTimetableResponse> {
  if (!isStaffOrTeacherRole(actor.roleCodes)) {
    throw new ForbiddenError('Consultation réservée au personnel de l’établissement.');
  }

  const room = await classRepo.findClassroomById(query.classroomId);
  if (!room) {
    throw new NotFoundError('Salle introuvable.');
  }

  const selectedYear = await resolveSelectedAcademicYear(query.academicYearId);
  const slots = selectedYear
    ? await repo.findTimetableSlotsByClassroomId(room.id, selectedYear.id)
    : [];

  const totalPlannedHours = sumPlannedHours(slots);
  // Standard weekly room capacity benchmark: 44h/week (Mon–Fri 8h + Sat 4h)
  const occupancyRatePct = Math.min(
    100,
    Math.round((totalPlannedHours / 44) * 1000) / 10
  );

  return {
    classroomInfo: {
      id: room.id,
      code: room.code,
      name: room.name,
      building: room.building,
      roomType: room.roomType,
      capacity: room.capacity,
    },
    academicYear: selectedYear
      ? {
          id: selectedYear.id,
          name: selectedYear.name,
          status: selectedYear.status,
        }
      : null,
    slots,
    summary: {
      totalSlots: slots.length,
      totalPlannedHours,
      occupancyRatePct,
    },
  };
}

export async function getMyTimetable(
  query: MyTimetableQuery,
  actor: ActorContext
): Promise<MyTimetableResponse> {
  // Check teacher profile first if user is a TEACHER and not explicitly querying a student
  if (actor.roleCodes.includes('TEACHER') && !query.studentId) {
    const teacherRef = await gradeRepo.findTeacherByUserId(actor.id);
    if (teacherRef) {
      const teacher = await teacherRepo.findTeacherById(teacherRef.id);
      if (teacher) {
        const selectedYear = await resolveSelectedAcademicYear(query.academicYearId);
        const slots = selectedYear
          ? await repo.findTimetableSlotsByTeacherId(teacher.id, selectedYear.id)
          : [];
        return {
          mode: 'TEACHER',
          students: [],
          selectedStudentId: null,
          teacherInfo: {
            id: teacher.id,
            employeeCode: teacher.employeeCode,
            fullName: `${teacher.lastName} ${teacher.firstName}`,
            specialty: teacher.specialty,
          },
          classInfo: null,
          academicYear: selectedYear
            ? {
                id: selectedYear.id,
                name: selectedYear.name,
                status: selectedYear.status,
              }
            : null,
          slots,
          allocations: [],
          totalPlannedHours: sumPlannedHours(slots),
        };
      }
    }
  }

  const accessibleStudents = await gradeRepo.findAccessibleStudentsForUser(
    actor.id,
    actor.roleCodes
  );

  if (accessibleStudents.length === 0) {
    return {
      mode: 'STUDENT_PARENT',
      students: [],
      selectedStudentId: null,
      teacherInfo: null,
      classInfo: null,
      academicYear: null,
      slots: [],
      allocations: [],
      totalPlannedHours: 0,
    };
  }

  const selectedStudent =
    (query.studentId
      ? accessibleStudents.find((s) => s.id === query.studentId)
      : undefined) ?? accessibleStudents[0];

  if (!selectedStudent.classId) {
    return {
      mode: 'STUDENT_PARENT',
      students: accessibleStudents.map((s) => ({
        id: s.id,
        matricule: s.matricule,
        firstName: s.firstName,
        lastName: s.lastName,
        classId: s.classId,
        className: s.className,
      })),
      selectedStudentId: selectedStudent.id,
      teacherInfo: null,
      classInfo: null,
      academicYear: null,
      slots: [],
      allocations: [],
      totalPlannedHours: 0,
    };
  }

  const [cls, slots, classSubjectsList] = await Promise.all([
    classRepo.findClassById(selectedStudent.classId),
    repo.findTimetableSlotsByClassId(selectedStudent.classId),
    subjectRepo.findClassSubjectsByClassId(selectedStudent.classId),
  ]);

  const allocations = computeSubjectHoursAllocations(classSubjectsList, slots);

  return {
    mode: 'STUDENT_PARENT',
    students: accessibleStudents.map((s) => ({
      id: s.id,
      matricule: s.matricule,
      firstName: s.firstName,
      lastName: s.lastName,
      classId: s.classId,
      className: s.className,
    })),
    selectedStudentId: selectedStudent.id,
    teacherInfo: null,
    classInfo: cls
      ? {
          id: cls.id,
          name: cls.name,
          levelName: cls.levelName,
          academicYearId: cls.academicYearId,
          academicYearName: cls.academicYearName,
          homeroomName: cls.classroomName,
        }
      : null,
    academicYear: cls
      ? {
          id: cls.academicYearId,
          name: cls.academicYearName,
          status: cls.academicYearStatus as AcademicYearStatus,
        }
      : null,
    slots,
    allocations,
    totalPlannedHours: sumPlannedHours(slots),
  };
}

export async function createTimetableSlot(
  input: CreateTimetableSlotInput,
  actor: ActorContext
): Promise<TimetableSlotItem> {
  const cs = await repo.findClassSubjectTimetableContext(input.classSubjectId);
  if (!cs) {
    throw new NotFoundError('Matière de classe introuvable.');
  }
  if (cs.academicYearStatus === 'CLOSED') {
    throw new ForbiddenError(
      'Impossible de modifier l’emploi du temps d’une année scolaire clôturée.'
    );
  }
  if (cs.classIsArchived) {
    throw new ValidationError('Impossible de planifier un cours sur une classe archivée.');
  }

  if (input.classroomId !== null) {
    const room = await classRepo.findClassroomById(input.classroomId);
    if (!room) {
      throw new NotFoundError('Salle sélectionnée introuvable.');
    }
    if (!room.isActive) {
      throw new ValidationError('La salle sélectionnée est inactive.');
    }
  }

  const effectiveClassroomId = input.classroomId ?? cs.homeroomId ?? null;
  const sameDaySlots = await repo.findYearSlotsOnDay(cs.academicYearId, input.dayOfWeek);

  const conflict = detectTimetableConflicts(
    {
      classId: cs.classId,
      teacherId: cs.teacherId,
      effectiveClassroomId,
      dayOfWeek: input.dayOfWeek,
      startTime: input.startTime,
      endTime: input.endTime,
    },
    sameDaySlots
  );

  if (conflict) {
    throw new ConflictError(conflict.message);
  }

  const created = await repo.insertTimetableSlot({
    classSubjectId: input.classSubjectId,
    classroomId: input.classroomId,
    dayOfWeek: input.dayOfWeek,
    startTime: input.startTime,
    endTime: input.endTime,
    slotType: input.slotType,
    notes: input.notes ?? '',
    createdByUserId: actor.id,
  });

  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: 'TIMETABLE_SLOT_CREATED',
    entityType: 'TIMETABLE_SLOT',
    entityId: String(created.id),
    details: {
      className: created.className,
      subjectName: created.subjectName,
      dayOfWeek: created.dayOfWeek,
      startTime: created.startTime,
      endTime: created.endTime,
      classroomName: created.effectiveClassroomName,
    },
    ipAddress: actor.ipAddress,
  });

  return created;
}

export async function updateTimetableSlot(
  id: number,
  input: UpdateTimetableSlotInput,
  actor: ActorContext
): Promise<TimetableSlotItem> {
  const existing = await repo.findTimetableSlotById(id);
  if (!existing) {
    throw new NotFoundError('Créneau horaire introuvable.');
  }
  if (existing.academicYearStatus === 'CLOSED') {
    throw new ForbiddenError(
      'Impossible de modifier l’emploi du temps d’une année scolaire clôturée.'
    );
  }

  const nextClassSubjectId = input.classSubjectId ?? existing.classSubjectId;
  const cs = await repo.findClassSubjectTimetableContext(nextClassSubjectId);
  if (!cs) {
    throw new NotFoundError('Matière de classe introuvable.');
  }
  if (cs.academicYearStatus === 'CLOSED') {
    throw new ForbiddenError('Année scolaire clôturée.');
  }
  if (cs.classIsArchived) {
    throw new ValidationError('Impossible d’affecter un créneau à une classe archivée.');
  }

  const nextClassroomId =
    input.classroomId !== undefined ? input.classroomId : existing.classroomId;

  if (nextClassroomId !== null) {
    const room = await classRepo.findClassroomById(nextClassroomId);
    if (!room) {
      throw new NotFoundError('Salle sélectionnée introuvable.');
    }
    if (!room.isActive) {
      throw new ValidationError('La salle sélectionnée est inactive.');
    }
  }

  const nextDayOfWeek = input.dayOfWeek ?? existing.dayOfWeek;
  const nextStartTime = input.startTime ?? existing.startTime;
  const nextEndTime = input.endTime ?? existing.endTime;

  const startMin = parseTimeToMinutes(nextStartTime);
  const endMin = parseTimeToMinutes(nextEndTime);
  if (startMin < 6 * 60 || endMin > 21 * 60 || endMin - startMin < 15) {
    throw new ValidationError(
      'Les horaires doivent être compris entre 06:00 et 21:00 (durée minimale de 15 min).'
    );
  }

  const effectiveClassroomId = nextClassroomId ?? cs.homeroomId ?? null;
  const sameDaySlots = await repo.findYearSlotsOnDay(
    cs.academicYearId,
    nextDayOfWeek,
    existing.id
  );

  const conflict = detectTimetableConflicts(
    {
      excludeSlotId: existing.id,
      classId: cs.classId,
      teacherId: cs.teacherId,
      effectiveClassroomId,
      dayOfWeek: nextDayOfWeek,
      startTime: nextStartTime,
      endTime: nextEndTime,
    },
    sameDaySlots
  );

  if (conflict) {
    throw new ConflictError(conflict.message);
  }

  const updated = await repo.updateTimetableSlotRecord(id, {
    ...(input.classSubjectId !== undefined ? { classSubjectId: input.classSubjectId } : {}),
    ...(input.classroomId !== undefined ? { classroomId: input.classroomId } : {}),
    ...(input.dayOfWeek !== undefined ? { dayOfWeek: input.dayOfWeek } : {}),
    ...(input.startTime !== undefined ? { startTime: input.startTime } : {}),
    ...(input.endTime !== undefined ? { endTime: input.endTime } : {}),
    ...(input.slotType !== undefined ? { slotType: input.slotType } : {}),
    ...(input.notes !== undefined ? { notes: input.notes } : {}),
  });

  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: 'TIMETABLE_SLOT_UPDATED',
    entityType: 'TIMETABLE_SLOT',
    entityId: String(updated.id),
    details: {
      className: updated.className,
      subjectName: updated.subjectName,
      dayOfWeek: updated.dayOfWeek,
      startTime: updated.startTime,
      endTime: updated.endTime,
    },
    ipAddress: actor.ipAddress,
  });

  return updated;
}

export async function deleteTimetableSlot(
  id: number,
  actor: ActorContext
): Promise<void> {
  const existing = await repo.findTimetableSlotById(id);
  if (!existing) {
    throw new NotFoundError('Créneau horaire introuvable.');
  }
  if (existing.academicYearStatus === 'CLOSED') {
    throw new ForbiddenError(
      'Impossible de supprimer un créneau d’une année scolaire clôturée.'
    );
  }

  await repo.deleteTimetableSlotRecord(id);

  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: 'TIMETABLE_SLOT_DELETED',
    entityType: 'TIMETABLE_SLOT',
    entityId: String(id),
    details: {
      className: existing.className,
      subjectName: existing.subjectName,
      dayOfWeek: existing.dayOfWeek,
      startTime: existing.startTime,
      endTime: existing.endTime,
    },
    ipAddress: actor.ipAddress,
  });
}

export async function clearClassTimetable(
  classId: number,
  actor: ActorContext
): Promise<{ deletedCount: number }> {
  const cls = await classRepo.findClassById(classId);
  if (!cls) {
    throw new NotFoundError('Classe introuvable.');
  }
  if (cls.academicYearStatus === 'CLOSED') {
    throw new ForbiddenError('Année scolaire clôturée.');
  }

  const deletedCount = await repo.deleteTimetableSlotsByClassId(classId);

  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: 'TIMETABLE_CLEARED',
    entityType: 'CLASS',
    entityId: String(classId),
    details: {
      className: cls.name,
      deletedCount,
    },
    ipAddress: actor.ipAddress,
  });

  return { deletedCount };
}

export async function copyClassTimetable(
  targetClassId: number,
  input: CopyTimetableInput,
  actor: ActorContext
): Promise<{ copiedCount: number; skippedCount: number; skippedReasons: string[] }> {
  if (targetClassId === input.sourceClassId) {
    throw new ValidationError('La classe source et la classe cible doivent être différentes.');
  }

  const [targetCls, sourceCls] = await Promise.all([
    classRepo.findClassById(targetClassId),
    classRepo.findClassById(input.sourceClassId),
  ]);

  if (!targetCls || !sourceCls) {
    throw new NotFoundError('Classe source ou cible introuvable.');
  }
  if (targetCls.academicYearStatus === 'CLOSED') {
    throw new ForbiddenError(
      'Impossible de modifier l’emploi du temps d’une année scolaire clôturée.'
    );
  }
  if (targetCls.isArchived) {
    throw new ValidationError('Impossible de copier vers une classe archivée.');
  }

  const [sourceSlots, targetSubjects, allTargetYearSlots] = await Promise.all([
    repo.findTimetableSlotsByClassId(input.sourceClassId),
    subjectRepo.findClassSubjectsByClassId(targetClassId),
    repo.findYearSlotsAllDays(targetCls.academicYearId),
  ]);

  if (sourceSlots.length === 0) {
    throw new ValidationError('La classe source ne possède aucun créneau à copier.');
  }

  const targetSubjectBySubjectId = new Map(
    targetSubjects.map((cs) => [cs.subjectId, cs])
  );

  // Build simulated year slots list (exclude target class slots if replacing)
  const simulatedSlots: TimetableSlotItem[] = input.replaceExisting
    ? allTargetYearSlots.filter((s) => s.classId !== targetClassId)
    : [...allTargetYearSlots];

  const entriesToInsert: Array<{
    classSubjectId: number;
    classroomId: number | null;
    dayOfWeek: number;
    startTime: string;
    endTime: string;
    slotType: SlotType;
    notes: string;
    createdByUserId: number;
  }> = [];
  const skippedReasons: string[] = [];

  for (const src of sourceSlots) {
    const matchingTargetSubject = targetSubjectBySubjectId.get(src.subjectId);
    if (!matchingTargetSubject) {
      skippedReasons.push(
        `${src.subjectName} (${src.startTime}-${src.endTime}) : matière absente du programme cible.`
      );
      continue;
    }

    // Preserve specialized room override only if different from source class homeroom; otherwise use target homeroom
    const preserveRoomOverride =
      src.classroomId !== null && src.classroomId !== sourceCls.classroomId
        ? src.classroomId
        : null;
    const effectiveClassroomId = preserveRoomOverride ?? targetCls.classroomId ?? null;

    const conflict = detectTimetableConflicts(
      {
        classId: targetClassId,
        teacherId: matchingTargetSubject.teacherId,
        effectiveClassroomId,
        dayOfWeek: src.dayOfWeek,
        startTime: src.startTime,
        endTime: src.endTime,
      },
      simulatedSlots
    );

    if (conflict) {
      skippedReasons.push(
        `${src.subjectName} (${src.startTime}-${src.endTime}) : ${conflict.message}`
      );
      continue;
    }

    entriesToInsert.push({
      classSubjectId: matchingTargetSubject.id,
      classroomId: preserveRoomOverride,
      dayOfWeek: src.dayOfWeek,
      startTime: src.startTime,
      endTime: src.endTime,
      slotType: src.slotType,
      notes: src.notes,
      createdByUserId: actor.id,
    });

    // Add virtual slot so subsequent slots in same copy batch check against already accepted slots
    simulatedSlots.push({
      ...src,
      id: -1000 - entriesToInsert.length,
      classSubjectId: matchingTargetSubject.id,
      classId: targetClassId,
      className: targetCls.name,
      teacherId: matchingTargetSubject.teacherId,
      teacherFullName: matchingTargetSubject.teacherFullName,
      classroomId: preserveRoomOverride,
      effectiveClassroomId,
      effectiveClassroomName: targetCls.classroomName,
    });
  }

  const copiedCount = await repo.insertTimetableSlotsBatch(
    entriesToInsert,
    input.replaceExisting ? targetClassId : undefined
  );

  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: 'TIMETABLE_COPIED',
    entityType: 'CLASS',
    entityId: String(targetClassId),
    details: {
      sourceClassName: sourceCls.name,
      targetClassName: targetCls.name,
      replaceExisting: input.replaceExisting,
      copiedCount,
      skippedCount: skippedReasons.length,
    },
    ipAddress: actor.ipAddress,
  });

  return {
    copiedCount,
    skippedCount: skippedReasons.length,
    skippedReasons,
  };
}
