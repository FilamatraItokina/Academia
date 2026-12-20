import { describe, expect, it } from 'vitest';
import type { ClassSubjectItem } from '../src/server/modules/subjects/subject.types.ts';
import {
  copyTimetableSchema,
  createTimetableSlotSchema,
  updateTimetableSlotSchema,
} from '../src/server/modules/timetable/timetable.schema.ts';
import {
  computeSubjectHoursAllocations,
  detectTimetableConflicts,
  isStaffOrTeacherRole,
  slotsOverlap,
} from '../src/server/modules/timetable/timetable.service.ts';
import type { TimetableSlotItem } from '../src/server/modules/timetable/timetable.types.ts';

function buildSlot(overrides: Partial<TimetableSlotItem>): TimetableSlotItem {
  return {
    id: 1,
    classSubjectId: 10,
    classId: 100,
    className: '6ème A',
    levelName: 'Sixième',
    academicYearId: 1,
    academicYearName: '2026-2027',
    academicYearStatus: 'ACTIVE',
    subjectId: 5,
    subjectCode: 'MATH',
    subjectName: 'Mathématiques',
    subjectDepartment: 'Sciences',
    weeklyHoursTarget: 4,
    teacherId: 20,
    teacherEmployeeCode: 'ENS-01',
    teacherFullName: 'Rakoto Jean',
    classroomId: null,
    classroomCode: null,
    classroomName: null,
    effectiveClassroomId: 30,
    effectiveClassroomCode: 'S101',
    effectiveClassroomName: 'Salle 101',
    dayOfWeek: 1,
    startTime: '08:00',
    endTime: '10:00',
    durationMinutes: 120,
    slotType: 'COURSE',
    notes: '',
    createdAt: '2026-12-01T08:00:00Z',
    updatedAt: '2026-12-01T08:00:00Z',
    ...overrides,
  };
}

