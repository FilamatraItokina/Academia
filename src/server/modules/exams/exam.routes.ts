import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { Router } from 'express';
import PDFDocument from 'pdfkit';
import { db } from '../../../db/index.ts';
import {
  academicYears,
  classes,
  classrooms,
  enrollments,
  examCandidates,
  examDeliberations,
  examInvigilators,
  examPapers,
  examResults,
  examSessions,
  levels,
  reportCards,
  schoolSettings,
  series,
  students,
  subjects,
  teachers,
  terms,
  users,
} from '../../../db/schema.ts';
import { assertClassInScope, resolveUserAccessScope } from '../../middleware/accessScope.ts';
import { requireAuth, requirePermission } from '../../middleware/auth.ts';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../shared/errors.ts';
import { recordAuditEvent } from '../audit/audit.service.ts';
import {
  addCandidatesSchema,
  assignInvigilatorSchema,
  createDeliberationSchema,
  createExamPaperSchema,
  createExamSessionSchema,
  recordExamResultsSchema,
  updateExamSessionSchema,
} from './exam.schema.ts';

export const examsRouter = Router();

function computeMention(avg: number | null): string {
  if (avg === null) return '';
  if (avg >= 16) return 'Très bien';
  if (avg >= 14) return 'Bien';
  if (avg >= 12) return 'Assez bien';
  if (avg >= 10) return 'Passable';
  return 'Insuffisant';
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

async function computeSessionStandings(sessionId: number) {
  const papers = await db
    .select({
      id: examPapers.id,
      subjectId: examPapers.subjectId,
      subjectName: subjects.name,
      subjectCode: subjects.code,
      maxScore: examPapers.maxScore,
      coefficient: examPapers.coefficient,
    })
    .from(examPapers)
    .innerJoin(subjects, eq(examPapers.subjectId, subjects.id))
    .where(eq(examPapers.sessionId, sessionId));

  const candidates = await db
    .select({
      id: examCandidates.id,
      studentId: examCandidates.studentId,
      classId: examCandidates.classId,
      candidateNumber: examCandidates.candidateNumber,
      status: examCandidates.status,
      finalAverage: examCandidates.finalAverage,
      rank: examCandidates.rank,
      decision: examCandidates.decision,
      mention: examCandidates.mention,
      notes: examCandidates.notes,
      firstName: students.firstName,
      lastName: students.lastName,
      matricule: students.matricule,
      className: classes.name,
    })
    .from(examCandidates)
    .innerJoin(students, eq(examCandidates.studentId, students.id))
    .innerJoin(classes, eq(examCandidates.classId, classes.id))
    .where(eq(examCandidates.sessionId, sessionId))
    .orderBy(asc(students.lastName), asc(students.firstName));

  const paperIds = papers.map((p) => p.id);
  const results =
    paperIds.length > 0
      ? await db.select().from(examResults).where(inArray(examResults.paperId, paperIds))
      : [];

  const resultMap = new Map<string, (typeof results)[number]>();
  for (const r of results) {
    resultMap.set(`${r.paperId}:${r.candidateId}`, r);
  }

  const computed = candidates.map((cand) => {
    let weightedSum = 0;
    let totalCoeff = 0;
    for (const paper of papers) {
      const r = resultMap.get(`${paper.id}:${cand.id}`);
      if (!r || r.isAbsent || r.score === null || r.score === '') continue;
      const numScore = Number(r.score);
      const maxScore = Number(paper.maxScore) || 20;
      const coeff = Number(paper.coefficient) || 1;
      if (!Number.isFinite(numScore) || maxScore <= 0 || coeff <= 0) continue;
      const on20 = (numScore / maxScore) * 20;
      weightedSum += on20 * coeff;
      totalCoeff += coeff;
    }
    const average = totalCoeff > 0 ? round2(weightedSum / totalCoeff) : null;
    return {
      ...cand,
      computedAverage: average,
      computedMention: computeMention(average),
    };
  });

  // Assign competition rank (1, 2, 2, 4) across evaluated candidates
  const ranked = [...computed]
    .filter((c) => c.computedAverage !== null)
    .sort((a, b) => (b.computedAverage ?? -1) - (a.computedAverage ?? -1));

  const rankByCandId = new Map<number, number>();
  let prevAvg: number | null = null;
  let currentRank = 0;
  for (let i = 0; i < ranked.length; i += 1) {
    const avg = ranked[i].computedAverage!;
    if (prevAvg === null || avg !== prevAvg) {
      currentRank = i + 1;
      prevAvg = avg;
    }
    rankByCandId.set(ranked[i].id, currentRank);
  }

  return computed.map((c) => ({
    ...c,
    computedRank: rankByCandId.get(c.id) ?? null,
  }));
}

// List sessions
examsRouter.get('/sessions', requireAuth, requirePermission('exams:read'), async (req, res, next) => {
  try {
    const academicYearId = req.query.academicYearId ? Number(req.query.academicYearId) : null;
    const scope = await resolveUserAccessScope(req.currentUser!);

    const rows = await db
      .select({
        id: examSessions.id,
        academicYearId: examSessions.academicYearId,
        academicYearName: academicYears.name,
        termId: examSessions.termId,
        termName: terms.name,
        levelId: examSessions.levelId,
        levelName: levels.name,
        seriesId: examSessions.seriesId,
        seriesName: series.name,
        name: examSessions.name,
        examType: examSessions.examType,
        startDate: examSessions.startDate,
        endDate: examSessions.endDate,
        status: examSessions.status,
        notes: examSessions.notes,
        createdAt: examSessions.createdAt,
        updatedAt: examSessions.updatedAt,
      })
      .from(examSessions)
      .innerJoin(academicYears, eq(examSessions.academicYearId, academicYears.id))
      .leftJoin(terms, eq(examSessions.termId, terms.id))
      .leftJoin(levels, eq(examSessions.levelId, levels.id))
      .leftJoin(series, eq(examSessions.seriesId, series.id))
      .where(
        academicYearId && Number.isInteger(academicYearId)
          ? eq(examSessions.academicYearId, academicYearId)
          : undefined
      )
      .orderBy(desc(examSessions.startDate), desc(examSessions.id));

    const filtered = scope.unrestricted
      ? rows
      : rows.filter((r) => !r.levelId || scope.allowedLevelIds.includes(r.levelId));

    const sessionIds = filtered.map((r) => r.id);
    const [paperRows, candRows, delibRows] =
      sessionIds.length > 0
        ? await Promise.all([
            db.select({ sessionId: examPapers.sessionId }).from(examPapers).where(inArray(examPapers.sessionId, sessionIds)),
            db.select({ sessionId: examCandidates.sessionId, decision: examCandidates.decision }).from(examCandidates).where(inArray(examCandidates.sessionId, sessionIds)),
            db.select({ sessionId: examDeliberations.sessionId, status: examDeliberations.status, pvNumber: examDeliberations.pvNumber }).from(examDeliberations).where(inArray(examDeliberations.sessionId, sessionIds)),
          ])
        : [[], [], []];

    const papersCount = new Map<number, number>();
    for (const p of paperRows) papersCount.set(p.sessionId, (papersCount.get(p.sessionId) ?? 0) + 1);
    const candsCount = new Map<number, number>();
    const admittedCount = new Map<number, number>();
    for (const c of candRows) {
      candsCount.set(c.sessionId, (candsCount.get(c.sessionId) ?? 0) + 1);
      if (c.decision === 'ADMIS') admittedCount.set(c.sessionId, (admittedCount.get(c.sessionId) ?? 0) + 1);
    }
    const delibMap = new Map<number, { status: string; pvNumber: string | null }>();
    for (const d of delibRows) delibMap.set(d.sessionId, { status: d.status, pvNumber: d.pvNumber });

    res.json({
      items: filtered.map((r) => ({
        ...r,
        papersCount: papersCount.get(r.id) ?? 0,
        candidatesCount: candsCount.get(r.id) ?? 0,
        admittedCount: admittedCount.get(r.id) ?? 0,
        deliberationStatus: delibMap.get(r.id)?.status ?? null,
        pvNumber: delibMap.get(r.id)?.pvNumber ?? null,
      })),
    });
  } catch (error) {
    next(error);
  }
});

// Create session
examsRouter.post('/sessions', requireAuth, requirePermission('exams:manage'), async (req, res, next) => {
  try {
    const parsed = createExamSessionSchema.safeParse(req.body);
    if (!parsed.success) throw new ValidationError('Session d’examen invalide.', parsed.error.flatten());
    const [created] = await db
      .insert(examSessions)
      .values({
        ...parsed.data,
        termId: parsed.data.termId ?? null,
        levelId: parsed.data.levelId ?? null,
        seriesId: parsed.data.seriesId ?? null,
        createdByUserId: req.currentUser!.id,
      })
      .returning();

    await recordAuditEvent({
      actorUserId: req.currentUser!.id,
      actorEmail: req.currentUser!.email,
      action: 'EXAM_SESSION_CREATED',
      entityType: 'exam_session',
      entityId: String(created.id),
      details: { name: created.name, examType: created.examType },
      ipAddress: req.ip,
    });
    res.status(201).json(created);
  } catch (error) {
    next(error);
  }
});

// Get session detail (papers, invigilators, candidates, results, deliberations)
examsRouter.get('/sessions/:id', requireAuth, requirePermission('exams:read'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new ValidationError('Identifiant invalide.');

    const [session] = await db
      .select({
        id: examSessions.id,
        academicYearId: examSessions.academicYearId,
        academicYearName: academicYears.name,
        termId: examSessions.termId,
        termName: terms.name,
        levelId: examSessions.levelId,
        levelName: levels.name,
        seriesId: examSessions.seriesId,
        seriesName: series.name,
        name: examSessions.name,
        examType: examSessions.examType,
        startDate: examSessions.startDate,
        endDate: examSessions.endDate,
        status: examSessions.status,
        notes: examSessions.notes,
      })
      .from(examSessions)
      .innerJoin(academicYears, eq(examSessions.academicYearId, academicYears.id))
      .leftJoin(terms, eq(examSessions.termId, terms.id))
      .leftJoin(levels, eq(examSessions.levelId, levels.id))
      .leftJoin(series, eq(examSessions.seriesId, series.id))
      .where(eq(examSessions.id, id))
      .limit(1);

    if (!session) throw new NotFoundError('Session d’examen introuvable.');

    const scope = await resolveUserAccessScope(req.currentUser!);
    if (!scope.unrestricted && session.levelId && !scope.allowedLevelIds.includes(session.levelId)) {
      throw new ForbiddenError('Accès refusé à cette session d’examen.');
    }

    const papers = await db
      .select({
        id: examPapers.id,
        sessionId: examPapers.sessionId,
        subjectId: examPapers.subjectId,
        subjectCode: subjects.code,
        subjectName: subjects.name,
        subjectColor: subjects.color,
        classId: examPapers.classId,
        className: classes.name,
        classroomId: examPapers.classroomId,
        classroomName: classrooms.name,
        examDate: examPapers.examDate,
        startTime: examPapers.startTime,
        endTime: examPapers.endTime,
        maxScore: examPapers.maxScore,
        coefficient: examPapers.coefficient,
        notes: examPapers.notes,
      })
      .from(examPapers)
      .innerJoin(subjects, eq(examPapers.subjectId, subjects.id))
      .leftJoin(classes, eq(examPapers.classId, classes.id))
      .leftJoin(classrooms, eq(examPapers.classroomId, classrooms.id))
      .where(eq(examPapers.sessionId, id))
      .orderBy(asc(examPapers.examDate), asc(examPapers.startTime));

    const paperIds = papers.map((p) => p.id);
    const invigilatorsRaw =
      paperIds.length > 0
        ? await db
            .select({
              id: examInvigilators.id,
              paperId: examInvigilators.paperId,
              teacherId: examInvigilators.teacherId,
              teacherFirstName: teachers.firstName,
              teacherLastName: teachers.lastName,
              userId: examInvigilators.userId,
              userFirstName: users.firstName,
              userLastName: users.lastName,
              role: examInvigilators.role,
              notes: examInvigilators.notes,
            })
            .from(examInvigilators)
            .leftJoin(teachers, eq(examInvigilators.teacherId, teachers.id))
            .leftJoin(users, eq(examInvigilators.userId, users.id))
            .where(inArray(examInvigilators.paperId, paperIds))
        : [];

    const invigByPaper = new Map<number, Array<{ id: number; name: string; role: string; teacherId: number | null; userId: number | null; notes: string }>>();
    for (const inv of invigilatorsRaw) {
      const list = invigByPaper.get(inv.paperId) ?? [];
      const name = inv.teacherId
        ? `${inv.teacherFirstName ?? ''} ${inv.teacherLastName ?? ''}`.trim()
        : `${inv.userFirstName ?? ''} ${inv.userLastName ?? ''}`.trim();
      list.push({
        id: inv.id,
        name: name || 'Surveillant',
        role: inv.role,
        teacherId: inv.teacherId,
        userId: inv.userId,
        notes: inv.notes,
      });
      invigByPaper.set(inv.paperId, list);
    }

    const candidatesAll = await computeSessionStandings(id);
    const candidates = scope.unrestricted
      ? candidatesAll
      : candidatesAll.filter((c) => scope.allowedClassIds?.includes(c.classId));

    const resultsRaw =
      paperIds.length > 0
        ? await db.select().from(examResults).where(inArray(examResults.paperId, paperIds))
        : [];

    const deliberations = await db
      .select()
      .from(examDeliberations)
      .where(eq(examDeliberations.sessionId, id))
      .orderBy(desc(examDeliberations.createdAt));

    res.json({
      session,
      papers: papers.map((p) => ({ ...p, invigilators: invigByPaper.get(p.id) ?? [] })),
      candidates,
      results: resultsRaw,
      deliberations,
    });
  } catch (error) {
    next(error);
  }
});

