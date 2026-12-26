import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { renderProgressionChartPng } from '../src/server/modules/report-cards/progression-chart.png.ts';
import { buildReportCardDocxBuffer } from '../src/server/modules/report-cards/report-card.docx.ts';
import { renderClassReportCardsTwoUpPdf } from '../src/server/modules/report-cards/report-card-2up.pdf.ts';
import {
  buildBatchReportCardsPdfBuffer,
  buildReportCardPdfBuffer,
} from '../src/server/modules/report-cards/report-card.pdf.ts';
import { buildCohortLabel } from '../src/server/modules/report-cards/report-card.repository.ts';
import { computeHonorMention } from '../src/server/modules/report-cards/report-card.service.ts';
import {
  buildQrVerificationText,
  computeVerificationSeal,
  generateVerificationCode,
  parseQrVerificationText,
  verifySealConstantTime,
  verifySealWithKeyRing,
} from '../src/server/modules/report-cards/report-card.authenticity.ts';
import type { ReportCardDetail } from '../src/server/modules/report-cards/report-card.types.ts';

const MOCK_DETAIL: ReportCardDetail = {
  id: 1,
  studentId: 10,
  studentMatricule: 'ELV-2026-0001',
  studentFirstName: 'Camille',
  studentLastName: 'Martin',
  studentDateOfBirth: '2009-05-14',
  studentPhotoUrl: null,
  classId: 3,
  className: 'Terminale S1',
  homeroomTeacherFullName: 'Dupont Jean',
  levelId: 7,
  levelName: 'Terminale',
  seriesId: 1,
  seriesName: 'S',
  cohortLabel: 'Terminale S',
  cohortClassCount: 2,
  cohortAverage: 12.8,
  termId: 1,
  termName: '1er Trimestre',
  termOrderIndex: 1,
  isFinalTerm: false,
  academicYearId: 1,
  academicYearName: '2026-2027',
  academicYearSlogan: 'Réussir ensemble',
  academicYearStatus: 'ACTIVE',
  generalAverage: 15.25,
  classAverage: 12.8,
  rank: 2,
  totalStudents: 54,
  absencesCount: 1,
  latesCount: 0,
  honorMention: 'Tableau d’honneur',
  councilRemark: 'Excellent trimestre, travail sérieux et régulier.',
  status: 'VALIDATED',
  validatedAt: '2026-12-20T10:00:00.000Z',
  verificationCode: null,
  verificationSeal: null,
  verificationQrText: null,
  signatureVersion: 2,
  signingKeyId: 'v2-primary',
  createdAt: '2026-12-19T10:00:00.000Z',
  updatedAt: '2026-12-20T10:00:00.000Z',
  subjects: [
    {
      id: 1,
      classSubjectId: 11,
      subjectCode: 'MATH',
      subjectName: 'Mathématiques',
      teacherFullName: 'Dupont Jean',
      coefficient: 7,
      subjectAverage: 16.0,
      classSubjectAverage: 12.4,
      teacherRemark: 'Très bonne maîtrise du raisonnement.',
    },
    {
      id: 2,
      classSubjectId: 12,
      subjectCode: 'PHYS',
      subjectName: 'Physique-Chimie',
      teacherFullName: 'Morel Sophie',
      coefficient: 6,
      subjectAverage: 14.38,
      classSubjectAverage: 13.1,
      teacherRemark: 'Participation active en travaux pratiques.',
    },
  ],
  progressionSeries: [
    {
      termId: 1,
      termName: '1er Trimestre',
      orderIndex: 1,
      studentAverage: 15.25,
      cohortAverage: 12.8,
      rank: 2,
      totalStudents: 54,
      isCurrent: true,
    },
  ],
  annualSummary: null,
};

const MOCK_FINAL_DETAIL: ReportCardDetail = {
  ...MOCK_DETAIL,
  id: 2,
  termId: 3,
  termName: '3e Trimestre',
  termOrderIndex: 3,
  isFinalTerm: true,
  generalAverage: 16.1,
  cohortAverage: 13.0,
  rank: 1,
  honorMention: 'Félicitations du conseil',
  progressionSeries: [
    {
      termId: 1,
      termName: '1er Trimestre',
      orderIndex: 1,
      studentAverage: 14.2,
      cohortAverage: 12.1,
      rank: 4,
      totalStudents: 54,
      isCurrent: false,
    },
    {
      termId: 2,
      termName: '2e Trimestre',
      orderIndex: 2,
      studentAverage: 15.25,
      cohortAverage: 12.8,
      rank: 2,
      totalStudents: 54,
      isCurrent: false,
    },
    {
      termId: 3,
      termName: '3e Trimestre',
      orderIndex: 3,
      studentAverage: 16.1,
      cohortAverage: 13.0,
      rank: 1,
      totalStudents: 54,
      isCurrent: true,
    },
  ],
  annualSummary: {
    periods: [
      {
        termId: 1,
        termName: '1er Trimestre',
        orderIndex: 1,
        studentAverage: 14.2,
        cohortAverage: 12.1,
        rank: 4,
        totalStudents: 54,
        absencesCount: 2,
        latesCount: 1,
        honorMention: 'Tableau d’honneur',
      },
      {
        termId: 2,
        termName: '2e Trimestre',
        orderIndex: 2,
        studentAverage: 15.25,
        cohortAverage: 12.8,
        rank: 2,
        totalStudents: 54,
        absencesCount: 1,
        latesCount: 0,
        honorMention: 'Tableau d’honneur',
      },
      {
        termId: 3,
        termName: '3e Trimestre',
        orderIndex: 3,
        studentAverage: 16.1,
        cohortAverage: 13.0,
        rank: 1,
        totalStudents: 54,
        absencesCount: 0,
        latesCount: 0,
        honorMention: 'Félicitations du conseil',
      },
    ],
    annualAverage: 15.18,
    cohortAnnualAverage: 12.63,
    annualRank: 1,
    cohortTotalStudents: 54,
    annualHonorMention: 'Tableau d’honneur',
    subjectAnnualAverages: [
      {
        subjectCode: 'MATH',
        subjectName: 'Mathématiques',
        coefficient: 7,
        periodAverages: [
          { termId: 1, termName: '1er Trimestre', average: 15.0 },
          { termId: 2, termName: '2e Trimestre', average: 16.0 },
          { termId: 3, termName: '3e Trimestre', average: 17.0 },
        ],
        annualAverage: 16.0,
        cohortAnnualAverage: 12.5,
      },
      {
        subjectCode: 'PHYS',
        subjectName: 'Physique-Chimie',
        coefficient: 6,
        periodAverages: [
          { termId: 1, termName: '1er Trimestre', average: 13.5 },
          { termId: 2, termName: '2e Trimestre', average: 14.38 },
          { termId: 3, termName: '3e Trimestre', average: 15.1 },
        ],
        annualAverage: 14.33,
        cohortAnnualAverage: 12.9,
      },
    ],
  },
};

