import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../shared/errors.ts';
import {
  findAllAcademicYears,
  findTermById,
} from '../academic-years/academic-year.repository.ts';
import { recordAuditEvent } from '../audit/audit.service.ts';
import * as classRepo from '../classes/class.repository.ts';
import { sortSubjectsForSeries } from '../subjects/subject-order.ts';
import * as subjectRepo from '../subjects/subject.repository.ts';
import * as repo from './grade.repository.ts';
import type {
  ClassSummaryQuery,
  ClassesAnalyticsQuery,
  CreateAssessmentGroupInput,
  CreateAssessmentInput,
  ListAssessmentGroupsQuery,
  ListAssessmentsQuery,
  SaveBulkScoresInput,
  UpdateAssessmentGroupInput,
  UpdateAssessmentInput,
} from './grade.schema.ts';
import type {
  AssessmentGroupItem,
  AssessmentItem,
  AssessmentSheetResponse,
  ClassAverageAnalyticsItem,
  ClassesGradesAnalyticsResponse,
  ClassStudentTermSummary,
  ClassTermSummaryResponse,
} from './grade.types.ts';

interface ActorContext {
  id: number;
  email: string;
  roleCodes: string[];
  ipAddress?: string;
}

const ADMIN_OR_DIRECTION = new Set(['ADMIN', 'PRINCIPAL', 'SECRETARY']);
const STAFF_ANALYTICS_ROLES = new Set([
  'ADMIN',
  'PRINCIPAL',
  'SECRETARY',
  'SUPERVISOR',
]);

export function isPrivilegedGradeStaffRole(
  roleCodes: string[],
  localSinglePcMode = false
): boolean {
  return (
    roleCodes.some((code) => ADMIN_OR_DIRECTION.has(code)) ||
    (localSinglePcMode && roleCodes.includes('SECRETARY'))
  );
}

export function assertCanViewClassTermSummary(params: {
  isStaffPrivileged: boolean;
  teacherId: number | null;
  classSubjectTeacherIds: Array<number | null>;
}): void {
  if (params.isStaffPrivileged) return;
  if (
    params.teacherId === null ||
    !params.classSubjectTeacherIds.some((tid) => tid === params.teacherId)
  ) {
    throw new ForbiddenError(
      'Vous ne pouvez consulter la synthèse que pour les classes où vous enseignez.'
    );
  }
}

export function assertStaffGradesAnalyticsRole(roleCodes: string[]): void {
  if (!roleCodes.some((code) => STAFF_ANALYTICS_ROLES.has(code))) {
    throw new ForbiddenError('Accès réservé aux membres du personnel de l’établissement.');
  }
}

export function normalizeScoreToScale(
  score: number,
  maxScore: number,
  targetScale = 20
): number {
  if (maxScore <= 0) return 0;
  return Math.round(((score / maxScore) * targetScale) * 100) / 100;
}

export function computeWeightedSubjectAverage(
  entries: Array<{
    score: number | null;
    maxScore: number;
    weight: number;
    isAbsent: boolean;
  }>,
  targetScale = 20
): number | null {
  let weightedSum = 0;
  let totalWeight = 0;

  for (const entry of entries) {
    if (entry.isAbsent || entry.score === null || entry.maxScore <= 0 || entry.weight <= 0) {
      continue;
    }
    const onScale = (entry.score / entry.maxScore) * targetScale;
    weightedSum += onScale * entry.weight;
    totalWeight += entry.weight;
  }

  if (totalWeight <= 0) return null;
  return Math.round((weightedSum / totalWeight) * 100) / 100;
}

export function computeWeightedGeneralAverage(
  entries: Array<{
    score: number | null;
    maxScore: number;
    coefficient: number;
    isAbsent: boolean;
  }>
): number | null {
  let weightedSum = 0;
  let totalCoeff = 0;

  for (const entry of entries) {
    if (
      entry.isAbsent ||
      entry.score === null ||
      entry.maxScore <= 0 ||
      entry.coefficient <= 0
    ) {
      continue;
    }

    const scoreOn20 = (entry.score / entry.maxScore) * 20;
    weightedSum += scoreOn20 * entry.coefficient;
    totalCoeff += entry.coefficient;
  }

  if (totalCoeff <= 0) return null;
  return Math.round((weightedSum / totalCoeff) * 100) / 100;
}

export function assignClassRanks<T extends { generalAverageOn20: number | null }>(
  rows: T[]
): Array<T & { rank: number | null }> {
  const rankedValues = rows
    .filter((r) => r.generalAverageOn20 !== null)
    .map((r) => r.generalAverageOn20 as number)
    .sort((a, b) => b - a);

  return rows.map((row) => {
    if (row.generalAverageOn20 === null) {
      return { ...row, rank: null };
    }
    const rank = rankedValues.indexOf(row.generalAverageOn20) + 1;
    return { ...row, rank };
  });
}

