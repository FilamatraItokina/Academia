import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { renderProgressionChartPng } from '../src/server/modules/report-cards/progression-chart.png.ts';
import { buildReportCardDocxBuffer } from '../src/server/modules/report-cards/report-card.docx.ts';
import {
  buildBatchReportCardsPdfBuffer,
  buildReportCardPdfBuffer,
} from '../src/server/modules/report-cards/report-card.pdf.ts';
import { buildCohortLabel } from '../src/server/modules/report-cards/report-card.repository.ts';
import { computeHonorMention } from '../src/server/modules/report-cards/report-card.service.ts';
import type { ReportCardDetail } from '../src/server/modules/report-cards/report-card.types.ts';

const MOCK_DETAIL: ReportCardDetail = {
  id: 1,
  studentId: 10,
  studentMatricule: 'ELV-2026-0001',
  studentFirstName: 'Camille',
  studentLastName: 'Martin',
  studentDateOfBirth: '2009-05-14',
  classId: 3,
  className: 'Terminale S1',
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
    // Final DOCX embeds the school logo on BOTH halves plus the progression chart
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

      const actor = {
        id: 1,
        email: 'admin@test.local',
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
    } finally {
      await closeDatabase();
      globalThis._sqliteClient = prevClient;
      globalThis._sqliteInitPromise = prevInitPromise;
      if (fs.existsSync(tmpDir)) fs.rmSync(tmpDir, { recursive: true, force: true });
      if (prevDb === undefined) delete process.env.SQLITE_DB_PATH;
      else process.env.SQLITE_DB_PATH = prevDb;
    }
  });
});
