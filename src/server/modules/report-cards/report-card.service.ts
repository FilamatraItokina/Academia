import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../shared/errors.ts';
import { findTermById } from '../academic-years/academic-year.repository.ts';
import { recordAuditEvent } from '../audit/audit.service.ts';
import * as classRepo from '../classes/class.repository.ts';
import * as gradeRepo from '../grades/grade.repository.ts';
import * as gradeService from '../grades/grade.service.ts';
import * as subjectRepo from '../subjects/subject.repository.ts';
import { buildReportCardDocxBuffer } from './report-card.docx.ts';
import {
  buildBatchReportCardsPdfBuffer,
  buildReportCardPdfBuffer,
  type SchoolHeaderInfo,
} from './report-card.pdf.ts';
import * as repo from './report-card.repository.ts';
import type {
  ClassReportCardsQuery,
  GenerateReportCardsInput,
  UpdateReportCardInput,
} from './report-card.schema.ts';
import type {
  ClassReportCardsResponse,
  ReportCardAnnualPeriodRow,
  ReportCardAnnualSubjectSummary,
  ReportCardAnnualSummary,
  ReportCardDetail,
  ReportCardProgressionPoint,
} from './report-card.types.ts';

export interface ActorContext {
  id: number;
  email: string;
  roleCodes: string[];
  permissions: string[];
  ipAddress?: string;
  schoolBranding?: {
    appName?: string;
    appIconUrl?: string;
  };
}

export interface CohortStudentSubjectEntry {
  classSubjectId: number;
  subjectId: number;
  subjectCode: string;
  subjectName: string;
  coefficient: number;
  averageOn20: number | null;
}

export interface CohortStudentTermComputation {
  studentId: number;
  classId: number;
  matricule: string;
  firstName: string;
  lastName: string;
  subjectAverages: CohortStudentSubjectEntry[];
  generalAverageOn20: number | null;
  rank: number | null;
}

export interface CohortTermComputation {
  cohortLabel: string;
  cohortClassCount: number;
  totalStudents: number;
  evaluatedStudentsCount: number;
  cohortAverage: number | null;
  subjectCohortAveragesBySubjectId: Map<number, number | null>;
  subjectCohortAveragesByCode: Map<string, number | null>;
  students: CohortStudentTermComputation[];
  byStudentId: Map<number, CohortStudentTermComputation>;
}

export function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

export function meanOrNull(values: Array<number | null | undefined>): number | null {
  const nums = values.filter((v): v is number => v !== null && v !== undefined && Number.isFinite(v));
  if (nums.length === 0) return null;
  return round2(nums.reduce((acc, v) => acc + v, 0) / nums.length);
}

export function computeHonorMention(generalAverage: number | null): string {
  if (generalAverage === null) return '';
  if (generalAverage >= 16) return 'Félicitations du conseil';
  if (generalAverage >= 14) return 'Tableau d’honneur';
  if (generalAverage >= 12) return 'Encouragements';
  if (generalAverage < 8) return 'Mise en garde travail';
  return '';
}

function isStaffReader(actor: ActorContext): boolean {
  return actor.roleCodes.some((c) =>
    ['ADMIN', 'PRINCIPAL', 'SECRETARY', 'TEACHER', 'SUPERVISOR'].includes(c)
  );
}

export function rankStudentsByAverage<T extends { generalAverageOn20: number | null }>(
  rows: T[]
): Array<T & { rank: number | null }> {
  return gradeService.assignClassRanks(rows);
}

