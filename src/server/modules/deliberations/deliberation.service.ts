import { and, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../../../db/index.ts';
import {
  auditLogs,
  deliberationDecisions,
  deliberations,
  reportCards,
  students as studentsTable,
  users,
} from '../../../db/schema.ts';
import { assertClassInScope } from '../../middleware/accessScope.ts';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../shared/errors.ts';
import * as classRepo from '../classes/class.repository.ts';
import * as gradeRepo from '../grades/grade.repository.ts';
import { computeCohortTermResults } from '../report-cards/report-card.service.ts';
import { findTermById } from '../academic-years/academic-year.repository.ts';
import type { UserWithRoles } from '../users/user.types.ts';
import type { Decision } from './deliberation.schema.ts';

export interface Actor {
  user: UserWithRoles;
  ip?: string;
}
interface Ctx {
  classId: number;
  termId: number;
}
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export function proposeDecision(average: number | null, threshold: number): Decision {
  if (average === null) return 'A_DELIBERER';
  return average >= threshold ? 'ADMIS' : 'REDOUBLE';
}

const toText = (value: number | null) => (value === null ? null : value.toFixed(2));

/** Contrôle le périmètre et recalcule les moyennes avec le moteur officiel des bulletins. */
async function loadContext(ctx: Ctx, actor: Actor) {
  await assertClassInScope(actor.user, ctx.classId);
  const [cls, term] = await Promise.all([
    classRepo.findClassById(ctx.classId),
    findTermById(ctx.termId),
  ]);
  if (!cls) throw new NotFoundError('Classe introuvable.');
  if (!term) throw new NotFoundError('Période introuvable.');
  if (term.academicYearId !== cls.academicYearId) {
    throw new ValidationError('Cette période n’appartient pas à l’année scolaire de la classe.');
  }
  const [enrolled, cohort] = await Promise.all([
    gradeRepo.findActiveStudentsInClass(cls.id),
    computeCohortTermResults({
      academicYearId: cls.academicYearId,
      levelId: cls.levelId,
      seriesId: cls.seriesId ?? null,
      levelName: cls.levelName,
      seriesName: cls.seriesName ?? null,
      termId: term.id,
    }),
  ]);
  const students = enrolled.map((s) => {
    const result = cohort.byStudentId.get(s.studentId);
    return {
      studentId: s.studentId,
      matricule: s.matricule,
      firstName: s.firstName,
      lastName: s.lastName,
      generalAverage: result?.generalAverageOn20 ?? null,
      rank: result?.rank ?? null,
    };
  });
  return { cls, term, students };
}

function assertYearOpen(status: string) {
  if (status === 'CLOSED') throw new ForbiddenError('Année scolaire clôturée : délibération en lecture seule.');
}

async function findDeliberation(ctx: Ctx) {
  const [row] = await db
    .select()
    .from(deliberations)
    .where(and(eq(deliberations.classId, ctx.classId), eq(deliberations.termId, ctx.termId)));
  return row ?? null;
}

async function audit(tx: Tx, actor: Actor, action: string, entityId: number, details: Record<string, unknown>) {
  await tx.insert(auditLogs).values({
    actorUserId: actor.user.id,
    actorEmail: actor.user.email,
    action,
    entityType: 'DELIBERATION',
    entityId: String(entityId),
    details,
    ipAddress: actor.ip ?? null,
  });
}

/** Verrou optimiste : échoue si la délibération a changé ou n'est plus dans l'état attendu. */
async function claim(
  tx: Tx,
  id: number,
  version: number,
  from: 'DRAFT' | 'VALIDATED',
  values: Partial<typeof deliberations.$inferInsert>
) {
  const rows = await tx
    .update(deliberations)
    .set({ ...values, version: sql`${deliberations.version} + 1`, updatedAt: new Date() })
    .where(and(eq(deliberations.id, id), eq(deliberations.status, from), eq(deliberations.version, version)))
    .returning({ id: deliberations.id });
  if (rows.length === 0) {
    throw new ConflictError('La délibération a été modifiée ou verrouillée entre-temps. Actualisez la page.');
  }
}

export async function getDeliberation(ctx: Ctx, actor: Actor) {
  const { cls, term, students } = await loadContext(ctx, actor);
  const header = await findDeliberation(ctx);
  const stored = header
    ? await db.select().from(deliberationDecisions).where(eq(deliberationDecisions.deliberationId, header.id))
    : [];
  const byStudent = new Map(stored.map((d) => [d.studentId, d]));
  const locked = header?.status === 'VALIDATED';

  // Une délibération validée est restituée telle qu'elle a été arrêtée.
  const population = locked
    ? await frozenStudents(header.id)
    : students;

  const items = population
    .map((s) => {
      const d = byStudent.get(s.studentId);
      const average = locked ? (d?.generalAverage != null ? Number(d.generalAverage) : null) : s.generalAverage;
      return {
        studentId: s.studentId,
        matricule: s.matricule,
        firstName: s.firstName,
        lastName: s.lastName,
        generalAverage: average,
        rank: locked ? (d?.rank ?? null) : s.rank,
        proposedDecision: (d?.proposedDecision ?? 'A_DELIBERER') as Decision,
        finalDecision: (d?.manualDecision ?? d?.proposedDecision ?? 'A_DELIBERER') as Decision,
        isManual: Boolean(d?.manualDecision),
        justification: d?.justification ?? null,
        modifiedAt: d?.modifiedAt?.toISOString() ?? null,
        stale: !locked && Boolean(d) && d!.generalAverage !== toText(s.generalAverage),
      };
    })
    .sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity) || a.lastName.localeCompare(b.lastName));

  const [validator] = header?.validatedByUserId
    ? await db.select().from(users).where(eq(users.id, header.validatedByUserId))
    : [];
  const count = (decision: Decision) => items.filter((i) => i.finalDecision === decision).length;
  const evaluated = items.filter((i) => i.generalAverage !== null).length;
  const admitted = count('ADMIS');

  return {
    className: cls.name,
    termName: term.name,
    academicYearName: cls.academicYearName,
    yearClosed: cls.academicYearStatus === 'CLOSED',
    status: header?.status ?? 'NOT_STARTED',
    version: header?.version ?? 0,
    passThreshold: header?.passThreshold ?? 10,
    validatedAt: header?.validatedAt?.toISOString() ?? null,
    validatedBy: validator ? `${validator.firstName} ${validator.lastName}`.trim() : null,
    items,
    stats: {
      total: items.length,
      admitted,
      repeating: count('REDOUBLE'),
      pending: count('A_DELIBERER'),
      successRate: evaluated ? Math.round((admitted / evaluated) * 10000) / 100 : 0,
    },
  };
}

