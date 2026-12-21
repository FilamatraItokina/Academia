import { asc, count, desc, eq, inArray, or } from 'drizzle-orm';
import { db } from '../../../db/index.ts';
import {
  academicYears,
  assessments,
  classes,
  classSubjects,
  enrollments,
  grades,
  reportCards,
  reportCardSubjectRemarks,
  schoolEvents,
  studentAttendances,
  terms,
  timetableSlots,
} from '../../../db/schema.ts';
import type {
  AcademicYearItem,
  AcademicYearStats,
  AcademicYearStatus,
  TermItem,
  TermType,
} from './academic-year.types.ts';

function mapTermRow(row: typeof terms.$inferSelect): TermItem {
  return {
    id: row.id,
    academicYearId: row.academicYearId,
    name: row.name,
    termType: row.termType as TermType,
    orderIndex: row.orderIndex,
    startDate: row.startDate,
    endDate: row.endDate,
    isCurrent: row.isCurrent,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

async function hydrateAcademicYears(
  yearRows: Array<typeof academicYears.$inferSelect>
): Promise<AcademicYearItem[]> {
  if (yearRows.length === 0) return [];
  const yearIds = yearRows.map((y) => y.id);

  const [termRows, classCountRows, enrollCountRows, attendanceCountRows] = await Promise.all([
    db
      .select()
      .from(terms)
      .where(inArray(terms.academicYearId, yearIds))
      .orderBy(asc(terms.orderIndex)),
    db
      .select({ academicYearId: classes.academicYearId, value: count() })
      .from(classes)
      .where(inArray(classes.academicYearId, yearIds))
      .groupBy(classes.academicYearId),
    db
      .select({ academicYearId: enrollments.academicYearId, value: count() })
      .from(enrollments)
      .where(inArray(enrollments.academicYearId, yearIds))
      .groupBy(enrollments.academicYearId),
    db
      .select({ academicYearId: studentAttendances.academicYearId, value: count() })
      .from(studentAttendances)
      .where(inArray(studentAttendances.academicYearId, yearIds))
      .groupBy(studentAttendances.academicYearId),
  ]);

  const termIds = termRows.map((t) => t.id);
  const termToYearMap = new Map<number, number>(
    termRows.map((t) => [t.id, t.academicYearId])
  );

  const assessmentByYear = new Map<number, number>();
  const reportCardByYear = new Map<number, number>();

  if (termIds.length > 0) {
    const [assessRows, rcRows] = await Promise.all([
      db
        .select({ termId: assessments.termId, value: count() })
        .from(assessments)
        .where(inArray(assessments.termId, termIds))
        .groupBy(assessments.termId),
      db
        .select({ termId: reportCards.termId, value: count() })
        .from(reportCards)
        .where(inArray(reportCards.termId, termIds))
        .groupBy(reportCards.termId),
    ]);

    for (const r of assessRows) {
      const yId = termToYearMap.get(r.termId);
      if (yId !== undefined) {
        assessmentByYear.set(yId, (assessmentByYear.get(yId) ?? 0) + Number(r.value));
      }
    }
    for (const r of rcRows) {
      const yId = termToYearMap.get(r.termId);
      if (yId !== undefined) {
        reportCardByYear.set(yId, (reportCardByYear.get(yId) ?? 0) + Number(r.value));
      }
    }
  }

  const classesMap = new Map(classCountRows.map((r) => [r.academicYearId, Number(r.value)]));
  const enrollMap = new Map(enrollCountRows.map((r) => [r.academicYearId, Number(r.value)]));
  const attendanceMap = new Map(attendanceCountRows.map((r) => [r.academicYearId, Number(r.value)]));

  const termsByYear = new Map<number, TermItem[]>();
  for (const t of termRows) {
    const arr = termsByYear.get(t.academicYearId) ?? [];
    arr.push(mapTermRow(t));
    termsByYear.set(t.academicYearId, arr);
  }

  return yearRows.map((y) => {
    const stats: AcademicYearStats = {
      classesCount: classesMap.get(y.id) ?? 0,
      enrollmentsCount: enrollMap.get(y.id) ?? 0,
      assessmentsCount: assessmentByYear.get(y.id) ?? 0,
      reportCardsCount: reportCardByYear.get(y.id) ?? 0,
      attendanceCount: attendanceMap.get(y.id) ?? 0,
    };
    return {
      id: y.id,
      name: y.name,
      slogan: y.slogan,
      startDate: y.startDate,
      endDate: y.endDate,
      status: y.status as AcademicYearStatus,
      closedAt: y.closedAt,
      createdAt: y.createdAt,
      updatedAt: y.updatedAt,
      terms: termsByYear.get(y.id) ?? [],
      stats,
    };
  });
}

export async function findAllAcademicYears(): Promise<AcademicYearItem[]> {
  try {
    const rows = await db
      .select()
      .from(academicYears)
      .orderBy(desc(academicYears.startDate), desc(academicYears.id));
    return await hydrateAcademicYears(rows);
  } catch (error) {
    console.error('Database query failed in findAllAcademicYears:', error);
    throw new Error('Impossible de charger les années scolaires.', { cause: error });
  }
}

export async function findAcademicYearById(id: number): Promise<AcademicYearItem | null> {
  try {
    const rows = await db
      .select()
      .from(academicYears)
      .where(eq(academicYears.id, id))
      .limit(1);
    if (rows.length === 0) return null;
    const hydrated = await hydrateAcademicYears(rows);
    return hydrated[0] ?? null;
  } catch (error) {
    console.error('Database query failed in findAcademicYearById:', error);
    throw new Error('Impossible de récupérer l’année scolaire.', { cause: error });
  }
}

export async function findAcademicYearByName(name: string): Promise<AcademicYearItem | null> {
  try {
    const rows = await db
      .select()
      .from(academicYears)
      .where(eq(academicYears.name, name))
      .limit(1);
    if (rows.length === 0) return null;
    const hydrated = await hydrateAcademicYears(rows);
    return hydrated[0] ?? null;
  } catch (error) {
    console.error('Database query failed in findAcademicYearByName:', error);
    throw new Error('Impossible de vérifier le nom de l’année scolaire.', { cause: error });
  }
}

export async function createAcademicYearWithTerms(input: {
  name: string;
  slogan: string | null;
  startDate: string;
  endDate: string;
  initialTerms: Array<{
    name: string;
    termType: TermType;
    orderIndex: number;
    startDate: string;
    endDate: string;
    isCurrent: boolean;
  }>;
}): Promise<AcademicYearItem> {
  try {
    const createdId = await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(academicYears)
        .values({
          name: input.name,
          slogan: input.slogan,
          startDate: input.startDate,
          endDate: input.endDate,
          status: 'DRAFT',
        })
        .returning();

      const year = inserted[0];
      if (input.initialTerms.length > 0) {
        await tx.insert(terms).values(
          input.initialTerms.map((t) => ({
            academicYearId: year.id,
            name: t.name,
            termType: t.termType,
            orderIndex: t.orderIndex,
            startDate: t.startDate,
            endDate: t.endDate,
            isCurrent: t.isCurrent,
          }))
        );
      }
      return year.id;
    });

    const created = await findAcademicYearById(createdId);
    if (!created) throw new Error('Année scolaire créée introuvable.');
    return created;
  } catch (error) {
    console.error('Database query failed in createAcademicYearWithTerms:', error);
    throw new Error('Échec de la création de l’année scolaire.', { cause: error });
  }
}

