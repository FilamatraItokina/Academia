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
  seriesGroup?: string;
  displayOrder?: number;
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
  seriesGroup?: string;
  displayOrder?: number;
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
  seriesCode?: string | null;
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
  academicYearStatus: string;
  generalAverage: number | null;
  classAverage: number | null;
  rank: number | null;
  totalStudents: number;
  absencesCount: number;
  latesCount: number;
  honorMention: string;
  councilRemark: string;
  promotionDecision?: string;
  status: ReportCardStatus;
  validatedAt: string | null;
  verificationCode: string | null;
  verificationSeal: string | null;
  verificationQrText: string | null;
  signatureVersion: number;
  signingKeyId: string;
  createdAt: string;
  updatedAt: string;
}

export interface ReportCardDetail extends ReportCardItem {
  subjects: ReportCardSubjectLine[];
  progressionSeries?: ReportCardProgressionPoint[];
  annualSummary?: ReportCardAnnualSummary | null;
  verificationQrDataUrl?: string | null;
  verificationAnnualQrText?: string | null;
}

export type ReportCardVerificationStatus = 'VALID' | 'REVOKED' | 'TAMPERED' | 'NOT_FOUND';

export interface PublicReportCardVerificationResult {
  status: ReportCardVerificationStatus;
  code: string;
  message: string;
  signatureVersion?: number;
  validatedAt?: string | null;
  revokedAt?: string | null;
  academicYearName?: string | null;
}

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
    signatureVersion: number;
    signingKeyId: string;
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
    academicYearStatus: string;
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

export const PROMOTION_DECISION_LABELS: Record<string, string> = {
  ADMIS: 'Admis(e)',
  REDOUBLE: 'Redouble',
  ORIENTE: 'Orienté(e)',
  EXCLU: 'Exclu(e)',
};