describe('Emplois du temps — Validation, Conflits & Quotas', () => {
  it('validates slot creation bounds, day range, and time duration', () => {
    const valid = createTimetableSlotSchema.safeParse({
      classSubjectId: 12,
      classroomId: '',
      dayOfWeek: 1,
      startTime: '08:00',
      endTime: '09:30',
      slotType: 'LAB',
      notes: 'Groupe A',
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.classroomId).toBeNull();
    }

    expect(
      createTimetableSlotSchema.safeParse({
        classSubjectId: 12,
        classroomId: null,
        dayOfWeek: 7,
        startTime: '08:00',
        endTime: '09:00',
      }).success
    ).toBe(false);

    expect(
      createTimetableSlotSchema.safeParse({
        classSubjectId: 12,
        classroomId: null,
        dayOfWeek: 2,
        startTime: '10:00',
        endTime: '10:10',
      }).success
    ).toBe(false);

    expect(
      createTimetableSlotSchema.safeParse({
        classSubjectId: 12,
        classroomId: null,
        dayOfWeek: 2,
        startTime: '05:30',
        endTime: '07:00',
      }).success
    ).toBe(false);

    expect(updateTimetableSlotSchema.safeParse({ slotType: 'TUTORIAL' }).success).toBe(true);
    expect(copyTimetableSchema.safeParse({ sourceClassId: 4, replaceExisting: true }).success).toBe(
      true
    );
  });

  it('allows adjacent slots without false overlap and detects overlapping windows', () => {
    expect(slotsOverlap('08:00', '10:00', '10:00', '12:00')).toBe(false);
    expect(slotsOverlap('10:00', '12:00', '08:00', '10:00')).toBe(false);
    expect(slotsOverlap('08:00', '10:00', '09:30', '11:00')).toBe(true);
    expect(slotsOverlap('08:00', '10:00', '08:30', '09:30')).toBe(true);
  });

  it('detects class, teacher, and classroom conflicts accurately and ignores self when editing', () => {
    const existingSlots = [
      buildSlot({
        id: 1,
        classId: 100,
        className: '6ème A',
        teacherId: 20,
        teacherFullName: 'Rakoto Jean',
        effectiveClassroomId: 30,
        effectiveClassroomName: 'Salle 101',
        dayOfWeek: 1,
        startTime: '08:00',
        endTime: '10:00',
      }),
    ];

    // Same class overlap
    const classConflict = detectTimetableConflicts(
      {
        classId: 100,
        teacherId: 99,
        effectiveClassroomId: 99,
        dayOfWeek: 1,
        startTime: '09:00',
        endTime: '11:00',
      },
      existingSlots
    );
    expect(classConflict?.type).toBe('CLASS');

    // Different class, same teacher overlap
    const teacherConflict = detectTimetableConflicts(
      {
        classId: 101,
        teacherId: 20,
        effectiveClassroomId: 31,
        dayOfWeek: 1,
        startTime: '09:00',
        endTime: '10:30',
      },
      existingSlots
    );
    expect(teacherConflict?.type).toBe('TEACHER');

    // Different class & teacher, same classroom overlap
    const roomConflict = detectTimetableConflicts(
      {
        classId: 101,
        teacherId: 25,
        effectiveClassroomId: 30,
        dayOfWeek: 1,
        startTime: '08:30',
        endTime: '09:30',
      },
      existingSlots
    );
    expect(roomConflict?.type).toBe('CLASSROOM');

    // Editing same slot excludes itself
    const selfEdit = detectTimetableConflicts(
      {
        excludeSlotId: 1,
        classId: 100,
        teacherId: 20,
        effectiveClassroomId: 30,
        dayOfWeek: 1,
        startTime: '08:30',
        endTime: '10:30',
      },
      existingSlots
    );
    expect(selfEdit).toBeNull();

    // Adjacent time on same day or same time on Tuesday is allowed
    expect(
      detectTimetableConflicts(
        {
          classId: 100,
          teacherId: 20,
          effectiveClassroomId: 30,
          dayOfWeek: 1,
          startTime: '10:00',
          endTime: '12:00',
        },
        existingSlots
      )
    ).toBeNull();

    expect(
      detectTimetableConflicts(
        {
          classId: 100,
          teacherId: 20,
          effectiveClassroomId: 30,
          dayOfWeek: 2,
          startTime: '08:00',
          endTime: '10:00',
        },
        existingSlots
      )
    ).toBeNull();
  });

  it('computes subject hours allocations against weekly curriculum targets', () => {
    const classSubjects: ClassSubjectItem[] = [
      {
        id: 10,
        classId: 100,
        className: '6ème A',
        subjectId: 5,
        subjectCode: 'MATH',
        subjectName: 'Mathématiques',
        subjectDepartment: 'Sciences',
        subjectIsActive: true,
        teacherId: 20,
        teacherEmployeeCode: 'ENS-01',
        teacherFullName: 'Rakoto Jean',
        teacherSpecialty: 'Mathématiques',
        coefficient: 4,
        weeklyHours: 4,
        isOptional: false,
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      },
      {
        id: 11,
        classId: 100,
        className: '6ème A',
        subjectId: 6,
        subjectCode: 'FR',
        subjectName: 'Français',
        subjectDepartment: 'Lettres & Langues',
        subjectIsActive: true,
        teacherId: null,
        teacherEmployeeCode: null,
        teacherFullName: null,
        teacherSpecialty: null,
        coefficient: 4,
        weeklyHours: 5,
        isOptional: false,
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      },
    ];

    const slots = [
      buildSlot({ id: 1, classSubjectId: 10, durationMinutes: 120 }),
      buildSlot({ id: 2, classSubjectId: 10, dayOfWeek: 3, durationMinutes: 90 }),
    ];

    const allocations = computeSubjectHoursAllocations(classSubjects, slots);
    expect(allocations[0]).toMatchObject({
      classSubjectId: 10,
      targetHours: 4,
      plannedHours: 3.5,
      remainingHours: 0.5,
      slotCount: 2,
    });
    expect(allocations[1]).toMatchObject({
      classSubjectId: 11,
      targetHours: 5,
      plannedHours: 0,
      remainingHours: 5,
      slotCount: 0,
    });
  });

  it('distinguishes active staff roles from removed login roles', () => {
    expect(isStaffOrTeacherRole(['ADMIN'])).toBe(true);
    expect(isStaffOrTeacherRole(['PRINCIPAL'])).toBe(true);
    expect(isStaffOrTeacherRole(['TEACHER'])).toBe(false);
    expect(isStaffOrTeacherRole(['STUDENT'])).toBe(false);
    expect(isStaffOrTeacherRole(['PARENT'])).toBe(false);
  });
});