export async function updateAcademicYearRecord(
  id: number,
  updates: { name?: string; slogan?: string | null; startDate?: string; endDate?: string }
): Promise<AcademicYearItem> {
  try {
    await db
      .update(academicYears)
      .set({
        ...(updates.name !== undefined ? { name: updates.name } : {}),
        ...(updates.slogan !== undefined ? { slogan: updates.slogan } : {}),
        ...(updates.startDate !== undefined ? { startDate: updates.startDate } : {}),
        ...(updates.endDate !== undefined ? { endDate: updates.endDate } : {}),
        updatedAt: new Date(),
      })
      .where(eq(academicYears.id, id));

    const updated = await findAcademicYearById(id);
    if (!updated) throw new Error('Année scolaire introuvable.');
    return updated;
  } catch (error) {
    console.error('Database query failed in updateAcademicYearRecord:', error);
    throw new Error('Échec de la mise à jour de l’année scolaire.', { cause: error });
  }
}

export async function activateAcademicYearTransaction(id: number): Promise<AcademicYearItem> {
  try {
    await db.transaction(async (tx) => {
      await tx
        .update(academicYears)
        .set({
          status: 'CLOSED',
          closedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(academicYears.status, 'ACTIVE'));

      await tx
        .update(academicYears)
        .set({
          status: 'ACTIVE',
          closedAt: null,
          updatedAt: new Date(),
        })
        .where(eq(academicYears.id, id));
    });

    const activated = await findAcademicYearById(id);
    if (!activated) throw new Error('Année scolaire introuvable.');
    return activated;
  } catch (error) {
    console.error('Database query failed in activateAcademicYearTransaction:', error);
    throw new Error('Échec de l’activation de l’année scolaire.', { cause: error });
  }
}

export async function reopenAcademicYearTransaction(
  id: number,
  targetStatus: 'DRAFT' | 'ACTIVE'
): Promise<AcademicYearItem> {
  try {
    await db.transaction(async (tx) => {
      if (targetStatus === 'ACTIVE') {
        const activeRows = await tx
          .select({ id: academicYears.id })
          .from(academicYears)
          .where(eq(academicYears.status, 'ACTIVE'));
        const activeIds = activeRows.map((r) => r.id);

        if (activeIds.length > 0) {
          await tx
            .update(academicYears)
            .set({
              status: 'CLOSED',
              closedAt: new Date(),
              updatedAt: new Date(),
            })
            .where(inArray(academicYears.id, activeIds));

          await tx
            .update(terms)
            .set({ isCurrent: false, updatedAt: new Date() })
            .where(inArray(terms.academicYearId, activeIds));
        }
      }

      await tx
        .update(academicYears)
        .set({
          status: targetStatus,
          closedAt: null,
          updatedAt: new Date(),
        })
        .where(eq(academicYears.id, id));
    });

    const reopened = await findAcademicYearById(id);
    if (!reopened) throw new Error('Année scolaire introuvable.');
    return reopened;
  } catch (error) {
    console.error('Database query failed in reopenAcademicYearTransaction:', error);
    throw new Error('Échec de la réouverture de l’année scolaire.', { cause: error });
  }
}

export async function closeAcademicYearRecord(id: number): Promise<AcademicYearItem> {
  try {
    await db.transaction(async (tx) => {
      await tx
        .update(academicYears)
        .set({
          status: 'CLOSED',
          closedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(academicYears.id, id));

      await tx
        .update(terms)
        .set({ isCurrent: false, updatedAt: new Date() })
        .where(eq(terms.academicYearId, id));
    });

    const closed = await findAcademicYearById(id);
    if (!closed) throw new Error('Année scolaire introuvable.');
    return closed;
  } catch (error) {
    console.error('Database query failed in closeAcademicYearRecord:', error);
    throw new Error('Échec de la clôture de l’année scolaire.', { cause: error });
  }
}

export async function deleteAcademicYearTransaction(id: number): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      const yearClasses = await tx
        .select({ id: classes.id })
        .from(classes)
        .where(eq(classes.academicYearId, id));
      const classIds = yearClasses.map((c) => c.id);

      const yearTerms = await tx
        .select({ id: terms.id })
        .from(terms)
        .where(eq(terms.academicYearId, id));
      const termIds = yearTerms.map((t) => t.id);

      const classSubjectsRows =
        classIds.length > 0
          ? await tx
              .select({ id: classSubjects.id })
              .from(classSubjects)
              .where(inArray(classSubjects.classId, classIds))
          : [];
      const classSubjectIds = classSubjectsRows.map((cs) => cs.id);

      const rcConditions = [];
      if (classIds.length > 0) rcConditions.push(inArray(reportCards.classId, classIds));
      if (termIds.length > 0) rcConditions.push(inArray(reportCards.termId, termIds));

      if (rcConditions.length > 0) {
        const rcRows = await tx
          .select({ id: reportCards.id })
          .from(reportCards)
          .where(or(...rcConditions));
        const rcIds = rcRows.map((r) => r.id);
        if (rcIds.length > 0) {
          await tx
            .delete(reportCardSubjectRemarks)
            .where(inArray(reportCardSubjectRemarks.reportCardId, rcIds));
          await tx.delete(reportCards).where(inArray(reportCards.id, rcIds));
        }
      }

      const assessConditions = [];
      if (termIds.length > 0) assessConditions.push(inArray(assessments.termId, termIds));
      if (classSubjectIds.length > 0) {
        assessConditions.push(inArray(assessments.classSubjectId, classSubjectIds));
      }

      if (assessConditions.length > 0) {
        const assessRows = await tx
          .select({ id: assessments.id })
          .from(assessments)
          .where(or(...assessConditions));
        const assessIds = assessRows.map((a) => a.id);
        if (assessIds.length > 0) {
          await tx.delete(grades).where(inArray(grades.assessmentId, assessIds));
          await tx.delete(assessments).where(inArray(assessments.id, assessIds));
        }
      }

      if (classSubjectIds.length > 0) {
        await tx
          .delete(timetableSlots)
          .where(inArray(timetableSlots.classSubjectId, classSubjectIds));
        await tx.delete(classSubjects).where(inArray(classSubjects.id, classSubjectIds));
      }

      await tx.delete(studentAttendances).where(eq(studentAttendances.academicYearId, id));
      await tx.delete(enrollments).where(eq(enrollments.academicYearId, id));

      if (classIds.length > 0) {
        await tx.delete(classes).where(inArray(classes.id, classIds));
      }

      await tx
        .update(schoolEvents)
        .set({ academicYearId: null, updatedAt: new Date() })
        .where(eq(schoolEvents.academicYearId, id));

      await tx.delete(terms).where(eq(terms.academicYearId, id));
      await tx.delete(academicYears).where(eq(academicYears.id, id));
    });
  } catch (error) {
    console.error('Database query failed in deleteAcademicYearTransaction:', error);
    throw new Error('Échec de la suppression de l’année scolaire.', { cause: error });
  }
}