async function frozenStudents(deliberationId: number) {
  const rows = await db
    .select({
      studentId: studentsTable.id,
      matricule: studentsTable.matricule,
      firstName: studentsTable.firstName,
      lastName: studentsTable.lastName,
    })
    .from(deliberationDecisions)
    .innerJoin(studentsTable, eq(studentsTable.id, deliberationDecisions.studentId))
    .where(eq(deliberationDecisions.deliberationId, deliberationId));
  return rows.map((r) => ({ ...r, generalAverage: null as number | null, rank: null as number | null }));
}

export async function generateProposals(ctx: Ctx & { passThreshold?: number }, actor: Actor) {
  const { cls, students } = await loadContext(ctx, actor);
  assertYearOpen(cls.academicYearStatus);
  if (students.length === 0) throw new ValidationError('Aucun élève actif inscrit dans cette classe.');

  await db.transaction(async (tx) => {
    await tx
      .insert(deliberations)
      .values({ classId: ctx.classId, termId: ctx.termId })
      .onConflictDoNothing();
    const [header] = await tx
      .select()
      .from(deliberations)
      .where(and(eq(deliberations.classId, ctx.classId), eq(deliberations.termId, ctx.termId)));
    if (header.status === 'VALIDATED') {
      throw new ConflictError('Délibération validée et verrouillée : réouvrez-la avant toute modification.');
    }
    const threshold = ctx.passThreshold ?? header.passThreshold;
    await claim(tx, header.id, header.version, 'DRAFT', { passThreshold: threshold });

    for (const s of students) {
      const values = {
        generalAverage: toText(s.generalAverage),
        rank: s.rank,
        proposedDecision: proposeDecision(s.generalAverage, threshold),
      };
      // Les décisions manuelles (manualDecision) sont conservées.
      await tx
        .insert(deliberationDecisions)
        .values({ deliberationId: header.id, studentId: s.studentId, ...values })
        .onConflictDoUpdate({
          target: [deliberationDecisions.deliberationId, deliberationDecisions.studentId],
          set: values,
        });
    }
    const keep = new Set(students.map((s) => s.studentId));
    const stored = await tx
      .select({ id: deliberationDecisions.id, studentId: deliberationDecisions.studentId })
      .from(deliberationDecisions)
      .where(eq(deliberationDecisions.deliberationId, header.id));
    const obsolete = stored.filter((d) => !keep.has(d.studentId)).map((d) => d.id);
    if (obsolete.length > 0) {
      await tx.delete(deliberationDecisions).where(inArray(deliberationDecisions.id, obsolete));
    }
    await audit(tx, actor, 'DELIBERATION_PROPOSALS_GENERATED', header.id, {
      ...ctx,
      passThreshold: threshold,
      students: students.length,
    });
  });
  return getDeliberation(ctx, actor);
}

