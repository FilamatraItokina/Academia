import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockAudit = vi.hoisted(() => ({
  recordAuditEvent: vi.fn().mockResolvedValue(undefined),
}));

const mockUserRepo = vi.hoisted(() => ({
  findUserById: vi.fn(),
  countActiveAdmins: vi.fn(),
  deleteUserRecord: vi.fn().mockResolvedValue(undefined),
}));

const mockClassRepo = vi.hoisted(() => ({
  findLevelById: vi.fn(),
  countClassesByLevelId: vi.fn(),
  deleteLevelRecord: vi.fn().mockResolvedValue(undefined),
  findClassById: vi.fn(),
  countClassDependencies: vi.fn(),
  deleteClassTransaction: vi.fn().mockResolvedValue(undefined),
}));

const mockStudentRepo = vi.hoisted(() => ({
  findStudentDossierById: vi.fn(),
  countStudentDependencies: vi.fn(),
  deleteStudentRecord: vi.fn().mockResolvedValue(undefined),
  findEnrollmentById: vi.fn(),
  deleteEnrollmentRecord: vi.fn().mockResolvedValue(undefined),
}));

const mockYearRepo = vi.hoisted(() => ({
  findAcademicYearById: vi.fn(),
}));

const mockSubjectRepo = vi.hoisted(() => ({
  findSubjectById: vi.fn(),
  countSubjectDependencies: vi.fn(),
  deleteSubjectTransaction: vi.fn().mockResolvedValue(undefined),
}));

const mockReportCardRepo = vi.hoisted(() => ({
  findReportCardDetailById: vi.fn(),
  deleteReportCardRecord: vi.fn().mockResolvedValue(undefined),
}));

const mockAttendanceRepo = vi.hoisted(() => ({
  findAttendanceById: vi.fn(),
  deleteAttendanceRecord: vi.fn().mockResolvedValue(undefined),
}));

const mockAttendanceEvents = vi.hoisted(() => ({
  emitAttendanceChanged: vi.fn(),
}));

const mockTeacherRepo = vi.hoisted(() => ({
  findTeacherById: vi.fn(),
  countTeacherClassSubjects: vi.fn(),
  deleteTeacherRecord: vi.fn().mockResolvedValue(undefined),
}));