const MOCK_SCHOOL = {
  schoolName: 'Lycée Académia',
  appName: 'Campus Académia',
  appIconUrl:
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  address: '12 Avenue de la République',
  phone: '01 40 00 00 00',
  email: 'contact@academia.edu',
};

function readDocxEntry(docx: Buffer, wantedName: string): string {
  let offset = 0;
  while (offset + 30 <= docx.length && docx.readUInt32LE(offset) === 0x04034b50) {
    const method = docx.readUInt16LE(offset + 8);
    const compressedSize = docx.readUInt32LE(offset + 18);
    const nameLength = docx.readUInt16LE(offset + 26);
    const extraLength = docx.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const entryName = docx.toString('utf8', nameStart, nameStart + nameLength);
    const dataStart = nameStart + nameLength + extraLength;
    const data = docx.subarray(dataStart, dataStart + compressedSize);
    if (entryName === wantedName) {
      return (method === 8 ? inflateRawSync(data) : data).toString('utf8');
    }
    offset = dataStart + compressedSize;
  }
  throw new Error(`Entrée DOCX introuvable : ${wantedName}`);
}

describe('Bulletins scolaires — Cohortes niveau/série, Demi-A4 paysage & Bilan annuel', () => {
  it('computes French secondary honor mentions accurately', () => {
    expect(computeHonorMention(16.5)).toBe('Félicitations du conseil');
    expect(computeHonorMention(14.2)).toBe('Tableau d’honneur');
    expect(computeHonorMention(12.0)).toBe('Encouragements');
    expect(computeHonorMention(10.5)).toBe('');
    expect(computeHonorMention(7.4)).toBe('Mise en garde travail');
    expect(computeHonorMention(null)).toBe('');
  });

  it('builds clean cohort labels without duplicating series names', () => {
    expect(buildCohortLabel('Terminale', 'S')).toBe('Terminale S');
    expect(buildCohortLabel('Terminale S', 'S')).toBe('Terminale S');
    expect(buildCohortLabel('Seconde', null)).toBe('Seconde');
    expect(buildCohortLabel('Seconde', '')).toBe('Seconde');
  });

  it('renders a valid PNG progression chart buffer', () => {
    const png = renderProgressionChartPng(MOCK_FINAL_DETAIL.progressionSeries!);
    expect(Buffer.isBuffer(png)).toBe(true);
    expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(png.length).toBeGreaterThan(500);
  });

  it('generates valid A4 landscape PDFs for single, 2-up batch, and final-period annual recap', async () => {
    const singlePdf = await buildReportCardPdfBuffer(MOCK_DETAIL, MOCK_SCHOOL);
    expect(singlePdf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(singlePdf.toString('latin1')).toContain('841.89 595.28');
    // Uses official schoolName (not short appName) in document header/metadata
    expect(singlePdf.toString('latin1')).not.toContain('Campus Acad');

    const batch2Up = await buildBatchReportCardsPdfBuffer(
      [MOCK_DETAIL, { ...MOCK_DETAIL, id: 3, studentFirstName: 'Lucas', studentLastName: 'Durand' }, { ...MOCK_DETAIL, id: 4, studentFirstName: 'Inès', studentLastName: 'Bernard' }],
      MOCK_SCHOOL
    );
    expect(batch2Up.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    // 3 ordinary students paired 2-per-sheet => 2 PDF pages!
    expect((batch2Up.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length).toBe(2);

    const finalPdf = await buildReportCardPdfBuffer(MOCK_FINAL_DETAIL, MOCK_SCHOOL);
    expect(finalPdf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect((finalPdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length).toBe(1);
    expect(finalPdf.toString('latin1')).toContain('841.89 595.28');

    const expandedFinal: ReportCardDetail = {
      ...MOCK_FINAL_DETAIL,
      subjects: Array.from({ length: 15 }, (_, index) => ({
        ...MOCK_FINAL_DETAIL.subjects[0],
        id: index + 1,
        classSubjectId: index + 11,
        subjectCode: `SUB${index + 1}`,
        subjectName: `Matière ${index + 1}`,
      })),
      annualSummary: {
        ...MOCK_FINAL_DETAIL.annualSummary!,
        subjectAnnualAverages: Array.from({ length: 15 }, (_, index) => ({
          ...MOCK_FINAL_DETAIL.annualSummary!.subjectAnnualAverages[0],
          subjectCode: `SUB${index + 1}`,
          subjectName: `Matière ${index + 1}`,
        })),
      },
    };
    const expandedFinalPdf = await buildReportCardPdfBuffer(expandedFinal, MOCK_SCHOOL);
    expect((expandedFinalPdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length).toBe(1);
  });

  it('generates valid A4 landscape Word (.docx) archives with embedded school logo and progression chart', async () => {
    const regularDocx = await buildReportCardDocxBuffer(MOCK_DETAIL, MOCK_SCHOOL);
    expect(regularDocx.subarray(0, 2).toString('ascii')).toBe('PK');
    expect(regularDocx.includes('word/document.xml')).toBe(true);
    expect(regularDocx.includes('word/media/')).toBe(true);

    const finalDocx = await buildReportCardDocxBuffer(MOCK_FINAL_DETAIL, MOCK_SCHOOL);
    expect(finalDocx.subarray(0, 2).toString('ascii')).toBe('PK');
    expect(finalDocx.includes('word/document.xml')).toBe(true);
    expect(finalDocx.includes('word/media/')).toBe(true);
    const finalDocumentXml = readDocxEntry(finalDocx, 'word/document.xml');
    expect(finalDocumentXml.match(/BULLETIN FINAL/g) ?? []).toHaveLength(1);
    expect(finalDocumentXml.match(/LYCÉE ACADÉMIA/g) ?? []).toHaveLength(1);
    expect(finalDocumentXml).not.toContain('BILAN ANNUEL &amp; PROGRESSION');
    // The final DOCX retains the bulletin logo and annual progression chart.
    const mediaMatches = finalDocx.toString('latin1').match(/word\/media\/[^"\x00/]+\.png/g) ?? [];
    expect(mediaMatches.length).toBeGreaterThanOrEqual(2);
  });

  it('supports BIMESTER (2-month) periods and renders 6-bimester annual report cards cleanly', async () => {
    const { generatePeriodsForYear } = await import(
      '../src/server/modules/academic-years/academic-year.service.ts'
    );
    const periods = generatePeriodsForYear('2026-09-01', '2027-06-30', 'BIMESTER');
    expect(periods.length).toBeGreaterThanOrEqual(5);
    expect(periods[0].termType).toBe('BIMESTER');
    expect(periods[0].name).toBe('Bimestre 1');

    const bimesterFinal: ReportCardDetail = {
      ...MOCK_FINAL_DETAIL,
      termName: 'Bimestre 5',
      termOrderIndex: 5,
      absencesCount: 3,
      latesCount: 2,
      progressionSeries: periods.map((p, idx) => ({
        termId: idx + 1,
        termName: p.name,
        orderIndex: p.orderIndex,
        studentAverage: 12 + idx * 0.6,
        cohortAverage: 11.5,
        rank: 5 - Math.min(idx, 3),
        totalStudents: 54,
        isCurrent: idx === periods.length - 1,
      })),
      annualSummary: {
        ...MOCK_FINAL_DETAIL.annualSummary!,
        periods: periods.map((p, idx) => ({
          termId: idx + 1,
          termName: p.name,
          orderIndex: p.orderIndex,
          studentAverage: 12 + idx * 0.6,
          cohortAverage: 11.5,
          rank: 5 - Math.min(idx, 3),
          totalStudents: 54,
          absencesCount: idx === 1 ? 2 : 1,
          latesCount: idx === 2 ? 2 : 0,
          honorMention: 'Encouragements',
        })),
      },
    };

    const bimPdf = await buildReportCardPdfBuffer(bimesterFinal, MOCK_SCHOOL);
    expect(bimPdf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(bimPdf.toString('latin1')).toContain('841.89 595.28');

    const bimDocx = await buildReportCardDocxBuffer(bimesterFinal, MOCK_SCHOOL);
    expect(bimDocx.subarray(0, 2).toString('ascii')).toBe('PK');
    expect(bimDocx.includes('word/document.xml')).toBe(true);
  });

  it('ranks students across multiple classes of the same level+series and builds final annual summary', async () => {
    const { vi } = await import('vitest');
    const prevDb = process.env.SQLITE_DB_PATH;
    const prevClient = globalThis._sqliteClient;
    const prevInitPromise = globalThis._sqliteInitPromise;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'academia-rc-cohort-'));
    process.env.SQLITE_DB_PATH = path.join(tmpDir, `rc-${crypto.randomUUID()}.db`);
    globalThis._sqliteClient = undefined;
    globalThis._sqliteInitPromise = undefined;
    vi.resetModules();

    const { db, initializeSqliteDatabase, closeDatabase } = await import('../src/db/index.ts');
    const schema = await import('../src/db/schema.ts');
    const rcService = await import('../src/server/modules/report-cards/report-card.service.ts');

    try {
      await initializeSqliteDatabase();

      const [year] = await db
        .insert(schema.academicYears)
        .values({ name: '2026-2027', startDate: '2026-09-01', endDate: '2027-06-30', status: 'ACTIVE' })
        .returning();
      const [t1, t2] = await db
        .insert(schema.terms)
        .values([
          { academicYearId: year.id, name: '1er Trimestre', termType: 'TRIMESTER', orderIndex: 1, startDate: '2026-09-01', endDate: '2026-12-20', isCurrent: false },
          { academicYearId: year.id, name: '2e Trimestre', termType: 'TRIMESTER', orderIndex: 2, startDate: '2027-01-05', endDate: '2027-03-31', isCurrent: true },
        ])
        .returning();

      const [termLevel] = await db
        .insert(schema.levels)
        .values({ code: 'TERM', name: 'Terminale', cycle: 'LYCEE', orderIndex: 7 })
        .returning();
      const [serS, serL] = await db
        .insert(schema.series)
        .values([
          { code: 'S', name: 'S', description: 'Scientifique' },
          { code: 'L', name: 'L', description: 'Littéraire' },
        ])
        .returning();

      const [clsS1, clsS2, clsL1] = await db
        .insert(schema.classes)
        .values([
          { name: 'Terminale S1', academicYearId: year.id, levelId: termLevel.id, seriesId: serS.id },
          { name: 'Terminale S2', academicYearId: year.id, levelId: termLevel.id, seriesId: serS.id },
          { name: 'Terminale L1', academicYearId: year.id, levelId: termLevel.id, seriesId: serL.id },
        ])
        .returning();

      const [mathSub] = await db
        .insert(schema.subjects)
        .values({ code: 'MATH', name: 'Mathématiques', department: 'Sciences', defaultCoefficient: '4.0' })
        .returning();

      const [csS1, csS2, csL1] = await db
        .insert(schema.classSubjects)
        .values([
          { classId: clsS1.id, subjectId: mathSub.id, coefficient: '4.0' },
          { classId: clsS2.id, subjectId: mathSub.id, coefficient: '4.0' },
          { classId: clsL1.id, subjectId: mathSub.id, coefficient: '2.0' },
        ])
        .returning();

      const [stA, stB, stC, stL] = await db
        .insert(schema.students)
        .values([
          { matricule: 'M1', firstName: 'Alice', lastName: 'Alpha', gender: 'F', dateOfBirth: '2009-01-01' },
          { matricule: 'M2', firstName: 'Bob', lastName: 'Beta', gender: 'M', dateOfBirth: '2009-02-01' },
          { matricule: 'M3', firstName: 'Chloé', lastName: 'Gamma', gender: 'F', dateOfBirth: '2009-03-01' },
          { matricule: 'M4', firstName: 'Dina', lastName: 'Lit', gender: 'F', dateOfBirth: '2009-04-01' },
        ])
        .returning();

      await db.insert(schema.enrollments).values([
        { studentId: stA.id, classId: clsS1.id, academicYearId: year.id, status: 'ACTIVE', enrollmentDate: '2026-09-01' },
        { studentId: stB.id, classId: clsS2.id, academicYearId: year.id, status: 'ACTIVE', enrollmentDate: '2026-09-01' },
        { studentId: stC.id, classId: clsS2.id, academicYearId: year.id, status: 'ACTIVE', enrollmentDate: '2026-09-01' },
        { studentId: stL.id, classId: clsL1.id, academicYearId: year.id, status: 'ACTIVE', enrollmentDate: '2026-09-01' },
      ]);

      // T1: Bob (S2) = 18, Alice (S1) = 14, Chloé (S2) = 14 (tie!), Dina (L1) = 19 (different series!)
      // T2 (final): Alice (S1) = 18, Bob (S2) = 14, Chloé (S2) = 12, Dina (L1) = 17
      const assessments = await db
        .insert(schema.assessments)
        .values([
          { classSubjectId: csS1.id, termId: t1.id, title: 'DS1', assessmentType: 'EXAM', assessmentDate: '2026-10-10', maxScore: '20', weight: '1', isPublished: true },
          { classSubjectId: csS2.id, termId: t1.id, title: 'DS1', assessmentType: 'EXAM', assessmentDate: '2026-10-10', maxScore: '20', weight: '1', isPublished: true },
          { classSubjectId: csL1.id, termId: t1.id, title: 'DS1', assessmentType: 'EXAM', assessmentDate: '2026-10-10', maxScore: '20', weight: '1', isPublished: true },
          { classSubjectId: csS1.id, termId: t2.id, title: 'DS2', assessmentType: 'EXAM', assessmentDate: '2027-02-10', maxScore: '20', weight: '1', isPublished: true },
          { classSubjectId: csS2.id, termId: t2.id, title: 'DS2', assessmentType: 'EXAM', assessmentDate: '2027-02-10', maxScore: '20', weight: '1', isPublished: true },
          { classSubjectId: csL1.id, termId: t2.id, title: 'DS2', assessmentType: 'EXAM', assessmentDate: '2027-02-10', maxScore: '20', weight: '1', isPublished: true },
        ])
        .returning();

      await db.insert(schema.grades).values([
        { assessmentId: assessments[0].id, studentId: stA.id, score: '14' },
        { assessmentId: assessments[1].id, studentId: stB.id, score: '18' },
        { assessmentId: assessments[1].id, studentId: stC.id, score: '14' },
        { assessmentId: assessments[2].id, studentId: stL.id, score: '19' },
        { assessmentId: assessments[3].id, studentId: stA.id, score: '18' },
        { assessmentId: assessments[4].id, studentId: stB.id, score: '14' },
        { assessmentId: assessments[4].id, studentId: stC.id, score: '12' },
        { assessmentId: assessments[5].id, studentId: stL.id, score: '17' },
      ]);

      const [adminUser] = await db
        .insert(schema.users)
        .values({
          email: 'admin@test.local',
          firstName: 'Admin',
          lastName: 'Test',
          isActive: true,
        })
        .returning();

      const actor = {
        id: adminUser.id,
        email: adminUser.email,
        roleCodes: ['ADMIN'],
        permissions: ['report_cards:manage', 'report_cards:read'],
      };

      // Generate T1 for S1 only — Alice MUST be ranked against ALL 3 Terminale S students (NOT L1!)
      await rcService.generateClassReportCards({ classId: clsS1.id, termId: t1.id }, actor);
      const listT1S1 = await rcService.listClassReportCards({ classId: clsS1.id, termId: t1.id }, actor);
      expect(listT1S1.classInfo.cohortLabel).toBe('Terminale S');
      expect(listT1S1.classInfo.cohortClassCount).toBe(2);
      expect(listT1S1.termInfo.isFinalTerm).toBe(false);
      expect(listT1S1.items[0].totalStudents).toBe(3); // Alice + Bob + Chloé (excludes Dina in L1!)
      expect(listT1S1.items[0].rank).toBe(2); // Bob=18 is #1, Alice=14 & Chloé=14 tie for #2
      expect(listT1S1.items[0].cohortAverage).toBeCloseTo((14 + 18 + 14) / 3, 1);

      // Generate T2 (final term) for S1 and inspect annual summary + progression
      await rcService.generateClassReportCards({ classId: clsS1.id, termId: t2.id }, actor);
      const listT2S1 = await rcService.listClassReportCards({ classId: clsS1.id, termId: t2.id }, actor);
      expect(listT2S1.termInfo.isFinalTerm).toBe(true);
      expect(listT2S1.items[0].rank).toBe(1); // Alice=18 beats Bob=14 and Chloé=12

      const detail = await rcService.getReportCardDetail(listT2S1.items[0].id, actor);
      expect(detail.isFinalTerm).toBe(true);
      expect(detail.progressionSeries?.length).toBe(2);
      expect(detail.progressionSeries?.[0].studentAverage).toBe(14);
      expect(detail.progressionSeries?.[1].studentAverage).toBe(18);
      expect(detail.annualSummary).toBeTruthy();
      expect(detail.annualSummary?.annualAverage).toBe(16); // (14 + 18) / 2
      expect(detail.annualSummary?.cohortTotalStudents).toBe(3);
      // Both Alice and Bob have annual average 16.0 => tied for rank 1!
      expect(detail.annualSummary?.annualRank).toBe(1);

      // Update Bob's T2 grade in S2 (14 -> 19) and regenerate S2 ONLY:
      // Alice's DRAFT T2 card in sibling class S1 MUST auto-sync to rank 2 / 3!
      const { and, eq } = await import('drizzle-orm');
      await db
        .update(schema.grades)
        .set({ score: '19' })
        .where(
          and(
            eq(schema.grades.assessmentId, assessments[4].id),
            eq(schema.grades.studentId, stB.id)
          )
        );
      await rcService.generateClassReportCards({ classId: clsS2.id, termId: t2.id }, actor);
      const listT2S1After = await rcService.listClassReportCards({ classId: clsS1.id, termId: t2.id }, actor);
      expect(listT2S1After.items[0].rank).toBe(2);
      expect(listT2S1After.items[0].totalStudents).toBe(3);
    } finally {
      await closeDatabase();
      globalThis._sqliteClient = prevClient;
      globalThis._sqliteInitPromise = prevInitPromise;
      if (fs.existsSync(tmpDir)) fs.rmSync(tmpDir, { recursive: true, force: true });
      if (prevDb === undefined) delete process.env.SQLITE_DB_PATH;
      else process.env.SQLITE_DB_PATH = prevDb;
    }
  });

  it('generates high-entropy codes, full 256-bit HMAC-SHA256 seals, privacy-preserving QR payloads, and supports V1 compatibility & key rotation', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 40; i += 1) {
      const code = generateVerificationCode('2026-2027');
      expect(code).toMatch(/^ACA-2026-[A-HJ-NP-Z2-9]{8}-[A-HJ-NP-Z2-9]{6}$/);
      expect(code.slice(9)).not.toMatch(/[0OI1]/);
      seen.add(code);
    }
    expect(seen.size).toBe(40);

    const secret = 'test-signing-secret-value-for-unit-tests-256bit';
    const rotatedSecret = 'new-rotated-signing-secret-value-for-unit-tests';
    const code = 'ACA-2026-K7M4XP9A-9Q2B7C';
    const payload = {
      schoolName: 'Lycée Académia',
      academicYearName: '2026-2027',
      termName: '1er Trimestre',
      studentMatricule: 'ELV-2026-0001',
      studentLastName: 'Martin',
      studentFirstName: 'Camille',
      className: 'Terminale S1',
      cohortLabel: 'Terminale S',
      generalAverage: 15.25,
      rank: 2,
      totalStudents: 54,
      absencesCount: 1,
      latesCount: 2,
      honorMention: 'Tableau d’honneur',
      validatedDate: '2026-12-20',
    };

    // V2 full untruncated 256-bit HMAC-SHA256 (64 hex chars in 8 groups of 8)
    const seal1 = computeVerificationSeal(secret, code, payload);
    const seal2 = computeVerificationSeal(secret, code, payload);
    const tamperedSeal = computeVerificationSeal(secret, code, {
      ...payload,
      generalAverage: 18.5,
    });

    expect(seal1).toMatch(/^([A-F0-9]{8}-){7}[A-F0-9]{8}$/);
    expect(seal1.replace(/-/g, '')).toHaveLength(64);
    expect(seal1).toBe(seal2);
    expect(verifySealConstantTime(seal1, seal2)).toBe(true);
    expect(verifySealConstantTime(seal1, tamperedSeal)).toBe(false);

    // Privacy-preserving QR: ZERO student PII, ZERO grades, ZERO school details
    const qrText = buildQrVerificationText(payload, code, seal1, null, 20, {
      version: 2,
      keyId: 'v2-2026',
    });
    expect(qrText).toContain('ACADEMIA:RC:V2');
    expect(qrText).toContain(`CODE:${code}`);
    expect(qrText).toContain(`SIG:${seal1}`);
    expect(qrText).toContain('KID:v2-2026');
    expect(qrText).not.toContain('Martin');
    expect(qrText).not.toContain('Camille');
    expect(qrText).not.toContain('ELV-2026-0001');
    expect(qrText).not.toContain('Terminale S1');
    expect(qrText).not.toContain('15.25');
    expect(qrText).not.toContain('Lycée Académia');
    expect(qrText).not.toMatch(/https?:\/\//i);

    const parsedQr = parseQrVerificationText(qrText);
    expect(parsedQr).toEqual({
      version: 2,
      code,
      seal: seal1,
      keyId: 'v2-2026',
    });

    // Annual summary QR must also contain zero PII
    const annualQrText = buildQrVerificationText(payload, code, seal1, {
      annualAverage: 15.18,
      annualRank: 1,
      cohortTotalStudents: 54,
      totalAbsences: 3,
      totalLates: 2,
      annualHonorMention: 'Félicitations du conseil',
    });
    expect(annualQrText).not.toContain('Martin');
    expect(annualQrText).not.toContain('15.18');
    expect(annualQrText).not.toContain('Félicitations');

    // Legacy V1 compatibility (128-bit truncated seal)
    const legacyV1Seal = computeVerificationSeal(secret, code, payload, 1);
    expect(legacyV1Seal).toMatch(/^([A-F0-9]{4}-){7}[A-F0-9]{4}$/);
    const v1Check = verifySealWithKeyRing({
      code,
      payload,
      actualSeal: legacyV1Seal,
      version: 1,
      signingKeyId: 'legacy',
      keys: [
        { keyId: 'v2-2027', secret: rotatedSecret },
        { keyId: 'legacy', secret },
      ],
    });
    expect(v1Check).toEqual({ matched: true, matchedKeyId: 'legacy' });

    // Key rotation verifies old V2 card signed with previous secret
    const rotatedCheck = verifySealWithKeyRing({
      code,
      payload,
      actualSeal: seal1,
      version: 2,
      signingKeyId: 'v2-2026',
      keys: [
        { keyId: 'v2-2027', secret: rotatedSecret },
        { keyId: 'v2-2026', secret },
      ],
    });
    expect(rotatedCheck).toEqual({ matched: true, matchedKeyId: 'v2-2026' });

    // Forged seal rejected by key ring
    const forgedCheck = verifySealWithKeyRing({
      code,
      payload,
      actualSeal: tamperedSeal,
      version: 2,
      signingKeyId: 'v2-2026',
      keys: [{ keyId: 'v2-2026', secret }],
    });
    expect(forgedCheck.matched).toBe(false);
  });

  it('embeds verification QR code in PDF and DOCX only for validated cards (never drafts)', async () => {
    const code = 'ACA-2026-K7M4XP-9Q2B';
    const seal = 'ABCD-1234-EF56';
    const qrText = buildQrVerificationText(
      {
        schoolName: MOCK_SCHOOL.schoolName,
        academicYearName: MOCK_DETAIL.academicYearName,
        termName: MOCK_DETAIL.termName,
        studentMatricule: MOCK_DETAIL.studentMatricule,
        studentLastName: MOCK_DETAIL.studentLastName,
        studentFirstName: MOCK_DETAIL.studentFirstName,
        className: MOCK_DETAIL.className,
        cohortLabel: MOCK_DETAIL.cohortLabel,
        generalAverage: MOCK_DETAIL.generalAverage,
        rank: MOCK_DETAIL.rank,
        totalStudents: MOCK_DETAIL.totalStudents,
        absencesCount: MOCK_DETAIL.absencesCount,
        latesCount: MOCK_DETAIL.latesCount,
        honorMention: MOCK_DETAIL.honorMention,
        validatedDate: '2026-12-20',
      },
      code,
      seal
    );

    const draftCard: ReportCardDetail = {
      ...MOCK_DETAIL,
      status: 'DRAFT',
      validatedAt: null,
      verificationCode: null,
      verificationSeal: null,
      verificationQrText: null,
    };
    const validatedCard: ReportCardDetail = {
      ...MOCK_DETAIL,
      status: 'VALIDATED',
      verificationCode: code,
      verificationSeal: seal,
      verificationQrText: qrText,
    };

    const draftDocx = await buildReportCardDocxBuffer(draftCard, MOCK_SCHOOL);
    const validDocx = await buildReportCardDocxBuffer(validatedCard, MOCK_SCHOOL);
    const draftMedia = new Set(draftDocx.toString('latin1').match(/word\/media\/[^"\x00/]+\.png/g) ?? []);
    const validMedia = new Set(validDocx.toString('latin1').match(/word\/media\/[^"\x00/]+\.png/g) ?? []);
    expect(validMedia.size).toBeGreaterThan(draftMedia.size);

    const draftPdf = await buildReportCardPdfBuffer(draftCard, MOCK_SCHOOL);
    const validPdf = await buildReportCardPdfBuffer(validatedCard, MOCK_SCHOOL);
    expect(draftPdf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(validPdf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(validPdf.length).toBeGreaterThan(draftPdf.length);
  });

  it('runs full authenticity lifecycle: validate -> VALID -> tamper DB -> TAMPERED -> reopen -> REVOKED -> revalidate (new code)', async () => {
    const { vi } = await import('vitest');
    const { eq } = await import('drizzle-orm');
    const prevDb = process.env.SQLITE_DB_PATH;
    const prevClient = globalThis._sqliteClient;
    const prevInitPromise = globalThis._sqliteInitPromise;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'academia-rc-auth-'));
    process.env.SQLITE_DB_PATH = path.join(tmpDir, `rc-auth-${crypto.randomUUID()}.db`);
    globalThis._sqliteClient = undefined;
    globalThis._sqliteInitPromise = undefined;
    vi.resetModules();

    const { db, initializeSqliteDatabase, closeDatabase } = await import('../src/db/index.ts');
    const schema = await import('../src/db/schema.ts');
    const rcService = await import('../src/server/modules/report-cards/report-card.service.ts');
    const settingsRepo = await import('../src/server/modules/settings/settings.repository.ts');

    try {
      await initializeSqliteDatabase();

      const [year] = await db
        .insert(schema.academicYears)
        .values({ name: '2026-2027', startDate: '2026-09-01', endDate: '2027-06-30', status: 'ACTIVE' })
        .returning();
      const [term] = await db
        .insert(schema.terms)
        .values({ academicYearId: year.id, name: '1er Trimestre', termType: 'TRIMESTER', orderIndex: 1, startDate: '2026-09-01', endDate: '2026-12-20', isCurrent: true })
        .returning();
      const [level] = await db
        .insert(schema.levels)
        .values({ code: '6EME', name: '6ème', cycle: 'COLLEGE', orderIndex: 1 })
        .returning();
      const [cls] = await db
        .insert(schema.classes)
        .values({ name: '6ème A', academicYearId: year.id, levelId: level.id })
        .returning();
      const [sub] = await db
        .insert(schema.subjects)
        .values({ code: 'FR', name: 'Français', department: 'Lettres', defaultCoefficient: '4.0' })
        .returning();
      const [cs] = await db
        .insert(schema.classSubjects)
        .values({ classId: cls.id, subjectId: sub.id, coefficient: '4.0' })
        .returning();
      const [student] = await db
        .insert(schema.students)
        .values({ matricule: 'ELV-AUTH-1', firstName: 'Lina', lastName: 'Rabe', gender: 'F', dateOfBirth: '2014-04-10' })
        .returning();
      await db.insert(schema.enrollments).values({
        studentId: student.id,
        classId: cls.id,
        academicYearId: year.id,
        status: 'ACTIVE',
        enrollmentDate: '2026-09-01',
      });
      const [assessment] = await db
        .insert(schema.assessments)
        .values({ classSubjectId: cs.id, termId: term.id, title: 'Devoir 1', assessmentType: 'EXAM', assessmentDate: '2026-10-15', maxScore: '20', weight: '1', isPublished: true })
        .returning();
      await db.insert(schema.grades).values({ assessmentId: assessment.id, studentId: student.id, score: '15.5' });

      const [adminUser] = await db
        .insert(schema.users)
        .values({ email: 'admin@test.local', firstName: 'Admin', lastName: 'Test', isActive: true })
        .returning();

      const actor = {
        id: adminUser.id,
        email: adminUser.email,
        roleCodes: ['ADMIN'],
        permissions: ['report_cards:manage', 'report_cards:read'],
      };

      // Settings endpoint projection must never leak the signing secret
      const publicSettings = await settingsRepo.getSettings();
      expect('reportCardSigningSecret' in (publicSettings as unknown as Record<string, unknown>)).toBe(false);

      await rcService.generateClassReportCards({ classId: cls.id, termId: term.id }, actor);
      const list = await rcService.listClassReportCards({ classId: cls.id, termId: term.id }, actor);
      const cardId = list.items[0].id;

      // Draft has no authenticity code/QR
      const draftDetail = await rcService.getReportCardDetail(cardId, actor);
      expect(draftDetail.status).toBe('DRAFT');
      expect(draftDetail.verificationCode).toBeNull();
      expect(draftDetail.verificationQrDataUrl).toBeNull();

      // Validate -> issues unique V2 code, full 256-bit seal, and zero-PII QR data URL
      const validated = await rcService.validateReportCard(cardId, actor);
      expect(validated.status).toBe('VALIDATED');
      expect(validated.signatureVersion).toBe(2);
      expect(validated.verificationCode).toMatch(/^ACA-2026-[A-HJ-NP-Z2-9]{8}-[A-HJ-NP-Z2-9]{6}$/);
      expect(validated.verificationSeal).toMatch(/^([A-F0-9]{8}-){7}[A-F0-9]{8}$/);
      expect(validated.verificationQrText).not.toContain('Martin');
      expect(validated.verificationQrText).not.toContain('15.5');
      expect(validated.verificationQrDataUrl).toMatch(/^data:image\/png;base64,/);

      const firstCode = validated.verificationCode!;
      const firstSeal = validated.verificationSeal!;

      // Verify genuine code (case-insensitive) — staff detailed view
      const okCheck = await rcService.verifyReportCardByCode(firstCode.toLowerCase(), actor, firstSeal);
      expect(okCheck.status).toBe('VALID');
      expect(okCheck.card?.sealMatches).toBe(true);
      expect(okCheck.card?.signatureVersion).toBe(2);
      expect(okCheck.card?.generalAverage).toBe(15.5);

      // Verify forged seal -> TAMPERED
      const forgedSealCheck = await rcService.verifyReportCardByCode(firstCode, actor, '0'.repeat(64));
      expect(forgedSealCheck.status).toBe('TAMPERED');
      expect(forgedSealCheck.card?.sealMatches).toBe(false);

      // Minimal public verification exposes ZERO student PII
      const publicCheck = await rcService.verifyReportCardPublicly(firstCode, firstSeal, '127.0.0.1');
      expect(publicCheck.status).toBe('VALID');
      expect(publicCheck.signatureVersion).toBe(2);
      expect('card' in (publicCheck as unknown as Record<string, unknown>)).toBe(false);
      expect(JSON.stringify(publicCheck)).not.toContain('Martin');
      expect(JSON.stringify(publicCheck)).not.toContain('15.5');

      // Detailed HTTP route remains strictly authenticated (401 without Bearer token)
      const { createApiApp } = await import('../src/server/app.ts');
      const http = await import('node:http');
      const apiServer = http.createServer(createApiApp());
      await new Promise<void>((resolve) => apiServer.listen(0, '127.0.0.1', () => resolve()));
      try {
        const addr = apiServer.address() as { port: number };
        const unauthDetail = await fetch(`http://127.0.0.1:${addr.port}/api/v1/report-cards/verify?code=${encodeURIComponent(firstCode)}`);
        expect(unauthDetail.status).toBe(401);
        const pubRes = await fetch(`http://127.0.0.1:${addr.port}/api/v1/report-cards/public/verify?code=${encodeURIComponent(firstCode)}`);
        expect(pubRes.status).toBe(200);
        const pubBody = (await pubRes.json()) as Record<string, unknown>;
        expect(pubBody.status).toBe('VALID');
        expect(pubBody.card).toBeUndefined();
      } finally {
        await new Promise<void>((resolve, reject) => apiServer.close((err) => (err ? reject(err) : resolve())));
      }

      // Secret separation guard: signing secret must never match session secret
      const prevSession = process.env.LOCAL_SESSION_SECRET;
      const prevSign = process.env.REPORT_CARD_SIGNING_SECRET;
      try {
        process.env.LOCAL_SESSION_SECRET = 'identical-secret-value-for-negative-test-32c';
        process.env.REPORT_CARD_SIGNING_SECRET = 'identical-secret-value-for-negative-test-32c';
        const rcRepo = await import('../src/server/modules/report-cards/report-card.repository.ts');
        await expect(rcRepo.getSigningKeyRing()).rejects.toThrow(/strictement différent/);
      } finally {
        if (prevSession === undefined) delete process.env.LOCAL_SESSION_SECRET;
        else process.env.LOCAL_SESSION_SECRET = prevSession;
        if (prevSign === undefined) delete process.env.REPORT_CARD_SIGNING_SECRET;
        else process.env.REPORT_CARD_SIGNING_SECRET = prevSign;
      }

      // Simulate out-of-band DB tampering on generalAverage
      await db
        .update(schema.reportCards)
        .set({ generalAverage: '19.75' })
        .where(eq(schema.reportCards.id, cardId));
      const tamperedCheck = await rcService.verifyReportCardByCode(firstCode, actor);
      expect(tamperedCheck.status).toBe('TAMPERED');
      expect(tamperedCheck.card?.sealMatches).toBe(false);

      // Restore average & reopen -> clears active code and persists revocation in revoked_report_card_codes
      await db
        .update(schema.reportCards)
        .set({ generalAverage: '15.50' })
        .where(eq(schema.reportCards.id, cardId));
      const reopened = await rcService.reopenReportCard(cardId, actor);
      expect(reopened.status).toBe('DRAFT');
      expect(reopened.verificationCode).toBeNull();

      const revokedCheck = await rcService.verifyReportCardByCode(firstCode, actor);
      expect(revokedCheck.status).toBe('REVOKED');
      const publicRevoked = await rcService.verifyReportCardPublicly(firstCode);
      expect(publicRevoked.status).toBe('REVOKED');

      // Re-validate -> generates a fresh distinct V2 code, while old code remains REVOKED
      const revalidated = await rcService.validateReportCard(cardId, actor);
      expect(revalidated.verificationCode).toMatch(/^ACA-2026-[A-HJ-NP-Z2-9]{8}-[A-HJ-NP-Z2-9]{6}$/);
      expect(revalidated.verificationCode).not.toBe(firstCode);
      const stillRevoked = await rcService.verifyReportCardPublicly(firstCode);
      expect(stillRevoked.status).toBe('REVOKED');

      // Unknown code -> NOT_FOUND
      const missingCheck = await rcService.verifyReportCardByCode('ACA-2026-ZZZZZZZZ-ZZZZZZ', actor);
      expect(missingCheck.status).toBe('NOT_FOUND');
    } finally {
      await closeDatabase();
      globalThis._sqliteClient = prevClient;
      globalThis._sqliteInitPromise = prevInitPromise;
      if (fs.existsSync(tmpDir)) fs.rmSync(tmpDir, { recursive: true, force: true });
      if (prevDb === undefined) delete process.env.SQLITE_DB_PATH;
      else process.env.SQLITE_DB_PATH = prevDb;
    }
  });

  it('embeds student photo PNG and printed signatory names without adding QR on drafts', async () => {
    const samplePngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const sampleDataUrl = `data:image/png;base64,${samplePngBase64}`;

    const draftWithPhoto: ReportCardDetail = {
      ...MOCK_DETAIL,
      status: 'DRAFT',
      validatedAt: null,
      verificationCode: 'ACA-SHOULD-NOT-APPEAR',
      verificationSeal: 'DEAD-BEEF-0000',
      verificationQrText: 'SHOULD-NOT-APPEAR',
      studentPhotoUrl: sampleDataUrl,
      homeroomTeacherFullName: 'Mme Claire Bernard',
    };

    const header = {
      schoolName: 'Lycée Test Académia',
      address: '10 avenue des Écoles',
      phone: '0102030405',
      email: 'contact@lycee-test.local',
      prefectName: 'M. Henri Rakoto',
      prefectTitle: 'Préfet d’études',
    };

    const pdfBuf = await buildReportCardPdfBuffer(draftWithPhoto, header);
    expect(pdfBuf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(pdfBuf.length).toBeGreaterThan(2000);
    expect(pdfBuf.toString('latin1')).not.toContain('ACA-SHOULD-NOT-APPEAR');

    const docxBuf = await buildReportCardDocxBuffer(draftWithPhoto, header);
    expect(docxBuf.subarray(0, 2).toString('ascii')).toBe('PK');
    expect(docxBuf.length).toBeGreaterThan(2000);

    // Compare embedded image media count against draft without photo
    const draftNoPhotoDocx = await buildReportCardDocxBuffer(
      { ...draftWithPhoto, studentPhotoUrl: null },
      header
    );
    const photoMedia = new Set(docxBuf.toString('latin1').match(/word\/media\/[^"\x00/]+\.png/g) ?? []);
    const noPhotoMedia = new Set(
      draftNoPhotoDocx.toString('latin1').match(/word\/media\/[^"\x00/]+\.png/g) ?? []
    );
    expect(photoMedia.size).toBeGreaterThan(noPhotoMedia.size);

    // Inflate word/document.xml using built-in node:zlib (no extra test dependency needed)
    const { inflateRawSync } = await import('node:zlib');
    const extractZipEntry = (zipBuf: Buffer, targetName: string): string => {
      let offset = 0;
      while (offset + 30 <= zipBuf.length) {
        if (zipBuf.readUInt32LE(offset) !== 0x04034b50) break;
        const compression = zipBuf.readUInt16LE(offset + 8);
        const compressedSize = zipBuf.readUInt32LE(offset + 18);
        const nameLen = zipBuf.readUInt16LE(offset + 26);
        const extraLen = zipBuf.readUInt16LE(offset + 28);
        const name = zipBuf.subarray(offset + 30, offset + 30 + nameLen).toString('utf8');
        const dataStart = offset + 30 + nameLen + extraLen;
        const dataEnd = dataStart + compressedSize;
        if (name === targetName) {
          const raw = zipBuf.subarray(dataStart, dataEnd);
          return (compression === 8 ? inflateRawSync(raw) : raw).toString('utf8');
        }
        offset = dataEnd;
      }
      throw new Error(`Entry ${targetName} not found in DOCX archive`);
    };

    const docXml = extractZipEntry(docxBuf, 'word/document.xml');
    expect(docXml).toContain('TITULAIRE DE CLASSE');
    expect(docXml).toContain('Mme Claire Bernard');
    expect(docXml).toContain('M. Henri Rakoto');
    expect(docXml).toContain('Réussir ensemble');
    expect(docXml).not.toContain('ACA-SHOULD-NOT-APPEAR');

    const annualDocx = await buildReportCardDocxBuffer(MOCK_FINAL_DETAIL, header);
    expect(extractZipEntry(annualDocx, 'word/document.xml')).toContain('Réussir ensemble');
  });
  it('renders two-up A4 report cards with a single shared school masthead', async () => {
    const cards = [
      { ...MOCK_DETAIL, id: 101, verificationQrDataUrl: null },
      {
        ...MOCK_DETAIL,
        id: 102,
        studentFirstName: 'Lucas',
        studentLastName: 'Durand',
        verificationQrDataUrl: null,
      },
    ];
    const pdf = await renderClassReportCardsTwoUpPdf(cards, {
      schoolName: 'Lycée Test Académia',
      schoolSlogan: 'Réussir ensemble',
      headerSubtitle: 'Établissement secondaire',
      address: '10 avenue des Écoles',
      phone: '0102030405',
      email: 'contact@lycee-test.local',
    });

    expect(pdf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(2000);
    expect((pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length).toBe(1);
  });
});