export async function decide(
  input: Ctx & { version: number; studentIds: number[]; decision: Decision; justification: string },
  actor: Actor
) {
  const { cls } = await loadContext(input, actor);
  assertYearOpen(cls.academicYearStatus);
  const header = await findDeliberation(input);
  if (!header) throw new NotFoundError('Générez d’abord les propositions.');

  await db.transaction(async (tx) => {
    await claim(tx, header.id, input.version, 'DRAFT', {});
    const ids = [...new Set(input.studentIds)];
    const where = and(
      eq(deliberationDecisions.deliberationId, header.id),
      inArray(deliberationDecisions.studentId, ids)
    );
    const previous = await tx.select().from(deliberationDecisions).where(where);
    if (previous.length !== ids.length) {
      throw new ValidationError('Un élève sélectionné ne fait pas partie de cette délibération.');
    }
    await tx
      .update(deliberationDecisions)
      .set({
        manualDecision: input.decision,
        justification: input.justification,
        modifiedByUserId: actor.user.id,
        modifiedAt: new Date(),
      })
      .where(where);
    await audit(tx, actor, 'DELIBERATION_DECISION_CHANGED', header.id, {
      decision: input.decision,
      justification: input.justification,
      previous: previous.map((p) => ({
        studentId: p.studentId,
        decision: p.manualDecision ?? p.proposedDecision,
      })),
    });
  });
  return getDeliberation(input, actor);
}

export async function validate(input: Ctx & { version: number }, actor: Actor) {
  const { cls, students } = await loadContext(input, actor);
  assertYearOpen(cls.academicYearStatus);
  const header = await findDeliberation(input);
  if (!header) throw new NotFoundError('Générez d’abord les propositions.');
  if (header.status === 'VALIDATED') throw new ConflictError('Cette délibération est déjà validée.');

  await db.transaction(async (tx) => {
    await claim(tx, header.id, input.version, 'DRAFT', {
      status: 'VALIDATED',
      validatedByUserId: actor.user.id,
      validatedAt: new Date(),
    });
    const stored = await tx
      .select()
      .from(deliberationDecisions)
      .where(eq(deliberationDecisions.deliberationId, header.id));
    const byStudent = new Map(stored.map((d) => [d.studentId, d]));
    const cards = await tx
      .select()
      .from(reportCards)
      .where(and(eq(reportCards.classId, input.classId), eq(reportCards.termId, input.termId)));
    const cardByStudent = new Map(cards.map((c) => [c.studentId, c]));

    if (students.length === 0 || stored.length !== students.length) {
      throw new ValidationError('La liste des élèves a changé : régénérez les propositions.');
    }
    const problems: string[] = [];
    for (const s of students) {
      const name = `${s.lastName} ${s.firstName}`;
      const d = byStudent.get(s.studentId);
      const card = cardByStudent.get(s.studentId);
      const final = d?.manualDecision ?? d?.proposedDecision ?? 'A_DELIBERER';
      if (s.generalAverage === null) problems.push(`${name} : moyenne absente`);
      else if (!d || d.generalAverage !== toText(s.generalAverage)) problems.push(`${name} : moyenne modifiée, régénérez les propositions`);
      else if (final === 'A_DELIBERER') problems.push(`${name} : décision manquante`);
      else if (!card) problems.push(`${name} : bulletin non généré`);
      else if (card.generalAverage !== d.generalAverage) problems.push(`${name} : bulletin à régénérer`);
      else if (card.status === 'VALIDATED' && card.promotionDecision !== final) {
        problems.push(`${name} : bulletin validé à rouvrir`);
      } else if (card.status !== 'VALIDATED') {
        await tx
          .update(reportCards)
          .set({ promotionDecision: final, updatedAt: new Date() })
          .where(eq(reportCards.id, card.id));
      }
    }
    // Toute anomalie annule l'ensemble de la transaction : aucune validation partielle.
    if (problems.length > 0) {
      throw new ValidationError(
        `Validation refusée (${problems.length}) : ${problems.slice(0, 5).join(' ; ')}${problems.length > 5 ? '…' : ''}`,
        { problems }
      );
    }
    await audit(tx, actor, 'DELIBERATION_VALIDATED', header.id, {
      classId: input.classId,
      termId: input.termId,
      passThreshold: header.passThreshold,
      decisions: stored.map((d) => ({ studentId: d.studentId, decision: d.manualDecision ?? d.proposedDecision })),
    });
  });
  return getDeliberation(input, actor);
}

