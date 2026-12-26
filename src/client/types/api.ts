export interface RoleSummary {
  id: number;
  code: string;
  name: string;
  description: string;
  isSystem: boolean;
}

export interface SchoolSummary {
  id: number;
  name: string;
  appName: string;
  appIconUrl: string;
  schoolType: 'COLLEGE' | 'LYCEE' | 'LYCEE_COLLEGE' | string;
  academicSystem: 'TRIMESTER' | 'SEMESTER' | 'BIMESTER' | string;
  gradingScale: number;
  currency: string;
  address: string;
  phone: string;
  email: string;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface UserProfile {
  id: number;
  uid: string | null;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  avatarUrl: string | null;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
  roles: RoleSummary[];
  permissions: string[];
}

export interface RoleWithPermissions extends RoleSummary {
  permissionCodes: string[];
  userCount: number;
}

export interface PermissionItem {
  id: number;
  code: string;
  module: string;
  description: string;
}

export interface SchoolSettings {
  id: number;
  schoolName: string;
  schoolType: 'COLLEGE' | 'LYCEE' | 'LYCEE_COLLEGE';
  academicSystem: 'TRIMESTER' | 'SEMESTER' | 'BIMESTER';
  gradingScale: number;
  currency: string;
  address: string;
  phone: string;
  email: string;
  prefectName: string;
  prefectTitle: string;
  schoolSlogan?: string;
  headerSubtitle?: string;
  updatedAt: string;
}

export interface AuditLogItem {
  id: number;
  actorUserId: number | null;
  actorEmail: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  details: Record<string, unknown> | null;
  ipAddress: string | null;
  createdAt: string;
}

export interface PaginatedResponse<T> {
  items: T[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export type AcademicYearStatus = 'DRAFT' | 'ACTIVE' | 'CLOSED';
export type TermType = 'TRIMESTER' | 'SEMESTER' | 'BIMESTER';

export interface TermItem {
  id: number;
  academicYearId: number;
  name: string;
  termType: TermType;
  orderIndex: number;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
}

export interface AcademicYearStats {
  classesCount: number;
  enrollmentsCount: number;
  assessmentsCount: number;
  reportCardsCount: number;
  attendanceCount: number;
}

export interface AcademicYearItem {
  id: number;
  name: string;
  slogan: string | null;
  startDate: string;
  endDate: string;
  status: AcademicYearStatus;
  closedAt: string | null;
  terms: TermItem[];
  stats?: AcademicYearStats;
}

export type EducationCycle = 'COLLEGE' | 'LYCEE' | 'TECHNIQUE';
export type RoomType = 'CLASSROOM' | 'LAB' | 'IT_ROOM' | 'EXAM_HALL';

export interface LevelItem {
  id: number;
  code: string;
  name: string;
  cycle: EducationCycle;
  categoryCode?: string;
  orderIndex: number;
}

export interface TechnicalCategoryItem {
  id: number;
  code: string;
  name: string;
  description: string;
  isActive: boolean;
}

export interface SeriesItem {
  id: number;
  code: string;
  name: string;
  description: string;
}

export interface ClassroomItem {
  id: number;
  code: string;
  name: string;
  building: string;
  capacity: number;
  roomType: RoomType;
  isActive: boolean;
}

export interface ClassItem {
  id: number;
  name: string;
  academicYearId: number;
  academicYearName: string;
  academicYearStatus: AcademicYearStatus;
  levelId: number;
  levelCode: string;
  levelName: string;
  levelCycle: EducationCycle;
  seriesId: number | null;
  seriesCode: string | null;
  seriesName: string | null;
  classroomId: number | null;
  classroomCode: string | null;
  classroomName: string | null;
  classroomCapacity: number | null;
  homeroomTeacherId: number | null;
  homeroomTeacherFullName: string | null;
  capacity: number;
  enrolledCount: number;
  isArchived: boolean;
}

export type Gender = 'M' | 'F';
export type EnrollmentStatus = 'ACTIVE' | 'TRANSFERRED' | 'WITHDRAWN' | 'COMPLETED';

export interface EnrollmentItem {
  id: number;
  studentId: number;
  academicYearId: number;
  academicYearName: string;
  academicYearStatus: AcademicYearStatus;
  classId: number;
  className: string;
  levelName: string;
  seriesName: string | null;
  enrollmentDate: string;
  status: EnrollmentStatus;
  notes: string;
}

export interface StudentGuardianSummary {
  guardianId: number;
  firstName: string;
  lastName: string;
  phone: string;
  secondaryPhone?: string;
  email: string;
  address?: string;
  profession?: string;
  relationship: 'FATHER' | 'MOTHER' | 'LEGAL_GUARDIAN' | 'OTHER';
  isPrimaryContact: boolean;
  hasLegalCustody: boolean;
  canPickup: boolean;
}

export interface StudentItem {
  id: number;
  matricule: string;
  userId: number | null;
  firstName: string;
  lastName: string;
  gender: Gender;
  dateOfBirth: string;
  placeOfBirth: string;
  nationality: string;
  address: string;
  phone: string;
  email: string;
  photoUrl: string | null;
  medicalNotes: string;
  isArchived: boolean;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  currentEnrollment: EnrollmentItem | null;
}

export interface StudentDossier extends StudentItem {
  enrollments: EnrollmentItem[];
  guardians: StudentGuardianSummary[];
}

export interface ClassRosterStudent {
  classOrderNumber?: number;
  enrollmentId: number;
  studentId: number;
  matricule: string;
  firstName: string;
  lastName: string;
  gender: Gender;
  dateOfBirth: string;
  enrollmentDate: string;
  status: EnrollmentStatus;
}

export interface CsvImportSummary {
  totalRows: number;
  createdCount: number;
  errorCount: number;
  errors: Array<{ row: number; reason: string }>;
}

export type ContractType = 'PERMANENT' | 'CONTRACT' | 'PART_TIME';

export interface TeacherItem {
  id: number;
  employeeCode: string;
  userId: number | null;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  specialty: string;
  qualification: string;
  contractType: ContractType;
  hireDate: string | null;
  photoUrl: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export type GuardianRelationship = 'FATHER' | 'MOTHER' | 'LEGAL_GUARDIAN' | 'OTHER';

export interface LinkedStudentItem {
  studentId: number;
  matricule: string;
  firstName: string;
  lastName: string;
  currentClassName: string | null;
  relationship: GuardianRelationship;
  isPrimaryContact: boolean;
  hasLegalCustody: boolean;
  canPickup: boolean;
}

export interface GuardianItem {
  id: number;
  userId: number | null;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  secondaryPhone: string;
  address: string;
  profession: string;
  createdAt: string;
  updatedAt: string;
  students: LinkedStudentItem[];
}

export type AttendanceStatus = 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED';

export interface DailyAbsenteeItem {
  attendanceId: number;
  studentId: number;
  matricule: string;
  firstName: string;
  lastName: string;
  classId: number;
  className: string;
  levelName: string;
  status: 'ABSENT' | 'EXCUSED';
  isJustified: boolean;
  reason: string;
  primaryGuardianName: string | null;
  primaryGuardianPhone: string | null;
  updatedAt: string;
}

export interface AttendanceRecordItem {
  attendanceId: number;
  studentId: number;
  matricule: string;
  firstName: string;
  lastName: string;
  classId: number;
  className: string;
  levelName: string;
  attendanceDate: string;
  status: AttendanceStatus;
  isJustified: boolean;
  reason: string;
  primaryGuardianName: string | null;
  primaryGuardianPhone: string | null;
  updatedAt: string;
}

export interface DailyAttendanceSummary {
  date: string;
  academicYearId: number | null;
  academicYearName: string | null;
  totalEnrolledStudents: number;
  recordedCount: number;
  presentCount: number;
  absentCount: number;
  unjustifiedAbsentCount: number;
  excusedCount: number;
  lateCount: number;
  absenteeismRate: number;
  absentees: DailyAbsenteeItem[];
  lateRecords: AttendanceRecordItem[];
  lastUpdatedAt: string;
}

export interface ClassRollStudentItem {
  studentId: number;
  matricule: string;
  firstName: string;
  lastName: string;
  gender: Gender;
  attendanceId: number | null;
  status: AttendanceStatus | null;
  isJustified: boolean;
  reason: string;
}

export type SchoolEventCategory = 'EXAM' | 'MEETING' | 'HOLIDAY' | 'OTHER';
export type EventTargetAudience = 'ALL' | 'STAFF' | 'TEACHERS' | 'STUDENTS_PARENTS';

export interface SchoolEventItem {
  id: number;
  title: string;
  category: SchoolEventCategory;
  description: string;
  startDate: string;
  endDate: string | null;
  startTime: string;
  location: string;
  targetAudience: EventTargetAudience;
  academicYearId: number | null;
  academicYearName: string | null;
  createdByUserId: number | null;
  createdAt: string;
  updatedAt: string;
  daysUntil: number;
  isOngoing: boolean;
  isUrgent: boolean;
}

export interface UpcomingEventsSummary {
  totalUpcoming: number;
  withinSevenDays: number;
  examCount: number;
  meetingCount: number;
  holidayCount: number;
  otherCount: number;
}

export interface UpcomingEventsResponse {
  items: SchoolEventItem[];
  summary: UpcomingEventsSummary;
}

export interface SubjectItem {
  id: number;
  code: string;
  name: string;
  department: string;
  color?: string;
  disciplineColor?: string;
  displayOrder?: number;
  seriesGroup?: 'GENERAL' | 'SCIENTIFIC' | 'LITERARY' | 'OSE' | 'TECHNICAL';
  defaultCoefficient: number;
  description: string;
  isActive: boolean;
  assignedClassCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ClassSubjectItem {
  id: number;
  classId: number;
  className: string;
  subjectId: number;
  subjectCode: string;
  subjectName: string;
  subjectDepartment: string;
  subjectColor?: string;
  subjectDisciplineColor?: string;
  displayOrder?: number;
  subjectIsActive: boolean;
  teacherId: number | null;
  teacherEmployeeCode: string | null;
  teacherFullName: string | null;
  teacherSpecialty: string | null;
  coefficient: number;
  weeklyHours: number;
  isOptional: boolean;
  syncedClassesCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface CurriculumSummary {
  subjectCount: number;
  mandatoryCount: number;
  optionalCount: number;
  totalCoefficient: number;
  totalWeeklyHours: number;
  assignedTeachersCount: number;
  unassignedTeachersCount: number;
}

export interface ClassCurriculumResponse {
  classInfo: {
    id: number;
    name: string;
    academicYearId: number;
    academicYearName: string;
    academicYearStatus: AcademicYearStatus;
    levelId: number;
    levelName: string;
    seriesId: number | null;
    seriesName: string | null;
    cohortLabel: string;
    cohortClassCount: number;
    cohortClassNames: string[];
    enrolledCount: number;
  };
  items: ClassSubjectItem[];
  summary: CurriculumSummary;
}

export type AssessmentType = 'QUIZ' | 'TEST' | 'EXAM' | 'ORAL' | 'PRACTICAL';

export interface AssessmentItem {
  id: number;
  groupId: number | null;
  classSubjectId: number;
  classId: number;
  className: string;
  subjectId: number;
  subjectCode: string;
  subjectName: string;
  subjectCoefficient: number;
  teacherId: number | null;
  teacherFullName: string | null;
  termId: number;
  termName: string;
  academicYearId: number;
  academicYearName: string;
  academicYearStatus: AcademicYearStatus;
  title: string;
  assessmentType: AssessmentType;
  assessmentDate: string;
  maxScore: number;
  weight: number;
  description: string;
  isPublished: boolean;
  gradedCount: number;
  absentCount: number;
  enrolledCount: number;
  averageOn20: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface AssessmentGroupItem {
  id: number;
  academicYearId: number;
  academicYearName: string;
  academicYearStatus: AcademicYearStatus;
  termId: number;
  termName: string;
  levelId: number;
  levelName: string;
  seriesId: number | null;
  seriesName: string | null;
  cohortLabel: string;
  cohortClassCount: number;
  cohortClassNames: string[];
  title: string;
  assessmentType: AssessmentType;
  assessmentDate: string;
  maxScore: number;
  weight: number;
  description: string;
  isPublished: boolean;
  subjectsCount: number;
  totalGradedCount: number;
  totalExpectedCount: number;
  memberAssessments: AssessmentItem[];
  createdAt: string;
  updatedAt: string;
}

export interface GradeSheetRow {
  studentId: number;
  matricule: string;
  firstName: string;
  lastName: string;
  gradeId: number | null;
  score: number | null;
  isAbsent: boolean;
  comment: string;
  normalizedOn20: number | null;
  updatedAt: string | null;
}

export interface AssessmentSheetResponse {
  assessment: AssessmentItem;
  rows: GradeSheetRow[];
  stats: {
    enrolledCount: number;
    gradedCount: number;
    absentCount: number;
    averageRaw: number | null;
    averageOn20: number | null;
    minScore: number | null;
    maxScore: number | null;
  };
}

export interface ClassTermSummaryResponse {
  classInfo: {
    id: number;
    name: string;
    levelName: string;
    academicYearName: string;
  };
  termInfo: {
    id: number;
    name: string;
  };
  subjects: Array<{
    classSubjectId: number;
    subjectId: number;
    subjectCode: string;
    subjectName: string;
    coefficient: number;
    teacherFullName: string | null;
    classAverageOn20: number | null;
  }>;
  students: Array<{
    studentId: number;
    matricule: string;
    firstName: string;
    lastName: string;
    subjectAverages: Array<{
      classSubjectId: number;
      subjectId: number;
      subjectCode: string;
      subjectName: string;
      coefficient: number;
      teacherFullName: string | null;
      assessmentCount: number;
      averageOn20: number | null;
    }>;
    generalAverageOn20: number | null;
    rank: number | null;
  }>;
  stats: {
    studentCount: number;
    evaluatedStudentsCount: number;
    classGeneralAverage: number | null;
    highestAverage: number | null;
    lowestAverage: number | null;
  };
}

export interface MyGradesSummaryResponse {
  students: Array<{
    id: number;
    matricule: string;
    firstName: string;
    lastName: string;
    className: string | null;
  }>;
  selectedStudentId: number | null;
  terms: Array<{ id: number; name: string; isCurrent: boolean }>;
  selectedTermId: number | null;
  generalAverageOn20: number | null;
  subjects: Array<{
    classSubjectId: number;
    subjectCode: string;
    subjectName: string;
    coefficient: number;
    teacherFullName: string | null;
    averageOn20: number | null;
    grades: Array<{
      assessmentId: number;
      title: string;
      assessmentType: AssessmentType;
      assessmentDate: string;
      maxScore: number;
      weight: number;
      score: number | null;
      isAbsent: boolean;
      normalizedOn20: number | null;
      comment: string;
    }>;
  }>;
}

export type ReportCardStatus = 'DRAFT' | 'VALIDATED';

export interface ReportCardSubjectLine {
  id: number;
  classSubjectId: number;
  subjectCode: string;
  subjectName: string;
  teacherFullName: string | null;
  coefficient: number;
  subjectAverage: number | null;
  classSubjectAverage: number | null;
  teacherRemark: string;
}

export interface ReportCardProgressionPoint {
  termId: number;
  termName: string;
  orderIndex: number;
  studentAverage: number | null;
  cohortAverage: number | null;
  rank: number | null;
  totalStudents: number;
  isCurrent: boolean;
}

export interface ReportCardAnnualSubjectSummary {
  subjectCode: string;
  subjectName: string;
  coefficient: number;
  periodAverages: Array<{
    termId: number;
    termName: string;
    average: number | null;
  }>;
  annualAverage: number | null;
  cohortAnnualAverage: number | null;
}

export interface ReportCardAnnualPeriodRow {
  termId: number;
  termName: string;
  orderIndex: number;
  studentAverage: number | null;
  cohortAverage: number | null;
  rank: number | null;
  totalStudents: number;
  absencesCount: number;
  latesCount: number;
  honorMention: string;
}

export interface ReportCardAnnualSummary {
  periods: ReportCardAnnualPeriodRow[];
  annualAverage: number | null;
  cohortAnnualAverage: number | null;
  annualRank: number | null;
  cohortTotalStudents: number;
  annualHonorMention: string;
  subjectAnnualAverages: ReportCardAnnualSubjectSummary[];
}

export type PromotionDecision = 'ADMIS' | 'REDOUBLE' | 'ORIENTE' | 'EXCLU' | 'A_DELIBERER';

export interface ReportCardItem {
  id: number;
  studentId: number;
  studentMatricule: string;
  studentFirstName: string;
  studentLastName: string;
  studentDateOfBirth: string;
  studentPhotoUrl: string | null;
  classId: number;
  className: string;
  homeroomTeacherFullName: string | null;
  levelId: number;
  levelName: string;
  seriesId: number | null;
  seriesName: string | null;
  cohortLabel: string;
  cohortClassCount: number;
  cohortAverage: number | null;
  termId: number;
  termName: string;
  termOrderIndex: number;
  isFinalTerm: boolean;
  academicYearId: number;
  academicYearName: string;
  academicYearSlogan: string | null;
  academicYearStatus: AcademicYearStatus;
  generalAverage: number | null;
  classAverage: number | null;
  rank: number | null;
  totalStudents: number;
  levelRank?: number | null;
  levelTotalStudents?: number;
  promotionDecision?: PromotionDecision;
  absencesCount: number;
  latesCount: number;
  honorMention: string;
  councilRemark: string;
  status: ReportCardStatus;
  validatedAt: string | null;
  verificationCode: string | null;
  verificationSeal: string | null;
  verificationQrText: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReportCardDetail extends ReportCardItem {
  subjects: ReportCardSubjectLine[];
  progressionSeries?: ReportCardProgressionPoint[];
  annualSummary?: ReportCardAnnualSummary | null;
  verificationQrDataUrl?: string | null;
}

export type ReportCardVerificationStatus = 'VALID' | 'REVOKED' | 'TAMPERED' | 'NOT_FOUND';

export interface ReportCardVerificationResult {
  status: ReportCardVerificationStatus;
  code: string;
  message: string;
  revokedAt?: string | null;
  card?: {
    id: number;
    schoolName: string;
    academicYearName: string;
    termName: string;
    studentFullName: string;
    studentMatricule: string;
    className: string;
    cohortLabel: string;
    generalAverage: number | null;
    rank: number | null;
    totalStudents: number;
    absencesCount: number;
    latesCount: number;
    honorMention: string;
    validatedAt: string | null;
    verificationSeal: string | null;
    sealMatches: boolean;
  };
}

export interface ClassReportCardsResponse {
  classInfo: {
    id: number;
    name: string;
    levelName: string;
    seriesName: string | null;
    cohortLabel: string;
    cohortClassCount: number;
    cohortTotalStudents: number;
    academicYearName: string;
    academicYearStatus: AcademicYearStatus;
  };
  termInfo: {
    id: number;
    name: string;
    orderIndex: number;
    isFinalTerm: boolean;
    startDate: string;
    endDate: string;
  };
  items: ReportCardItem[];
  stats: {
    totalCards: number;
    validatedCount: number;
    draftCount: number;
    classAverage: number | null;
    cohortAverage: number | null;
  };
}

export interface MyReportCardsResponse {
  students: Array<{
    id: number;
    matricule: string;
    firstName: string;
    lastName: string;
  }>;
  items: ReportCardItem[];
}

export interface AttendanceClassAnalyticsItem {
  classId: number;
  className: string;
  levelName: string;
  enrolledStudents: number;
  presentCount: number;
  lateCount: number;
  absentCount: number;
  excusedCount: number;
  totalRecorded: number;
  attendanceRatePct: number | null;
}

export interface AttendanceTrendPoint {
  date: string;
  presentCount: number;
  lateCount: number;
  absentCount: number;
  excusedCount: number;
  totalRecorded: number;
  attendanceRatePct: number | null;
}

export interface AttendanceClassAnalyticsResponse {
  days: number;
  startDate: string;
  endDate: string;
  academicYearId: number | null;
  academicYearName: string | null;
  totals: {
    totalRecorded: number;
    presentCount: number;
    lateCount: number;
    absentCount: number;
    excusedCount: number;
    overallAttendanceRatePct: number | null;
  };
  classes: AttendanceClassAnalyticsItem[];
  trend: AttendanceTrendPoint[];
}

export interface ClassAverageAnalyticsItem {
  classId: number;
  className: string;
  levelName: string;
  enrolledStudentsCount: number;
  evaluatedStudentsCount: number;
  generalAverageOn20: number | null;
  passCount: number;
  passRatePct: number | null;
  highestStudentAverage: number | null;
  lowestStudentAverage: number | null;
}

export interface ClassesGradesAnalyticsResponse {
  academicYear: {
    id: number;
    name: string;
  } | null;
  terms: Array<{
    id: number;
    name: string;
    isCurrent: boolean;
  }>;
  selectedTerm: {
    id: number;
    name: string;
  } | null;
  summary: {
    totalClassesCount: number;
    evaluatedClassesCount: number;
    overallAverageOn20: number | null;
    overallPassRatePct: number | null;
  };
  classes: ClassAverageAnalyticsItem[];
}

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