export async function duplicateAcademicYearTransaction(input: {
  sourceYearId: number;
  name: string;
  slogan: string | null;
  startDate: string;
  endDate: string;
  initialTerms: Array<{
    name: string;
    termType: TermType;
    orderIndex: number;
    startDate: string;
    endDate: string;
    isCurrent: boolean;
  }>;
  copyClasses: boolean;
  copyCurriculum: boolean;
}): Promise<{ year: AcademicYearItem; copiedClassesCount: number; copiedSubjectsCount: number }> {
  try {
    let copiedClassesCount = 0;
    let copiedSubjectsCount = 0;

    const createdId = await db.transaction(async (tx) => {
      const [newYear] = await tx
        .insert(academicYears)
        .values({
          name: input.name,
          slogan: input.slogan,
          startDate: input.startDate,
          endDate: input.endDate,
          status: 'DRAFT',
        })
        .returning();

      if (input.initialTerms.length > 0) {
        await tx.insert(terms).values(
          input.initialTerms.map((t) => ({
            academicYearId: newYear.id,
            name: t.name,
            termType: t.termType,
            orderIndex: t.orderIndex,
            startDate: t.startDate,
            endDate: t.endDate,
            isCurrent: t.isCurrent,
          }))
        );
      }

      if (input.copyClasses) {
        const sourceClasses = await tx
          .select()
          .from(classes)
          .where(eq(classes.academicYearId, input.sourceYearId));

        const classIdMap = new Map<number, number>();
        for (const sc of sourceClasses) {
          if (sc.isArchived) continue;
          const [createdCls] = await tx
            .insert(classes)
            .values({
              name: sc.name,
              academicYearId: newYear.id,
              levelId: sc.levelId,
              seriesId: sc.seriesId,
              classroomId: sc.classroomId,
              capacity: sc.capacity,
              isArchived: false,
            })
            .returning();
          classIdMap.set(sc.id, createdCls.id);
          copiedClassesCount += 1;
        }

        if (input.copyCurriculum && classIdMap.size > 0) {
          const sourceClassIds = Array.from(classIdMap.keys());
          const sourceSubjects = await tx
            .select()
            .from(classSubjects)
            .where(inArray(classSubjects.classId, sourceClassIds));

          const newClassSubjects = sourceSubjects
            .map((cs) => {
              const targetClassId = classIdMap.get(cs.classId);
              if (!targetClassId) return null;
              return {
                classId: targetClassId,
                subjectId: cs.subjectId,
                teacherId: cs.teacherId,
                coefficient: cs.coefficient,
                weeklyHours: cs.weeklyHours,
                isOptional: cs.isOptional,
              };
            })
            .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

          if (newClassSubjects.length > 0) {
            await tx.insert(classSubjects).values(newClassSubjects);
            copiedSubjectsCount = newClassSubjects.length;
          }
        }
      }

      return newYear.id;
    });

    const year = await findAcademicYearById(createdId);
    if (!year) throw new Error('Année scolaire dupliquée introuvable.');
    return { year, copiedClassesCount, copiedSubjectsCount };
  } catch (error) {
    console.error('Database query failed in duplicateAcademicYearTransaction:', error);
    throw new Error('Échec de la duplication de l’année scolaire.', { cause: error });
  }
}