export async function computeCohortTermResults(params: {
  academicYearId: number;
  levelId: number;
  seriesId: number | null;
  levelName: string;
  seriesName: string | null;
  termId: number;
  cohortClassesOverride?: repo.CohortClassRow[];
}): Promise<CohortTermComputation> {
  const cohortClasses =
    params.cohortClassesOverride ??
    (await repo.findCohortClasses(params.academicYearId, params.levelId, params.seriesId));

  const cohortLabel = repo.buildCohortLabel(params.levelName, params.seriesName);
  const studentMap = new Map<number, Omit<CohortStudentTermComputation, 'rank'>>();

  for (const c of cohortClasses) {
    const [classSubjectsList, enrolledStudents, termData] = await Promise.all([
      subjectRepo.findClassSubjectsByClassId(c.id),
      gradeRepo.findActiveStudentsInClass(c.id),
      gradeRepo.findClassAssessmentsAndGradesForTerm(c.id, params.termId, false),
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

    for (const st of enrolledStudents) {
      if (studentMap.has(st.studentId)) continue;

      const subjectAverages: CohortStudentSubjectEntry[] = classSubjectsList.map((cs) => {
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

        const avg = gradeService.computeWeightedSubjectAverage(entries, 20);
        return {
          classSubjectId: cs.id,
          subjectId: cs.subjectId,
          subjectCode: cs.subjectCode,
          subjectName: cs.subjectName,
          coefficient: cs.coefficient,
          averageOn20: avg,
        };
      });

      const generalAverageOn20 = gradeService.computeWeightedGeneralAverage(subjectAverages);
      studentMap.set(st.studentId, {
        studentId: st.studentId,
        classId: c.id,
        matricule: st.matricule,
        firstName: st.firstName,
        lastName: st.lastName,
        subjectAverages,
        generalAverageOn20,
      });
    }
  }

  const ranked = rankStudentsByAverage(Array.from(studentMap.values()));

  const subjectValsById = new Map<number, number[]>();
  const subjectValsByCode = new Map<string, number[]>();
  for (const st of ranked) {
    for (const sa of st.subjectAverages) {
      if (sa.averageOn20 === null) continue;
      const byId = subjectValsById.get(sa.subjectId) ?? [];
      byId.push(sa.averageOn20);
      subjectValsById.set(sa.subjectId, byId);

      const byCode = subjectValsByCode.get(sa.subjectCode) ?? [];
      byCode.push(sa.averageOn20);
      subjectValsByCode.set(sa.subjectCode, byCode);
    }
  }

  const subjectCohortAveragesBySubjectId = new Map<number, number | null>();
  for (const [sid, vals] of subjectValsById.entries()) {
    subjectCohortAveragesBySubjectId.set(sid, meanOrNull(vals));
  }
  const subjectCohortAveragesByCode = new Map<string, number | null>();
  for (const [code, vals] of subjectValsByCode.entries()) {
    subjectCohortAveragesByCode.set(code, meanOrNull(vals));
  }

  const generalVals = ranked.map((s) => s.generalAverageOn20);
  const byStudentId = new Map<number, CohortStudentTermComputation>();
  for (const s of ranked) {
    byStudentId.set(s.studentId, s);
  }

  return {
    cohortLabel,
    cohortClassCount: cohortClasses.length,
    totalStudents: ranked.length,
    evaluatedStudentsCount: generalVals.filter((v) => v !== null).length,
    cohortAverage: meanOrNull(generalVals),
    subjectCohortAveragesBySubjectId,
    subjectCohortAveragesByCode,
    students: ranked,
    byStudentId,
  };
}

interface CohortYearContext {
  termsForYear: repo.AcademicYearTermRow[];
  maxTermOrderIndex: number;
  termResults: Map<number, CohortTermComputation>;
  allStudentIds: number[];
  cohortAnnualRankByStudentId: Map<number, number | null>;
  cohortAnnualAverage: number | null;
  cohortAnnualTotalStudents: number;
  snapshotsByStudentTerm: Map<string, repo.PersistedStudentCardSnapshot>;
}

async function buildCohortYearContext(params: {
  academicYearId: number;
  levelId: number;
  seriesId: number | null;
  levelName: string;
  seriesName: string | null;
  upToOrderIndex: number;
}): Promise<CohortYearContext> {
  const [termsForYear, cohortClasses] = await Promise.all([
    repo.findTermsByAcademicYear(params.academicYearId),
    repo.findCohortClasses(params.academicYearId, params.levelId, params.seriesId),
  ]);

  const maxTermOrderIndex =
    termsForYear.length > 0 ? Math.max(...termsForYear.map((t) => t.orderIndex)) : 0;
  const relevantTerms = termsForYear.filter((t) => t.orderIndex <= params.upToOrderIndex);

  const termResults = new Map<number, CohortTermComputation>();
  const studentIdSet = new Set<number>();

  const computedList = await Promise.all(
    relevantTerms.map((t) =>
      computeCohortTermResults({
        academicYearId: params.academicYearId,
        levelId: params.levelId,
        seriesId: params.seriesId,
        levelName: params.levelName,
        seriesName: params.seriesName,
        termId: t.id,
        cohortClassesOverride: cohortClasses,
      }).then((res) => ({ termId: t.id, res }))
    )
  );

  for (const item of computedList) {
    termResults.set(item.termId, item.res);
    for (const s of item.res.students) {
      studentIdSet.add(s.studentId);
    }
  }

  const allStudentIds = Array.from(studentIdSet);
  const snapshots = await repo.findReportCardSnapshotsByStudentsAndTerms(
    allStudentIds,
    relevantTerms.map((t) => t.id)
  );

  const snapshotsByStudentTerm = new Map<string, repo.PersistedStudentCardSnapshot>();
  for (const snap of snapshots) {
    snapshotsByStudentTerm.set(`${snap.studentId}:${snap.termId}`, snap);
  }

  // Compute annual average & cohort annual rank across all cohort students
  const annualEntries = allStudentIds.map((studentId) => {
    const periodAvgs = relevantTerms.map((t) => {
      const snap = snapshotsByStudentTerm.get(`${studentId}:${t.id}`);
      if (snap && snap.generalAverage !== null) return snap.generalAverage;
      const live = termResults.get(t.id)?.byStudentId.get(studentId);
      return live?.generalAverageOn20 ?? null;
    });
    return {
      studentId,
      generalAverageOn20: meanOrNull(periodAvgs),
    };
  });

  const rankedAnnual = rankStudentsByAverage(annualEntries);
  const cohortAnnualRankByStudentId = new Map<number, number | null>();
  for (const r of rankedAnnual) {
    cohortAnnualRankByStudentId.set(r.studentId, r.rank);
  }

  const cohortAnnualAverage = meanOrNull(rankedAnnual.map((r) => r.generalAverageOn20));

  return {
    termsForYear: relevantTerms,
    maxTermOrderIndex,
    termResults,
    allStudentIds,
    cohortAnnualRankByStudentId,
    cohortAnnualAverage,
    cohortAnnualTotalStudents: allStudentIds.length,
    snapshotsByStudentTerm,
  };
}

function enrichDetailWithContext(
  detail: ReportCardDetail,
  ctx: CohortYearContext
): ReportCardDetail {
  const progressionSeries: ReportCardProgressionPoint[] = ctx.termsForYear.map((t) => {
    const isCurrent = t.id === detail.termId;
    const snap = ctx.snapshotsByStudentTerm.get(`${detail.studentId}:${t.id}`);
    const liveTerm = ctx.termResults.get(t.id);
    const liveStudent = liveTerm?.byStudentId.get(detail.studentId);

    if (isCurrent) {
      return {
        termId: t.id,
        termName: t.name,
        orderIndex: t.orderIndex,
        studentAverage: detail.generalAverage,
        cohortAverage: detail.cohortAverage ?? detail.classAverage ?? liveTerm?.cohortAverage ?? null,
        rank: detail.rank,
        totalStudents: detail.totalStudents,
        isCurrent: true,
      };
    }

    return {
      termId: t.id,
      termName: t.name,
      orderIndex: t.orderIndex,
      studentAverage: snap?.generalAverage ?? liveStudent?.generalAverageOn20 ?? null,
      cohortAverage: snap?.cohortAverage ?? liveTerm?.cohortAverage ?? null,
      rank: snap?.rank ?? liveStudent?.rank ?? null,
      totalStudents: snap?.totalStudents || liveTerm?.totalStudents || 0,
      isCurrent: false,
    };
  });

  let annualSummary: ReportCardAnnualSummary | null = null;
  if (detail.isFinalTerm) {
    const periods: ReportCardAnnualPeriodRow[] = ctx.termsForYear.map((t) => {
      const isCurrent = t.id === detail.termId;
      const snap = ctx.snapshotsByStudentTerm.get(`${detail.studentId}:${t.id}`);
      const liveTerm = ctx.termResults.get(t.id);
      const liveStudent = liveTerm?.byStudentId.get(detail.studentId);
      const studentAverage = isCurrent
        ? detail.generalAverage
        : snap?.generalAverage ?? liveStudent?.generalAverageOn20 ?? null;
      const cohortAverage = isCurrent
        ? detail.cohortAverage ?? detail.classAverage ?? liveTerm?.cohortAverage ?? null
        : snap?.cohortAverage ?? liveTerm?.cohortAverage ?? null;
      const rank = isCurrent ? detail.rank : snap?.rank ?? liveStudent?.rank ?? null;
      const totalStudents = isCurrent
        ? detail.totalStudents
        : snap?.totalStudents || liveTerm?.totalStudents || 0;

      return {
        termId: t.id,
        termName: t.name,
        orderIndex: t.orderIndex,
        studentAverage,
        cohortAverage,
        rank,
        totalStudents,
        absencesCount: isCurrent ? detail.absencesCount : snap?.absencesCount ?? 0,
        latesCount: isCurrent ? detail.latesCount : snap?.latesCount ?? 0,
        honorMention: isCurrent
          ? detail.honorMention
          : snap?.honorMention || computeHonorMention(studentAverage),
      };
    });

    const annualAverage = meanOrNull(periods.map((p) => p.studentAverage));
    const annualRank = ctx.cohortAnnualRankByStudentId.get(detail.studentId) ?? null;

    // Build subject-by-subject annual summary using subjectCode matching across terms
    const subjectMeta = new Map<
      string,
      { subjectCode: string; subjectName: string; coefficient: number }
    >();

    for (const s of detail.subjects) {
      subjectMeta.set(s.subjectCode, {
        subjectCode: s.subjectCode,
        subjectName: s.subjectName,
        coefficient: s.coefficient,
      });
    }
    for (const t of ctx.termsForYear) {
      const liveStudent = ctx.termResults.get(t.id)?.byStudentId.get(detail.studentId);
      if (!liveStudent) continue;
      for (const sa of liveStudent.subjectAverages) {
        if (!subjectMeta.has(sa.subjectCode)) {
          subjectMeta.set(sa.subjectCode, {
            subjectCode: sa.subjectCode,
            subjectName: sa.subjectName,
            coefficient: sa.coefficient,
          });
        }
      }
    }

    const subjectAnnualAverages: ReportCardAnnualSubjectSummary[] = Array.from(
      subjectMeta.values()
    ).map((meta) => {
      const periodAverages = ctx.termsForYear.map((t) => {
        const liveStudent = ctx.termResults.get(t.id)?.byStudentId.get(detail.studentId);
        const found = liveStudent?.subjectAverages.find((sa) => sa.subjectCode === meta.subjectCode);
        const fallbackCurrent =
          t.id === detail.termId
            ? detail.subjects.find((s) => s.subjectCode === meta.subjectCode)?.subjectAverage ?? null
            : null;
        return {
          termId: t.id,
          termName: t.name,
          average: found?.averageOn20 ?? fallbackCurrent,
        };
      });

      const cohortPeriodAvgs = ctx.termsForYear.map((t) => {
        const liveTerm = ctx.termResults.get(t.id);
        return liveTerm?.subjectCohortAveragesByCode.get(meta.subjectCode) ?? null;
      });

      return {
        subjectCode: meta.subjectCode,
        subjectName: meta.subjectName,
        coefficient: meta.coefficient,
        periodAverages,
        annualAverage: meanOrNull(periodAverages.map((pa) => pa.average)),
        cohortAnnualAverage: meanOrNull(cohortPeriodAvgs),
      };
    });

    annualSummary = {
      periods,
      annualAverage,
      cohortAnnualAverage: ctx.cohortAnnualAverage,
      annualRank,
      cohortTotalStudents: ctx.cohortAnnualTotalStudents,
      annualHonorMention: computeHonorMention(annualAverage),
      subjectAnnualAverages,
    };
  }

  return {
    ...detail,
    progressionSeries,
    annualSummary,
  };
}

async function resolveSchoolHeader(actor: ActorContext): Promise<SchoolHeaderInfo> {
  const settings = await repo.getSchoolHeaderSettings();
  return {
    schoolName: settings.schoolName,
    address: settings.address,
    phone: settings.phone,
    email: settings.email,
    appName: actor.schoolBranding?.appName,
    appIconUrl: actor.schoolBranding?.appIconUrl,
  };
}

export async function listClassReportCards(
  query: ClassReportCardsQuery,
  actor: ActorContext
): Promise<ClassReportCardsResponse> {
  if (!isStaffReader(actor)) {
    throw new ForbiddenError('Accès réservé au personnel et aux enseignants.');
  }

  const [cls, term] = await Promise.all([
    classRepo.findClassById(query.classId),
    findTermById(query.termId),
  ]);
  if (!cls) throw new NotFoundError('Classe introuvable.');
  if (!term) throw new NotFoundError('Période introuvable.');
  if (term.academicYearId !== cls.academicYearId) {
    throw new ValidationError('Cette période n’appartient pas à l’année scolaire de la classe.');
  }

  const [items, cohortClasses, termsForYear] = await Promise.all([
    repo.findReportCardsByClassAndTerm(cls.id, term.id),
    repo.findCohortClasses(cls.academicYearId, cls.levelId, cls.seriesId ?? null),
    repo.findTermsByAcademicYear(cls.academicYearId),
  ]);

  const validatedCount = items.filter((i) => i.status === 'VALIDATED').length;
  const classAvg = meanOrNull(items.map((i) => i.generalAverage));
  const storedCohortAvg = items.find((i) => i.cohortAverage !== null)?.cohortAverage ?? null;
  const cohortLabel = repo.buildCohortLabel(cls.levelName, cls.seriesName ?? null);
  const maxOrder =
    termsForYear.length > 0 ? Math.max(...termsForYear.map((t) => t.orderIndex)) : term.orderIndex;

  let cohortTotalStudents = items[0]?.totalStudents ?? 0;
  let cohortAverage: number | null = storedCohortAvg;
  if (items.length === 0 && cohortClasses.length > 0) {
    // Still surface cohort student count cleanly before first generation
    const counts = await Promise.all(
      cohortClasses.map((c) => gradeRepo.findActiveStudentsInClass(c.id))
    );
    const ids = new Set<number>();
    for (const list of counts) {
      for (const s of list) ids.add(s.studentId);
    }
    cohortTotalStudents = ids.size;
  }
  if (cohortAverage === null) {
    cohortAverage = classAvg;
  }

  return {
    classInfo: {
      id: cls.id,
      name: cls.name,
      levelName: cls.levelName,
      seriesName: cls.seriesName ?? null,
      cohortLabel,
      cohortClassCount: Math.max(1, cohortClasses.length),
      cohortTotalStudents,
      academicYearName: cls.academicYearName,
      academicYearStatus: cls.academicYearStatus,
    },
    termInfo: {
      id: term.id,
      name: term.name,
      orderIndex: term.orderIndex,
      isFinalTerm: term.orderIndex >= maxOrder,
      startDate: term.startDate,
      endDate: term.endDate,
    },
    items,
    stats: {
      totalCards: items.length,
      validatedCount,
      draftCount: items.length - validatedCount,
      classAverage: classAvg,
      cohortAverage,
    },
  };
}

export async function generateClassReportCards(
  input: GenerateReportCardsInput,
  actor: ActorContext
) {
  const [cls, term] = await Promise.all([
    classRepo.findClassById(input.classId),
    findTermById(input.termId),
  ]);
  if (!cls) throw new NotFoundError('Classe introuvable.');
  if (!term) throw new NotFoundError('Période introuvable.');
  if (cls.academicYearStatus === 'CLOSED') {
    throw new ForbiddenError('Impossible de générer des bulletins sur une année clôturée.');
  }
  if (term.academicYearId !== cls.academicYearId) {
    throw new ValidationError('La période choisie ne correspond pas à l’année scolaire de la classe.');
  }

  const [classSubjectsList, enrolledInClass, cohortResult, attendanceMap] = await Promise.all([
    subjectRepo.findClassSubjectsByClassId(cls.id),
    gradeRepo.findActiveStudentsInClass(cls.id),
    computeCohortTermResults({
      academicYearId: cls.academicYearId,
      levelId: cls.levelId,
      seriesId: cls.seriesId ?? null,
      levelName: cls.levelName,
      seriesName: cls.seriesName ?? null,
      termId: term.id,
    }),
    repo.findStudentTermAttendanceCounts(cls.id, term.startDate, term.endDate),
  ]);

  if (enrolledInClass.length === 0) {
    throw new ValidationError(`Aucun élève actif inscrit dans ${cls.name}.`);
  }

  const classSubjectById = new Map(classSubjectsList.map((cs) => [cs.id, cs]));

  const cardsPayload = enrolledInClass.map((st) => {
    const cohortStudent = cohortResult.byStudentId.get(st.studentId);
    const att = attendanceMap.get(st.studentId) ?? { absencesCount: 0, latesCount: 0 };
    const generalAverage = cohortStudent?.generalAverageOn20 ?? null;

    const subjectLines = classSubjectsList.map((cs) => {
      const stuSub = cohortStudent?.subjectAverages.find((sa) => sa.subjectId === cs.subjectId);
      const subjectId = classSubjectById.get(cs.id)?.subjectId ?? cs.subjectId;
      return {
        classSubjectId: cs.id,
        subjectAverage: stuSub?.averageOn20 ?? null,
        classSubjectAverage: cohortResult.subjectCohortAveragesBySubjectId.get(subjectId) ?? null,
        coefficient: cs.coefficient,
      };
    });

    return {
      studentId: st.studentId,
      generalAverage,
      rank: cohortStudent?.rank ?? null,
      absencesCount: att.absencesCount,
      latesCount: att.latesCount,
      suggestedMention: computeHonorMention(generalAverage),
      subjectLines,
    };
  });

  const result = await repo.upsertGeneratedReportCards({
    classId: cls.id,
    termId: term.id,
    classAverage: cohortResult.cohortAverage,
    cohortLabel: cohortResult.cohortLabel,
    cohortAverage: cohortResult.cohortAverage,
    cohortClassCount: cohortResult.cohortClassCount,
    totalStudents: cohortResult.totalStudents,
    cards: cardsPayload,
  });

  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: 'REPORT_CARDS_GENERATED',
    entityType: 'CLASS',
    entityId: String(cls.id),
    details: {
      className: cls.name,
      termName: term.name,
      cohortLabel: cohortResult.cohortLabel,
      cohortClassCount: cohortResult.cohortClassCount,
      cohortTotalStudents: cohortResult.totalStudents,
      ...result,
    },
    ipAddress: actor.ipAddress,
  });

  return result;
}

