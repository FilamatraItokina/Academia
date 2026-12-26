import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { and, asc, desc, eq, gte, inArray, isNull, lte } from 'drizzle-orm';
import { db, resolveSqliteDatabasePath } from '../../../db/index.ts';
import {
  assertDistinctSecrets,
  readOrCreatePersistentSecret,
} from '../../shared/secret-files.ts';
import {
  academicYears,
  auditLogs,
  classes,
  classSubjects,
  levels,
  reportCards,
  deliberationDecisions,
  deliberations,
  reportCardSubjectRemarks,
  revokedReportCardCodes,
  schools,
  schoolSettings,
  series,
  studentAttendances,
  students,
  subjects,
  teachers,
  terms,
} from '../../../db/schema.ts';
import { sortSubjectsForSeries } from '../subjects/subject-order.ts';
import type { SigningKeyEntry } from './report-card.authenticity.ts';
import type {
  ReportCardDetail,
  ReportCardItem,
  ReportCardStatus,
  ReportCardSubjectLine,
} from './report-card.types.ts';

export function buildCohortLabel(levelName: string, seriesName?: string | null): string {
  const cleanLevel = levelName.trim();
  const cleanSeries = (seriesName ?? '').trim();
  if (!cleanSeries) return cleanLevel;
  const escaped = cleanSeries.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (new RegExp(`\\b${escaped}$`, 'i').test(cleanLevel)) {
    return cleanLevel;
  }
  return `${cleanLevel} ${cleanSeries}`;
}

export async function getSchoolHeaderSettings() {
  const [rows, schoolRows] = await Promise.all([
    db
      .select({
        id: schoolSettings.id,
        schoolName: schoolSettings.schoolName,
        schoolSlogan: schoolSettings.schoolSlogan,
        headerSubtitle: schoolSettings.headerSubtitle,
        address: schoolSettings.address,
        phone: schoolSettings.phone,
        email: schoolSettings.email,
        prefectName: schoolSettings.prefectName,
        prefectTitle: schoolSettings.prefectTitle,
        gradingScale: schoolSettings.gradingScale,
      })
      .from(schoolSettings)
      .limit(1),
    db
      .select({
        name: schools.name,
        appName: schools.appName,
        appIconUrl: schools.appIconUrl,
      })
      .from(schools)
      .where(eq(schools.id, 1))
      .limit(1),
  ]);
  const school = schoolRows[0];
  const base = rows[0] ?? {
    id: 0,
    schoolName: school?.name || 'Lycée Académia',
    schoolSlogan: '',
    headerSubtitle: '',
    address: '',
    phone: '',
    email: '',
    prefectName: '',
    prefectTitle: 'Préfet d’études',
    gradingScale: 20,
  };
  return {
    ...base,
    schoolSlogan: base.schoolSlogan ?? '',
    headerSubtitle: base.headerSubtitle ?? '',
    appName: school?.appName || base.schoolName,
    appIconUrl: school?.appIconUrl || '',
  };
}

function parsePreviousSigningKeys(raw: string | undefined): SigningKeyEntry[] {
  const trimmed = raw?.trim();
  if (!trimmed) return [];
  const entries: SigningKeyEntry[] = [];
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'string' && v.trim().length >= 32) {
          entries.push({ keyId: k.trim() || 'prev', secret: v.trim() });
        }
      }
      return entries;
    } catch {
      return [];
    }
  }
  for (const part of trimmed.split(',')) {
    const seg = part.trim();
    if (!seg) continue;
    const colon = seg.indexOf(':');
    if (colon > 0) {
      const keyId = seg.slice(0, colon).trim();
      const secret = seg.slice(colon + 1).trim();
      if (secret.length >= 32) entries.push({ keyId: keyId || 'prev', secret });
    } else if (seg.length >= 32) {
      entries.push({ keyId: `prev-${entries.length + 1}`, secret: seg });
    }
  }
  return entries;
}

function getFileSigningSecretPath(): string | null {
  const dbPath = resolveSqliteDatabasePath();
  if (dbPath === ':memory:') return null;
  return path.join(path.dirname(dbPath), '.academia-report-card-secret');
}

function readOrCreateFileSigningSecret(): string | null {
  const secretPath = getFileSigningSecretPath();
  if (!secretPath) return null;
  return readOrCreatePersistentSecret({
    secretPath,
    minLength: 32,
    purpose: 'signature des bulletins',
    generateEncoding: 'hex',
  });
}