export async function replaceTermsTransaction(
  academicYearId: number,
  newTerms: Array<{
    name: string;
    termType: TermType;
    orderIndex: number;
    startDate: string;
    endDate: string;
    isCurrent: boolean;
  }>
): Promise<AcademicYearItem> {
  try {
    await db.transaction(async (tx) => {
      await tx.delete(terms).where(eq(terms.academicYearId, academicYearId));
      if (newTerms.length > 0) {
        await tx.insert(terms).values(
          newTerms.map((t) => ({
            academicYearId,
            name: t.name,
            termType: t.termType,
            orderIndex: t.orderIndex,
            startDate: t.startDate,
            endDate: t.endDate,
            isCurrent: t.isCurrent,
          }))
        );
      }
    });

    const updated = await findAcademicYearById(academicYearId);
    if (!updated) throw new Error('Année scolaire introuvable.');
    return updated;
  } catch (error) {
    console.error('Database query failed in replaceTermsTransaction:', error);
    throw new Error('Échec de la génération des périodes.', { cause: error });
  }
}

export async function countTermDependencies(
  termIds: number[]
): Promise<{ assessmentsCount: number; reportCardsCount: number }> {
  if (termIds.length === 0) return { assessmentsCount: 0, reportCardsCount: 0 };
  try {
    const [assessRows, rcRows] = await Promise.all([
      db
        .select({ value: count() })
        .from(assessments)
        .where(inArray(assessments.termId, termIds)),
      db
        .select({ value: count() })
        .from(reportCards)
        .where(inArray(reportCards.termId, termIds)),
    ]);
    return {
      assessmentsCount: Number(assessRows[0]?.value ?? 0),
      reportCardsCount: Number(rcRows[0]?.value ?? 0),
    };
  } catch (error) {
    console.error('Database query failed in countTermDependencies:', error);
    throw new Error('Impossible de vérifier les dépendances de la période.', { cause: error });
  }
}