const mockGuardianRepo = vi.hoisted(() => ({
  findGuardianById: vi.fn(),
  deleteGuardianRecord: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../src/server/modules/audit/audit.service.ts', () => mockAudit);
vi.mock('../src/server/modules/users/user.repository.ts', () => mockUserRepo);
vi.mock('../src/server/modules/classes/class.repository.ts', () => mockClassRepo);
vi.mock('../src/server/modules/students/student.repository.ts', () => mockStudentRepo);
vi.mock('../src/server/modules/academic-years/academic-year.repository.ts', () => mockYearRepo);
vi.mock('../src/server/modules/subjects/subject.repository.ts', () => mockSubjectRepo);
vi.mock('../src/server/modules/report-cards/report-card.repository.ts', () => mockReportCardRepo);
vi.mock('../src/server/modules/attendance/attendance.repository.ts', () => mockAttendanceRepo);
vi.mock('../src/server/modules/attendance/attendance.events.ts', () => mockAttendanceEvents);
vi.mock('../src/server/modules/teachers/teacher.repository.ts', () => mockTeacherRepo);
vi.mock('../src/server/modules/guardians/guardian.repository.ts', () => mockGuardianRepo);

import { deleteAttendance } from '../src/server/modules/attendance/attendance.service.ts';
import { deleteClass, deleteLevel } from '../src/server/modules/classes/class.service.ts';
import { deleteGuardian } from '../src/server/modules/guardians/guardian.service.ts';
import { deleteReportCard } from '../src/server/modules/report-cards/report-card.service.ts';
import { deleteEnrollment, deleteStudent } from '../src/server/modules/students/student.service.ts';
import { deleteSubject } from '../src/server/modules/subjects/subject.service.ts';
import { deleteTeacher } from '../src/server/modules/teachers/teacher.service.ts';
import { deleteUser } from '../src/server/modules/users/user.service.ts';
import { ConflictError, ForbiddenError, NotFoundError } from '../src/server/shared/errors.ts';

const actor = { id: 1, email: 'admin@academia.test', ipAddress: '127.0.0.1' };
const cardActor = {
  id: 1,
  email: 'admin@academia.test',
  roleCodes: ['ADMIN'],
  permissions: ['report_cards:manage'],
  ipAddress: '127.0.0.1',
};

describe('Delete safeguards across modules', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('prevents self-deletion and deletion of last active admin in users service', async () => {
    await expect(deleteUser(1, actor)).rejects.toBeInstanceOf(ForbiddenError);

    mockUserRepo.findUserById.mockResolvedValueOnce({
      id: 2,
      email: 'other-admin@academia.test',
      firstName: 'Jean',
      lastName: 'Admin',
      isActive: true,
      roles: [{ code: 'ADMIN' }],
    });
    mockUserRepo.countActiveAdmins.mockResolvedValueOnce(0);

    await expect(deleteUser(2, actor)).rejects.toBeInstanceOf(ForbiddenError);
    expect(mockUserRepo.deleteUserRecord).not.toHaveBeenCalled();

    mockUserRepo.findUserById.mockResolvedValueOnce({
      id: 3,
      email: 'sec@academia.test',
      firstName: 'Marie',
      lastName: 'Sec',
      isActive: true,
      roles: [{ code: 'SECRETARY' }],
    });

    await deleteUser(3, actor);
    expect(mockUserRepo.deleteUserRecord).toHaveBeenCalledWith(3);
    expect(mockAudit.recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'USER_DELETED', entityId: 3 })
    );
  });

  it('enforces level and class deletion guards including force option', async () => {
    mockClassRepo.findLevelById.mockResolvedValueOnce({ id: 5, code: '6E', name: '6ème' });
    mockClassRepo.countClassesByLevelId.mockResolvedValueOnce(2);
    await expect(deleteLevel(5, actor)).rejects.toBeInstanceOf(ConflictError);

    mockClassRepo.findLevelById.mockResolvedValueOnce({ id: 5, code: '6E', name: '6ème' });
    mockClassRepo.countClassesByLevelId.mockResolvedValueOnce(0);
    await deleteLevel(5, actor);
    expect(mockClassRepo.deleteLevelRecord).toHaveBeenCalledWith(5);

    mockClassRepo.findClassById.mockResolvedValueOnce({
      id: 10,
      name: '6ème A',
      academicYearName: '2024-2025',
      academicYearStatus: 'CLOSED',
    });
    await expect(deleteClass(10, true, actor)).rejects.toBeInstanceOf(ForbiddenError);

    mockClassRepo.findClassById.mockResolvedValueOnce({
      id: 11,
      name: '6ème B',
      academicYearName: '2025-2026',
      academicYearStatus: 'ACTIVE',
    });
    mockClassRepo.countClassDependencies.mockResolvedValueOnce({
      enrollmentsCount: 3,
      classSubjectsCount: 2,
      assessmentsCount: 1,
      reportCardsCount: 0,
      attendanceCount: 4,
    });
    await expect(deleteClass(11, false, actor)).rejects.toBeInstanceOf(ConflictError);
    expect(mockClassRepo.deleteClassTransaction).not.toHaveBeenCalled();

    mockClassRepo.findClassById.mockResolvedValueOnce({
      id: 11,
      name: '6ème B',
      academicYearName: '2025-2026',
      academicYearStatus: 'ACTIVE',
    });
    mockClassRepo.countClassDependencies.mockResolvedValueOnce({
      enrollmentsCount: 3,
      classSubjectsCount: 2,
      assessmentsCount: 1,
      reportCardsCount: 0,
      attendanceCount: 4,
    });
    await deleteClass(11, true, actor);
    expect(mockClassRepo.deleteClassTransaction).toHaveBeenCalledWith(11);
    expect(mockAudit.recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'CLASS_DELETED', entityId: 11 })
    );
  });

  it('blocks student/enrollment deletion on CLOSED years and requires force for linked records', async () => {
    mockStudentRepo.findStudentDossierById.mockResolvedValueOnce({
      id: 21,
      matricule: 'ACA-2025-0001',
      firstName: 'Awa',
      lastName: 'Diop',
      enrollments: [{ academicYearStatus: 'CLOSED' }],
    });
    await expect(deleteStudent(21, true, actor)).rejects.toBeInstanceOf(ForbiddenError);

    mockStudentRepo.findStudentDossierById.mockResolvedValueOnce({
      id: 22,
      matricule: 'ACA-2025-0002',
      firstName: 'Moussa',
      lastName: 'Sow',
      enrollments: [{ academicYearStatus: 'ACTIVE' }],
    });
    mockStudentRepo.countStudentDependencies.mockResolvedValueOnce({
      enrollmentsCount: 1,
      gradesCount: 5,
      reportCardsCount: 1,
      attendanceCount: 2,
    });
    await expect(deleteStudent(22, false, actor)).rejects.toBeInstanceOf(ConflictError);

    mockStudentRepo.findStudentDossierById.mockResolvedValueOnce({
      id: 22,
      matricule: 'ACA-2025-0002',
      firstName: 'Moussa',
      lastName: 'Sow',
      enrollments: [{ academicYearStatus: 'ACTIVE' }],
    });
    mockStudentRepo.countStudentDependencies.mockResolvedValueOnce({
      enrollmentsCount: 1,
      gradesCount: 5,
      reportCardsCount: 1,
      attendanceCount: 2,
    });
    await deleteStudent(22, true, actor);
    expect(mockStudentRepo.deleteStudentRecord).toHaveBeenCalledWith(22);

    mockStudentRepo.findEnrollmentById.mockResolvedValueOnce({
      id: 99,
      studentId: 22,
      classId: 11,
      academicYearId: 2,
    });
    mockYearRepo.findAcademicYearById.mockResolvedValueOnce({ id: 2, status: 'CLOSED' });
    await expect(deleteEnrollment(99, actor)).rejects.toBeInstanceOf(ForbiddenError);

    mockStudentRepo.findEnrollmentById.mockResolvedValueOnce({
      id: 100,
      studentId: 22,
      classId: 11,
      academicYearId: 3,
    });
    mockYearRepo.findAcademicYearById.mockResolvedValueOnce({ id: 3, status: 'ACTIVE' });
    await deleteEnrollment(100, actor);
    expect(mockStudentRepo.deleteEnrollmentRecord).toHaveBeenCalledWith(100);
  });

  it('requires force when deleting assigned subjects and deletes cleanly when forced', async () => {
    mockSubjectRepo.findSubjectById.mockResolvedValueOnce({
      id: 7,
      code: 'MATH',
      name: 'Mathématiques',
    });
    mockSubjectRepo.countSubjectDependencies.mockResolvedValueOnce({
      assignedClassCount: 4,
      assessmentsCount: 6,
    });
    await expect(deleteSubject(7, false, actor)).rejects.toBeInstanceOf(ConflictError);

    mockSubjectRepo.findSubjectById.mockResolvedValueOnce({
      id: 7,
      code: 'MATH',
      name: 'Mathématiques',
    });
    mockSubjectRepo.countSubjectDependencies.mockResolvedValueOnce({
      assignedClassCount: 4,
      assessmentsCount: 6,
    });
    await deleteSubject(7, true, actor);
    expect(mockSubjectRepo.deleteSubjectTransaction).toHaveBeenCalledWith(7);
  });

  it('blocks deleting validated or closed-year report cards and allows deleting drafts', async () => {
    mockReportCardRepo.findReportCardDetailById.mockResolvedValueOnce({
      id: 50,
      status: 'VALIDATED',
      academicYearStatus: 'ACTIVE',
    });
    await expect(deleteReportCard(50, cardActor)).rejects.toBeInstanceOf(ForbiddenError);

    mockReportCardRepo.findReportCardDetailById.mockResolvedValueOnce({
      id: 51,
      status: 'DRAFT',
      academicYearStatus: 'CLOSED',
    });
    await expect(deleteReportCard(51, cardActor)).rejects.toBeInstanceOf(ForbiddenError);

    mockReportCardRepo.findReportCardDetailById.mockResolvedValueOnce({
      id: 52,
      status: 'DRAFT',
      academicYearStatus: 'ACTIVE',
      studentMatricule: 'ACA-2025-0010',
      studentFirstName: 'Fatou',
      studentLastName: 'Ndiaye',
      className: '6ème A',
      termName: 'Trimestre 1',
    });
    await deleteReportCard(52, cardActor);
    expect(mockReportCardRepo.deleteReportCardRecord).toHaveBeenCalledWith(52);
  });

  it('blocks attendance deletion on closed years, emits SSE on delete, and audits teacher/guardian deletion', async () => {
    mockAttendanceRepo.findAttendanceById.mockResolvedValueOnce({
      id: 80,
      studentId: 22,
      classId: 11,
      attendanceDate: '2026-03-10',
      status: 'ABSENT',
    });
    mockClassRepo.findClassById.mockResolvedValueOnce({ id: 11, academicYearStatus: 'CLOSED' });
    await expect(deleteAttendance(80, actor)).rejects.toBeInstanceOf(ForbiddenError);

    mockAttendanceRepo.findAttendanceById.mockResolvedValueOnce({
      id: 81,
      studentId: 22,
      classId: 11,
      attendanceDate: '2026-03-10',
      status: 'ABSENT',
    });
    mockClassRepo.findClassById.mockResolvedValueOnce({ id: 11, academicYearStatus: 'ACTIVE' });
    await deleteAttendance(81, actor);
    expect(mockAttendanceRepo.deleteAttendanceRecord).toHaveBeenCalledWith(81);
    expect(mockAttendanceEvents.emitAttendanceChanged).toHaveBeenCalledWith('2026-03-10', 11);

    mockTeacherRepo.findTeacherById.mockResolvedValueOnce(null);
    await expect(deleteTeacher(404, actor)).rejects.toBeInstanceOf(NotFoundError);

    mockTeacherRepo.findTeacherById.mockResolvedValueOnce({
      id: 12,
      employeeCode: 'ENS-0012',
      firstName: 'Paul',
      lastName: 'Kone',
    });
    mockTeacherRepo.countTeacherClassSubjects.mockResolvedValueOnce(2);
    await deleteTeacher(12, actor);
    expect(mockTeacherRepo.deleteTeacherRecord).toHaveBeenCalledWith(12);

    mockGuardianRepo.findGuardianById.mockResolvedValueOnce({
      id: 15,
      firstName: 'Amina',
      lastName: 'Diallo',
      phone: '+221770000000',
      students: [{ studentId: 22 }],
    });
    await deleteGuardian(15, actor);
    expect(mockGuardianRepo.deleteGuardianRecord).toHaveBeenCalledWith(15);
  });
});