// Update session
examsRouter.patch('/sessions/:id', requireAuth, requirePermission('exams:manage'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new ValidationError('Identifiant invalide.');
    const parsed = updateExamSessionSchema.safeParse(req.body);
    if (!parsed.success) throw new ValidationError('Données invalides.', parsed.error.flatten());
    const [updated] = await db
      .update(examSessions)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(examSessions.id, id))
      .returning();
    if (!updated) throw new NotFoundError('Session introuvable.');
    res.json(updated);
  } catch (error) {
    next(error);
  }
});

// Delete session
examsRouter.delete('/sessions/:id', requireAuth, requirePermission('exams:manage'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new ValidationError('Identifiant invalide.');
    await db.delete(examSessions).where(eq(examSessions.id, id));
    res.status(204).send();
  } catch (error) {
    next(error);
  }
});

// Add paper to session
examsRouter.post('/sessions/:id/papers', requireAuth, requirePermission('exams:manage'), async (req, res, next) => {
  try {
    const sessionId = Number(req.params.id);
    if (!Number.isInteger(sessionId) || sessionId <= 0) throw new ValidationError('Identifiant invalide.');
    const parsed = createExamPaperSchema.safeParse(req.body);
    if (!parsed.success) throw new ValidationError('Épreuve invalide.', parsed.error.flatten());

    const [created] = await db
      .insert(examPapers)
      .values({
        sessionId,
        subjectId: parsed.data.subjectId,
        classId: parsed.data.classId ?? null,
        classroomId: parsed.data.classroomId ?? null,
        examDate: parsed.data.examDate,
        startTime: parsed.data.startTime,
        endTime: parsed.data.endTime,
        maxScore: String(parsed.data.maxScore),
        coefficient: String(parsed.data.coefficient),
        notes: parsed.data.notes,
      })
      .returning();
    res.status(201).json(created);
  } catch (error) {
    next(error);
  }
});

