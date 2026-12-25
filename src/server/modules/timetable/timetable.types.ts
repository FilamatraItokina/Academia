import type { AcademicYearStatus } from '../academic-years/academic-year.types.ts';

export type SlotType = 'COURSE' | 'LAB' | 'TUTORIAL' | 'EXAM_PREP';

export interface TimetableSlotItem {
  id: number;
  classSubjectId: number;
  classId: number;
  className: string;
  levelName: string;
  academicYearId: number;
  academicYearName: string;
  academicYearStatus: AcademicYearStatus;
  subjectId: number;
  subjectCode: string;
  subjectName: string;
  subjectDepartment: string;
  subjectColor?: string;
  subjectDisciplineColor?: string;
  weeklyHoursTarget: number;
  teacherId: number | null;
  teacherEmployeeCode: string | null;
  teacherFullName: string | null;
  classroomId: number | null;
  classroomCode: string | null;
  classroomName: string | null;
  effectiveClassroomId: number | null;
  effectiveClassroomCode: string | null;
  effectiveClassroomName: string | null;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  slotType: SlotType;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface SubjectHoursAllocation {
  classSubjectId: number;
  subjectId: number;
  subjectCode: string;
  subjectName: string;
  subjectDepartment: string;
  teacherId: number | null;
  teacherFullName: string | null;
  targetHours: number;
  plannedHours: number;
  remainingHours: number;
  slotCount: number;
}

export interface ClassTimetableResponse {
  classInfo: {
    id: number;
    name: string;
    levelName: string;
    academicYearId: number;
    academicYearName: string;
    academicYearStatus: AcademicYearStatus;
    homeroomId: number | null;
    homeroomCode: string | null;
    homeroomName: string | null;
  };
  slots: TimetableSlotItem[];
  allocations: SubjectHoursAllocation[];
  summary: {
    totalSlots: number;
    totalPlannedHours: number;
    totalTargetHours: number;
    unassignedSubjectsCount: number;
  };
}

export interface TeacherTimetableResponse {
  teacherInfo: {
    id: number;
    employeeCode: string;
    fullName: string;
    specialty: string;
  };
  academicYear: {
    id: number;
    name: string;
    status: AcademicYearStatus;
  } | null;
  slots: TimetableSlotItem[];
  summary: {
    totalSlots: number;
    totalPlannedHours: number;
    classesCount: number;
  };
}

export interface ClassroomTimetableResponse {
  classroomInfo: {
    id: number;
    code: string;
    name: string;
    building: string;
    roomType: string;
    capacity: number;
  };
  academicYear: {
    id: number;
    name: string;
    status: AcademicYearStatus;
  } | null;
  slots: TimetableSlotItem[];
  summary: {
    totalSlots: number;
    totalPlannedHours: number;
    occupancyRatePct: number;
  };
}

export interface MyTimetableResponse {
  mode: 'STUDENT_PARENT' | 'TEACHER';
  students: Array<{
    id: number;
    matricule: string;
    firstName: string;
    lastName: string;
    classId: number | null;
    className: string | null;
  }>;
  selectedStudentId: number | null;
  teacherInfo: {
    id: number;
    employeeCode: string;
    fullName: string;
    specialty: string;
  } | null;
  classInfo: {
    id: number;
    name: string;
    levelName: string;
    academicYearId: number;
    academicYearName: string;
    homeroomName: string | null;
  } | null;
  academicYear: {
    id: number;
    name: string;
    status: AcademicYearStatus;
  } | null;
  slots: TimetableSlotItem[];
  allocations: SubjectHoursAllocation[];
  totalPlannedHours: number;
}