export async function getSigningKeyRing(): Promise<{
  active: SigningKeyEntry;
  verificationKeys: SigningKeyEntry[];
}> {
  const sessionSecret = process.env.LOCAL_SESSION_SECRET?.trim();
  const envSecret = process.env.REPORT_CARD_SIGNING_SECRET?.trim();
  const envKeyId = process.env.REPORT_CARD_SIGNING_KEY_ID?.trim() || 'v2-primary';

  if (envSecret !== undefined && envSecret.length > 0) {
    if (envSecret.length < 32) {
      throw new Error(
        'Configuration invalide : REPORT_CARD_SIGNING_SECRET doit contenir au moins 32 caractères.'
      );
    }
    assertDistinctSecrets(
      envSecret,
      sessionSecret,
      'REPORT_CARD_SIGNING_SECRET',
      'LOCAL_SESSION_SECRET'
    );
  }

  const rows = await db
    .select({
      id: schoolSettings.id,
      secret: schoolSettings.reportCardSigningSecret,
    })
    .from(schoolSettings)
    .limit(1);
  const legacyDbSecret = rows[0]?.secret?.trim() || '';

  let active: SigningKeyEntry;
  if (envSecret && envSecret.length >= 32) {
    active = { keyId: envKeyId, secret: envSecret };
  } else {
    const fileSecret = readOrCreateFileSigningSecret();
    if (fileSecret) {
      assertDistinctSecrets(
        fileSecret,
        sessionSecret,
        'REPORT_CARD_SIGNING_SECRET (fichier)',
        'LOCAL_SESSION_SECRET'
      );
      active = { keyId: envKeyId, secret: fileSecret };
    } else if (legacyDbSecret.length >= 32) {
      assertDistinctSecrets(
        legacyDbSecret,
        sessionSecret,
        'REPORT_CARD_SIGNING_SECRET (base)',
        'LOCAL_SESSION_SECRET'
      );
      active = { keyId: 'legacy-db', secret: legacyDbSecret };
    } else if (process.env.NODE_ENV === 'production') {
      throw new Error(
        'Configuration invalide : REPORT_CARD_SIGNING_SECRET est requis en production lorsque aucun fichier persistant n’est disponible.'
      );
    } else {
      const generated = crypto.randomBytes(32).toString('hex');
      if (rows[0]) {
        await db
          .update(schoolSettings)
          .set({ reportCardSigningSecret: generated, updatedAt: new Date() })
          .where(eq(schoolSettings.id, rows[0].id));
      } else {
        await db.insert(schoolSettings).values({ reportCardSigningSecret: generated });
      }
      active = { keyId: 'legacy-db', secret: generated };
    }
  }

  const verificationKeys: SigningKeyEntry[] = [active];
  const seenSecrets = new Set([active.secret]);

  for (const prev of parsePreviousSigningKeys(process.env.REPORT_CARD_PREVIOUS_SECRETS)) {
    if (!seenSecrets.has(prev.secret)) {
      verificationKeys.push(prev);
      seenSecrets.add(prev.secret);
    }
  }

  // Keep legacy DB secret available for verifying historical V1 cards after rotation
  if (legacyDbSecret.length >= 32 && !seenSecrets.has(legacyDbSecret)) {
    verificationKeys.push({ keyId: 'legacy', secret: legacyDbSecret });
    seenSecrets.add(legacyDbSecret);
  }

  return { active, verificationKeys };
}

export async function getOrCreateSigningSecret(): Promise<string> {
  const { active } = await getSigningKeyRing();
  return active.secret;
}

export interface CohortClassRow {
  id: number;
  name: string;
  academicYearId: number;
  levelId: number;
  levelName: string;
  seriesId: number | null;
  seriesCode?: string | null;
  seriesName: string | null;
}

export async function findCohortClasses(
  academicYearId: number,
  levelId: number,
  seriesId: number | null
): Promise<CohortClassRow[]> {
  const seriesCondition =
    seriesId === null ? isNull(classes.seriesId) : eq(classes.seriesId, seriesId);

  const rows = await db
    .select({
      id: classes.id,
      name: classes.name,
      academicYearId: classes.academicYearId,
      levelId: classes.levelId,
      levelName: levels.name,
      seriesId: classes.seriesId,
      seriesCode: series.code,
      seriesName: series.name,
    })
    .from(classes)
    .innerJoin(levels, eq(classes.levelId, levels.id))
    .leftJoin(series, eq(classes.seriesId, series.id))
    .where(
      and(
        eq(classes.academicYearId, academicYearId),
        eq(classes.levelId, levelId),
        seriesCondition,
        eq(classes.isArchived, false)
      )
    )
    .orderBy(asc(classes.name));

  return rows.map((r) => ({
    ...r,
    seriesCode: r.seriesCode ?? null,
    seriesName: r.seriesName ?? null,
  }));
}

export interface AcademicYearTermRow {
  id: number;
  name: string;
  termType: string;
  orderIndex: number;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
}

export async function findTermsByAcademicYear(
  academicYearId: number
): Promise<AcademicYearTermRow[]> {
  return db
    .select({
      id: terms.id,
      name: terms.name,
      termType: terms.termType,
      orderIndex: terms.orderIndex,
      startDate: terms.startDate,
      endDate: terms.endDate,
      isCurrent: terms.isCurrent,
    })
    .from(terms)
    .where(eq(terms.academicYearId, academicYearId))
    .orderBy(asc(terms.orderIndex));
}

export async function findStudentTermAttendanceCounts(
  classId: number,
  startDate: string,
  endDate: string
): Promise<Map<number, { absencesCount: number; latesCount: number }>> {
  const rows = await db
    .select({
      studentId: studentAttendances.studentId,
      status: studentAttendances.status,
    })
    .from(studentAttendances)
    .where(
      and(
        eq(studentAttendances.classId, classId),
        gte(studentAttendances.attendanceDate, startDate),
        lte(studentAttendances.attendanceDate, endDate)
      )
    );

  const map = new Map<number, { absencesCount: number; latesCount: number }>();
  for (const r of rows) {
    const curr = map.get(r.studentId) ?? { absencesCount: 0, latesCount: 0 };
    if (r.status === 'ABSENT' || r.status === 'EXCUSED') {
      curr.absencesCount += 1;
    } else if (r.status === 'LATE') {
      curr.latesCount += 1;
    }
    map.set(r.studentId, curr);
  }
  return map;
}