async function resolveTeacherRestriction(actor: ActorContext): Promise<{
  isStaffPrivileged: boolean;
  teacherId: number | null;
}> {
  const isStaffPrivileged = isPrivilegedGradeStaffRole(actor.roleCodes);
  if (isStaffPrivileged) {
    return { isStaffPrivileged: true, teacherId: null };
  }

  throw new ForbiddenError('Accès réservé à la direction et au personnel habilité.');
}

export async function listAssessments(
  query: ListAssessmentsQuery,
  actor: ActorContext
): Promise<AssessmentItem[]> {
  const { isStaffPrivileged, teacherId } = await resolveTeacherRestriction(actor);
  return repo.findAssessmentsWithStats({
    classId: query.classId,
    termId: query.termId,
    classSubjectId: query.classSubjectId,
    restrictTeacherId: isStaffPrivileged ? undefined : (teacherId ?? -1),
  });
}

export async function createAssessment(
  input: CreateAssessmentInput,
  actor: ActorContext
): Promise<AssessmentItem> {
  const { isStaffPrivileged, teacherId } = await resolveTeacherRestriction(actor);

  const cs = await repo.findClassSubjectContext(input.classSubjectId);
  if (!cs) {
    throw new NotFoundError('Matière de classe introuvable.');
  }
  if (cs.academicYearStatus === 'CLOSED') {
    throw new ForbiddenError('Impossible de créer une évaluation sur une année clôturée.');
  }
  if (!isStaffPrivileged && cs.teacherId !== teacherId) {
    throw new ForbiddenError('Vous ne pouvez créer des évaluations que dans vos matières affectées.');
  }

  const term = await findTermById(input.termId);
  if (!term) {
    throw new NotFoundError('Période scolaire introuvable.');
  }
  if (term.academicYearId !== cs.academicYearId) {
    throw new ValidationError('La période choisie ne correspond pas à l’année scolaire de la classe.');
  }

  const createdId = await repo.insertAssessmentRecord({
    classSubjectId: input.classSubjectId,
    termId: input.termId,
    title: input.title,
    assessmentType: input.assessmentType,
    assessmentDate: input.assessmentDate,
    maxScore: input.maxScore,
    weight: input.weight,
    description: input.description ?? '',
    isPublished: input.isPublished ?? false,
    createdByUserId: actor.id,
  });

  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: 'ASSESSMENT_CREATED',
    entityType: 'ASSESSMENT',
    entityId: String(createdId),
    details: {
      className: cs.className,
      subjectName: cs.subjectName,
      title: input.title,
      maxScore: input.maxScore,
    },
    ipAddress: actor.ipAddress,
  });

  const list = await repo.findAssessmentsWithStats({
    classSubjectId: input.classSubjectId,
    termId: input.termId,
  });
  const created = list.find((a) => a.id === createdId);
  if (!created) throw new Error('Évaluation créée introuvable.');
  return created;
}

export async function updateAssessment(
  id: number,
  input: UpdateAssessmentInput,
  actor: ActorContext
): Promise<AssessmentItem> {
  const { isStaffPrivileged, teacherId } = await resolveTeacherRestriction(actor);
  const existing = await repo.findAssessmentById(id);
  if (!existing) throw new NotFoundError('Évaluation introuvable.');

  if (existing.academicYearStatus === 'CLOSED') {
    throw new ForbiddenError('Année scolaire clôturée : modification impossible.');
  }
  if (!isStaffPrivileged && existing.teacherId !== teacherId) {
    throw new ForbiddenError('Vous ne pouvez modifier que vos propres évaluations.');
  }

  await repo.updateAssessmentRecord(id, input);

  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: 'ASSESSMENT_UPDATED',
    entityType: 'ASSESSMENT',
    entityId: String(id),
    details: {
      title: input.title ?? existing.title,
      isPublished: input.isPublished ?? existing.isPublished,
    },
    ipAddress: actor.ipAddress,
  });

  const list = await repo.findAssessmentsWithStats({
    classSubjectId: existing.classSubjectId,
    termId: existing.termId,
  });
  const updated = list.find((a) => a.id === id);
  if (!updated) throw new Error('Évaluation mise à jour introuvable.');
  return updated;
}

export async function deleteAssessment(id: number, actor: ActorContext): Promise<void> {
  const { isStaffPrivileged, teacherId } = await resolveTeacherRestriction(actor);
  const existing = await repo.findAssessmentById(id);
  if (!existing) throw new NotFoundError('Évaluation introuvable.');

  if (existing.academicYearStatus === 'CLOSED') {
    throw new ForbiddenError('Année scolaire clôturée : suppression impossible.');
  }
  if (!isStaffPrivileged && existing.teacherId !== teacherId) {
    throw new ForbiddenError('Vous ne pouvez supprimer que vos propres évaluations.');
  }

  await repo.deleteAssessmentRecord(id);

  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: 'ASSESSMENT_DELETED',
    entityType: 'ASSESSMENT',
    entityId: String(id),
    details: { title: existing.title, className: existing.className },
    ipAddress: actor.ipAddress,
  });
}