examsRouter.delete('/papers/:paperId', requireAuth, requirePermission('exams:manage'), async (req, res, next) => {
  try {
    const paperId = Number(req.params.paperId);
    if (!Number.isInteger(paperId) || paperId <= 0) throw new ValidationError('Identifiant invalide.');
    await db.delete(examPapers).where(eq(examPapers.id, paperId));
    res.status(204).send();
  } catch (error) {
    next(error);
  }
});

// Assign invigilator
examsRouter.post('/papers/:paperId/invigilators', requireAuth, requirePermission('exams:manage'), async (req, res, next) => {
  try {
    const paperId = Number(req.params.paperId);
    if (!Number.isInteger(paperId) || paperId <= 0) throw new ValidationError('Identifiant invalide.');
    const parsed = assignInvigilatorSchema.safeParse(req.body);
    if (!parsed.success) throw new ValidationError('Surveillant invalide.', parsed.error.flatten());

    const [paper] = await db.select().from(examPapers).where(eq(examPapers.id, paperId)).limit(1);
    if (!paper) throw new NotFoundError('Épreuve introuvable.');

    // Check overlapping invigilation conflict for same person & date
    const sameDatePapers = await db
      .select({ id: examPapers.id, startTime: examPapers.startTime, endTime: examPapers.endTime })
      .from(examPapers)
      .where(eq(examPapers.examDate, paper.examDate));

    const overlappingIds = sameDatePapers
      .filter((p) => p.startTime < paper.endTime && p.endTime > paper.startTime)
      .map((p) => p.id);

    if (overlappingIds.length > 0 && (parsed.data.teacherId || parsed.data.userId)) {
      const existing = await db
        .select()
        .from(examInvigilators)
        .where(
          and(
            inArray(examInvigilators.paperId, overlappingIds),
            parsed.data.teacherId
              ? eq(examInvigilators.teacherId, parsed.data.teacherId)
              : eq(examInvigilators.userId, parsed.data.userId!)
          )
        );
      if (existing.length > 0) {
        throw new ConflictError('Ce surveillant est déjà affecté à une autre épreuve sur ce créneau horaire.');
      }
    }

    const [created] = await db
      .insert(examInvigilators)
      .values({
        paperId,
        teacherId: parsed.data.teacherId ?? null,
        userId: parsed.data.userId ?? null,
        role: parsed.data.role,
        notes: parsed.data.notes,
      })
      .returning();
    res.status(201).json(created);
  } catch (error) {
    next(error);
  }
});