export async function findTermById(termId: number): Promise<TermItem | null> {
  try {
    const rows = await db.select().from(terms).where(eq(terms.id, termId)).limit(1);
    return rows[0] ? mapTermRow(rows[0]) : null;
  } catch (error) {
    console.error('Database query failed in findTermById:', error);
    throw new Error('Impossible de récupérer la période.', { cause: error });
  }
}

export async function insertTermRecord(input: {
  academicYearId: number;
  name: string;
  termType: TermType;
  orderIndex: number;
  startDate: string;
  endDate: string;
}): Promise<TermItem> {
  try {
    const rows = await db
      .insert(terms)
      .values({
        academicYearId: input.academicYearId,
        name: input.name,
        termType: input.termType,
        orderIndex: input.orderIndex,
        startDate: input.startDate,
        endDate: input.endDate,
        isCurrent: false,
      })
      .returning();
    return mapTermRow(rows[0]);
  } catch (error) {
    console.error('Database query failed in insertTermRecord:', error);
    throw new Error('Échec de la création de la période.', { cause: error });
  }
}

export async function updateTermRecord(
  termId: number,
  updates: {
    name?: string;
    termType?: TermType;
    orderIndex?: number;
    startDate?: string;
    endDate?: string;
  }
): Promise<TermItem> {
  try {
    const rows = await db
      .update(terms)
      .set({
        ...(updates.name !== undefined ? { name: updates.name } : {}),
        ...(updates.termType !== undefined ? { termType: updates.termType } : {}),
        ...(updates.orderIndex !== undefined ? { orderIndex: updates.orderIndex } : {}),
        ...(updates.startDate !== undefined ? { startDate: updates.startDate } : {}),
        ...(updates.endDate !== undefined ? { endDate: updates.endDate } : {}),
        updatedAt: new Date(),
      })
      .where(eq(terms.id, termId))
      .returning();
    return mapTermRow(rows[0]);
  } catch (error) {
    console.error('Database query failed in updateTermRecord:', error);
    throw new Error('Échec de la mise à jour de la période.', { cause: error });
  }
}

export async function setCurrentTermTransaction(
  academicYearId: number,
  termId: number
): Promise<TermItem> {
  try {
    await db.transaction(async (tx) => {
      await tx
        .update(terms)
        .set({ isCurrent: false, updatedAt: new Date() })
        .where(eq(terms.academicYearId, academicYearId));

      await tx
        .update(terms)
        .set({ isCurrent: true, updatedAt: new Date() })
        .where(eq(terms.id, termId));
    });
    const updated = await findTermById(termId);
    if (!updated) throw new Error('Période introuvable.');
    return updated;
  } catch (error) {
    console.error('Database query failed in setCurrentTermTransaction:', error);
    throw new Error('Échec de l’activation de la période.', { cause: error });
  }
}

export async function deleteTermRecord(termId: number): Promise<void> {
  try {
    await db.delete(terms).where(eq(terms.id, termId));
  } catch (error) {
    console.error('Database query failed in deleteTermRecord:', error);
    throw new Error('Échec de la suppression de la période.', { cause: error });
  }
}
