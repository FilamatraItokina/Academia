import { and, asc, desc, eq } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../../db/index.ts';
import {
  academicYears,
  classes,
  classSubjects,
  levels,
  reportCards,
  reportCardSubjectRemarks,
  resultArchiveEntries,
  resultArchives,
  series,
  students,
  subjects,
  terms,
} from '../../../db/schema.ts';
import { assertClassInScope, resolveUserAccessScope } from '../../middleware/accessScope.ts';
import { requireAuth, requirePermission } from '../../middleware/auth.ts';
import { NotFoundError, ValidationError } from '../../shared/errors.ts';
import { recordAuditEvent } from '../audit/audit.service.ts';

export const archiveSnapshotsRouter = Router();

const createSnapshotSchema = z.object({
  academicYearId: z.coerce.number().int().positive(),
  classId: z.coerce.number().int().positive(),
  termId: z.coerce.number().int().positive(),
  title: z.string().trim().min(2).max(160).optional(),
  notes: z.string().trim().max(1000).default(''),
});

// List immutable result archive snapshots
archiveSnapshotsRouter.get('/snapshots', requireAuth, requirePermission('report_cards:read'), async (req, res, next) => {
  try {
    const scope = await resolveUserAccessScope(req.currentUser!);
    const yearId = req.query.academicYearId ? Number(req.query.academicYearId) : null;
    const classId = req.query.classId ? Number(req.query.classId) : null;

    const conds = [];
    if (yearId && Number.isInteger(yearId)) conds.push(eq(resultArchives.academicYearId, yearId));
    if (classId && Number.isInteger(classId)) conds.push(eq(resultArchives.classId, classId));

    const rows = await db
      .select()
      .from(resultArchives)
      .where(conds.length > 0 ? and(...conds) : undefined)
      .orderBy(desc(resultArchives.createdAt));

    const filtered = scope.unrestricted
      ? rows
      : rows.filter((r) => scope.allowedClassIds?.includes(r.classId));

    res.json({ items: filtered });
  } catch (error) {
    next(error);
  }
});