examsRouter.delete('/invigilators/:id', requireAuth, requirePermission('exams:manage'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new ValidationError('Identifiant invalide.');
    await db.delete(examInvigilators).where(eq(examInvigilators.id, id));
    res.status(204).send();
  } catch (error) {
    next(error);
  }
});

// Register candidates from a class
examsRouter.post('/sessions/:id/candidates', requireAuth, requirePermission('exams:manage'), async (req, res, next) => {
  try {
    const sessionId = Number(req.params.id);
    if (!Number.isInteger(sessionId) || sessionId <= 0) throw new ValidationError('Identifiant invalide.');
    const parsed = addCandidatesSchema.safeParse(req.body);
    if (!parsed.success) throw new ValidationError('Candidats invalides.', parsed.error.flatten());
    await assertClassInScope(req.currentUser!, parsed.data.classId);

    const enrolled = await db
      .select({
        studentId: enrollments.studentId,
        firstName: students.firstName,
        lastName: students.lastName,
      })
      .from(enrollments)
      .innerJoin(students, eq(enrollments.studentId, students.id))
      .where(and(eq(enrollments.classId, parsed.data.classId), eq(enrollments.status, 'ACTIVE')))
      .orderBy(asc(students.lastName), asc(students.firstName));

    const target =
      parsed.data.studentIds && parsed.data.studentIds.length > 0
        ? enrolled.filter((e) => parsed.data.studentIds!.includes(e.studentId))
        : enrolled;

    const existing = await db
      .select({ studentId: examCandidates.studentId })
      .from(examCandidates)
      .where(eq(examCandidates.sessionId, sessionId));
    const existingSet = new Set(existing.map((e) => e.studentId));
    let seq = existing.length;
    let added = 0;

    for (const s of target) {
      if (existingSet.has(s.studentId)) continue;
      seq += 1;
      const num = `EX-${sessionId}-${String(seq).padStart(3, '0')}`;
      await db.insert(examCandidates).values({
        sessionId,
        studentId: s.studentId,
        classId: parsed.data.classId,
        candidateNumber: num,
        status: 'REGISTERED',
      });
      added += 1;
    }

    res.status(201).json({ added, total: seq });
  } catch (error) {
    next(error);
  }
});

