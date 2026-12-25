import { and, asc, eq, ne, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { db } from '../../../db/index.ts';
import {
  academicYears,
  classes,
  classrooms,
  classSubjects,
  levels,
  subjects,
  teachers,
  timetableSlots,
} from '../../../db/schema.ts';
import type { AcademicYearStatus } from '../academic-years/academic-year.types.ts';
import { parseTimeToMinutes } from './timetable.schema.ts';
import type { SlotType, TimetableSlotItem } from './timetable.types.ts';

const slotClassroomAlias = alias(classrooms, 'slot_classroom');
const homeroomAlias = alias(classrooms, 'class_homeroom');

function mapJoinedSlotRow(row: {
  slot: typeof timetableSlots.$inferSelect;
  classSubjectId: number;
  classId: number;
  className: string;
  levelName: string;
  academicYearId: number;
  academicYearName: string;
  academicYearStatus: string;
  subjectId: number;
  subjectCode: string;
  subjectName: string;
  subjectDepartment: string;
  subjectColor: string;
  subjectDisciplineColor: string;
  weeklyHoursTarget: string;
  teacherId: number | null;
  teacherEmployeeCode: string | null;
  teacherFirstName: string | null;
  teacherLastName: string | null;
  slotClassroomCode: string | null;
  slotClassroomName: string | null;
  homeroomId: number | null;
  homeroomCode: string | null;
  homeroomName: string | null;
}): TimetableSlotItem {
  const startMin = parseTimeToMinutes(row.slot.startTime);
  const endMin = parseTimeToMinutes(row.slot.endTime);
  const durationMinutes = startMin >= 0 && endMin > startMin ? endMin - startMin : 0;

  const effectiveClassroomId = row.slot.classroomId ?? row.homeroomId ?? null;
  const effectiveClassroomCode =
    row.slot.classroomId !== null ? row.slotClassroomCode : row.homeroomCode;
  const effectiveClassroomName =
    row.slot.classroomId !== null ? row.slotClassroomName : row.homeroomName;

  return {
    id: row.slot.id,
    classSubjectId: row.classSubjectId,
    classId: row.classId,
    className: row.className,
    levelName: row.levelName,
    academicYearId: row.academicYearId,
    academicYearName: row.academicYearName,
    academicYearStatus: row.academicYearStatus as AcademicYearStatus,
    subjectId: row.subjectId,
    subjectCode: row.subjectCode,
    subjectName: row.subjectName,
    subjectDepartment: row.subjectDepartment,
    subjectColor: row.subjectColor || '#2563EB',
    subjectDisciplineColor: row.subjectDisciplineColor || row.subjectColor || '#1E40AF',
    weeklyHoursTarget: Number(row.weeklyHoursTarget),
    teacherId: row.teacherId,
    teacherEmployeeCode: row.teacherEmployeeCode ?? null,
    teacherFullName:
      row.teacherFirstName && row.teacherLastName
        ? `${row.teacherLastName} ${row.teacherFirstName}`
        : null,
    classroomId: row.slot.classroomId,
    classroomCode: row.slotClassroomCode ?? null,
    classroomName: row.slotClassroomName ?? null,
    effectiveClassroomId,
    effectiveClassroomCode: effectiveClassroomCode ?? null,
    effectiveClassroomName: effectiveClassroomName ?? null,
    dayOfWeek: row.slot.dayOfWeek,
    startTime: row.slot.startTime,
    endTime: row.slot.endTime,
    durationMinutes,
    slotType: row.slot.slotType as SlotType,
    notes: row.slot.notes,
    createdAt: row.slot.createdAt.toISOString(),
    updatedAt: row.slot.updatedAt.toISOString(),
  };
}

async function queryTimetableSlots(
  whereClause?: ReturnType<typeof and>
): Promise<TimetableSlotItem[]> {
  try {
    const rows = await db
      .select({
        slot: timetableSlots,
        classSubjectId: classSubjects.id,
        classId: classes.id,
        className: classes.name,
        levelName: levels.name,
        academicYearId: academicYears.id,
        academicYearName: academicYears.name,
        academicYearStatus: academicYears.status,
        subjectId: subjects.id,
        subjectCode: subjects.code,
        subjectName: subjects.name,
        subjectDepartment: subjects.department,
        subjectColor: subjects.color,
        subjectDisciplineColor: subjects.disciplineColor,
        weeklyHoursTarget: classSubjects.weeklyHours,
        teacherId: classSubjects.teacherId,
        teacherEmployeeCode: teachers.employeeCode,
        teacherFirstName: teachers.firstName,
        teacherLastName: teachers.lastName,
        slotClassroomCode: slotClassroomAlias.code,
        slotClassroomName: slotClassroomAlias.name,
        homeroomId: classes.classroomId,
        homeroomCode: homeroomAlias.code,
        homeroomName: homeroomAlias.name,
      })
      .from(timetableSlots)
      .innerJoin(classSubjects, eq(timetableSlots.classSubjectId, classSubjects.id))
      .innerJoin(classes, eq(classSubjects.classId, classes.id))
      .innerJoin(levels, eq(classes.levelId, levels.id))
      .innerJoin(academicYears, eq(classes.academicYearId, academicYears.id))
      .innerJoin(subjects, eq(classSubjects.subjectId, subjects.id))
      .leftJoin(teachers, eq(classSubjects.teacherId, teachers.id))
      .leftJoin(slotClassroomAlias, eq(timetableSlots.classroomId, slotClassroomAlias.id))
      .leftJoin(homeroomAlias, eq(classes.classroomId, homeroomAlias.id))
      .where(whereClause)
      .orderBy(asc(timetableSlots.dayOfWeek), asc(timetableSlots.startTime), asc(timetableSlots.id));

    return rows.map(mapJoinedSlotRow);
  } catch (error) {
    console.error('Database query failed in queryTimetableSlots:', error);
    throw new Error('Impossible de charger les créneaux horaires.', { cause: error });
  }
}

export async function findTimetableSlotById(id: number): Promise<TimetableSlotItem | null> {
  const rows = await queryTimetableSlots(and(eq(timetableSlots.id, id)));
  return rows[0] ?? null;
}

export async function findTimetableSlotsByClassId(
  classId: number
): Promise<TimetableSlotItem[]> {
  return queryTimetableSlots(and(eq(classes.id, classId)));
}

export async function findTimetableSlotsByTeacherId(
  teacherId: number,
  academicYearId?: number
): Promise<TimetableSlotItem[]> {
  const conditions = [eq(classSubjects.teacherId, teacherId)];
  if (academicYearId) {
    conditions.push(eq(classes.academicYearId, academicYearId));
  }
  return queryTimetableSlots(and(...conditions));
}

export async function findTimetableSlotsByClassroomId(
  classroomId: number,
  academicYearId?: number
): Promise<TimetableSlotItem[]> {
  // Match either explicit slot room override OR slots inheriting the class's homeroom
  const roomMatch = or(
    eq(timetableSlots.classroomId, classroomId),
    and(eq(classes.classroomId, classroomId), eq(timetableSlots.classroomId, null as unknown as number))
  );
  // Wait: drizzle isNull is safer for nullable equality
  const allYearSlots = await queryTimetableSlots(
    academicYearId ? and(eq(classes.academicYearId, academicYearId)) : undefined
  );
  void roomMatch;
  return allYearSlots.filter((slot) => slot.effectiveClassroomId === classroomId);
}

export async function findYearSlotsOnDay(
  academicYearId: number,
  dayOfWeek: number,
  excludeSlotId?: number
): Promise<TimetableSlotItem[]> {
  const conditions = [
    eq(classes.academicYearId, academicYearId),
    eq(timetableSlots.dayOfWeek, dayOfWeek),
  ];
  if (excludeSlotId) {
    conditions.push(ne(timetableSlots.id, excludeSlotId));
  }
  return queryTimetableSlots(and(...conditions));
}

export async function findYearSlotsAllDays(
  academicYearId: number
): Promise<TimetableSlotItem[]> {
  return queryTimetableSlots(and(eq(classes.academicYearId, academicYearId)));
}

export async function findClassSubjectTimetableContext(classSubjectId: number) {
  try {
    const rows = await db
      .select({
        id: classSubjects.id,
        classId: classes.id,
        className: classes.name,
        classIsArchived: classes.isArchived,
        homeroomId: classes.classroomId,
        academicYearId: academicYears.id,
        academicYearName: academicYears.name,
        academicYearStatus: academicYears.status,
        subjectId: subjects.id,
        subjectCode: subjects.code,
        subjectName: subjects.name,
        teacherId: classSubjects.teacherId,
        teacherFirstName: teachers.firstName,
        teacherLastName: teachers.lastName,
      })
      .from(classSubjects)
      .innerJoin(classes, eq(classSubjects.classId, classes.id))
      .innerJoin(academicYears, eq(classes.academicYearId, academicYears.id))
      .innerJoin(subjects, eq(classSubjects.subjectId, subjects.id))
      .leftJoin(teachers, eq(classSubjects.teacherId, teachers.id))
      .where(eq(classSubjects.id, classSubjectId))
      .limit(1);

    const row = rows[0];
    if (!row) return null;
    return {
      ...row,
      teacherFullName:
        row.teacherFirstName && row.teacherLastName
          ? `${row.teacherLastName} ${row.teacherFirstName}`
          : null,
    };
  } catch (error) {
    console.error('Database query failed in findClassSubjectTimetableContext:', error);
    throw new Error('Impossible de vérifier la matière de classe.', { cause: error });
  }
}

export async function insertTimetableSlot(input: {
  classSubjectId: number;
  classroomId: number | null;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  slotType: SlotType;
  notes: string;
  createdByUserId: number;
}): Promise<TimetableSlotItem> {
  try {
    const inserted = await db
      .insert(timetableSlots)
      .values({
        classSubjectId: input.classSubjectId,
        classroomId: input.classroomId,
        dayOfWeek: input.dayOfWeek,
        startTime: input.startTime,
        endTime: input.endTime,
        slotType: input.slotType,
        notes: input.notes,
        createdByUserId: input.createdByUserId,
      })
      .returning({ id: timetableSlots.id });

    const created = await findTimetableSlotById(inserted[0].id);
    if (!created) throw new Error('Créneau créé introuvable.');
    return created;
  } catch (error) {
    console.error('Database query failed in insertTimetableSlot:', error);
    throw new Error('Échec de l’enregistrement du créneau horaire.', { cause: error });
  }
}

export async function updateTimetableSlotRecord(
  id: number,
  updates: Partial<{
    classSubjectId: number;
    classroomId: number | null;
    dayOfWeek: number;
    startTime: string;
    endTime: string;
    slotType: SlotType;
    notes: string;
  }>
): Promise<TimetableSlotItem> {
  try {
    await db
      .update(timetableSlots)
      .set({
        ...(updates.classSubjectId !== undefined ? { classSubjectId: updates.classSubjectId } : {}),
        ...(updates.classroomId !== undefined ? { classroomId: updates.classroomId } : {}),
        ...(updates.dayOfWeek !== undefined ? { dayOfWeek: updates.dayOfWeek } : {}),
        ...(updates.startTime !== undefined ? { startTime: updates.startTime } : {}),
        ...(updates.endTime !== undefined ? { endTime: updates.endTime } : {}),
        ...(updates.slotType !== undefined ? { slotType: updates.slotType } : {}),
        ...(updates.notes !== undefined ? { notes: updates.notes } : {}),
        updatedAt: new Date(),
      })
      .where(eq(timetableSlots.id, id));

    const updated = await findTimetableSlotById(id);
    if (!updated) throw new Error('Créneau horaire introuvable.');
    return updated;
  } catch (error) {
    console.error('Database query failed in updateTimetableSlotRecord:', error);
    throw new Error('Échec de la mise à jour du créneau horaire.', { cause: error });
  }
}

export async function deleteTimetableSlotRecord(id: number): Promise<void> {
  try {
    await db.delete(timetableSlots).where(eq(timetableSlots.id, id));
  } catch (error) {
    console.error('Database query failed in deleteTimetableSlotRecord:', error);
    throw new Error('Échec de la suppression du créneau horaire.', { cause: error });
  }
}

export async function deleteTimetableSlotsByClassId(classId: number): Promise<number> {
  try {
    const classSlots = await findTimetableSlotsByClassId(classId);
    if (classSlots.length === 0) return 0;

    await db.transaction(async (tx) => {
      for (const s of classSlots) {
        await tx.delete(timetableSlots).where(eq(timetableSlots.id, s.id));
      }
    });
    return classSlots.length;
  } catch (error) {
    console.error('Database query failed in deleteTimetableSlotsByClassId:', error);
    throw new Error('Échec de la réinitialisation de l’emploi du temps.', { cause: error });
  }
}

export async function insertTimetableSlotsBatch(
  entries: Array<{
    classSubjectId: number;
    classroomId: number | null;
    dayOfWeek: number;
    startTime: string;
    endTime: string;
    slotType: SlotType;
    notes: string;
    createdByUserId: number;
  }>,
  replaceClassId?: number
): Promise<number> {
  try {
    await db.transaction(async (tx) => {
      if (replaceClassId) {
        const existing = await findTimetableSlotsByClassId(replaceClassId);
        for (const s of existing) {
          await tx.delete(timetableSlots).where(eq(timetableSlots.id, s.id));
        }
      }

      if (entries.length > 0) {
        await tx.insert(timetableSlots).values(entries);
      }
    });
    return entries.length;
  } catch (error) {
    console.error('Database query failed in insertTimetableSlotsBatch:', error);
    throw new Error('Échec de la copie de l’emploi du temps.', { cause: error });
  }
}
