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
import { sortSubjectsForSeries } from '../subjects/subject-order.ts';
import * as subjectRepo from '../subjects/subject.repository.ts';
import {
  buildQrVerificationText,
  computeVerificationSeal,
  CURRENT_SIGNATURE_VERSION,
  generateVerificationCode,
  normalizeVerificationCode,
  renderQrCodeDataUrl,
  verifySealConstantTime,
  verifySealWithKeyRing,
  type AnnualAuthenticitySummary,
  type AuthenticityPayload,
} from './report-card.authenticity.ts';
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
  PublicReportCardVerificationResult,
  ReportCardAnnualPeriodRow,
  ReportCardAnnualSubjectSummary,
  ReportCardAnnualSummary,
  ReportCardDetail,
  ReportCardItem,
  ReportCardProgressionPoint,
  ReportCardVerificationResult,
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
  seriesGroup?: string;
  displayOrder?: number;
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
    ['ADMIN', 'PRINCIPAL', 'SECRETARY', 'SUPERVISOR'].includes(c)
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
    const [rawClassSubjectsList, enrolledStudents, termData] = await Promise.all([
      subjectRepo.findClassSubjectsByClassId(c.id),
      gradeRepo.findActiveStudentsInClass(c.id),
      gradeRepo.findClassAssessmentsAndGradesForTerm(c.id, params.termId, false),
    ]);
    const seenClassSubjectIds = new Set<number>();
    const classSubjectsList = sortSubjectsForSeries(
      rawClassSubjectsList
        .filter((cs) => {
          if (seenClassSubjectIds.has(cs.id)) return false;
          seenClassSubjectIds.add(cs.id);
          return true;
        })
        .map((cs) => ({ ...cs, seriesGroup: cs.subjectSeriesGroup ?? 'GENERAL' })),
      c.seriesCode ?? c.seriesName ?? params.seriesName ?? c.name
    );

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
          seriesGroup: cs.seriesGroup,
          displayOrder: cs.displayOrder,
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
      const generalAverageOn20 = gradeService.computeWeightedGeneralAverage(generalEntries);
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
      {
        subjectCode: string;
        subjectName: string;
        coefficient: number;
        seriesGroup?: string;
        displayOrder?: number;
      }
    >();

    for (const s of detail.subjects) {
      subjectMeta.set(s.subjectCode, {
        subjectCode: s.subjectCode,
        subjectName: s.subjectName,
        coefficient: s.coefficient,
        seriesGroup: s.seriesGroup,
        displayOrder: s.displayOrder,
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
            seriesGroup: sa.seriesGroup,
            displayOrder: sa.displayOrder,
          });
        }
      }
    }

    const sortedAnnualMeta = sortSubjectsForSeries(
      Array.from(subjectMeta.values()),
      detail.seriesCode ?? detail.seriesName ?? detail.className
    );

    const subjectAnnualAverages: ReportCardAnnualSubjectSummary[] = sortedAnnualMeta.map((meta) => {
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
        seriesGroup: meta.seriesGroup,
        displayOrder: meta.displayOrder,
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
    schoolSlogan: settings.schoolSlogan ?? '',
    headerSubtitle: settings.headerSubtitle ?? '',
    address: settings.address,
    phone: settings.phone,
    email: settings.email,
    prefectName: settings.prefectName ?? '',
    prefectTitle: settings.prefectTitle ?? 'Préfet d’études',
    appName: actor.schoolBranding?.appName ?? settings.appName,
    appIconUrl: actor.schoolBranding?.appIconUrl ?? settings.appIconUrl,
  };
}

function buildAuthenticityPayload(
  card: ReportCardItem,
  schoolName: string,
  validatedDate: string
): AuthenticityPayload {
  return {
    schoolName,
    academicYearName: card.academicYearName,
    termName: card.termName,
    studentMatricule: card.studentMatricule,
    studentLastName: card.studentLastName,
    studentFirstName: card.studentFirstName,
    className: card.className,
    cohortLabel: card.cohortLabel,
    generalAverage: card.generalAverage,
    rank: card.rank,
    totalStudents: card.totalStudents,
    absencesCount: card.absencesCount,
    latesCount: card.latesCount,
    honorMention: card.honorMention,
    validatedDate,
  };
}

function buildAnnualAuthenticitySummary(
  detail: ReportCardDetail
): AnnualAuthenticitySummary | null {
  if (!detail.isFinalTerm || !detail.annualSummary) return null;
  const totalAbsences = detail.annualSummary.periods.reduce(
    (acc, p) => acc + p.absencesCount,
    0
  );
  const totalLates = detail.annualSummary.periods.reduce(
    (acc, p) => acc + p.latesCount,
    0
  );
  return {
    annualAverage: detail.annualSummary.annualAverage,
    annualRank: detail.annualSummary.annualRank,
    cohortTotalStudents: detail.annualSummary.cohortTotalStudents,
    totalAbsences,
    totalLates,
    annualHonorMention: detail.annualSummary.annualHonorMention,
  };
}