examsRouter.delete('/candidates/:candidateId', requireAuth, requirePermission('exams:manage'), async (req, res, next) => {
  try {
    const candidateId = Number(req.params.candidateId);
    if (!Number.isInteger(candidateId) || candidateId <= 0) throw new ValidationError('Identifiant invalide.');
    await db.delete(examCandidates).where(eq(examCandidates.id, candidateId));
    res.status(204).send();
  } catch (error) {
    next(error);
  }
});

// Save exam paper results
examsRouter.put('/papers/:paperId/results', requireAuth, requirePermission('exams:manage'), async (req, res, next) => {
  try {
    const paperId = Number(req.params.paperId);
    if (!Number.isInteger(paperId) || paperId <= 0) throw new ValidationError('Identifiant invalide.');
    const parsed = recordExamResultsSchema.safeParse(req.body);
    if (!parsed.success) throw new ValidationError('Notes invalides.', parsed.error.flatten());

    const [paper] = await db.select().from(examPapers).where(eq(examPapers.id, paperId)).limit(1);
    if (!paper) throw new NotFoundError('Épreuve introuvable.');
    const maxScore = Number(paper.maxScore) || 20;

    for (const entry of parsed.data.entries) {
      if (!entry.isAbsent && entry.score !== null && entry.score !== undefined && entry.score > maxScore) {
        throw new ValidationError(`Une note dépasse le barème maximal (${maxScore}).`);
      }
      await db
        .insert(examResults)
        .values({
          paperId,
          candidateId: entry.candidateId,
          score: entry.isAbsent || entry.score === null || entry.score === undefined ? null : String(entry.score),
          isAbsent: entry.isAbsent,
          comment: entry.comment,
          recordedByUserId: req.currentUser!.id,
        })
        .onConflictDoUpdate({
          target: [examResults.paperId, examResults.candidateId],
          set: {
            score: entry.isAbsent || entry.score === null || entry.score === undefined ? null : String(entry.score),
            isAbsent: entry.isAbsent,
            comment: entry.comment,
            recordedByUserId: req.currentUser!.id,
            updatedAt: new Date(),
          },
        });
    }

    // Recalculate standings and persist on exam_candidates
    const standings = await computeSessionStandings(paper.sessionId);
    for (const s of standings) {
      await db
        .update(examCandidates)
        .set({
          finalAverage: s.computedAverage === null ? null : String(s.computedAverage),
          rank: s.computedRank,
          mention: s.computedMention,
          updatedAt: new Date(),
        })
        .where(eq(examCandidates.id, s.id));
    }

    res.json({ updated: parsed.data.entries.length, candidates: standings });
  } catch (error) {
    next(error);
  }
});

