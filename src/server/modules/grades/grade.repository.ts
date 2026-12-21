import { and, asc, count, desc, eq, inArray, isNull } from 'drizzle-orm';
import { db } from '../../../db/index.ts';
import {
  academicYears,
  assessmentGroups,
  assessments,
  classes,
  classSubjects,
  enrollments,
  grades,
  levels,
  series,
  students,
  subjects,
  teachers,
  terms,
} from '../../../db/schema.ts';
import type {
  AssessmentGroupItem,
  AssessmentItem,
  AssessmentType,
} from './grade.types.ts';

export interface RawAssessmentContext {
  id: number;
  groupId: number | null;
  classSubjectId: number;
  classId: number;
  className: string;
  levelName: string;
  subjectId: number;
  subjectCode: string;
  subjectName: string;
  subjectCoefficient: number;
  teacherId: number | null;
  teacherFullName: string | null;
  termId: number;
  termName: string;
  academicYearId: number;
  academicYearName: string;
  academicYearStatus: string;
  title: string;
  assessmentType: AssessmentType;
  assessmentDate: string;
  maxScore: number;
  weight: number;
  description: string;
  isPublished: boolean;
  createdAt: string;
  updatedAt: string;
}

export async function findTeacherByUserId(userId: number): Promise<{ id: number } | null> {
  const rows = await db
    .select({ id: teachers.id })
    .from(teachers)
    .where(eq(teachers.userId, userId))
    .limit(1);
  return rows[0] ?? null;
}

export async function findClassSubjectContext(classSubjectId: number) {
  const rows = await db
    .select({
      id: classSubjects.id,
      classId: classSubjects.classId,
      teacherId: classSubjects.teacherId,
      coefficient: classSubjects.coefficient,
      className: classes.name,
      academicYearId: classes.academicYearId,
      academicYearStatus: academicYears.status,
      subjectName: subjects.name,
    })
    .from(classSubjects)
    .innerJoin(classes, eq(classSubjects.classId, classes.id))
    .innerJoin(academicYears, eq(classes.academicYearId, academicYears.id))
    .innerJoin(subjects, eq(classSubjects.subjectId, subjects.id))
    .where(eq(classSubjects.id, classSubjectId))
    .limit(1);

  return rows[0] ?? null;
}

export async function findAssessmentById(id: number): Promise<RawAssessmentContext | null> {
  try {
    const rows = await db
      .select({
        a: assessments,
        cs: classSubjects,
        cls: classes,
        lvl: levels,
        sub: subjects,
        tchrFirst: teachers.firstName,
        tchrLast: teachers.lastName,
        trm: terms,
        ay: academicYears,
      })
      .from(assessments)
      .innerJoin(classSubjects, eq(assessments.classSubjectId, classSubjects.id))
      .innerJoin(classes, eq(classSubjects.classId, classes.id))
      .innerJoin(levels, eq(classes.levelId, levels.id))
      .innerJoin(subjects, eq(classSubjects.subjectId, subjects.id))
      .leftJoin(teachers, eq(classSubjects.teacherId, teachers.id))
      .innerJoin(terms, eq(assessments.termId, terms.id))
      .innerJoin(academicYears, eq(classes.academicYearId, academicYears.id))
      .where(eq(assessments.id, id))
      .limit(1);

    const r = rows[0];
    if (!r) return null;

    return {
      id: r.a.id,
      groupId: r.a.groupId ?? null,
      classSubjectId: r.a.classSubjectId,
      classId: r.cls.id,
      className: r.cls.name,
      levelName: r.lvl.name,
      subjectId: r.sub.id,
      subjectCode: r.sub.code,
      subjectName: r.sub.name,
      subjectCoefficient: Number(r.cs.coefficient),
      teacherId: r.cs.teacherId,
      teacherFullName:
        r.tchrFirst && r.tchrLast ? `${r.tchrLast} ${r.tchrFirst}` : null,
      termId: r.trm.id,
      termName: r.trm.name,
      academicYearId: r.ay.id,
      academicYearName: r.ay.name,
      academicYearStatus: r.ay.status,
      title: r.a.title,
      assessmentType: r.a.assessmentType as AssessmentType,
      assessmentDate: r.a.assessmentDate,
      maxScore: Number(r.a.maxScore),
      weight: Number(r.a.weight),
      description: r.a.description,
      isPublished: r.a.isPublished,
      createdAt: r.a.createdAt.toISOString(),
      updatedAt: r.a.updatedAt.toISOString(),
    };
  } catch (error) {
    console.error('Database query failed in findAssessmentById:', error);
    throw new Error('Impossible de récupérer l’évaluation.', { cause: error });
  }
}

