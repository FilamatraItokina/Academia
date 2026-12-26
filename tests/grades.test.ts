import { describe, expect, it } from 'vitest';
import {
  classesAnalyticsQuerySchema,
  createAssessmentSchema,
  saveBulkScoresSchema,
} from '../src/server/modules/grades/grade.schema.ts';
import {
  assignClassRanks,
  computeClassesGradeAnalyticsSummary,
  computeWeightedGeneralAverage,
  computeWeightedSubjectAverage,
  isPrivilegedGradeStaffRole,
  normalizeScoreToScale,
} from '../src/server/modules/grades/grade.service.ts';

describe('Phase 2 Module 8 — Évaluations, Notes & Moyennes', () => {
  it('allows secretaries to read grades without granting grade-write privileges', () => {
    expect(isPrivilegedGradeStaffRole(['SECRETARY'], true)).toBe(true);
    expect(isPrivilegedGradeStaffRole(['SECRETARY'], false)).toBe(false);
    expect(isPrivilegedGradeStaffRole(['PRINCIPAL'])).toBe(true);
  });

  it('validates assessment creation and bulk scores schema', () => {
    const validAssessment = createAssessmentSchema.safeParse({
      classSubjectId: 1,
      termId: 2,
      title: 'Composition de Mathématiques',
      assessmentType: 'EXAM',
      assessmentDate: '2026-12-14',
      maxScore: 20,
      weight: 2,
      isPublished: false,
    });
    expect(validAssessment.success).toBe(true);

    const invalidScores = saveBulkScoresSchema.safeParse({
      entries: [{ studentId: 1, score: -2, isAbsent: false, comment: '' }],
    });
    expect(invalidScores.success).toBe(false);
  });

  it('normalizes scores on custom scales to /20 cleanly', () => {
    expect(normalizeScoreToScale(15, 20)).toBe(15);
    expect(normalizeScoreToScale(8.5, 10)).toBe(17);
    expect(normalizeScoreToScale(75, 100)).toBe(15);
  });

  it('computes weighted subject average while ignoring absent entries', () => {
    const avg = computeWeightedSubjectAverage([
      { score: 16, maxScore: 20, weight: 2, isAbsent: false }, // 16 * 2 = 32
      { score: 7, maxScore: 10, weight: 1, isAbsent: false },  // 14 * 1 = 14
      { score: null, maxScore: 20, weight: 1, isAbsent: true }, // ignored
    ]);
    // (32 + 14) / 3 = 15.33
    expect(avg).toBe(15.33);

    expect(
      computeWeightedSubjectAverage([{ score: null, maxScore: 20, weight: 1, isAbsent: true }])
    ).toBeNull();
  });

  it('computes the general average directly from each /20 grade and its assessment coefficient', () => {
    const gAvg = computeWeightedGeneralAverage([
      { score: 14, maxScore: 20, coefficient: 5, isAbsent: false }, // 70
      { score: 12, maxScore: 20, coefficient: 3, isAbsent: false }, // 36
      { score: null, maxScore: 20, coefficient: 2, isAbsent: true }, // ignored
    ]);
    // (14*5 + 12*3) / (5 + 3) = 13.25
    expect(gAvg).toBe(13.25);
    expect(
      computeWeightedGeneralAverage([
        { score: null, maxScore: 20, coefficient: 1, isAbsent: true },
      ])
    ).toBeNull();

    const ranked = assignClassRanks([
      { studentId: 1, generalAverageOn20: 13.5 },
      { studentId: 2, generalAverageOn20: 16.0 },
      { studentId: 3, generalAverageOn20: 13.5 },
      { studentId: 4, generalAverageOn20: null },
    ]);

    expect(ranked.find((r) => r.studentId === 2)?.rank).toBe(1);
    expect(ranked.find((r) => r.studentId === 1)?.rank).toBe(2);
    expect(ranked.find((r) => r.studentId === 3)?.rank).toBe(2);
    expect(ranked.find((r) => r.studentId === 4)?.rank).toBeNull();
  });

  it('computes class general averages and pass rates across multiple classes', () => {
    expect(classesAnalyticsQuerySchema.safeParse({ academicYearId: 1, termId: 2 }).success).toBe(
      true
    );

    const analytics = computeClassesGradeAnalyticsSummary({
      classes: [
        { classId: 1, className: '6ème A', levelName: 'Sixième' },
        { classId: 2, className: '5ème B', levelName: 'Cinquième' },
      ],
      enrollments: [
        { classId: 1, studentId: 10 },
        { classId: 1, studentId: 11 },
        { classId: 2, studentId: 20 },
      ],
      classSubjects: [
        { id: 100, classId: 1, coefficient: 4 },
        { id: 101, classId: 1, coefficient: 2 },
        { id: 200, classId: 2, coefficient: 3 },
      ],
      assessments: [
        { id: 1000, classSubjectId: 100, maxScore: 20, weight: 1 },
        { id: 1001, classSubjectId: 101, maxScore: 20, weight: 1 },
        { id: 2000, classSubjectId: 200, maxScore: 20, weight: 1 },
      ],
      grades: [
        // Each assessment weight is 1: Student 10 = (15 + 12) / 2 = 13.5
        { assessmentId: 1000, studentId: 10, score: 15, isAbsent: false },
        { assessmentId: 1001, studentId: 10, score: 12, isAbsent: false },
        // Student 11 = (8 + 10) / 2 = 9
        { assessmentId: 1000, studentId: 11, score: 8, isAbsent: false },
        { assessmentId: 1001, studentId: 11, score: 10, isAbsent: false },
        // Student 20 in class 2: no grades yet
        { assessmentId: 2000, studentId: 20, score: null, isAbsent: true },
      ],
    });

    const sixA = analytics.classes.find((c) => c.classId === 1)!;
    const fiveB = analytics.classes.find((c) => c.classId === 2)!;

    expect(sixA.evaluatedStudentsCount).toBe(2);
    expect(sixA.generalAverageOn20).toBe(11.25);
    expect(sixA.passCount).toBe(1);
    expect(sixA.passRatePct).toBe(50);
    expect(sixA.highestStudentAverage).toBe(13.5);
    expect(sixA.lowestStudentAverage).toBe(9);

    expect(fiveB.evaluatedStudentsCount).toBe(0);
    expect(fiveB.generalAverageOn20).toBeNull();
    expect(analytics.summary.evaluatedClassesCount).toBe(1);
    expect(analytics.summary.overallAverageOn20).toBe(11.25);
    expect(analytics.summary.overallPassRatePct).toBe(50);
  });
});