// Create immutable historical snapshot of a class/period's report cards & subject grades
archiveSnapshotsRouter.post('/snapshots', requireAuth, requirePermission('archives:snapshot'), async (req, res, next) => {
  try {
    const parsed = createSnapshotSchema.safeParse(req.body);
    if (!parsed.success) throw new ValidationError('Paramètres d’archive invalides.', parsed.error.flatten());
    await assertClassInScope(req.currentUser!, parsed.data.classId);

    const [[yr], [cls], [term]] = await Promise.all([
      db.select().from(academicYears).where(eq(academicYears.id, parsed.data.academicYearId)).limit(1),
      db
        .select({
          id: classes.id,
          name: classes.name,
          levelName: levels.name,
          seriesName: series.name,
        })
        .from(classes)
        .innerJoin(levels, eq(classes.levelId, levels.id))
        .leftJoin(series, eq(classes.seriesId, series.id))
        .where(eq(classes.id, parsed.data.classId))
        .limit(1),
      db.select().from(terms).where(eq(terms.id, parsed.data.termId)).limit(1),
    ]);

    if (!yr) throw new NotFoundError('Année scolaire introuvable.');
    if (!cls) throw new NotFoundError('Classe introuvable.');
    if (!term) throw new NotFoundError('Période introuvable.');

    const cards = await db
      .select({
        id: reportCards.id,
        studentId: reportCards.studentId,
        studentMatricule: students.matricule,
        studentLastName: students.lastName,
        studentFirstName: students.firstName,
        generalAverage: reportCards.generalAverage,
        classAverage: reportCards.classAverage,
        cohortAverage: reportCards.cohortAverage,
        rank: reportCards.rank,
        levelRank: reportCards.levelRank,
        totalStudents: reportCards.totalStudents,
        absencesCount: reportCards.absencesCount,
        latesCount: reportCards.latesCount,
        honorMention: reportCards.honorMention,
        promotionDecision: reportCards.promotionDecision,
        councilRemark: reportCards.councilRemark,
      })
      .from(reportCards)
      .innerJoin(students, eq(reportCards.studentId, students.id))
      .where(and(eq(reportCards.classId, cls.id), eq(reportCards.termId, term.id)))
      .orderBy(asc(students.lastName), asc(students.firstName));

    if (cards.length === 0) {
      throw new ValidationError('Aucun bulletin trouvé pour cette classe et cette période. Générez d’abord les bulletins.');
    }

    const title = parsed.data.title || `Archive ${cls.name} — ${term.name} (${yr.name})`;
    const archivedByName = `${req.currentUser!.firstName} ${req.currentUser!.lastName}`.trim() || req.currentUser!.email;

    const [archive] = await db
      .insert(resultArchives)
      .values({
        title,
        academicYearId: yr.id,
        academicYearName: yr.name,
        classId: cls.id,
        className: cls.name,
        levelName: cls.levelName,
        seriesName: cls.seriesName ?? '',
        termId: term.id,
        termName: term.name,
        studentsCount: cards.length,
        classAverage: cards[0]?.classAverage ?? null,
        cohortAverage: cards[0]?.cohortAverage ?? null,
        archivedByUserId: req.currentUser!.id,
        archivedByName,
        notes: parsed.data.notes,
      })
      .returning();

    for (const c of cards) {
      const subjectLines = await db
        .select({
          subjectCode: subjects.code,
          subjectName: subjects.name,
          coefficient: reportCardSubjectRemarks.coefficient,
          subjectAverage: reportCardSubjectRemarks.subjectAverage,
          classSubjectAverage: reportCardSubjectRemarks.classSubjectAverage,
          teacherRemark: reportCardSubjectRemarks.teacherRemark,
        })
        .from(reportCardSubjectRemarks)
        .innerJoin(classSubjects, eq(reportCardSubjectRemarks.classSubjectId, classSubjects.id))
        .innerJoin(subjects, eq(classSubjects.subjectId, subjects.id))
        .where(eq(reportCardSubjectRemarks.reportCardId, c.id))
        .orderBy(asc(classSubjects.displayOrder), asc(subjects.name));

      await db.insert(resultArchiveEntries).values({
        archiveId: archive.id,
        studentId: c.studentId,
        studentMatricule: c.studentMatricule,
        studentLastName: c.studentLastName,
        studentFirstName: c.studentFirstName,
        generalAverage: c.generalAverage,
        classRank: c.rank,
        levelRank: c.levelRank,
        totalStudents: c.totalStudents,
        absencesCount: c.absencesCount,
        latesCount: c.latesCount,
        honorMention: c.honorMention,
        promotionDecision: c.promotionDecision,
        councilRemark: c.councilRemark,
        subjectsJson: JSON.stringify(subjectLines),
      });
    }

    await recordAuditEvent({
      actorUserId: req.currentUser!.id,
      actorEmail: req.currentUser!.email,
      action: 'RESULT_ARCHIVE_SNAPSHOT_CREATED',
      entityType: 'result_archive',
      entityId: String(archive.id),
      details: { classId: cls.id, termId: term.id, studentsCount: cards.length },
      ipAddress: req.ip,
    });

    res.status(201).json(archive);
  } catch (error) {
    next(error);
  }
});

// Read immutable archive snapshot detail (independent of future live changes)
archiveSnapshotsRouter.get('/snapshots/:id', requireAuth, requirePermission('report_cards:read'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new ValidationError('Identifiant invalide.');

    const [archive] = await db.select().from(resultArchives).where(eq(resultArchives.id, id)).limit(1);
    if (!archive) throw new NotFoundError('Archive introuvable.');
    await assertClassInScope(req.currentUser!, archive.classId);

    const entriesRaw = await db
      .select()
      .from(resultArchiveEntries)
      .where(eq(resultArchiveEntries.archiveId, id))
      .orderBy(asc(resultArchiveEntries.classRank), asc(resultArchiveEntries.studentLastName));

    res.json({
      archive,
      entries: entriesRaw.map((e) => {
        let subjectsParsed: unknown[] = [];
        try {
          subjectsParsed = JSON.parse(e.subjectsJson) as unknown[];
        } catch {
          subjectsParsed = [];
        }
        return {
          ...e,
          subjects: subjectsParsed,
        };
      }),
    });
  } catch (error) {
    next(error);
  }
});