export async function getAssessmentSheet(
  assessmentId: number,
  actor: ActorContext
): Promise<AssessmentSheetResponse> {
  const { isStaffPrivileged, teacherId } = await resolveTeacherRestriction(actor);
  const assessmentCtx = await repo.findAssessmentById(assessmentId);
  if (!assessmentCtx) throw new NotFoundError('Évaluation introuvable.');

  if (!isStaffPrivileged && assessmentCtx.teacherId !== teacherId) {
    throw new ForbiddenError('Accès refusé à cette feuille de notes.');
  }

  const [enrolledStudents, existingGrades, listForStats] = await Promise.all([
    repo.findActiveStudentsInClass(assessmentCtx.classId),
    repo.findGradesByAssessmentId(assessmentId),
    repo.findAssessmentsWithStats({
      classSubjectId: assessmentCtx.classSubjectId,
      termId: assessmentCtx.termId,
    }),
  ]);

  const gradeByStudent = new Map(existingGrades.map((g) => [g.studentId, g]));
  let gradedCount = 0;
  let absentCount = 0;
  let sumRaw = 0;
  let sumOn20 = 0;
  let minScore: number | null = null;
  let maxScoreVal: number | null = null;

  const rows = enrolledStudents.map((st) => {
    const g = gradeByStudent.get(st.studentId);
    const score = g && g.score !== null ? Number(g.score) : null;
    const isAbsent = g?.isAbsent ?? false;
    const normalizedOn20 =
      !isAbsent && score !== null
        ? normalizeScoreToScale(score, assessmentCtx.maxScore, 20)
        : null;

    if (isAbsent) {
      absentCount += 1;
    } else if (score !== null) {
      gradedCount += 1;
      sumRaw += score;
      sumOn20 += normalizedOn20 ?? 0;
      minScore = minScore === null ? score : Math.min(minScore, score);
      maxScoreVal = maxScoreVal === null ? score : Math.max(maxScoreVal, score);
    }

    return {
      studentId: st.studentId,
      matricule: st.matricule,
      firstName: st.firstName,
      lastName: st.lastName,
      gradeId: g?.id ?? null,
      score,
      isAbsent,
      comment: g?.comment ?? '',
      normalizedOn20,
      updatedAt: g?.updatedAt ? g.updatedAt.toISOString() : null,
    };
  });

  const assessment =
    listForStats.find((a) => a.id === assessmentId) ?? {
      ...assessmentCtx,
      gradedCount,
      absentCount,
      enrolledCount: enrolledStudents.length,
      averageOn20:
        gradedCount > 0 ? Math.round((sumOn20 / gradedCount) * 100) / 100 : null,
    };

  return {
    assessment,
    rows,
    stats: {
      enrolledCount: enrolledStudents.length,
      gradedCount,
      absentCount,
      averageRaw: gradedCount > 0 ? Math.round((sumRaw / gradedCount) * 100) / 100 : null,
      averageOn20:
        gradedCount > 0 ? Math.round((sumOn20 / gradedCount) * 100) / 100 : null,
      minScore,
      maxScore: maxScoreVal,
    },
  };
}

export async function saveAssessmentScores(
  assessmentId: number,
  input: SaveBulkScoresInput,
  actor: ActorContext
): Promise<{ savedCount: number }> {
  const { isStaffPrivileged, teacherId } = await resolveTeacherRestriction(actor);
  const assessmentCtx = await repo.findAssessmentById(assessmentId);
  if (!assessmentCtx) throw new NotFoundError('Évaluation introuvable.');

  if (assessmentCtx.academicYearStatus === 'CLOSED') {
    throw new ForbiddenError('Année scolaire clôturée : saisie des notes impossible.');
  }
  if (!isStaffPrivileged && assessmentCtx.teacherId !== teacherId) {
    throw new ForbiddenError('Vous ne pouvez saisir des notes que sur vos évaluations.');
  }

  const enrolled = await repo.findActiveStudentsInClass(assessmentCtx.classId);
  const enrolledIds = new Set(enrolled.map((s) => s.studentId));

  for (const entry of input.entries) {
    if (!enrolledIds.has(entry.studentId)) {
      throw new ValidationError(
        `L’élève #${entry.studentId} n’est pas inscrit dans ${assessmentCtx.className}.`
      );
    }
    if (!entry.isAbsent && entry.score !== null && entry.score > assessmentCtx.maxScore) {
      throw new ValidationError(
        `La note ${entry.score} dépasse le barème maximal (${assessmentCtx.maxScore}).`
      );
    }
  }

  const savedCount = await repo.upsertBulkGrades({
    assessmentId,
    gradedByUserId: actor.id,
    entries: input.entries,
  });

  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: 'GRADES_BULK_SAVED',
    entityType: 'ASSESSMENT',
    entityId: String(assessmentId),
    details: {
      className: assessmentCtx.className,
      subjectCode: assessmentCtx.subjectCode,
      title: assessmentCtx.title,
      savedCount,
    },
    ipAddress: actor.ipAddress,
  });

  return { savedCount };
}