// Create / validate deliberation & apply decisions (and sync to report_cards if termId is set)
examsRouter.post('/sessions/:id/deliberations', requireAuth, requirePermission('exams:manage'), async (req, res, next) => {
  try {
    const sessionId = Number(req.params.id);
    if (!Number.isInteger(sessionId) || sessionId <= 0) throw new ValidationError('Identifiant invalide.');
    const parsed = createDeliberationSchema.safeParse(req.body);
    if (!parsed.success) throw new ValidationError('Délibération invalide.', parsed.error.flatten());

    const [session] = await db.select().from(examSessions).where(eq(examSessions.id, sessionId)).limit(1);
    if (!session) throw new NotFoundError('Session introuvable.');

    const standings = await computeSessionStandings(sessionId);
    const manualDecisions = new Map(
      (parsed.data.decisions ?? []).map((d) => [d.candidateId, d])
    );

    const passThreshold = parsed.data.passThreshold;
    for (const s of standings) {
      const override = manualDecisions.get(s.id);
      const autoDecision =
        s.computedAverage === null
          ? 'A_DELIBERER'
          : s.computedAverage >= passThreshold
            ? 'ADMIS'
            : 'REDOUBLE';
      const decision = override?.decision ?? autoDecision;
      const mention = override?.mention ?? s.computedMention;
      await db
        .update(examCandidates)
        .set({
          finalAverage: s.computedAverage === null ? null : String(s.computedAverage),
          rank: s.computedRank,
          decision,
          mention,
          notes: override?.notes ?? s.notes,
          updatedAt: new Date(),
        })
        .where(eq(examCandidates.id, s.id));

      // Sync pass/repeat decision to matching report card if validated and termId present
      if (parsed.data.validateAndApply && session.termId) {
        await db
          .update(reportCards)
          .set({ promotionDecision: decision, updatedAt: new Date() })
          .where(
            and(
              eq(reportCards.studentId, s.studentId),
              eq(reportCards.termId, session.termId)
            )
          );
      }
    }

    const pvNumber = `PV-${sessionId}-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.floor(Math.random() * 900 + 100)}`;
    const [delib] = await db
      .insert(examDeliberations)
      .values({
        sessionId,
        deliberationDate: parsed.data.deliberationDate,
        presidentName: parsed.data.presidentName,
        secretaryName: parsed.data.secretaryName,
        summaryNotes: parsed.data.summaryNotes,
        passThreshold: String(passThreshold),
        pvNumber: parsed.data.validateAndApply ? pvNumber : null,
        status: parsed.data.validateAndApply ? 'VALIDATED' : 'DRAFT',
        validatedByUserId: parsed.data.validateAndApply ? req.currentUser!.id : null,
        validatedAt: parsed.data.validateAndApply ? new Date() : null,
      })
      .returning();

    if (parsed.data.validateAndApply) {
      await db
        .update(examSessions)
        .set({ status: 'CLOSED', updatedAt: new Date() })
        .where(eq(examSessions.id, sessionId));
    } else {
      await db
        .update(examSessions)
        .set({ status: 'DELIBERATION', updatedAt: new Date() })
        .where(eq(examSessions.id, sessionId));
    }

    await recordAuditEvent({
      actorUserId: req.currentUser!.id,
      actorEmail: req.currentUser!.email,
      action: parsed.data.validateAndApply ? 'EXAM_DELIBERATION_VALIDATED' : 'EXAM_DELIBERATION_SAVED',
      entityType: 'exam_deliberation',
      entityId: String(delib.id),
      details: { sessionId, pvNumber: delib.pvNumber, passThreshold },
      ipAddress: req.ip,
    });

    res.status(201).json(delib);
  } catch (error) {
    next(error);
  }
});