function assertCanAccessReportCard(
  _detail: ReportCardDetail,
  actor: ActorContext
): void {
  if (!isStaffReader(actor)) {
    throw new ForbiddenError('Accès réservé au personnel et aux enseignants.');
  }
}

async function enrichSingleReportCard(detail: ReportCardDetail): Promise<ReportCardDetail> {
  const ctx = await buildCohortYearContext({
    academicYearId: detail.academicYearId,
    levelId: detail.levelId,
    seriesId: detail.seriesId,
    levelName: detail.levelName,
    seriesName: detail.seriesName,
    upToOrderIndex: detail.termOrderIndex,
  });
  return enrichDetailWithContext(detail, ctx);
}

export async function getReportCardDetail(
  id: number,
  actor: ActorContext
): Promise<ReportCardDetail> {
  const detail = await repo.findReportCardDetailById(id);
  if (!detail) throw new NotFoundError('Bulletin introuvable.');
  await assertCanAccessReportCard(detail, actor);
  return enrichSingleReportCard(detail);
}

export async function updateReportCard(
  id: number,
  input: UpdateReportCardInput,
  actor: ActorContext
): Promise<ReportCardDetail> {
  const detail = await repo.findReportCardDetailById(id);
  if (!detail) throw new NotFoundError('Bulletin introuvable.');
  if (detail.academicYearStatus === 'CLOSED') {
    throw new ForbiddenError('Année scolaire clôturée : modification impossible.');
  }
  if (detail.status === 'VALIDATED') {
    throw new ForbiddenError('Ce bulletin est déjà validé. Rouvrez-le en brouillon pour le modifier.');
  }

  const canManageAll = actor.permissions.includes('report_cards:manage');
  if (!canManageAll) {
    if (!actor.roleCodes.includes('TEACHER')) {
      throw new ForbiddenError('Modification non autorisée.');
    }
    if (input.honorMention !== undefined || input.councilRemark !== undefined) {
      throw new ForbiddenError(
        'Seule la direction peut modifier la mention ou l’appréciation générale du conseil.'
      );
    }
    if (input.subjectRemarks && input.subjectRemarks.length > 0) {
      const teacher = await gradeRepo.findTeacherByUserId(actor.id);
      if (!teacher) {
        throw new ForbiddenError('Compte enseignant non rattaché à une fiche professeur.');
      }
      const allowedSubjectIds = new Set<number>();
      for (const s of detail.subjects) {
        const ctx = await gradeRepo.findClassSubjectContext(s.classSubjectId);
        if (ctx?.teacherId === teacher.id) {
          allowedSubjectIds.add(s.classSubjectId);
        }
      }
      for (const rem of input.subjectRemarks) {
        if (!allowedSubjectIds.has(rem.classSubjectId)) {
          throw new ForbiddenError(
            'Vous ne pouvez rédiger une appréciation que dans vos matières affectées.'
          );
        }
      }
    }
  }

  await repo.updateReportCardFieldsAndRemarks(id, input);

  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: 'REPORT_CARD_UPDATED',
    entityType: 'REPORT_CARD',
    entityId: String(id),
    details: {
      studentMatricule: detail.studentMatricule,
      termName: detail.termName,
    },
    ipAddress: actor.ipAddress,
  });

  const updated = await repo.findReportCardDetailById(id);
  if (!updated) throw new NotFoundError('Bulletin introuvable.');
  return enrichSingleReportCard(updated);
}