export async function getClassTermSummary(
  query: ClassSummaryQuery,
  actor: ActorContext
): Promise<ClassTermSummaryResponse> {
  const { isStaffPrivileged, teacherId } = await resolveTeacherRestriction(actor);

  const [cls, term] = await Promise.all([
    classRepo.findClassById(query.classId),
    findTermById(query.termId),
  ]);
  if (!cls) throw new NotFoundError('Classe introuvable.');
  if (!term) throw new NotFoundError('Période introuvable.');
  if (term.academicYearId !== cls.academicYearId) {
    throw new ValidationError('Cette période n’appartient pas à l’année scolaire de la classe.');
  }

  const rawClassSubjectsList = await subjectRepo.findClassSubjectsByClassId(cls.id);
  const seenSubjectIds = new Set<number>();
  const classSubjectsList = sortSubjectsForSeries(
    rawClassSubjectsList
      .filter((cs) => {
        if (seenSubjectIds.has(cs.id)) return false;
        seenSubjectIds.add(cs.id);
        return true;
      })
      .map((cs) => ({
        ...cs,
        seriesGroup: cs.subjectSeriesGroup ?? 'GENERAL',
      })),
    cls.seriesCode ?? cls.seriesName ?? cls.name
  );
  assertCanViewClassTermSummary({
    isStaffPrivileged,
    teacherId,
    classSubjectTeacherIds: classSubjectsList.map((cs) => cs.teacherId),
  });

  const [enrolledStudents, termData] = await Promise.all([
    repo.findActiveStudentsInClass(cls.id),
    repo.findClassAssessmentsAndGradesForTerm(cls.id, term.id, false),
  ]);

  const assessmentsByClassSubject = new Map<number, typeof termData.assessments>();
  for (const a of termData.assessments) {
    const arr = assessmentsByClassSubject.get(a.classSubjectId) ?? [];
    arr.push(a);
    assessmentsByClassSubject.set(a.classSubjectId, arr);
  }

  const gradeMap = new Map<string, (typeof termData.grades)[number]>();
  for (const g of termData.grades) {
    gradeMap.set(`${g.assessmentId}:${g.studentId}`, g);
  }

  const baseStudents = enrolledStudents.map((st) => {
    const subjectAverages = classSubjectsList.map((cs) => {
      const subAssessments = assessmentsByClassSubject.get(cs.id) ?? [];
      const entries = subAssessments
        .map((a) => {
          const g = gradeMap.get(`${a.id}:${st.studentId}`);
          if (!g) return null;
          return {
            score: g.score !== null ? Number(g.score) : null,
            maxScore: Number(a.maxScore),
            weight: Number(a.weight),
            isAbsent: g.isAbsent,
          };
        })
        .filter((e): e is NonNullable<typeof e> => e !== null);

      const avg = computeWeightedSubjectAverage(entries, 20);
      return {
        classSubjectId: cs.id,
        subjectId: cs.subjectId,
        subjectCode: cs.subjectCode,
        subjectName: cs.subjectName,
        coefficient: cs.coefficient,
        teacherFullName: cs.teacherFullName,
        assessmentCount: entries.filter((e) => !e.isAbsent && e.score !== null).length,
        averageOn20: avg,
      };
    });

    const generalEntries = termData.assessments.flatMap((assessment) => {
      const grade = gradeMap.get(`${assessment.id}:${st.studentId}`);
      if (!grade) return [];
      return [
        {
          score: grade.score !== null ? Number(grade.score) : null,
          maxScore: Number(assessment.maxScore),
          coefficient: Number(assessment.weight),
          isAbsent: grade.isAbsent,
        },
      ];
    });
    const generalAverageOn20 = computeWeightedGeneralAverage(generalEntries);
    return {
      studentId: st.studentId,
      matricule: st.matricule,
      firstName: st.firstName,
      lastName: st.lastName,
      subjectAverages,
      generalAverageOn20,
    };
  });

  const rankedStudents: ClassStudentTermSummary[] = assignClassRanks(baseStudents);

  const subjectColumns = classSubjectsList.map((cs) => {
    const vals = rankedStudents
      .map((st) => st.subjectAverages.find((sa) => sa.classSubjectId === cs.id)?.averageOn20 ?? null)
      .filter((v): v is number => v !== null);
    const classAverageOn20 =
      vals.length > 0
        ? Math.round((vals.reduce((acc, v) => acc + v, 0) / vals.length) * 100) / 100
        : null;

    return {
      classSubjectId: cs.id,
      subjectId: cs.subjectId,
      subjectCode: cs.subjectCode,
      subjectName: cs.subjectName,
      coefficient: cs.coefficient,
      teacherFullName: cs.teacherFullName,
      classAverageOn20,
    };
  });

  const generalVals = rankedStudents
    .map((s) => s.generalAverageOn20)
    .filter((v): v is number => v !== null);

  return {
    classInfo: {
      id: cls.id,
      name: cls.name,
      levelName: cls.levelName,
      academicYearName: cls.academicYearName,
    },
    termInfo: {
      id: term.id,
      name: term.name,
    },
    subjects: subjectColumns,
    students: rankedStudents,
    stats: {
      studentCount: rankedStudents.length,
      evaluatedStudentsCount: generalVals.length,
      classGeneralAverage:
        generalVals.length > 0
          ? Math.round(
              (generalVals.reduce((acc, v) => acc + v, 0) / generalVals.length) * 100
            ) / 100
          : null,
      highestAverage: generalVals.length > 0 ? Math.max(...generalVals) : null,
      lowestAverage: generalVals.length > 0 ? Math.min(...generalVals) : null,
    },
  };
}

