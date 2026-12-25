import { and, desc, eq, inArray } from 'drizzle-orm';
import { Router } from 'express';
import { db } from '../../../db/index.ts';
import {
  academicYears,
  assessments,
  classes,
  classSubjects,
  enrollments,
  grades,
  levels,
  reportCards,
  series,
  studentAttendances,
  students,
  subjects,
  terms,
} from '../../../db/schema.ts';
import { resolveUserAccessScope } from '../../middleware/accessScope.ts';
import { requireAuth, requirePermission } from '../../middleware/auth.ts';

export const statisticsRouter = Router();

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

statisticsRouter.get('/overview', requireAuth, requirePermission('analytics:read'), async (req, res, next) => {
  try {
    const scope = await resolveUserAccessScope(req.currentUser!);
    const yearParam = req.query.academicYearId ? Number(req.query.academicYearId) : null;
    const termParam = req.query.termId ? Number(req.query.termId) : null;

    const allYears = await db.select().from(academicYears).orderBy(desc(academicYears.startDate));
    const selectedYear =
      (yearParam && Number.isInteger(yearParam)
        ? allYears.find((y) => y.id === yearParam)
        : allYears.find((y) => y.status === 'ACTIVE') ?? allYears[0]) ?? null;

    const allTerms = selectedYear
      ? await db.select().from(terms).where(eq(terms.academicYearId, selectedYear.id)).orderBy(terms.orderIndex)
      : [];
    const selectedTerm =
      (termParam && Number.isInteger(termParam)
        ? allTerms.find((t) => t.id === termParam)
        : allTerms.find((t) => t.isCurrent) ?? allTerms[0]) ?? null;

    const classRowsRaw = await db
      .select({
        id: classes.id,
        name: classes.name,
        academicYearId: classes.academicYearId,
        levelId: classes.levelId,
        levelName: levels.name,
        levelCycle: levels.cycle,
        levelCategoryCode: levels.categoryCode,
        seriesId: classes.seriesId,
        seriesName: series.name,
        capacity: classes.capacity,
      })
      .from(classes)
      .innerJoin(levels, eq(classes.levelId, levels.id))
      .leftJoin(series, eq(classes.seriesId, series.id))
      .where(selectedYear ? eq(classes.academicYearId, selectedYear.id) : undefined);

    const visibleClasses = scope.unrestricted
      ? classRowsRaw
      : classRowsRaw.filter((c) => scope.allowedClassIds?.includes(c.id));
    const visibleClassIds = visibleClasses.map((c) => c.id);

    const activeEnrollments =
      visibleClassIds.length > 0
        ? await db
            .select({
              classId: enrollments.classId,
              studentId: enrollments.studentId,
              gender: students.gender,
            })
            .from(enrollments)
            .innerJoin(students, eq(enrollments.studentId, students.id))
            .where(and(inArray(enrollments.classId, visibleClassIds), eq(enrollments.status, 'ACTIVE')))
        : [];

    // Headcount by class, level, series, gender
    const classCountMap = new Map<number, number>();
    let maleCount = 0;
    let femaleCount = 0;
    for (const e of activeEnrollments) {
      classCountMap.set(e.classId, (classCountMap.get(e.classId) ?? 0) + 1);
      if (e.gender === 'M') maleCount += 1;
      else femaleCount += 1;
    }

    const byClassHeadcount = visibleClasses.map((c) => ({
      classId: c.id,
      className: c.name,
      levelName: c.levelName,
      cycle: c.levelCycle,
      categoryCode: c.levelCategoryCode,
      seriesName: c.seriesName || 'Tronc commun',
      enrolled: classCountMap.get(c.id) ?? 0,
      capacity: c.capacity,
    }));

    const levelMap = new Map<string, { label: string; cycle: string; count: number }>();
    const seriesMap = new Map<string, number>();
    for (const c of byClassHeadcount) {
      const l = levelMap.get(c.levelName) ?? { label: c.levelName, cycle: c.cycle, count: 0 };
      l.count += c.enrolled;
      levelMap.set(c.levelName, l);
      seriesMap.set(c.seriesName, (seriesMap.get(c.seriesName) ?? 0) + c.enrolled);
    }

    // Evolution across academic years
    const evolutionByYear = [];
    for (const yr of [...allYears].reverse()) {
      const enr = await db
        .select({ classId: enrollments.classId })
        .from(enrollments)
        .where(and(eq(enrollments.academicYearId, yr.id), eq(enrollments.status, 'ACTIVE')));
      const count = scope.unrestricted
        ? enr.length
        : enr.filter((e) => scope.allowedClassIds?.includes(e.classId)).length;
      evolutionByYear.push({ academicYearName: yr.name, studentsCount: count });
    }

    // Attendance aggregation
    const attRows =
      visibleClassIds.length > 0 && selectedYear
        ? await db
            .select({
              attendanceDate: studentAttendances.attendanceDate,
              status: studentAttendances.status,
              classId: studentAttendances.classId,
            })
            .from(studentAttendances)
            .where(
              and(
                inArray(studentAttendances.classId, visibleClassIds),
                eq(studentAttendances.academicYearId, selectedYear.id)
              )
            )
        : [];

    const attTotals = { PRESENT: 0, ABSENT: 0, LATE: 0, EXCUSED: 0 };
    const attByDate = new Map<string, { date: string; present: number; absent: number; late: number }>();
    for (const a of attRows) {
      if (a.status in attTotals) attTotals[a.status as keyof typeof attTotals] += 1;
      const d = attByDate.get(a.attendanceDate) ?? { date: a.attendanceDate, present: 0, absent: 0, late: 0 };
      if (a.status === 'PRESENT') d.present += 1;
      else if (a.status === 'ABSENT' || a.status === 'EXCUSED') d.absent += 1;
      else if (a.status === 'LATE') d.late += 1;
      attByDate.set(a.attendanceDate, d);
    }

    const totalAtt = attTotals.PRESENT + attTotals.ABSENT + attTotals.LATE + attTotals.EXCUSED;
    const attendanceRatePct = totalAtt > 0 ? round2(((attTotals.PRESENT + attTotals.LATE) / totalAtt) * 100) : null;

    // Report cards & grades for averages, distribution, rankings
    const rcRows =
      visibleClassIds.length > 0 && selectedTerm
        ? await db
            .select({
              studentId: reportCards.studentId,
              studentName: students.lastName,
              studentFirstName: students.firstName,
              classId: reportCards.classId,
              generalAverage: reportCards.generalAverage,
              rank: reportCards.rank,
              promotionDecision: reportCards.promotionDecision,
            })
            .from(reportCards)
            .innerJoin(students, eq(reportCards.studentId, students.id))
            .where(and(inArray(reportCards.classId, visibleClassIds), eq(reportCards.termId, selectedTerm.id)))
        : [];

    const classNameById = new Map(visibleClasses.map((c) => [c.id, c.name]));
    const classAvgBuckets = new Map<number, number[]>();
    const distribution = [
      { range: '0 - 5', min: 0, max: 5, count: 0 },
      { range: '5 - 8', min: 5, max: 8, count: 0 },
      { range: '8 - 10', min: 8, max: 10, count: 0 },
      { range: '10 - 12', min: 10, max: 12, count: 0 },
      { range: '12 - 14', min: 12, max: 14, count: 0 },
      { range: '14 - 16', min: 14, max: 16, count: 0 },
      { range: '16 - 20', min: 16, max: 20.01, count: 0 },
    ];
    const validAvgs: number[] = [];
    const rankedStudents: Array<{ studentId: number; fullName: string; className: string; average: number; decision: string }> = [];

    for (const rc of rcRows) {
      if (rc.generalAverage === null || rc.generalAverage === '') continue;
      const val = Number(rc.generalAverage);
      if (!Number.isFinite(val)) continue;
      validAvgs.push(val);
      const arr = classAvgBuckets.get(rc.classId) ?? [];
      arr.push(val);
      classAvgBuckets.set(rc.classId, arr);
      const bucket = distribution.find((b) => val >= b.min && val < b.max);
      if (bucket) bucket.count += 1;
      rankedStudents.push({
        studentId: rc.studentId,
        fullName: `${rc.studentName.toUpperCase()} ${rc.studentFirstName}`,
        className: classNameById.get(rc.classId) ?? '',
        average: round2(val),
        decision: rc.promotionDecision,
      });
    }

    const averagesByClass = visibleClasses.map((c) => {
      const vals = classAvgBuckets.get(c.id) ?? [];
      const avg = vals.length > 0 ? round2(vals.reduce((s, v) => s + v, 0) / vals.length) : null;
      const passRate = vals.length > 0 ? round2((vals.filter((v) => v >= 10).length / vals.length) * 100) : null;
      return { classId: c.id, className: c.name, average: avg, passRatePct: passRate, evaluatedCount: vals.length };
    });

    // Averages by subject from live grades in selectedTerm
    const subjectGradeRows =
      visibleClassIds.length > 0 && selectedTerm
        ? await db
            .select({
              subjectName: subjects.name,
              subjectColor: subjects.color,
              maxScore: assessments.maxScore,
              score: grades.score,
              isAbsent: grades.isAbsent,
            })
            .from(grades)
            .innerJoin(assessments, eq(grades.assessmentId, assessments.id))
            .innerJoin(classSubjects, eq(assessments.classSubjectId, classSubjects.id))
            .innerJoin(subjects, eq(classSubjects.subjectId, subjects.id))
            .where(and(inArray(classSubjects.classId, visibleClassIds), eq(assessments.termId, selectedTerm.id)))
        : [];

    const subjMap = new Map<string, { name: string; color: string; scores: number[] }>();
    for (const g of subjectGradeRows) {
      if (g.isAbsent || g.score === null || g.score === '') continue;
      const num = Number(g.score);
      const max = Number(g.maxScore) || 20;
      if (!Number.isFinite(num) || max <= 0) continue;
      const entry = subjMap.get(g.subjectName) ?? { name: g.subjectName, color: g.subjectColor || '#1e4ed8', scores: [] };
      entry.scores.push((num / max) * 20);
      subjMap.set(g.subjectName, entry);
    }

    const averagesBySubject = Array.from(subjMap.values())
      .map((s) => ({
        subjectName: s.name,
        color: s.color,
        average: round2(s.scores.reduce((sum, v) => sum + v, 0) / s.scores.length),
        gradesCount: s.scores.length,
      }))
      .sort((a, b) => b.average - a.average);

    // Performance trends across terms of selected year
    const termTrends = [];
    for (const t of allTerms) {
      const tCards =
        visibleClassIds.length > 0
          ? await db
              .select({ generalAverage: reportCards.generalAverage })
              .from(reportCards)
              .where(and(inArray(reportCards.classId, visibleClassIds), eq(reportCards.termId, t.id)))
          : [];
      const vals = tCards.map((c) => Number(c.generalAverage)).filter((n) => Number.isFinite(n));
      termTrends.push({
        termId: t.id,
        termName: t.name,
        average: vals.length > 0 ? round2(vals.reduce((s, v) => s + v, 0) / vals.length) : null,
        passRatePct: vals.length > 0 ? round2((vals.filter((v) => v >= 10).length / vals.length) * 100) : null,
      });
    }

    rankedStudents.sort((a, b) => b.average - a.average);

    res.json({
      academicYears: allYears.map((y) => ({ id: y.id, name: y.name, status: y.status })),
      selectedYear: selectedYear ? { id: selectedYear.id, name: selectedYear.name } : null,
      terms: allTerms.map((t) => ({ id: t.id, name: t.name, isCurrent: t.isCurrent })),
      selectedTerm: selectedTerm ? { id: selectedTerm.id, name: selectedTerm.name } : null,
      kpis: {
        totalStudents: activeEnrollments.length,
        maleCount,
        femaleCount,
        classesCount: visibleClasses.length,
        overallAverage: validAvgs.length > 0 ? round2(validAvgs.reduce((s, v) => s + v, 0) / validAvgs.length) : null,
        passRatePct: validAvgs.length > 0 ? round2((validAvgs.filter((v) => v >= 10).length / validAvgs.length) * 100) : null,
        attendanceRatePct,
        totalAbsences: attTotals.ABSENT + attTotals.EXCUSED,
        totalLates: attTotals.LATE,
      },
      headcountByClass: byClassHeadcount,
      headcountByLevel: Array.from(levelMap.values()),
      headcountBySeries: Array.from(seriesMap.entries()).map(([label, count]) => ({ label, count })),
      evolutionByYear,
      attendanceTotals: attTotals,
      attendanceTrend: Array.from(attByDate.values()).sort((a, b) => a.date.localeCompare(b.date)).slice(-20),
      averagesByClass,
      averagesBySubject,
      termTrends,
      scoreDistribution: distribution.map(({ range, count }) => ({ range, count })),
      topStudents: rankedStudents.slice(0, 10),
    });
  } catch (error) {
    next(error);
  }
});