export interface PersistedStudentCardSnapshot {
  id: number;
  studentId: number;
  classId: number;
  termId: number;
  generalAverage: number | null;
  cohortAverage: number | null;
  rank: number | null;
  totalStudents: number;
  absencesCount: number;
  latesCount: number;
  honorMention: string;
  status: ReportCardStatus;
}

export async function findReportCardSnapshotsByStudentAndTerms(
  studentId: number,
  termIds: number[]
): Promise<PersistedStudentCardSnapshot[]> {
  if (termIds.length === 0) return [];
  const rows = await db
    .select({
      id: reportCards.id,
      studentId: reportCards.studentId,
      classId: reportCards.classId,
      termId: reportCards.termId,
      generalAverage: reportCards.generalAverage,
      classAverage: reportCards.classAverage,
      cohortAverage: reportCards.cohortAverage,
      rank: reportCards.rank,
      totalStudents: reportCards.totalStudents,
      absencesCount: reportCards.absencesCount,
      latesCount: reportCards.latesCount,
      honorMention: reportCards.honorMention,
      status: reportCards.status,
    })
    .from(reportCards)
    .where(and(eq(reportCards.studentId, studentId), inArray(reportCards.termId, termIds)));

  return rows.map((r) => ({
    id: r.id,
    studentId: r.studentId,
    classId: r.classId,
    termId: r.termId,
    generalAverage: r.generalAverage !== null ? Number(r.generalAverage) : null,
    cohortAverage:
      r.cohortAverage !== null
        ? Number(r.cohortAverage)
        : r.classAverage !== null
        ? Number(r.classAverage)
        : null,
    rank: r.rank,
    totalStudents: r.totalStudents,
    absencesCount: r.absencesCount,
    latesCount: r.latesCount,
    honorMention: r.honorMention,
    status: r.status as ReportCardStatus,
  }));
}

export async function findReportCardSnapshotsByStudentsAndTerms(
  studentIds: number[],
  termIds: number[]
): Promise<PersistedStudentCardSnapshot[]> {
  if (studentIds.length === 0 || termIds.length === 0) return [];
  const rows = await db
    .select({
      id: reportCards.id,
      studentId: reportCards.studentId,
      classId: reportCards.classId,
      termId: reportCards.termId,
      generalAverage: reportCards.generalAverage,
      classAverage: reportCards.classAverage,
      cohortAverage: reportCards.cohortAverage,
      rank: reportCards.rank,
      totalStudents: reportCards.totalStudents,
      absencesCount: reportCards.absencesCount,
      latesCount: reportCards.latesCount,
      honorMention: reportCards.honorMention,
      status: reportCards.status,
    })
    .from(reportCards)
    .where(and(inArray(reportCards.studentId, studentIds), inArray(reportCards.termId, termIds)));

  return rows.map((r) => ({
    id: r.id,
    studentId: r.studentId,
    classId: r.classId,
    termId: r.termId,
    generalAverage: r.generalAverage !== null ? Number(r.generalAverage) : null,
    cohortAverage:
      r.cohortAverage !== null
        ? Number(r.cohortAverage)
        : r.classAverage !== null
        ? Number(r.classAverage)
        : null,
    rank: r.rank,
    totalStudents: r.totalStudents,
    absencesCount: r.absencesCount,
    latesCount: r.latesCount,
    honorMention: r.honorMention,
    status: r.status as ReportCardStatus,
  }));
}