async function generateAuthenticityBundle(
  card: ReportCardItem,
  schoolName: string,
  validatedAt: Date
): Promise<{
  verificationCode: string;
  verificationSeal: string;
  verificationQrText: string;
  signatureVersion: number;
  signingKeyId: string;
}> {
  const { active } = await repo.getSigningKeyRing();
  const validatedDate = validatedAt.toISOString().slice(0, 10);
  const payload = buildAuthenticityPayload(card, schoolName, validatedDate);

  let code = generateVerificationCode(card.academicYearName);
  const existing = await repo.findReportCardItemByVerificationCode(code);
  const revoked = await repo.findRevokedVerificationAudit(code);
  if (existing || revoked) {
    code = generateVerificationCode(card.academicYearName);
  }

  const version = CURRENT_SIGNATURE_VERSION;
  const seal = computeVerificationSeal(active.secret, code, payload, version);
  const qrText = buildQrVerificationText(payload, code, seal, null, 20, {
    version,
    keyId: active.keyId,
  });
  return {
    verificationCode: code,
    verificationSeal: seal,
    verificationQrText: qrText,
    signatureVersion: version,
    signingKeyId: active.keyId,
  };
}

async function ensureValidatedCardAuthenticity(
  detail: ReportCardDetail,
  schoolName: string
): Promise<ReportCardDetail> {
  if (detail.status !== 'VALIDATED') {
    return {
      ...detail,
      verificationCode: null,
      verificationSeal: null,
      verificationQrText: null,
      verificationQrDataUrl: null,
      verificationAnnualQrText: null,
    };
  }

  let working = detail;
  if (
    !working.verificationCode ||
    !working.verificationSeal ||
    !working.verificationQrText
  ) {
    const validatedAt = working.validatedAt ? new Date(working.validatedAt) : new Date();
    const bundle = await generateAuthenticityBundle(working, schoolName, validatedAt);
    await repo.persistCardAuthenticityFields(working.id, bundle);
    working = {
      ...working,
      ...bundle,
    };
  }

  let verificationAnnualQrText: string | null = null;
  const annSummary = buildAnnualAuthenticitySummary(working);
  if (annSummary && working.verificationCode && working.verificationSeal) {
    const validatedDate = (working.validatedAt || new Date().toISOString()).slice(0, 10);
    const payload = buildAuthenticityPayload(working, schoolName, validatedDate);
    verificationAnnualQrText = buildQrVerificationText(
      payload,
      working.verificationCode,
      working.verificationSeal,
      annSummary,
      20,
      {
        version: working.signatureVersion || CURRENT_SIGNATURE_VERSION,
        keyId: working.signingKeyId || undefined,
      }
    );
  }

  return {
    ...working,
    verificationAnnualQrText,
  };
}