export function computeClassesGradeAnalyticsSummary(params: {
  classes: Array<{ classId: number; className: string; levelName: string }>;
  enrollments: Array<{ classId: number; studentId: number }>;
  classSubjects: Array<{ id: number; classId: number; coefficient: number }>;
  assessments: Array<{ id: number; classSubjectId: number; maxScore: number; weight: number }>;
  grades: Array<{
    assessmentId: number;
    studentId: number;
    score: number | null;
    isAbsent: boolean;
  }>;
}): {
  classes: ClassAverageAnalyticsItem[];
  summary: ClassesGradesAnalyticsResponse['summary'];
} {
  const studentsByClass = new Map<number, number[]>();
  for (const en of params.enrollments) {
    const arr = studentsByClass.get(en.classId) ?? [];
    arr.push(en.studentId);
    studentsByClass.set(en.classId, arr);
  }

  const subjectsByClass = new Map<number, Array<{ id: number; coefficient: number }>>();
  for (const cs of params.classSubjects) {
    const arr = subjectsByClass.get(cs.classId) ?? [];
    arr.push({ id: cs.id, coefficient: cs.coefficient });
    subjectsByClass.set(cs.classId, arr);
  }

  const assessmentsByClassSubject = new Map<
    number,
    Array<{ id: number; maxScore: number; weight: number }>
  >();
  for (const a of params.assessments) {
    const arr = assessmentsByClassSubject.get(a.classSubjectId) ?? [];
    arr.push({ id: a.id, maxScore: a.maxScore, weight: a.weight });
    assessmentsByClassSubject.set(a.classSubjectId, arr);
  }

  const gradeMap = new Map<
    string,
    { score: number | null; isAbsent: boolean }
  >();
  for (const g of params.grades) {
    gradeMap.set(`${g.assessmentId}:${g.studentId}`, {
      score: g.score,
      isAbsent: g.isAbsent,
    });
  }

  let totalEvaluatedStudents = 0;
  let totalPassingStudents = 0;

  const classItems: ClassAverageAnalyticsItem[] = params.classes.map((cls) => {
    const studentIds = studentsByClass.get(cls.classId) ?? [];
    const clsSubjects = subjectsByClass.get(cls.classId) ?? [];

    const studentAverages: number[] = [];

    for (const studentId of studentIds) {
      const generalEntries = clsSubjects.flatMap((cs) => {
        const subAssessments = assessmentsByClassSubject.get(cs.id) ?? [];
        return subAssessments.flatMap((assessment) => {
          const grade = gradeMap.get(`${assessment.id}:${studentId}`);
          if (!grade) return [];
          return [
            {
              score: grade.score,
              maxScore: assessment.maxScore,
              coefficient: assessment.weight,
              isAbsent: grade.isAbsent,
            },
          ];
        });
      });

      const generalAvg = computeWeightedGeneralAverage(generalEntries);
      if (generalAvg !== null) {
        studentAverages.push(generalAvg);
      }
    }

    const evaluatedStudentsCount = studentAverages.length;
    const passCount = studentAverages.filter((avg) => avg >= 10).length;
    totalEvaluatedStudents += evaluatedStudentsCount;
    totalPassingStudents += passCount;

    const generalAverageOn20 =
      evaluatedStudentsCount > 0
        ? Math.round(
            (studentAverages.reduce((acc, v) => acc + v, 0) / evaluatedStudentsCount) * 100
          ) / 100
        : null;

    return {
      classId: cls.classId,
      className: cls.className,
      levelName: cls.levelName,
      enrolledStudentsCount: studentIds.length,
      evaluatedStudentsCount,
      generalAverageOn20,
      passCount,
      passRatePct:
        evaluatedStudentsCount > 0
          ? Math.round((passCount / evaluatedStudentsCount) * 1000) / 10
          : null,
      highestStudentAverage:
        evaluatedStudentsCount > 0 ? Math.max(...studentAverages) : null,
      lowestStudentAverage:
        evaluatedStudentsCount > 0 ? Math.min(...studentAverages) : null,
    };
  });

  const evaluatedClassAvgs = classItems
    .map((c) => c.generalAverageOn20)
    .filter((v): v is number => v !== null);

  return {
    classes: classItems,
    summary: {
      totalClassesCount: classItems.length,
      evaluatedClassesCount: evaluatedClassAvgs.length,
      overallAverageOn20:
        evaluatedClassAvgs.length > 0
          ? Math.round(
              (evaluatedClassAvgs.reduce((acc, v) => acc + v, 0) /
                evaluatedClassAvgs.length) *
                100
            ) / 100
          : null,
      overallPassRatePct:
        totalEvaluatedStudents > 0
          ? Math.round((totalPassingStudents / totalEvaluatedStudents) * 1000) / 10
          : null,
    },
  };
}