function mapReportCardItemRow(
  r: {
    rc: typeof reportCards.$inferSelect;
    st: typeof students.$inferSelect;
    cls: typeof classes.$inferSelect;
    lvl: typeof levels.$inferSelect;
    serCode?: string | null;
    serName: string | null;
    trm: typeof terms.$inferSelect;
    ay: typeof academicYears.$inferSelect;
  },
  maxOrderIndexByYear: Map<number, number>,
  teacherNamesById: Map<number, string>
): ReportCardItem {
  const cohortLabel =
    r.rc.cohortLabel && r.rc.cohortLabel.trim().length > 0
      ? r.rc.cohortLabel
      : buildCohortLabel(r.lvl.name, r.serName);
  const cohortAvg =
    r.rc.cohortAverage !== null
      ? Number(r.rc.cohortAverage)
      : r.rc.classAverage !== null
      ? Number(r.rc.classAverage)
      : null;
  const maxOrder = maxOrderIndexByYear.get(r.ay.id) ?? r.trm.orderIndex;

  return {
    id: r.rc.id,
    studentId: r.rc.studentId,
    studentMatricule: r.st.matricule,
    studentFirstName: r.st.firstName,
    studentLastName: r.st.lastName,
    studentDateOfBirth: r.st.dateOfBirth,
    studentPhotoUrl: r.st.photoUrl ?? null,
    classId: r.rc.classId,
    className: r.cls.name,
    homeroomTeacherFullName: r.cls.homeroomTeacherId
      ? (teacherNamesById.get(r.cls.homeroomTeacherId) ?? null)
      : null,
    levelId: r.cls.levelId,
    levelName: r.lvl.name,
    seriesId: r.cls.seriesId ?? null,
    seriesCode: r.serCode ?? null,
    seriesName: r.serName ?? null,
    cohortLabel,
    cohortClassCount: r.rc.cohortClassCount ?? 1,
    cohortAverage: cohortAvg,
    termId: r.rc.termId,
    termName: r.trm.name,
    termOrderIndex: r.trm.orderIndex,
    isFinalTerm: r.trm.orderIndex >= maxOrder,
    academicYearId: r.ay.id,
    academicYearName: r.ay.name,
    academicYearSlogan: r.ay.slogan,
    academicYearStatus: r.ay.status,
    generalAverage: r.rc.generalAverage !== null ? Number(r.rc.generalAverage) : null,
    classAverage: r.rc.classAverage !== null ? Number(r.rc.classAverage) : null,
    rank: r.rc.rank,
    totalStudents: r.rc.totalStudents,
    absencesCount: r.rc.absencesCount,
    latesCount: r.rc.latesCount,
    honorMention: r.rc.honorMention,
    councilRemark: r.rc.councilRemark,
    promotionDecision: r.rc.promotionDecision,
    status: r.rc.status as ReportCardStatus,
    validatedAt: r.rc.validatedAt ? r.rc.validatedAt.toISOString() : null,
    verificationCode: r.rc.verificationCode ?? null,
    verificationSeal: r.rc.verificationSeal ?? null,
    verificationQrText: r.rc.verificationQrText ?? null,
    signatureVersion: r.rc.signatureVersion ?? 1,
    signingKeyId: r.rc.signingKeyId ?? 'legacy',
    createdAt: r.rc.createdAt.toISOString(),
    updatedAt: r.rc.updatedAt.toISOString(),
  };
}

async function getMaxOrderIndexByYear(yearIds: number[]): Promise<Map<number, number>> {
  const uniqueIds = Array.from(new Set(yearIds));
  const map = new Map<number, number>();
  if (uniqueIds.length === 0) return map;

  const rows = await db
    .select({
      academicYearId: terms.academicYearId,
      orderIndex: terms.orderIndex,
    })
    .from(terms)
    .where(inArray(terms.academicYearId, uniqueIds));

  for (const r of rows) {
    const prev = map.get(r.academicYearId);
    if (prev === undefined || r.orderIndex > prev) {
      map.set(r.academicYearId, r.orderIndex);
    }
  }
  return map;
}

async function getTeacherNamesByIds(
  teacherIds: Array<number | null | undefined>
): Promise<Map<number, string>> {
  const uniqueIds = Array.from(
    new Set(teacherIds.filter((id): id is number => typeof id === 'number' && id > 0))
  );
  const map = new Map<number, string>();
  if (uniqueIds.length === 0) return map;

  const rows = await db
    .select({
      id: teachers.id,
      firstName: teachers.firstName,
      lastName: teachers.lastName,
    })
    .from(teachers)
    .where(inArray(teachers.id, uniqueIds));

  for (const row of rows) {
    map.set(row.id, `${row.lastName} ${row.firstName}`.trim());
  }
  return map;
}

export async function findReportCardsByClassAndTerm(
  classId: number,
  termId: number
): Promise<ReportCardItem[]> {
  const rows = await db
    .select({
      rc: reportCards,
      st: students,
      cls: classes,
      lvl: levels,
      serName: series.name,
      trm: terms,
      ay: academicYears,
    })
    .from(reportCards)
    .innerJoin(students, eq(reportCards.studentId, students.id))
    .innerJoin(classes, eq(reportCards.classId, classes.id))
    .innerJoin(levels, eq(classes.levelId, levels.id))
    .leftJoin(series, eq(classes.seriesId, series.id))
    .innerJoin(terms, eq(reportCards.termId, terms.id))
    .innerJoin(academicYears, eq(classes.academicYearId, academicYears.id))
    .where(and(eq(reportCards.classId, classId), eq(reportCards.termId, termId)))
    .orderBy(asc(students.lastName), asc(students.firstName));

  const [maxMap, teacherNamesById] = await Promise.all([
    getMaxOrderIndexByYear(rows.map((r) => r.ay.id)),
    getTeacherNamesByIds(rows.map((r) => r.cls.homeroomTeacherId)),
  ]);
  return rows.map((r) => mapReportCardItemRow(r, maxMap, teacherNamesById));
}

export async function findValidatedReportCardsByStudentIds(
  studentIds: number[]
): Promise<ReportCardItem[]> {
  if (studentIds.length === 0) return [];

  const rows = await db
    .select({
      rc: reportCards,
      st: students,
      cls: classes,
      lvl: levels,
      serName: series.name,
      trm: terms,
      ay: academicYears,
    })
    .from(reportCards)
    .innerJoin(students, eq(reportCards.studentId, students.id))
    .innerJoin(classes, eq(reportCards.classId, classes.id))
    .innerJoin(levels, eq(classes.levelId, levels.id))
    .leftJoin(series, eq(classes.seriesId, series.id))
    .innerJoin(terms, eq(reportCards.termId, terms.id))
    .innerJoin(academicYears, eq(classes.academicYearId, academicYears.id))
    .where(
      and(inArray(reportCards.studentId, studentIds), eq(reportCards.status, 'VALIDATED'))
    )
    .orderBy(desc(academicYears.startDate), asc(terms.orderIndex));

  const [maxMap, teacherNamesById] = await Promise.all([
    getMaxOrderIndexByYear(rows.map((r) => r.ay.id)),
    getTeacherNamesByIds(rows.map((r) => r.cls.homeroomTeacherId)),
  ]);
  return rows.map((r) => mapReportCardItemRow(r, maxMap, teacherNamesById));
}

