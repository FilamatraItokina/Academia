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
  createdAt: Date;
  updatedAt: Date;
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
  closedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  terms: TermItem[];
  stats?: AcademicYearStats;
}