export async function getClassesGradeAnalytics(
  query: ClassesAnalyticsQuery,
  actorRoleCodes: string[]
): Promise<ClassesGradesAnalyticsResponse> {
  assertStaffGradesAnalyticsRole(actorRoleCodes);

  const allYears = await findAllAcademicYears();
  if (allYears.length === 0) {
    return {
      academicYear: null,
      terms: [],
      selectedTerm: null,
      summary: {
        totalClassesCount: 0,
        evaluatedClassesCount: 0,
        overallAverageOn20: null,
        overallPassRatePct: null,
      },
      classes: [],
    };
  }

  let selectedYear =
    (query.academicYearId
      ? allYears.find((y) => y.id === query.academicYearId)
      : undefined) ??
    allYears.find((y) => y.status === 'ACTIVE') ??
    allYears[0];

  if (query.termId && !query.academicYearId) {
    const termYear = allYears.find((y) => y.terms.some((t) => t.id === query.termId));
    if (termYear) {
      selectedYear = termYear;
    }
  }

  const termsList = selectedYear.terms.map((t) => ({
    id: t.id,
    name: t.name,
    isCurrent: t.isCurrent,
  }));

  const selectedTerm =
    (query.termId ? termsList.find((t) => t.id === query.termId) : undefined) ??
    termsList.find((t) => t.isCurrent) ??
    termsList[0] ??
    null;

  if (!selectedTerm) {
    return {
      academicYear: { id: selectedYear.id, name: selectedYear.name },
      terms: [],
      selectedTerm: null,
      summary: {
        totalClassesCount: 0,
        evaluatedClassesCount: 0,
        overallAverageOn20: null,
        overallPassRatePct: null,
      },
      classes: [],
    };
  }

  const raw = await repo.findClassesAnalyticsSourceData(selectedYear.id, selectedTerm.id);
  const computed = computeClassesGradeAnalyticsSummary(raw);

  return {
    academicYear: { id: selectedYear.id, name: selectedYear.name },
    terms: termsList,
    selectedTerm: { id: selectedTerm.id, name: selectedTerm.name },
    summary: computed.summary,
    classes: computed.classes,
  };
}

export async function listAssessmentGroups(
  query: ListAssessmentGroupsQuery,
  actor: ActorContext
): Promise<AssessmentGroupItem[]> {
  await resolveTeacherRestriction(actor);
  const cls = await classRepo.findClassById(query.classId);
  if (!cls) throw new NotFoundError('Classe introuvable.');

  const cohortClasses = await classRepo.findActiveCohortClasses(
    cls.academicYearId,
    cls.levelId,
    cls.seriesId
  );
  return repo.findAssessmentGroupsWithStats({
    classId: cls.id,
    academicYearId: cls.academicYearId,
    levelId: cls.levelId,
    seriesId: cls.seriesId,
    termId: query.termId,
    cohortClassNames:
      cohortClasses.length > 0 ? cohortClasses.map((c) => c.name) : [cls.name],
  });
}