export async function findReportCardDetailById(
  id: number
): Promise<ReportCardDetail | null> {
  const rows = await db
    .select({
      rc: reportCards,
      st: students,
      cls: classes,
      lvl: levels,
      serCode: series.code,
      serName: series.name,
      trm: terms,
      ay: academicYears,
    })
    .from(reportCards)
    .innerJoin(students, eq(reportCards.studentId, students.id))
    .innerJoin(classes, eq(reportCards.classId, classes.id))
    .innerJoin(levels, eq(classes.levelId, levels.id))
    .leftJoin(series, eq(classes.seriesId, series.id))
    .innerJoin(terms, eq(reportCards.termId, terms.id))
    .innerJoin(academicYears, eq(classes.academicYearId, academicYears.id))
    .where(eq(reportCards.id, id))
    .limit(1);

  const r = rows[0];
  if (!r) return null;

  const [subjectRows, maxMap, teacherNamesById] = await Promise.all([
    db
      .select({
        rem: reportCardSubjectRemarks,
        cs: classSubjects,
        sub: subjects,
        tFirst: teachers.firstName,
        tLast: teachers.lastName,
      })
      .from(reportCardSubjectRemarks)
      .innerJoin(classSubjects, eq(reportCardSubjectRemarks.classSubjectId, classSubjects.id))
      .innerJoin(subjects, eq(classSubjects.subjectId, subjects.id))
      .leftJoin(teachers, eq(classSubjects.teacherId, teachers.id))
      .where(eq(reportCardSubjectRemarks.reportCardId, id))
      .orderBy(asc(classSubjects.isOptional), asc(classSubjects.displayOrder), asc(subjects.name)),
    getMaxOrderIndexByYear([r.ay.id]),
    getTeacherNamesByIds([r.cls.homeroomTeacherId]),
  ]);

  const seenCs = new Set<number>();
  const rawLines: ReportCardSubjectLine[] = [];
  for (const sr of subjectRows) {
    if (seenCs.has(sr.rem.classSubjectId)) continue;
    seenCs.add(sr.rem.classSubjectId);
    rawLines.push({
      id: sr.rem.id,
      classSubjectId: sr.rem.classSubjectId,
      subjectCode: sr.sub.code,
      subjectName: sr.sub.name,
      teacherFullName:
        sr.tFirst && sr.tLast ? `${sr.tLast} ${sr.tFirst}` : null,
      coefficient: Number(sr.rem.coefficient),
      subjectAverage:
        sr.rem.subjectAverage !== null ? Number(sr.rem.subjectAverage) : null,
      classSubjectAverage:
        sr.rem.classSubjectAverage !== null ? Number(sr.rem.classSubjectAverage) : null,
      teacherRemark: sr.rem.teacherRemark,
      seriesGroup: sr.sub.seriesGroup || 'GENERAL',
      displayOrder: sr.cs.displayOrder ?? sr.sub.displayOrder ?? 100,
    });
  }
  const subjectLines = sortSubjectsForSeries(rawLines, r.serCode ?? r.serName ?? r.cls.name);

  return {
    ...mapReportCardItemRow(r, maxMap, teacherNamesById),
    subjects: subjectLines,
  };
}