export async function validateReportCard(
  id: number,
  actor: ActorContext
): Promise<ReportCardDetail> {
  const detail = await repo.findReportCardDetailById(id);
  if (!detail) throw new NotFoundError('Bulletin introuvable.');
  if (detail.academicYearStatus === 'CLOSED') {
    throw new ForbiddenError('Année scolaire clôturée.');
  }

  await repo.setReportCardStatus(id, 'VALIDATED', actor.id);

  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: 'REPORT_CARD_VALIDATED',
    entityType: 'REPORT_CARD',
    entityId: String(id),
    details: { studentMatricule: detail.studentMatricule, termName: detail.termName },
    ipAddress: actor.ipAddress,
  });

  const updated = await repo.findReportCardDetailById(id);
  if (!updated) throw new NotFoundError('Bulletin introuvable.');
  return enrichSingleReportCard(updated);
}

export async function reopenReportCard(
  id: number,
  actor: ActorContext
): Promise<ReportCardDetail> {
  const detail = await repo.findReportCardDetailById(id);
  if (!detail) throw new NotFoundError('Bulletin introuvable.');
  if (detail.academicYearStatus === 'CLOSED') {
    throw new ForbiddenError('Année scolaire clôturée.');
  }

  await repo.setReportCardStatus(id, 'DRAFT', null);

  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: 'REPORT_CARD_REOPENED',
    entityType: 'REPORT_CARD',
    entityId: String(id),
    details: { studentMatricule: detail.studentMatricule, termName: detail.termName },
    ipAddress: actor.ipAddress,
  });

  const updated = await repo.findReportCardDetailById(id);
  if (!updated) throw new NotFoundError('Bulletin introuvable.');
  return enrichSingleReportCard(updated);
}