export async function findAssessmentsWithStats(filters: {
  classId?: number;
  termId?: number;
  classSubjectId?: number;
  restrictTeacherId?: number;
}): Promise<AssessmentItem[]> {
  try {
    const conditions = [];
    if (filters.classId) conditions.push(eq(classSubjects.classId, filters.classId));
    if (filters.termId) conditions.push(eq(assessments.termId, filters.termId));
    if (filters.classSubjectId) {
      conditions.push(eq(assessments.classSubjectId, filters.classSubjectId));
    }
    if (filters.restrictTeacherId !== undefined) {
      conditions.push(eq(classSubjects.teacherId, filters.restrictTeacherId));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const rows = await db
      .select({
        a: assessments,
        cs: classSubjects,
        cls: classes,
        sub: subjects,
        tchrFirst: teachers.firstName,
        tchrLast: teachers.lastName,
        trm: terms,
        ay: academicYears,
      })
      .from(assessments)
      .innerJoin(classSubjects, eq(assessments.classSubjectId, classSubjects.id))
      .innerJoin(classes, eq(classSubjects.classId, classes.id))
      .innerJoin(subjects, eq(classSubjects.subjectId, subjects.id))
      .leftJoin(teachers, eq(classSubjects.teacherId, teachers.id))
      .innerJoin(terms, eq(assessments.termId, terms.id))
      .innerJoin(academicYears, eq(classes.academicYearId, academicYears.id))
      .where(whereClause)
      .orderBy(desc(assessments.assessmentDate), desc(assessments.id));

    if (rows.length === 0) return [];

    const assessmentIds = rows.map((r) => r.a.id);
    const classIds = Array.from(new Set(rows.map((r) => r.cls.id)));

    const [gradeRows, enrollmentRows] = await Promise.all([
      db
        .select({
          assessmentId: grades.assessmentId,
          score: grades.score,
          isAbsent: grades.isAbsent,
        })
        .from(grades)
        .where(inArray(grades.assessmentId, assessmentIds)),
      db
        .select({
          classId: enrollments.classId,
          studentId: enrollments.studentId,
        })
        .from(enrollments)
        .where(
          and(inArray(enrollments.classId, classIds), eq(enrollments.status, 'ACTIVE'))
        ),
    ]);

    const enrolledByClass = new Map<number, number>();
    for (const en of enrollmentRows) {
      enrolledByClass.set(en.classId, (enrolledByClass.get(en.classId) ?? 0) + 1);
    }

    const gradesByAssessment = new Map<
      number,
      Array<{ score: number | null; isAbsent: boolean }>
    >();
    for (const g of gradeRows) {
      const list = gradesByAssessment.get(g.assessmentId) ?? [];
      list.push({
        score: g.score !== null ? Number(g.score) : null,
        isAbsent: g.isAbsent,
      });
      gradesByAssessment.set(g.assessmentId, list);
    }

    return rows.map((r) => {
      const gList = gradesByAssessment.get(r.a.id) ?? [];
      const maxScore = Number(r.a.maxScore);
      let gradedCount = 0;
      let absentCount = 0;
      let sumOn20 = 0;

      for (const g of gList) {
        if (g.isAbsent) {
          absentCount += 1;
        } else if (g.score !== null) {
          gradedCount += 1;
          sumOn20 += (g.score / maxScore) * 20;
        }
      }

      return {
        id: r.a.id,
        groupId: r.a.groupId ?? null,
        classSubjectId: r.a.classSubjectId,
        classId: r.cls.id,
        className: r.cls.name,
        subjectId: r.sub.id,
        subjectCode: r.sub.code,
        subjectName: r.sub.name,
        subjectCoefficient: Number(r.cs.coefficient),
        teacherId: r.cs.teacherId,
        teacherFullName:
          r.tchrFirst && r.tchrLast ? `${r.tchrLast} ${r.tchrFirst}` : null,
        termId: r.trm.id,
        termName: r.trm.name,
        academicYearId: r.ay.id,
        academicYearName: r.ay.name,
        academicYearStatus: r.ay.status,
        title: r.a.title,
        assessmentType: r.a.assessmentType as AssessmentType,
        assessmentDate: r.a.assessmentDate,
        maxScore,
        weight: Number(r.a.weight),
        description: r.a.description,
        isPublished: r.a.isPublished,
        gradedCount,
        absentCount,
        enrolledCount: enrolledByClass.get(r.cls.id) ?? 0,
        averageOn20:
          gradedCount > 0 ? Math.round((sumOn20 / gradedCount) * 100) / 100 : null,
        createdAt: r.a.createdAt.toISOString(),
        updatedAt: r.a.updatedAt.toISOString(),
      };
    });
  } catch (error) {
    console.error('Database query failed in findAssessmentsWithStats:', error);
    throw new Error('Impossible de charger les évaluations.', { cause: error });
  }
}

export async function insertAssessmentRecord(input: {
  classSubjectId: number;
  termId: number;
  title: string;
  assessmentType: AssessmentType;
  assessmentDate: string;
  maxScore: number;
  weight: number;
  description: string;
  isPublished: boolean;
  createdByUserId: number;
}): Promise<number> {
  const inserted = await db
    .insert(assessments)
    .values({
      classSubjectId: input.classSubjectId,
      termId: input.termId,
      title: input.title,
      assessmentType: input.assessmentType,
      assessmentDate: input.assessmentDate,
      maxScore: input.maxScore.toFixed(2),
      weight: input.weight.toFixed(2),
      description: input.description,
      isPublished: input.isPublished,
      createdByUserId: input.createdByUserId,
    })
    .returning({ id: assessments.id });

  return inserted[0].id;
}

export async function updateAssessmentRecord(
  id: number,
  updates: Partial<{
    title: string;
    assessmentType: AssessmentType;
    assessmentDate: string;
    maxScore: number;
    weight: number;
    description: string;
    isPublished: boolean;
  }>
): Promise<void> {
  await db
    .update(assessments)
    .set({
      ...(updates.title !== undefined ? { title: updates.title } : {}),
      ...(updates.assessmentType !== undefined
        ? { assessmentType: updates.assessmentType }
        : {}),
      ...(updates.assessmentDate !== undefined
        ? { assessmentDate: updates.assessmentDate }
        : {}),
      ...(updates.maxScore !== undefined
        ? { maxScore: updates.maxScore.toFixed(2) }
        : {}),
      ...(updates.weight !== undefined ? { weight: updates.weight.toFixed(2) } : {}),
      ...(updates.description !== undefined ? { description: updates.description } : {}),
      ...(updates.isPublished !== undefined ? { isPublished: updates.isPublished } : {}),
      updatedAt: new Date(),
    })
    .where(eq(assessments.id, id));
}

export async function deleteAssessmentRecord(id: number): Promise<void> {
  await db.delete(assessments).where(eq(assessments.id, id));
}

export async function findActiveStudentsInClass(classId: number) {
  return db
    .select({
      studentId: students.id,
      matricule: students.matricule,
      firstName: students.firstName,
      lastName: students.lastName,
    })
    .from(enrollments)
    .innerJoin(students, eq(enrollments.studentId, students.id))
    .where(and(eq(enrollments.classId, classId), eq(enrollments.status, 'ACTIVE')))
    .orderBy(asc(students.lastName), asc(students.firstName));
}

export async function findGradesByAssessmentId(assessmentId: number) {
  return db
    .select()
    .from(grades)
    .where(eq(grades.assessmentId, assessmentId));
}

export async function upsertBulkGrades(params: {
  assessmentId: number;
  gradedByUserId: number;
  entries: Array<{
    studentId: number;
    score: number | null;
    isAbsent: boolean;
    comment: string;
  }>;
}): Promise<number> {
  await db.transaction(async (tx) => {
    for (const entry of params.entries) {
      const normalizedScore =
        entry.isAbsent || entry.score === null ? null : entry.score.toFixed(2);
      await tx
        .insert(grades)
        .values({
          assessmentId: params.assessmentId,
          studentId: entry.studentId,
          score: normalizedScore,
          isAbsent: entry.isAbsent,
          comment: entry.comment,
          gradedByUserId: params.gradedByUserId,
        })
        .onConflictDoUpdate({
          target: [grades.assessmentId, grades.studentId],
          set: {
            score: normalizedScore,
            isAbsent: entry.isAbsent,
            comment: entry.comment,
            gradedByUserId: params.gradedByUserId,
            updatedAt: new Date(),
          },
        });
    }
  });
  return params.entries.length;
}

export async function findClassAssessmentsAndGradesForTerm(
  classId: number,
  termId: number,
  publishedOnly = false
) {
  const conditions = [eq(classSubjects.classId, classId), eq(assessments.termId, termId)];
  if (publishedOnly) {
    conditions.push(eq(assessments.isPublished, true));
  }

  const assessmentRows = await db
    .select({
      id: assessments.id,
      classSubjectId: assessments.classSubjectId,
      title: assessments.title,
      assessmentType: assessments.assessmentType,
      assessmentDate: assessments.assessmentDate,
      maxScore: assessments.maxScore,
      weight: assessments.weight,
      isPublished: assessments.isPublished,
    })
    .from(assessments)
    .innerJoin(classSubjects, eq(assessments.classSubjectId, classSubjects.id))
    .where(and(...conditions))
    .orderBy(asc(assessments.assessmentDate), asc(assessments.id));

  if (assessmentRows.length === 0) {
    return { assessments: [], grades: [] };
  }

  const ids = assessmentRows.map((a) => a.id);
  const gradeRows = await db
    .select()
    .from(grades)
    .where(inArray(grades.assessmentId, ids));

  return { assessments: assessmentRows, grades: gradeRows };
}

export async function findClassesAnalyticsSourceData(
  academicYearId: number,
  termId: number
) {
  try {
    const openClasses = await db
      .select({
        classId: classes.id,
        className: classes.name,
        levelName: levels.name,
      })
      .from(classes)
      .innerJoin(levels, eq(classes.levelId, levels.id))
      .where(and(eq(classes.academicYearId, academicYearId), eq(classes.isArchived, false)))
      .orderBy(asc(levels.orderIndex), asc(classes.name));

    if (openClasses.length === 0) {
      return {
        classes: [],
        enrollments: [],
        classSubjects: [],
        assessments: [],
        grades: [],
      };
    }

    const classIds = openClasses.map((c) => c.classId);

    const [enrollmentRows, classSubjectRows] = await Promise.all([
      db
        .select({
          classId: enrollments.classId,
          studentId: enrollments.studentId,
        })
        .from(enrollments)
        .innerJoin(students, eq(enrollments.studentId, students.id))
        .where(
          and(
            inArray(enrollments.classId, classIds),
            eq(enrollments.status, 'ACTIVE'),
            eq(students.isArchived, false)
          )
        ),
      db
        .select({
          id: classSubjects.id,
          classId: classSubjects.classId,
          coefficient: classSubjects.coefficient,
        })
        .from(classSubjects)
        .where(inArray(classSubjects.classId, classIds)),
    ]);

    const classSubjectIds = classSubjectRows.map((cs) => cs.id);
    const assessmentRows =
      classSubjectIds.length > 0
        ? await db
            .select({
              id: assessments.id,
              classSubjectId: assessments.classSubjectId,
              maxScore: assessments.maxScore,
              weight: assessments.weight,
            })
            .from(assessments)
            .where(
              and(
                inArray(assessments.classSubjectId, classSubjectIds),
                eq(assessments.termId, termId)
              )
            )
        : [];

    const assessmentIds = assessmentRows.map((a) => a.id);
    const gradeRows =
      assessmentIds.length > 0
        ? await db
            .select({
              assessmentId: grades.assessmentId,
              studentId: grades.studentId,
              score: grades.score,
              isAbsent: grades.isAbsent,
            })
            .from(grades)
            .where(inArray(grades.assessmentId, assessmentIds))
        : [];

    return {
      classes: openClasses,
      enrollments: enrollmentRows,
      classSubjects: classSubjectRows.map((cs) => ({
        id: cs.id,
        classId: cs.classId,
        coefficient: Number(cs.coefficient),
      })),
      assessments: assessmentRows.map((a) => ({
        id: a.id,
        classSubjectId: a.classSubjectId,
        maxScore: Number(a.maxScore),
        weight: Number(a.weight),
      })),
      grades: gradeRows.map((g) => ({
        assessmentId: g.assessmentId,
        studentId: g.studentId,
        score: g.score !== null ? Number(g.score) : null,
        isAbsent: g.isAbsent,
      })),
    };
  } catch (error) {
    console.error('Database query failed in findClassesAnalyticsSourceData:', error);
    throw new Error('Impossible de calculer les moyennes générales par classe.', {
      cause: error,
    });
  }
}

export async function findAssessmentGroupRawById(groupId: number) {
  const rows = await db
    .select({
      g: assessmentGroups,
      ayName: academicYears.name,
      ayStatus: academicYears.status,
      trmName: terms.name,
      lvlName: levels.name,
      serName: series.name,
    })
    .from(assessmentGroups)
    .innerJoin(academicYears, eq(assessmentGroups.academicYearId, academicYears.id))
    .innerJoin(terms, eq(assessmentGroups.termId, terms.id))
    .innerJoin(levels, eq(assessmentGroups.levelId, levels.id))
    .leftJoin(series, eq(assessmentGroups.seriesId, series.id))
    .where(eq(assessmentGroups.id, groupId))
    .limit(1);

  return rows[0] ?? null;
}

export async function findAssessmentGroupsWithStats(filters: {
  classId: number;
  academicYearId: number;
  levelId: number;
  seriesId: number | null;
  termId?: number;
  cohortClassNames: string[];
}): Promise<AssessmentGroupItem[]> {
  const conditions = [
    eq(assessmentGroups.academicYearId, filters.academicYearId),
    eq(assessmentGroups.levelId, filters.levelId),
    filters.seriesId !== null
      ? eq(assessmentGroups.seriesId, filters.seriesId)
      : isNull(assessmentGroups.seriesId),
  ];
  if (filters.termId) {
    conditions.push(eq(assessmentGroups.termId, filters.termId));
  }

  const groupRows = await db
    .select({
      g: assessmentGroups,
      ayName: academicYears.name,
      ayStatus: academicYears.status,
      trmName: terms.name,
      lvlName: levels.name,
      serName: series.name,
    })
    .from(assessmentGroups)
    .innerJoin(academicYears, eq(assessmentGroups.academicYearId, academicYears.id))
    .innerJoin(terms, eq(assessmentGroups.termId, terms.id))
    .innerJoin(levels, eq(assessmentGroups.levelId, levels.id))
    .leftJoin(series, eq(assessmentGroups.seriesId, series.id))
    .where(and(...conditions))
    .orderBy(desc(assessmentGroups.assessmentDate), desc(assessmentGroups.id));

  if (groupRows.length === 0) return [];

  const classAssessments = await findAssessmentsWithStats({
    classId: filters.classId,
    termId: filters.termId,
  });

  const membersByGroup = new Map<number, AssessmentItem[]>();
  for (const a of classAssessments) {
    if (!a.groupId) continue;
    const arr = membersByGroup.get(a.groupId) ?? [];
    arr.push(a);
    membersByGroup.set(a.groupId, arr);
  }

  return groupRows.map((row) => {
    const members = (membersByGroup.get(row.g.id) ?? []).sort((a, b) =>
      a.subjectName.localeCompare(b.subjectName, 'fr')
    );
    const totalGradedCount = members.reduce((acc, m) => acc + m.gradedCount + m.absentCount, 0);
    const totalExpectedCount = members.reduce((acc, m) => acc + m.enrolledCount, 0);
    const cohortLabel = row.serName
      ? `${row.lvlName} — Série ${row.serName}`
      : row.lvlName;

    return {
      id: row.g.id,
      academicYearId: row.g.academicYearId,
      academicYearName: row.ayName,
      academicYearStatus: row.ayStatus,
      termId: row.g.termId,
      termName: row.trmName,
      levelId: row.g.levelId,
      levelName: row.lvlName,
      seriesId: row.g.seriesId ?? null,
      seriesName: row.serName ?? null,
      cohortLabel,
      cohortClassCount: Math.max(1, filters.cohortClassNames.length),
      cohortClassNames: filters.cohortClassNames,
      title: row.g.title,
      assessmentType: row.g.assessmentType as AssessmentType,
      assessmentDate: row.g.assessmentDate,
      maxScore: Number(row.g.maxScore),
      weight: Number(row.g.weight),
      description: row.g.description,
      isPublished: row.g.isPublished,
      subjectsCount: members.length,
      totalGradedCount,
      totalExpectedCount,
      memberAssessments: members,
      createdAt: row.g.createdAt.toISOString(),
      updatedAt: row.g.updatedAt.toISOString(),
    };
  });
}

export async function createAssessmentGroupWithMembers(params: {
  academicYearId: number;
  termId: number;
  levelId: number;
  seriesId: number | null;
  title: string;
  assessmentType: AssessmentType;
  assessmentDate: string;
  maxScore: number;
  weight: number;
  description: string;
  isPublished: boolean;
  createdByUserId: number;
  cohortClassIds: number[];
  subjects: Array<{
    subjectId: number;
    assessmentDate: string;
    maxScore: number;
    weight: number;
  }>;
}): Promise<{ groupId: number; createdAssessmentsCount: number }> {
  return db.transaction(async (tx) => {
    const [insertedGroup] = await tx
      .insert(assessmentGroups)
      .values({
        academicYearId: params.academicYearId,
        termId: params.termId,
        levelId: params.levelId,
        seriesId: params.seriesId,
        title: params.title,
        assessmentType: params.assessmentType,
        assessmentDate: params.assessmentDate,
        maxScore: params.maxScore.toFixed(2),
        weight: params.weight.toFixed(2),
        description: params.description,
        isPublished: params.isPublished,
        createdByUserId: params.createdByUserId,
      })
      .returning({ id: assessmentGroups.id });

    const subjectIds = params.subjects.map((s) => s.subjectId);
    const csRows = await tx
      .select({
        id: classSubjects.id,
        classId: classSubjects.classId,
        subjectId: classSubjects.subjectId,
      })
      .from(classSubjects)
      .where(
        and(
          inArray(classSubjects.classId, params.cohortClassIds),
          inArray(classSubjects.subjectId, subjectIds)
        )
      );

    const specBySubject = new Map(params.subjects.map((s) => [s.subjectId, s]));
    const rowsToInsert = [];
    for (const cs of csRows) {
      const spec = specBySubject.get(cs.subjectId);
      if (!spec) continue;
      rowsToInsert.push({
        groupId: insertedGroup.id,
        classSubjectId: cs.id,
        termId: params.termId,
        title: params.title,
        assessmentType: params.assessmentType,
        assessmentDate: spec.assessmentDate,
        maxScore: spec.maxScore.toFixed(2),
        weight: spec.weight.toFixed(2),
        description: params.description,
        isPublished: params.isPublished,
        createdByUserId: params.createdByUserId,
      });
    }

    if (rowsToInsert.length > 0) {
      await tx.insert(assessments).values(rowsToInsert);
    }

    return {
      groupId: insertedGroup.id,
      createdAssessmentsCount: rowsToInsert.length,
    };
  });
}

export async function findGroupMemberAssessments(groupId: number) {
  return db
    .select({
      id: assessments.id,
      classSubjectId: assessments.classSubjectId,
      classId: classSubjects.classId,
      subjectId: classSubjects.subjectId,
    })
    .from(assessments)
    .innerJoin(classSubjects, eq(assessments.classSubjectId, classSubjects.id))
    .where(eq(assessments.groupId, groupId));
}

export async function countGradesByAssessmentIds(assessmentIds: number[]): Promise<number> {
  if (assessmentIds.length === 0) return 0;
  const rows = await db
    .select({ value: count() })
    .from(grades)
    .where(inArray(grades.assessmentId, assessmentIds));
  return Number(rows[0]?.value ?? 0);
}

export async function updateAssessmentGroupWithMembers(params: {
  groupId: number;
  termId: number;
  title: string;
  assessmentType: AssessmentType;
  assessmentDate: string;
  maxScore: number;
  weight: number;
  description: string;
  isPublished: boolean;
  actorUserId: number;
  cohortClassIds: number[];
  subjects?: Array<{
    subjectId: number;
    assessmentDate: string;
    maxScore: number;
    weight: number;
  }>;
  removedAssessmentIds: number[];
}): Promise<void> {
  await db.transaction(async (tx) => {
    await tx
      .update(assessmentGroups)
      .set({
        title: params.title,
        assessmentType: params.assessmentType,
        assessmentDate: params.assessmentDate,
        maxScore: params.maxScore.toFixed(2),
        weight: params.weight.toFixed(2),
        description: params.description,
        isPublished: params.isPublished,
        updatedAt: new Date(),
      })
      .where(eq(assessmentGroups.id, params.groupId));

    if (params.removedAssessmentIds.length > 0) {
      await tx
        .delete(assessments)
        .where(inArray(assessments.id, params.removedAssessmentIds));
    }

    if (!params.subjects) {
      await tx
        .update(assessments)
        .set({
          title: params.title,
          assessmentType: params.assessmentType,
          assessmentDate: params.assessmentDate,
          maxScore: params.maxScore.toFixed(2),
          weight: params.weight.toFixed(2),
          description: params.description,
          isPublished: params.isPublished,
          updatedAt: new Date(),
        })
        .where(eq(assessments.groupId, params.groupId));
      return;
    }

    const existingRows = await tx
      .select({
        id: assessments.id,
        classSubjectId: assessments.classSubjectId,
        subjectId: classSubjects.subjectId,
      })
      .from(assessments)
      .innerJoin(classSubjects, eq(assessments.classSubjectId, classSubjects.id))
      .where(eq(assessments.groupId, params.groupId));

    const existingByCsId = new Map(existingRows.map((r) => [r.classSubjectId, r]));
    const subjectIds = params.subjects.map((s) => s.subjectId);
    const specBySubject = new Map(params.subjects.map((s) => [s.subjectId, s]));

    const csRows = await tx
      .select({
        id: classSubjects.id,
        classId: classSubjects.classId,
        subjectId: classSubjects.subjectId,
      })
      .from(classSubjects)
      .where(
        and(
          inArray(classSubjects.classId, params.cohortClassIds),
          inArray(classSubjects.subjectId, subjectIds)
        )
      );

    const toInsert = [];
    for (const cs of csRows) {
      const spec = specBySubject.get(cs.subjectId);
      if (!spec) continue;
      const existing = existingByCsId.get(cs.id);
      if (existing) {
        await tx
          .update(assessments)
          .set({
            title: params.title,
            assessmentType: params.assessmentType,
            assessmentDate: spec.assessmentDate,
            maxScore: spec.maxScore.toFixed(2),
            weight: spec.weight.toFixed(2),
            description: params.description,
            isPublished: params.isPublished,
            updatedAt: new Date(),
          })
          .where(eq(assessments.id, existing.id));
      } else {
        toInsert.push({
          groupId: params.groupId,
          classSubjectId: cs.id,
          termId: params.termId,
          title: params.title,
          assessmentType: params.assessmentType,
          assessmentDate: spec.assessmentDate,
          maxScore: spec.maxScore.toFixed(2),
          weight: spec.weight.toFixed(2),
          description: params.description,
          isPublished: params.isPublished,
          createdByUserId: params.actorUserId,
        });
      }
    }

    if (toInsert.length > 0) {
      await tx.insert(assessments).values(toInsert);
    }
  });
}

export async function deleteAssessmentGroupRecord(groupId: number): Promise<void> {
  await db.transaction(async (tx) => {
    const memberRows = await tx
      .select({ id: assessments.id })
      .from(assessments)
      .where(eq(assessments.groupId, groupId));
    const memberIds = memberRows.map((r) => r.id);
    if (memberIds.length > 0) {
      await tx.delete(grades).where(inArray(grades.assessmentId, memberIds));
      await tx.delete(assessments).where(eq(assessments.groupId, groupId));
    }
    await tx.delete(assessmentGroups).where(eq(assessmentGroups.id, groupId));
  });
}

export async function inheritCohortCurriculumAndAssessmentsForNewClass(params: {
  newClassId: number;
  academicYearId: number;
  levelId: number;
  seriesId: number | null;
  actorUserId: number;
}): Promise<{ inheritedSubjectsCount: number; inheritedAssessmentsCount: number }> {
  return db.transaction(async (tx) => {
    const siblings = await tx
      .select({ id: classes.id })
      .from(classes)
      .where(
        and(
          eq(classes.academicYearId, params.academicYearId),
          eq(classes.levelId, params.levelId),
          params.seriesId !== null
            ? eq(classes.seriesId, params.seriesId)
            : isNull(classes.seriesId),
          eq(classes.isArchived, false)
        )
      )
      .orderBy(asc(classes.id));

    const sourceSibling = siblings.find((s) => s.id !== params.newClassId);
    if (!sourceSibling) {
      return { inheritedSubjectsCount: 0, inheritedAssessmentsCount: 0 };
    }

    const sourceSubjects = await tx
      .select({
        csId: classSubjects.id,
        subjectId: classSubjects.subjectId,
        coefficient: classSubjects.coefficient,
        weeklyHours: classSubjects.weeklyHours,
        isOptional: classSubjects.isOptional,
      })
      .from(classSubjects)
      .innerJoin(subjects, eq(classSubjects.subjectId, subjects.id))
      .where(
        and(
          eq(classSubjects.classId, sourceSibling.id),
          eq(subjects.isActive, true)
        )
      );

    let inheritedSubjectsCount = 0;
    const newCsIdBySubject = new Map<number, number>();
    for (const src of sourceSubjects) {
      const inserted = await tx
        .insert(classSubjects)
        .values({
          classId: params.newClassId,
          subjectId: src.subjectId,
          teacherId: null,
          coefficient: src.coefficient,
          weeklyHours: src.weeklyHours,
          isOptional: src.isOptional,
        })
        .onConflictDoNothing({
          target: [classSubjects.classId, classSubjects.subjectId],
        })
        .returning({ id: classSubjects.id });
      if (inserted[0]) {
        newCsIdBySubject.set(src.subjectId, inserted[0].id);
        inheritedSubjectsCount += 1;
      }
    }

    const sourceGroupAssessments = await tx
      .select({
        groupId: assessments.groupId,
        subjectId: classSubjects.subjectId,
        termId: assessments.termId,
        title: assessments.title,
        assessmentType: assessments.assessmentType,
        assessmentDate: assessments.assessmentDate,
        maxScore: assessments.maxScore,
        weight: assessments.weight,
        description: assessments.description,
        isPublished: assessments.isPublished,
      })
      .from(assessments)
      .innerJoin(classSubjects, eq(assessments.classSubjectId, classSubjects.id))
      .where(eq(classSubjects.classId, sourceSibling.id));

    const toInsertAssessments = [];
    for (const sa of sourceGroupAssessments) {
      if (!sa.groupId) continue;
      const newCsId = newCsIdBySubject.get(sa.subjectId);
      if (!newCsId) continue;
      toInsertAssessments.push({
        groupId: sa.groupId,
        classSubjectId: newCsId,
        termId: sa.termId,
        title: sa.title,
        assessmentType: sa.assessmentType,
        assessmentDate: sa.assessmentDate,
        maxScore: sa.maxScore,
        weight: sa.weight,
        description: sa.description,
        isPublished: sa.isPublished,
        createdByUserId: params.actorUserId,
      });
    }

    if (toInsertAssessments.length > 0) {
      await tx.insert(assessments).values(toInsertAssessments);
    }

    return {
      inheritedSubjectsCount,
      inheritedAssessmentsCount: toInsertAssessments.length,
    };
  });
}