export async function findReportCardDetailsByClassAndTerm(
  classId: number,
  termId: number
): Promise<ReportCardDetail[]> {
  const rows = await db
    .select({
      rc: reportCards,
      st: students,
      cls: classes,
      lvl: levels,
      serCode: series.code,
      serName: series.name,
      trm: terms,
      ay: academicYears,
    })
    .from(reportCards)
    .innerJoin(students, eq(reportCards.studentId, students.id))
    .innerJoin(classes, eq(reportCards.classId, classes.id))
    .innerJoin(levels, eq(classes.levelId, levels.id))
    .leftJoin(series, eq(classes.seriesId, series.id))
    .innerJoin(terms, eq(reportCards.termId, terms.id))
    .innerJoin(academicYears, eq(classes.academicYearId, academicYears.id))
    .where(and(eq(reportCards.classId, classId), eq(reportCards.termId, termId)))
    .orderBy(asc(students.lastName), asc(students.firstName));

  if (rows.length === 0) return [];

  const cardIds = rows.map((r) => r.rc.id);
  const [subjectRows, maxMap, teacherNamesById] = await Promise.all([
    db
      .select({
        rem: reportCardSubjectRemarks,
        cs: classSubjects,
        sub: subjects,
        tFirst: teachers.firstName,
        tLast: teachers.lastName,
      })
      .from(reportCardSubjectRemarks)
      .innerJoin(classSubjects, eq(reportCardSubjectRemarks.classSubjectId, classSubjects.id))
      .innerJoin(subjects, eq(classSubjects.subjectId, subjects.id))
      .leftJoin(teachers, eq(classSubjects.teacherId, teachers.id))
      .where(inArray(reportCardSubjectRemarks.reportCardId, cardIds))
      .orderBy(asc(classSubjects.isOptional), asc(classSubjects.displayOrder), asc(subjects.name)),
    getMaxOrderIndexByYear(rows.map((r) => r.ay.id)),
    getTeacherNamesByIds(rows.map((r) => r.cls.homeroomTeacherId)),
  ]);

  const linesByCard = new Map<number, ReportCardSubjectLine[]>();
  const seenByCard = new Map<number, Set<number>>();
  for (const sr of subjectRows) {
    const seen = seenByCard.get(sr.rem.reportCardId) ?? new Set<number>();
    if (seen.has(sr.rem.classSubjectId)) continue;
    seen.add(sr.rem.classSubjectId);
    seenByCard.set(sr.rem.reportCardId, seen);

    const arr = linesByCard.get(sr.rem.reportCardId) ?? [];
    arr.push({
      id: sr.rem.id,
      classSubjectId: sr.rem.classSubjectId,
      subjectCode: sr.sub.code,
      subjectName: sr.sub.name,
      teacherFullName:
        sr.tFirst && sr.tLast ? `${sr.tLast} ${sr.tFirst}` : null,
      coefficient: Number(sr.rem.coefficient),
      subjectAverage:
        sr.rem.subjectAverage !== null ? Number(sr.rem.subjectAverage) : null,
      classSubjectAverage:
        sr.rem.classSubjectAverage !== null ? Number(sr.rem.classSubjectAverage) : null,
      teacherRemark: sr.rem.teacherRemark,
      seriesGroup: sr.sub.seriesGroup || 'GENERAL',
      displayOrder: sr.cs.displayOrder ?? sr.sub.displayOrder ?? 100,
    });
    linesByCard.set(sr.rem.reportCardId, arr);
  }

  return rows.map((r) => ({
    ...mapReportCardItemRow(r, maxMap, teacherNamesById),
    subjects: sortSubjectsForSeries(
      linesByCard.get(r.rc.id) ?? [],
      r.serCode ?? r.serName ?? r.cls.name
    ),
  }));
}

export async function upsertGeneratedReportCards(params: {
  classId: number;
  termId: number;
  classAverage: number | null;
  cohortLabel: string;
  cohortAverage: number | null;
  cohortClassCount: number;
  totalStudents: number;
  cards: Array<{
    studentId: number;
    generalAverage: number | null;
    rank: number | null;
    absencesCount: number;
    latesCount: number;
    suggestedMention: string;
    subjectLines: Array<{
      classSubjectId: number;
      subjectAverage: number | null;
      classSubjectAverage: number | null;
      coefficient: number;
    }>;
  }>;
}): Promise<{ createdCount: number; updatedCount: number; skippedValidatedCount: number }> {
  let createdCount = 0;
  let updatedCount = 0;
  let skippedValidatedCount = 0;

  await db.transaction(async (tx) => {
    const existingCards = await tx
      .select()
      .from(reportCards)
      .where(
        and(eq(reportCards.classId, params.classId), eq(reportCards.termId, params.termId))
      );

    const existingByStudent = new Map(existingCards.map((c) => [c.studentId, c]));

    // Un bulletin créé après la validation d'une délibération reprend la décision officielle.
    const official = await tx
      .select({
        studentId: deliberationDecisions.studentId,
        proposed: deliberationDecisions.proposedDecision,
        manual: deliberationDecisions.manualDecision,
      })
      .from(deliberationDecisions)
      .innerJoin(deliberations, eq(deliberations.id, deliberationDecisions.deliberationId))
      .where(
        and(
          eq(deliberations.classId, params.classId),
          eq(deliberations.termId, params.termId),
          eq(deliberations.status, 'VALIDATED')
        )
      );
    const officialByStudent = new Map(official.map((d) => [d.studentId, d.manual ?? d.proposed]));

    for (const card of params.cards) {
      const existing = existingByStudent.get(card.studentId);
      if (existing && existing.status === 'VALIDATED') {
        skippedValidatedCount += 1;
        continue;
      }

      let cardId: number;
      const genAvgStr =
        card.generalAverage !== null ? card.generalAverage.toFixed(2) : null;
      const clsAvgStr =
        params.classAverage !== null ? params.classAverage.toFixed(2) : null;
      const cohortAvgStr =
        params.cohortAverage !== null ? params.cohortAverage.toFixed(2) : null;

      if (existing) {
        await tx
          .update(reportCards)
          .set({
            generalAverage: genAvgStr,
            classAverage: clsAvgStr,
            cohortLabel: params.cohortLabel,
            cohortAverage: cohortAvgStr,
            cohortClassCount: params.cohortClassCount,
            rank: card.rank,
            totalStudents: params.totalStudents,
            absencesCount: card.absencesCount,
            latesCount: card.latesCount,
            honorMention: existing.honorMention || card.suggestedMention,
            updatedAt: new Date(),
          })
          .where(eq(reportCards.id, existing.id));
        cardId = existing.id;
        updatedCount += 1;
      } else {
        const inserted = await tx
          .insert(reportCards)
          .values({
            studentId: card.studentId,
            classId: params.classId,
            termId: params.termId,
            generalAverage: genAvgStr,
            classAverage: clsAvgStr,
            cohortLabel: params.cohortLabel,
            cohortAverage: cohortAvgStr,
            cohortClassCount: params.cohortClassCount,
            rank: card.rank,
            totalStudents: params.totalStudents,
            absencesCount: card.absencesCount,
            latesCount: card.latesCount,
            honorMention: card.suggestedMention,
            councilRemark: '',
            promotionDecision: officialByStudent.get(card.studentId) ?? 'A_DELIBERER',
            status: 'DRAFT',
          })
          .returning({ id: reportCards.id });
        cardId = inserted[0].id;
        createdCount += 1;
      }

      for (const line of card.subjectLines) {
        const subAvgStr =
          line.subjectAverage !== null ? line.subjectAverage.toFixed(2) : null;
        const clsSubAvgStr =
          line.classSubjectAverage !== null ? line.classSubjectAverage.toFixed(2) : null;

        await tx
          .insert(reportCardSubjectRemarks)
          .values({
            reportCardId: cardId,
            classSubjectId: line.classSubjectId,
            subjectAverage: subAvgStr,
            classSubjectAverage: clsSubAvgStr,
            coefficient: line.coefficient.toFixed(1),
            teacherRemark: '',
          })
          .onConflictDoUpdate({
            target: [
              reportCardSubjectRemarks.reportCardId,
              reportCardSubjectRemarks.classSubjectId,
            ],
            set: {
              subjectAverage: subAvgStr,
              classSubjectAverage: clsSubAvgStr,
              coefficient: line.coefficient.toFixed(1),
              updatedAt: new Date(),
            },
          });
      }
    }
  });

  return { createdCount, updatedCount, skippedValidatedCount };
}