export async function reopen(input: Ctx & { reason: string }, actor: Actor) {
  const { cls } = await loadContext(input, actor);
  assertYearOpen(cls.academicYearStatus);
  const header = await findDeliberation(input);
  if (!header || header.status !== 'VALIDATED') {
    throw new ConflictError('Seule une délibération validée peut être réouverte.');
  }
  await db.transaction(async (tx) => {
    await claim(tx, header.id, header.version, 'VALIDATED', {
      status: 'DRAFT',
      validatedByUserId: null,
      validatedAt: null,
      reopenedByUserId: actor.user.id,
      reopenedAt: new Date(),
      reopenReason: input.reason,
    });
    // Les bulletins validés restent intacts ; seuls les brouillons perdent la décision officielle.
    await tx
      .update(reportCards)
      .set({ promotionDecision: 'A_DELIBERER', updatedAt: new Date() })
      .where(
        and(
          eq(reportCards.classId, input.classId),
          eq(reportCards.termId, input.termId),
          eq(reportCards.status, 'DRAFT')
        )
      );
    await audit(tx, actor, 'DELIBERATION_REOPENED', header.id, {
      reason: input.reason,
      previousValidatorId: header.validatedByUserId,
      previousValidatedAt: header.validatedAt?.toISOString() ?? null,
    });
  });
  return getDeliberation(input, actor);
}

const LABELS: Record<Decision, string> = {
  ADMIS: 'Admis(e)',
  REDOUBLE: 'Redouble',
  ORIENTE: 'Orienté(e)',
  EXCLU: 'Exclu(e)',
  A_DELIBERER: 'À délibérer',
};

function csvCell(value: unknown): string {
  let text = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`; // injection de formules
  return `"${text.replace(/"/g, '""')}"`;
}

export async function exportCsv(ctx: Ctx, actor: Actor): Promise<string> {
  const data = await getDeliberation(ctx, actor);
  const state = data.status === 'VALIDATED' ? 'VALIDÉE' : 'PROVISOIRE';
  const rows = [
    ['Classe', 'Période', 'Année', 'État', 'Rang', 'Matricule', 'Nom', 'Prénom', 'Moyenne /20', 'Proposition', 'Décision finale', 'Justification'],
    ...data.items.map((i) => [
      data.className, data.termName, data.academicYearName, state, i.rank, i.matricule, i.lastName, i.firstName,
      i.generalAverage?.toFixed(2), LABELS[i.proposedDecision], LABELS[i.finalDecision], i.justification,
    ]),
  ];
  return `\uFEFF${rows.map((r) => r.map(csvCell).join(';')).join('\r\n')}\r\n`;
}