export async function deleteReportCard(
  id: number,
  actor: ActorContext
): Promise<void> {
  const detail = await repo.findReportCardDetailById(id);
  if (!detail) throw new NotFoundError('Bulletin introuvable.');
  if (detail.academicYearStatus === 'CLOSED') {
    throw new ForbiddenError('Année scolaire clôturée : suppression impossible.');
  }
  if (detail.status === 'VALIDATED') {
    throw new ForbiddenError(
      'Ce bulletin est validé. Repassez-le en brouillon avant de le supprimer.'
    );
  }

  await repo.deleteReportCardRecord(id);

  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: 'REPORT_CARD_DELETED',
    entityType: 'REPORT_CARD',
    entityId: String(id),
    details: {
      studentMatricule: detail.studentMatricule,
      studentName: `${detail.studentFirstName} ${detail.studentLastName}`,
      className: detail.className,
      termName: detail.termName,
    },
    ipAddress: actor.ipAddress,
  });
}

export async function validateAllClassCards(
  input: GenerateReportCardsInput,
  actor: ActorContext
): Promise<{ validatedCount: number }> {
  const cls = await classRepo.findClassById(input.classId);
  if (!cls) throw new NotFoundError('Classe introuvable.');
  if (cls.academicYearStatus === 'CLOSED') {
    throw new ForbiddenError('Année scolaire clôturée.');
  }

  const validatedCount = await repo.validateAllDraftCardsForClassTerm(
    input.classId,
    input.termId,
    actor.id
  );

  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: 'REPORT_CARDS_CLASS_VALIDATED',
    entityType: 'CLASS',
    entityId: String(input.classId),
    details: { className: cls.name, termId: input.termId, validatedCount },
    ipAddress: actor.ipAddress,
  });

  return { validatedCount };
}