export async function syncDraftCohortRankings(params: {
  siblingClassIds: number[];
  termId: number;
  cohortLabel: string;
  cohortAverage: number | null;
  cohortClassCount: number;
  totalStudents: number;
  byStudentId: Map<number, { generalAverageOn20: number | null; rank: number | null }>;
}): Promise<number> {
  if (params.siblingClassIds.length === 0) return 0;

  const draftCards = await db
    .select({
      id: reportCards.id,
      studentId: reportCards.studentId,
    })
    .from(reportCards)
    .where(
      and(
        inArray(reportCards.classId, params.siblingClassIds),
        eq(reportCards.termId, params.termId),
        eq(reportCards.status, 'DRAFT')
      )
    );

  if (draftCards.length === 0) return 0;

  const cohortAvgStr =
    params.cohortAverage !== null ? params.cohortAverage.toFixed(2) : null;

  await db.transaction(async (tx) => {
    for (const row of draftCards) {
      const stats = params.byStudentId.get(row.studentId);
      if (!stats) continue;
      await tx
        .update(reportCards)
        .set({
          generalAverage:
            stats.generalAverageOn20 !== null ? stats.generalAverageOn20.toFixed(2) : null,
          classAverage: cohortAvgStr,
          cohortLabel: params.cohortLabel,
          cohortAverage: cohortAvgStr,
          cohortClassCount: params.cohortClassCount,
          rank: stats.rank,
          totalStudents: params.totalStudents,
          updatedAt: new Date(),
        })
        .where(eq(reportCards.id, row.id));
    }
  });

  return draftCards.length;
}