// Export PV de délibération as PDF
examsRouter.get('/sessions/:id/pv/pdf', requireAuth, requirePermission('exams:read'), async (req, res, next) => {
  try {
    const sessionId = Number(req.params.id);
    if (!Number.isInteger(sessionId) || sessionId <= 0) throw new ValidationError('Identifiant invalide.');

    const [session] = await db
      .select({
        id: examSessions.id,
        name: examSessions.name,
        examType: examSessions.examType,
        startDate: examSessions.startDate,
        endDate: examSessions.endDate,
        academicYearName: academicYears.name,
        termName: terms.name,
        levelName: levels.name,
      })
      .from(examSessions)
      .innerJoin(academicYears, eq(examSessions.academicYearId, academicYears.id))
      .leftJoin(terms, eq(examSessions.termId, terms.id))
      .leftJoin(levels, eq(examSessions.levelId, levels.id))
      .where(eq(examSessions.id, sessionId))
      .limit(1);

    if (!session) throw new NotFoundError('Session introuvable.');

    const [settings] = await db.select().from(schoolSettings).limit(1);
    const [latestDelib] = await db
      .select()
      .from(examDeliberations)
      .where(eq(examDeliberations.sessionId, sessionId))
      .orderBy(desc(examDeliberations.createdAt))
      .limit(1);

    const standings = await computeSessionStandings(sessionId);

    const decisionLabel: Record<string, string> = {
      ADMIS: 'Admis(e)',
      REDOUBLE: 'Redouble',
      ORIENTE: 'Orienté(e)',
      EXCLU: 'Exclu(e)',
      A_DELIBERER: 'À délibérer',
    };

    const doc = new PDFDocument({ size: 'A4', margin: 40 });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    const done = new Promise<Buffer>((resolve, reject) => {
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
    });

    doc.fontSize(15).font('Helvetica-Bold').text(settings?.schoolName || 'Académia', { align: 'center' });
    if (settings?.schoolSlogan) {
      doc.fontSize(9).font('Helvetica-Oblique').text(settings.schoolSlogan, { align: 'center' });
    }
    doc.moveDown(0.5);
    doc.fontSize(13).font('Helvetica-Bold').text('PROCÈS-VERBAL DE DÉLIBÉRATION', { align: 'center' });
    doc.fontSize(10).font('Helvetica').text(`${session.name} — ${session.academicYearName}${session.termName ? ` (${session.termName})` : ''}`, { align: 'center' });
    if (latestDelib?.pvNumber) {
      doc.fontSize(9).text(`N° PV : ${latestDelib.pvNumber} | Date : ${latestDelib.deliberationDate} | Seuil : ${latestDelib.passThreshold}/20`, { align: 'center' });
    }
    doc.moveDown(1);

    const admitted = standings.filter((s) => s.decision === 'ADMIS').length;
    const repeated = standings.filter((s) => s.decision === 'REDOUBLE').length;
    const evaluated = standings.filter((s) => s.computedAverage !== null).length;
    const passRate = evaluated > 0 ? round2((admitted / evaluated) * 100) : 0;

    doc.fontSize(9).font('Helvetica-Bold').text(
      `Candidats inscrits : ${standings.length}  |  Évalués : ${evaluated}  |  Admis : ${admitted}  |  Redoublent : ${repeated}  |  Taux de réussite : ${passRate}%`
    );
    doc.moveDown(0.8);

    // Table header
    const startX = 40;
    const colW = [38, 72, 165, 65, 55, 58, 62];
    const headers = ['Rang', 'N° Cand.', 'Nom et prénom', 'Classe', 'Moy./20', 'Mention', 'Décision'];
    let y = doc.y;
    doc.rect(startX, y, 515, 20).fill('#1e4ed8');
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(8.5);
    let cx = startX + 4;
    headers.forEach((h, i) => {
      doc.text(h, cx, y + 6, { width: colW[i] - 4, lineBreak: false });
      cx += colW[i];
    });
    y += 20;
    doc.fillColor('#111827').font('Helvetica').fontSize(8);

    const sorted = [...standings].sort((a, b) => (a.computedRank ?? 9999) - (b.computedRank ?? 9999));
    sorted.forEach((row, idx) => {
      if (y > 750) {
        doc.addPage();
        y = 45;
      }
      if (idx % 2 === 1) {
        doc.rect(startX, y, 515, 17).fill('#f4f6fb');
        doc.fillColor('#111827');
      }
      cx = startX + 4;
      const vals = [
        row.computedRank ? `${row.computedRank}e` : '—',
        row.candidateNumber || row.matricule,
        `${row.lastName.toUpperCase()} ${row.firstName}`,
        row.className,
        row.computedAverage !== null ? row.computedAverage.toFixed(2) : '—',
        row.mention || row.computedMention || '—',
        decisionLabel[row.decision] ?? row.decision,
      ];
      vals.forEach((v, i) => {
        doc.text(v, cx, y + 4, { width: colW[i] - 4, lineBreak: false });
        cx += colW[i];
      });
      y += 17;
    });

    if (latestDelib?.summaryNotes) {
      doc.y = y + 14;
      doc.font('Helvetica-Bold').fontSize(9).text('Observations du jury :');
      doc.font('Helvetica').fontSize(8.5).text(latestDelib.summaryNotes);
    }

    doc.moveDown(2);
    const sigY = Math.min(doc.y + 10, 740);
    doc.font('Helvetica-Bold').fontSize(8.5);
    doc.text(`Le Président du jury : ${latestDelib?.presidentName || '__________________'}`, 40, sigY);
    doc.text(`Le Secrétaire de séance : ${latestDelib?.secretaryName || '__________________'}`, 310, sigY);
    doc.end();

    const buffer = await done;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="pv-examen-${sessionId}.pdf"`);
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    res.send(buffer);
  } catch (error) {
    next(error);
  }
});