function sanitizeSegment(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9_-]/g, '_');
}

function buildReportCardFilename(detail: ReportCardDetail, extension: 'pdf' | 'docx'): string {
  const safeMatricule = detail.studentMatricule.replace(/[^A-Za-z0-9_-]/g, '');
  const safeTerm = sanitizeSegment(detail.termName);
  return `bulletin-${safeMatricule}-${safeTerm}.${extension}`;
}

export async function generateReportCardPdf(
  id: number,
  actor: ActorContext
): Promise<{ buffer: Buffer; filename: string }> {
  const detail = await repo.findReportCardDetailById(id);
  if (!detail) throw new NotFoundError('Bulletin introuvable.');
  await assertCanAccessReportCard(detail, actor);

  const [enriched, school] = await Promise.all([
    enrichSingleReportCard(detail),
    resolveSchoolHeader(actor),
  ]);
  const buffer = await buildReportCardPdfBuffer(enriched, school);

  return {
    buffer,
    filename: buildReportCardFilename(enriched, 'pdf'),
  };
}

export async function generateClassReportCardsPdf(
  query: ClassReportCardsQuery,
  actor: ActorContext
): Promise<{ buffer: Buffer; filename: string }> {
  if (!isStaffReader(actor)) {
    throw new ForbiddenError('Accès réservé au personnel et aux enseignants.');
  }

  const [cls, term] = await Promise.all([
    classRepo.findClassById(query.classId),
    findTermById(query.termId),
  ]);
  if (!cls) throw new NotFoundError('Classe introuvable.');
  if (!term) throw new NotFoundError('Période introuvable.');
  if (term.academicYearId !== cls.academicYearId) {
    throw new ValidationError('Cette période n’appartient pas à l’année scolaire de la classe.');
  }

  const details = await repo.findReportCardDetailsByClassAndTerm(cls.id, term.id);
  if (details.length === 0) {
    throw new ValidationError('Aucun bulletin généré pour cette classe et cette période.');
  }

  const [ctx, school] = await Promise.all([
    buildCohortYearContext({
      academicYearId: cls.academicYearId,
      levelId: cls.levelId,
      seriesId: cls.seriesId ?? null,
      levelName: cls.levelName,
      seriesName: cls.seriesName ?? null,
      upToOrderIndex: term.orderIndex,
    }),
    resolveSchoolHeader(actor),
  ]);

  const enrichedList = details.map((d) => enrichDetailWithContext(d, ctx));
  const buffer = await buildBatchReportCardsPdfBuffer(enrichedList, school);
  const safeClass = sanitizeSegment(cls.name);
  const safeTerm = sanitizeSegment(term.name);
  const suffix = enrichedList[0]?.isFinalTerm ? 'bilan-annuel-A4' : '2parA4';

  return {
    buffer,
    filename: `bulletins-${safeClass}-${safeTerm}-${suffix}.pdf`,
  };
}

export async function generateReportCardDocx(
  id: number,
  actor: ActorContext
): Promise<{ buffer: Buffer; filename: string }> {
  const detail = await repo.findReportCardDetailById(id);
  if (!detail) throw new NotFoundError('Bulletin introuvable.');
  await assertCanAccessReportCard(detail, actor);

  const [enriched, school] = await Promise.all([
    enrichSingleReportCard(detail),
    resolveSchoolHeader(actor),
  ]);
  const buffer = await buildReportCardDocxBuffer(enriched, school);

  return {
    buffer,
    filename: buildReportCardFilename(enriched, 'docx'),
  };
}