export async function createAssessmentGroup(
  input: CreateAssessmentGroupInput,
  actor: ActorContext
): Promise<AssessmentGroupItem> {
  await resolveTeacherRestriction(actor);

  const [cls, term] = await Promise.all([
    classRepo.findClassById(input.classId),
    findTermById(input.termId),
  ]);
  if (!cls) throw new NotFoundError('Classe introuvable.');
  if (cls.academicYearStatus === 'CLOSED') {
    throw new ForbiddenError('Impossible de créer une évaluation sur une année clôturée.');
  }
  if (!term) throw new NotFoundError('Période scolaire introuvable.');
  if (term.academicYearId !== cls.academicYearId) {
    throw new ValidationError(
      'La période choisie ne correspond pas à l’année scolaire de la classe.'
    );
  }

  const classCurriculum = await subjectRepo.findClassSubjectsByClassId(cls.id);
  const classSubjectBySubjectId = new Map(classCurriculum.map((c) => [c.subjectId, c]));

  // Deduplicate selected subjects while validating they belong to the class program
  const uniqueSpecs = new Map<
    number,
    { subjectId: number; assessmentDate: string; maxScore: number; weight: number }
  >();
  for (const s of input.subjects) {
    const classSubject = classSubjectBySubjectId.get(s.subjectId);
    if (!classSubject) {
      throw new ValidationError(
        'Une matière sélectionnée ne figure pas au programme de la classe.'
      );
    }
    uniqueSpecs.set(s.subjectId, {
      subjectId: s.subjectId,
      assessmentDate: s.assessmentDate ?? input.assessmentDate,
      maxScore: s.maxScore ?? input.maxScore,
      weight: s.weight ?? Number(classSubject.coefficient),
    });
  }

  if (uniqueSpecs.size === 0) {
    throw new ValidationError('Cochez au moins une matière à évaluer.');
  }

  const cohortClasses = await classRepo.findActiveCohortClasses(
    cls.academicYearId,
    cls.levelId,
    cls.seriesId
  );
  const cohortClassIds = Array.from(
    new Set([cls.id, ...cohortClasses.map((c) => c.id)])
  );

  // Guarantee each selected subject exists in every sibling class of the cohort
  for (const spec of uniqueSpecs.values()) {
    const sourceLine = classCurriculum.find((c) => c.subjectId === spec.subjectId);
    if (!sourceLine) continue;
    await subjectRepo.assignSubjectToClassesBatch({
      classIds: cohortClassIds,
      primaryClassId: cls.id,
      subjectId: spec.subjectId,
      primaryTeacherId: sourceLine.teacherId,
      coefficient: sourceLine.coefficient,
      weeklyHours: sourceLine.weeklyHours,
      isOptional: sourceLine.isOptional,
    });
  }

  const { groupId, createdAssessmentsCount } = await repo.createAssessmentGroupWithMembers({
    academicYearId: cls.academicYearId,
    termId: input.termId,
    levelId: cls.levelId,
    seriesId: cls.seriesId,
    title: input.title,
    assessmentType: input.assessmentType,
    assessmentDate: input.assessmentDate,
    maxScore: input.maxScore,
    weight: input.weight,
    description: input.description ?? '',
    isPublished: input.isPublished ?? false,
    createdByUserId: actor.id,
    cohortClassIds,
    subjects: Array.from(uniqueSpecs.values()),
  });

  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: 'ASSESSMENT_GROUP_CREATED',
    entityType: 'ASSESSMENT_GROUP',
    entityId: String(groupId),
    details: {
      title: input.title,
      cohortClassesCount: cohortClassIds.length,
      subjectsCount: uniqueSpecs.size,
      createdAssessmentsCount,
    },
    ipAddress: actor.ipAddress,
  });

  const groups = await repo.findAssessmentGroupsWithStats({
    classId: cls.id,
    academicYearId: cls.academicYearId,
    levelId: cls.levelId,
    seriesId: cls.seriesId,
    termId: input.termId,
    cohortClassNames:
      cohortClasses.length > 0 ? cohortClasses.map((c) => c.name) : [cls.name],
  });
  const created = groups.find((g) => g.id === groupId);
  if (!created) throw new Error('Session d’évaluation créée introuvable.');
  return created;
}