export async function listClassReportCards(
  query: ClassReportCardsQuery,
  actor: ActorContext
): Promise<ClassReportCardsResponse> {
  if (!isStaffReader(actor)) {
    throw new ForbiddenError('Accès réservé au personnel de l’établissement.');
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

  // Keep DRAFT report cards in sibling classes of the same cohort (level + series) in sync
  const cohortClasses = await repo.findCohortClasses(
    cls.academicYearId,
    cls.levelId,
    cls.seriesId ?? null
  );
  const siblingClassIds = cohortClasses
    .map((c) => c.id)
    .filter((id) => id !== cls.id);
  if (siblingClassIds.length > 0) {
    await repo.syncDraftCohortRankings({
      siblingClassIds,
      termId: term.id,
      cohortLabel: cohortResult.cohortLabel,
      cohortAverage: cohortResult.cohortAverage,
      cohortClassCount: cohortResult.cohortClassCount,
      totalStudents: cohortResult.totalStudents,
      byStudentId: cohortResult.byStudentId,
    });
  }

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
    throw new ForbiddenError('Accès réservé au personnel de l’établissement.');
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
  const enriched = await enrichSingleReportCard(detail);
  if (enriched.status === 'VALIDATED') {
    const school = await repo.getSchoolHeaderSettings();
    const signed = await ensureValidatedCardAuthenticity(enriched, school.schoolName);
    const qrSource = signed.verificationQrText;
    const qrDataUrl = qrSource ? await renderQrCodeDataUrl(qrSource, 180) : null;
    return {
      ...signed,
      verificationQrDataUrl: qrDataUrl,
    };
  }
  return {
    ...enriched,
    verificationCode: null,
    verificationSeal: null,
    verificationQrText: null,
    verificationQrDataUrl: null,
    verificationAnnualQrText: null,
  };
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
    throw new ForbiddenError('Modification non autorisée.');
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

  const school = await repo.getSchoolHeaderSettings();
  const validatedAt = new Date();
  const bundle = await generateAuthenticityBundle(detail, school.schoolName, validatedAt);

  await repo.setReportCardStatus(id, 'VALIDATED', actor.id, {
    ...bundle,
    validatedAt,
  });

  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: 'REPORT_CARD_VALIDATED',
    entityType: 'REPORT_CARD',
    entityId: String(id),
    details: {
      studentMatricule: detail.studentMatricule,
      termName: detail.termName,
      verificationCode: bundle.verificationCode,
    },
    ipAddress: actor.ipAddress,
  });

  const updated = await repo.findReportCardDetailById(id);
  if (!updated) throw new NotFoundError('Bulletin introuvable.');
  const enriched = await enrichSingleReportCard(updated);
  const signed = await ensureValidatedCardAuthenticity(enriched, school.schoolName);
  const qrDataUrl = signed.verificationQrText
    ? await renderQrCodeDataUrl(signed.verificationQrText, 180)
    : null;
  return {
    ...signed,
    verificationQrDataUrl: qrDataUrl,
  };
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

  const previousCode = detail.verificationCode;
  if (previousCode) {
    await repo.recordRevokedVerificationCode(
      normalizeVerificationCode(previousCode),
      id,
      'REOPENED'
    );
  }
  await repo.setReportCardStatus(id, 'DRAFT', null);

  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: 'REPORT_CARD_REOPENED',
    entityType: 'REPORT_CARD',
    entityId: String(id),
    details: {
      studentMatricule: detail.studentMatricule,
      termName: detail.termName,
      ...(previousCode ? { revokedVerificationCode: previousCode } : {}),
    },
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

  if (detail.verificationCode) {
    await repo.recordRevokedVerificationCode(
      normalizeVerificationCode(detail.verificationCode),
      id,
      'DELETED'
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

  const draftIds = await repo.findDraftCardIdsForClassTerm(input.classId, input.termId);
  const school = await repo.getSchoolHeaderSettings();
  let validatedCount = 0;

  for (const cardId of draftIds) {
    const detail = await repo.findReportCardDetailById(cardId);
    if (!detail || detail.status !== 'DRAFT') continue;
    const validatedAt = new Date();
    const bundle = await generateAuthenticityBundle(detail, school.schoolName, validatedAt);
    await repo.setReportCardStatus(cardId, 'VALIDATED', actor.id, {
      ...bundle,
      validatedAt,
    });
    validatedCount += 1;
  }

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

async function evaluateReportCardIntegrity(rawCode: string, suppliedSeal?: string) {
  const code = normalizeVerificationCode(rawCode);
  const card = await repo.findReportCardItemByVerificationCode(code);

  if (!card) {
    const revoked = await repo.findRevokedVerificationAudit(code);
    if (revoked) {
      return {
        status: 'REVOKED' as const,
        code,
        revokedAt: revoked.revokedAt,
        message: `Ce bulletin a été révoqué le ${revoked.revokedAt.slice(0, 10)}. Ce code n’est plus valide.`,
        card: null,
        school: null,
        sealMatches: false,
      };
    }
    return {
      status: 'NOT_FOUND' as const,
      code,
      revokedAt: null,
      message: 'Aucun bulletin officiel ne correspond à ce code de vérification.',
      card: null,
      school: null,
      sealMatches: false,
    };
  }

  const school = await repo.getSchoolHeaderSettings();
  const { verificationKeys } = await repo.getSigningKeyRing();
  const validatedDate = (card.validatedAt || '').slice(0, 10);
  const payload = buildAuthenticityPayload(card, school.schoolName, validatedDate);
  const version = card.signatureVersion >= 2 ? card.signatureVersion : 1;

  const dbSealCheck = card.verificationSeal
    ? verifySealWithKeyRing({
        code,
        payload,
        actualSeal: card.verificationSeal,
        version,
        signingKeyId: card.signingKeyId,
        keys: verificationKeys,
      })
    : { matched: false, matchedKeyId: null };

  const suppliedSealMatches =
    suppliedSeal && suppliedSeal.trim().length > 0
      ? Boolean(
          card.verificationSeal &&
            verifySealConstantTime(card.verificationSeal, suppliedSeal)
        )
      : true;

  const sealMatches = dbSealCheck.matched && suppliedSealMatches;

  let status: ReportCardVerificationResult['status'] = 'VALID';
  let message = 'Bulletin authentique, validé et intègre.';

  if (card.status !== 'VALIDATED') {
    status = 'REVOKED';
    message = 'Ce bulletin n’est plus au statut validé.';
  } else if (!sealMatches) {
    status = 'TAMPERED';
    message = 'Attention : le sceau cryptographique ne correspond plus aux données enregistrées.';
  }

  return { status, code, message, revokedAt: null, card, school, sealMatches };
}

export async function verifyReportCardPublicly(
  rawCode: string,
  suppliedSeal?: string,
  ipAddress?: string
): Promise<PublicReportCardVerificationResult> {
  const result = await evaluateReportCardIntegrity(rawCode, suppliedSeal);

  await recordAuditEvent({
    action: 'REPORT_CARD_PUBLIC_VERIFIED',
    entityType: 'REPORT_CARD',
    entityId: result.card ? String(result.card.id) : result.code,
    details: { result: result.status, sealMatches: result.sealMatches },
    ipAddress,
  });

  if (result.status === 'REVOKED') {
    return {
      status: 'REVOKED',
      code: result.code,
      message: result.message,
      revokedAt: result.revokedAt,
    };
  }

  if (result.status === 'NOT_FOUND' || !result.card) {
    return {
      status: 'NOT_FOUND',
      code: result.code,
      message: result.message,
    };
  }

  // Strictly minimal response: ZERO student PII, class, grade, or rank
  return {
    status: result.status,
    code: result.code,
    message: result.message,
    signatureVersion: result.card.signatureVersion,
    validatedAt: result.card.validatedAt,
    academicYearName: result.card.academicYearName,
  };
}

export async function verifyReportCardByCode(
  rawCode: string,
  actor: ActorContext,
  suppliedSeal?: string
): Promise<ReportCardVerificationResult> {
  if (!isStaffReader(actor)) {
    throw new ForbiddenError('Accès réservé au personnel de l’établissement.');
  }

  const result = await evaluateReportCardIntegrity(rawCode, suppliedSeal);

  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: 'REPORT_CARD_VERIFIED',
    entityType: 'REPORT_CARD',
    entityId: result.card ? String(result.card.id) : result.code,
    details: { code: result.code, result: result.status, sealMatches: result.sealMatches },
    ipAddress: actor.ipAddress,
  });

  if (!result.card || !result.school) {
    return {
      status: result.status,
      code: result.code,
      ...(result.revokedAt ? { revokedAt: result.revokedAt } : {}),
      message: result.message,
    };
  }

  return {
    status: result.status,
    code: result.code,
    message: result.message,
    card: {
      id: result.card.id,
      schoolName: result.school.schoolName,
      academicYearName: result.card.academicYearName,
      termName: result.card.termName,
      studentFullName: `${result.card.studentLastName} ${result.card.studentFirstName}`,
      studentMatricule: result.card.studentMatricule,
      className: result.card.className,
      cohortLabel: result.card.cohortLabel,
      generalAverage: result.card.generalAverage,
      rank: result.card.rank,
      totalStudents: result.card.totalStudents,
      absencesCount: result.card.absencesCount,
      latesCount: result.card.latesCount,
      honorMention: result.card.honorMention,
      validatedAt: result.card.validatedAt,
      verificationSeal: result.card.verificationSeal,
      signatureVersion: result.card.signatureVersion,
      signingKeyId: result.card.signingKeyId,
      sealMatches: result.sealMatches,
    },
  };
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
  const signed = await ensureValidatedCardAuthenticity(enriched, school.schoolName);
  const buffer = await buildReportCardPdfBuffer(signed, school);

  return {
    buffer,
    filename: buildReportCardFilename(signed, 'pdf'),
  };
}

export async function generateClassReportCardsPdf(
  query: ClassReportCardsQuery,
  actor: ActorContext
): Promise<{ buffer: Buffer; filename: string }> {
  if (!isStaffReader(actor)) {
    throw new ForbiddenError('Accès réservé au personnel de l’établissement.');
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

  const enrichedList = await Promise.all(
    details.map(async (d) => {
      const enriched = enrichDetailWithContext(d, ctx);
      return ensureValidatedCardAuthenticity(enriched, school.schoolName);
    })
  );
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
  const signed = await ensureValidatedCardAuthenticity(enriched, school.schoolName);
  const buffer = await buildReportCardDocxBuffer(signed, school);

  return {
    buffer,
    filename: buildReportCardFilename(signed, 'docx'),
  };
}