export async function updateReportCardFieldsAndRemarks(
  id: number,
  updates: {
    honorMention?: string;
    councilRemark?: string;
    subjectRemarks?: Array<{ classSubjectId: number; teacherRemark: string }>;
  }
): Promise<void> {
  await db.transaction(async (tx) => {
    if (updates.honorMention !== undefined || updates.councilRemark !== undefined) {
      await tx
        .update(reportCards)
        .set({
          ...(updates.honorMention !== undefined
            ? { honorMention: updates.honorMention }
            : {}),
          ...(updates.councilRemark !== undefined
            ? { councilRemark: updates.councilRemark }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(reportCards.id, id));
    }

    if (updates.subjectRemarks && updates.subjectRemarks.length > 0) {
      for (const rem of updates.subjectRemarks) {
        await tx
          .update(reportCardSubjectRemarks)
          .set({
            teacherRemark: rem.teacherRemark,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(reportCardSubjectRemarks.reportCardId, id),
              eq(reportCardSubjectRemarks.classSubjectId, rem.classSubjectId)
            )
          );
      }
      await tx
        .update(reportCards)
        .set({ updatedAt: new Date() })
        .where(eq(reportCards.id, id));
    }
  });
}

export async function setReportCardStatus(
  id: number,
  status: ReportCardStatus,
  userId: number | null,
  authenticity?: {
    verificationCode: string;
    verificationSeal: string;
    verificationQrText: string;
    signatureVersion: number;
    signingKeyId: string;
    validatedAt: Date;
  }
): Promise<void> {
  await db
    .update(reportCards)
    .set({
      status,
      validatedByUserId: status === 'VALIDATED' ? userId : null,
      validatedAt:
        status === 'VALIDATED' ? (authenticity?.validatedAt ?? new Date()) : null,
      verificationCode:
        status === 'VALIDATED' ? (authenticity?.verificationCode ?? null) : null,
      verificationSeal:
        status === 'VALIDATED' ? (authenticity?.verificationSeal ?? null) : null,
      verificationQrText:
        status === 'VALIDATED' ? (authenticity?.verificationQrText ?? null) : null,
      signatureVersion:
        status === 'VALIDATED' ? (authenticity?.signatureVersion ?? 2) : 1,
      signingKeyId:
        status === 'VALIDATED' ? (authenticity?.signingKeyId ?? 'v2-primary') : 'legacy',
      updatedAt: new Date(),
    })
    .where(eq(reportCards.id, id));
}

export async function persistCardAuthenticityFields(
  id: number,
  authenticity: {
    verificationCode: string;
    verificationSeal: string;
    verificationQrText: string;
    signatureVersion: number;
    signingKeyId: string;
  }
): Promise<void> {
  await db
    .update(reportCards)
    .set({
      verificationCode: authenticity.verificationCode,
      verificationSeal: authenticity.verificationSeal,
      verificationQrText: authenticity.verificationQrText,
      signatureVersion: authenticity.signatureVersion,
      signingKeyId: authenticity.signingKeyId,
      updatedAt: new Date(),
    })
    .where(eq(reportCards.id, id));
}

export async function recordRevokedVerificationCode(
  normalizedCode: string,
  reportCardId: number | null,
  reason: 'REOPENED' | 'DELETED' | 'REISSUED' = 'REOPENED'
): Promise<void> {
  await db
    .insert(revokedReportCardCodes)
    .values({
      code: normalizedCode,
      reportCardId,
      reason,
      revokedAt: new Date(),
    })
    .onConflictDoNothing({ target: revokedReportCardCodes.code });
}

export async function findDraftCardIdsForClassTerm(
  classId: number,
  termId: number
): Promise<number[]> {
  const rows = await db
    .select({ id: reportCards.id })
    .from(reportCards)
    .where(
      and(
        eq(reportCards.classId, classId),
        eq(reportCards.termId, termId),
        eq(reportCards.status, 'DRAFT')
      )
    )
    .orderBy(asc(reportCards.id));
  return rows.map((r) => r.id);
}

export async function findReportCardItemByVerificationCode(
  normalizedCode: string
): Promise<ReportCardItem | null> {
  const rows = await db
    .select({
      rc: reportCards,
      st: students,
      cls: classes,
      lvl: levels,
      serName: series.name,
      trm: terms,
      ay: academicYears,
    })
    .from(reportCards)
    .innerJoin(students, eq(reportCards.studentId, students.id))
    .innerJoin(classes, eq(reportCards.classId, classes.id))
    .innerJoin(levels, eq(classes.levelId, levels.id))
    .leftJoin(series, eq(classes.seriesId, series.id))
    .innerJoin(terms, eq(reportCards.termId, terms.id))
    .innerJoin(academicYears, eq(classes.academicYearId, academicYears.id))
    .where(eq(reportCards.verificationCode, normalizedCode))
    .limit(1);

  const r = rows[0];
  if (!r) return null;
  const [maxMap, teacherNamesById] = await Promise.all([
    getMaxOrderIndexByYear([r.ay.id]),
    getTeacherNamesByIds([r.cls.homeroomTeacherId]),
  ]);
  return mapReportCardItemRow(r, maxMap, teacherNamesById);
}

export async function findRevokedVerificationAudit(
  normalizedCode: string
): Promise<{ revokedAt: string; reason?: string; studentMatricule?: string; termName?: string } | null> {
  const persisted = await db
    .select({
      revokedAt: revokedReportCardCodes.revokedAt,
      reason: revokedReportCardCodes.reason,
    })
    .from(revokedReportCardCodes)
    .where(eq(revokedReportCardCodes.code, normalizedCode))
    .limit(1);

  if (persisted.length > 0) {
    return {
      revokedAt: persisted[0].revokedAt.toISOString(),
      reason: persisted[0].reason,
    };
  }

  // Fallback for historical revocations recorded before migration 0009
  const rows = await db
    .select({
      details: auditLogs.details,
      createdAt: auditLogs.createdAt,
    })
    .from(auditLogs)
    .where(eq(auditLogs.action, 'REPORT_CARD_REOPENED'))
    .orderBy(desc(auditLogs.createdAt))
    .limit(200);

  for (const row of rows) {
    if (!row.details) continue;
    try {
      const parsed = (
        typeof row.details === 'string' ? JSON.parse(row.details) : row.details
      ) as {
        revokedVerificationCode?: string;
        studentMatricule?: string;
        termName?: string;
      };
      if (
        typeof parsed.revokedVerificationCode === 'string' &&
        parsed.revokedVerificationCode.toUpperCase() === normalizedCode
      ) {
        return {
          revokedAt: row.createdAt.toISOString(),
          studentMatricule: parsed.studentMatricule,
          termName: parsed.termName,
        };
      }
    } catch {
      // Ignore malformed audit entries
    }
  }
  return null;
}

export async function deleteReportCardRecord(id: number): Promise<void> {
  await db.delete(reportCards).where(eq(reportCards.id, id));
}