export async function updateAssessmentGroup(
  groupId: number,
  input: UpdateAssessmentGroupInput,
  classId: number,
  actor: ActorContext
): Promise<AssessmentGroupItem> {
  await resolveTeacherRestriction(actor);
  const groupRow = await repo.findAssessmentGroupRawById(groupId);
  if (!groupRow) throw new NotFoundError('Session d’évaluation introuvable.');
  if (groupRow.ayStatus === 'CLOSED') {
    throw new ForbiddenError('Année scolaire clôturée : modification impossible.');
  }

  const cohortClasses = await classRepo.findActiveCohortClasses(
    groupRow.g.academicYearId,
    groupRow.g.levelId,
    groupRow.g.seriesId ?? null
  );
  const cohortClassIds = cohortClasses.map((c) => c.id);
  const nextTitle = input.title ?? groupRow.g.title;
  const nextType = (input.assessmentType ?? groupRow.g.assessmentType) as AssessmentItem['assessmentType'];
  const nextDate = input.assessmentDate ?? groupRow.g.assessmentDate;
  const nextMaxScore = input.maxScore ?? Number(groupRow.g.maxScore);
  const nextWeight = input.weight ?? Number(groupRow.g.weight);
  const nextDescription = input.description ?? groupRow.g.description;
  const nextIsPublished = input.isPublished ?? groupRow.g.isPublished;

  let removedAssessmentIds: number[] = [];
  let normalizedSubjects:
    | Array<{ subjectId: number; assessmentDate: string; maxScore: number; weight: number }>
    | undefined;

  if (input.subjects) {
    const classCurriculum = await subjectRepo.findClassSubjectsByClassId(classId);
    const classSubjectBySubjectId = new Map(classCurriculum.map((cs) => [cs.subjectId, cs]));
    const dedup = new Map<
      number,
      { subjectId: number; assessmentDate: string; maxScore: number; weight: number }
    >();
    for (const s of input.subjects) {
      const classSubject = classSubjectBySubjectId.get(s.subjectId);
      if (!classSubject) {
        throw new ValidationError('Une matière sélectionnée ne figure pas au programme de la classe.');
      }
      dedup.set(s.subjectId, {
        subjectId: s.subjectId,
        assessmentDate: s.assessmentDate ?? nextDate,
        maxScore: s.maxScore ?? nextMaxScore,
        weight: s.weight ?? Number(classSubject.coefficient),
      });
    }
    normalizedSubjects = Array.from(dedup.values());

    const existingMembers = await repo.findGroupMemberAssessments(groupId);
    removedAssessmentIds = existingMembers
      .filter((m) => !dedup.has(m.subjectId))
      .map((m) => m.id);

    if (removedAssessmentIds.length > 0 && !input.force) {
      const gradesCount = await repo.countGradesByAssessmentIds(removedAssessmentIds);
      if (gradesCount > 0) {
        throw new ConflictError(
          `Attention : ${gradesCount} note(s) déjà saisie(s) seront supprimées pour les matières décochées sur toutes les classes du niveau. Confirmez pour poursuivre.`
        );
      }
    }
  }

  await repo.updateAssessmentGroupWithMembers({
    groupId,
    termId: groupRow.g.termId,
    title: nextTitle,
    assessmentType: nextType,
    assessmentDate: nextDate,
    maxScore: nextMaxScore,
    weight: nextWeight,
    description: nextDescription,
    isPublished: nextIsPublished,
    actorUserId: actor.id,
    cohortClassIds: cohortClassIds.length > 0 ? cohortClassIds : [classId],
    subjects: normalizedSubjects,
    removedAssessmentIds,
  });

  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: 'ASSESSMENT_GROUP_UPDATED',
    entityType: 'ASSESSMENT_GROUP',
    entityId: String(groupId),
    details: {
      title: nextTitle,
      isPublished: nextIsPublished,
      removedAssessmentsCount: removedAssessmentIds.length,
    },
    ipAddress: actor.ipAddress,
  });

  const groups = await repo.findAssessmentGroupsWithStats({
    classId,
    academicYearId: groupRow.g.academicYearId,
    levelId: groupRow.g.levelId,
    seriesId: groupRow.g.seriesId ?? null,
    termId: groupRow.g.termId,
    cohortClassNames: cohortClasses.map((c) => c.name),
  });
  const updated = groups.find((g) => g.id === groupId);
  if (!updated) throw new Error('Session d’évaluation mise à jour introuvable.');
  return updated;
}

export async function deleteAssessmentGroup(
  groupId: number,
  force: boolean,
  actor: ActorContext
): Promise<void> {
  await resolveTeacherRestriction(actor);
  const groupRow = await repo.findAssessmentGroupRawById(groupId);
  if (!groupRow) throw new NotFoundError('Session d’évaluation introuvable.');
  if (groupRow.ayStatus === 'CLOSED') {
    throw new ForbiddenError('Année scolaire clôturée : suppression impossible.');
  }

  const members = await repo.findGroupMemberAssessments(groupId);
  const gradesCount = await repo.countGradesByAssessmentIds(members.map((m) => m.id));
  if (gradesCount > 0 && !force) {
    throw new ConflictError(
      `Cette évaluation contient déjà ${gradesCount} note(s) saisie(s) sur la cohorte. Confirmez la suppression complète pour tout effacer.`
    );
  }

  await repo.deleteAssessmentGroupRecord(groupId);

  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: 'ASSESSMENT_GROUP_DELETED',
    entityType: 'ASSESSMENT_GROUP',
    entityId: String(groupId),
    details: {
      title: groupRow.g.title,
      removedAssessmentsCount: members.length,
      removedGradesCount: gradesCount,
    },
    ipAddress: actor.ipAddress,
  });
}

