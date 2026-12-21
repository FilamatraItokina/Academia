import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../shared/errors.ts';
import { recordAuditEvent } from '../audit/audit.service.ts';
import * as repo from './academic-year.repository.ts';
import type {
  CreateAcademicYearInput,
  CreateTermInput,
  DuplicateAcademicYearInput,
  GenerateTermsInput,
  ReopenAcademicYearInput,
  UpdateAcademicYearInput,
  UpdateTermInput,
} from './academic-year.schema.ts';
import type { AcademicYearItem, TermItem, TermType } from './academic-year.types.ts';

function toIsoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function shiftIsoDateByYears(isoDate: string, yearsDelta = 1): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) {
    return isoDate;
  }
  const targetYear = y + yearsDelta;
  const maxDayInMonth = new Date(Date.UTC(targetYear, m, 0)).getUTCDate();
  const safeDay = Math.min(d, maxDayInMonth);
  return `${targetYear}-${String(m).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
}

export function suggestNextAcademicYearName(currentName: string): string {
  const match = /(\d{4})\s*[-/]\s*(\d{4})/.exec(currentName);
  if (match) {
    const startY = Number(match[1]) + 1;
    const endY = Number(match[2]) + 1;
    return `${startY}-${endY}`;
  }
  return `${currentName} (suite)`;
}

export function generatePeriodsForYear(
  startDate: string,
  endDate: string,
  mode: 'TRIMESTER' | 'SEMESTER' | 'BIMESTER' | 'NONE'
): Array<{
  name: string;
  termType: TermType;
  orderIndex: number;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
}> {
  if (mode === 'NONE') return [];

  const startMs = Date.parse(`${startDate}T00:00:00Z`);
  const endMs = Date.parse(`${endDate}T00:00:00Z`);
  const rawDays = Math.max(1, Math.round((endMs - startMs) / 86400000));
  const count =
    mode === 'TRIMESTER'
      ? 3
      : mode === 'SEMESTER'
        ? 2
        : rawDays >= 330
          ? 6
          : 5;
  const label =
    mode === 'TRIMESTER'
      ? 'Trimestre'
      : mode === 'SEMESTER'
        ? 'Semestre'
        : 'Bimestre';
  const totalDays = Math.max(count, rawDays);
  const sliceDays = Math.floor(totalDays / count);

  const periods: Array<{
    name: string;
    termType: TermType;
    orderIndex: number;
    startDate: string;
    endDate: string;
    isCurrent: boolean;
  }> = [];

  for (let i = 0; i < count; i++) {
    const pStartMs = startMs + i * sliceDays * 86400000;
    const pEndMs =
      i === count - 1 ? endMs : startMs + ((i + 1) * sliceDays - 1) * 86400000;
    periods.push({
      name: `${label} ${i + 1}`,
      termType: mode,
      orderIndex: i + 1,
      startDate: toIsoDate(pStartMs),
      endDate: toIsoDate(Math.max(pStartMs + 86400000, pEndMs)),
      isCurrent: i === 0,
    });
  }
  return periods;
}

export function validateTermDates(
  year: { startDate: string; endDate: string },
  candidate: { startDate: string; endDate: string },
  existingTerms: TermItem[],
  excludeTermId?: number
): void {
  if (candidate.startDate < year.startDate || candidate.endDate > year.endDate) {
    throw new ValidationError(
      `Les dates de la période doivent être comprises entre le ${year.startDate} et le ${year.endDate}.`
    );
  }
  for (const other of existingTerms) {
    if (excludeTermId !== undefined && other.id === excludeTermId) continue;
    const overlaps =
      candidate.startDate <= other.endDate && candidate.endDate >= other.startDate;
    if (overlaps) {
      throw new ConflictError(
        `Les dates chevauchent la période existante « ${other.name} » (${other.startDate} au ${other.endDate}).`
      );
    }
  }
}

export async function listAcademicYears(): Promise<AcademicYearItem[]> {
  return await repo.findAllAcademicYears();
}

export async function createAcademicYear(
  input: CreateAcademicYearInput,
  actor: { id: number; email: string; ipAddress?: string | null }
): Promise<AcademicYearItem> {
  const existing = await repo.findAcademicYearByName(input.name);
  if (existing) {
    throw new ConflictError(`L’année scolaire « ${input.name} » existe déjà.`);
  }

  const initialTerms = generatePeriodsForYear(
    input.startDate,
    input.endDate,
    input.autoGeneratePeriods
  );

  const created = await repo.createAcademicYearWithTerms({
    name: input.name,
    slogan: input.slogan ?? null,
    startDate: input.startDate,
    endDate: input.endDate,
    initialTerms,
  });

  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: 'ACADEMIC_YEAR_CREATED',
    entityType: 'academic_year',
    entityId: created.id,
    details: { name: created.name, termsCount: created.terms.length },
    ipAddress: actor.ipAddress,
  });

  return created;
}

export async function updateAcademicYear(
  id: number,
  input: UpdateAcademicYearInput,
  actor: { id: number; email: string; ipAddress?: string | null }
): Promise<AcademicYearItem> {
  const year = await repo.findAcademicYearById(id);
  if (!year) throw new NotFoundError('Année scolaire introuvable.');
  if (year.status === 'CLOSED') {
    throw new ForbiddenError(
      'Une année scolaire clôturée ne peut pas être modifiée directement. Réouvrez-la d’abord.'
    );
  }

  const nextStart = input.startDate ?? year.startDate;
  const nextEnd = input.endDate ?? year.endDate;
  if (nextStart >= nextEnd) {
    throw new ValidationError('La date de fin doit être postérieure à la date de début.');
  }

  // Ensure existing terms still fit within updated year bounds
  for (const t of year.terms) {
    if (t.startDate < nextStart || t.endDate > nextEnd) {
      throw new ConflictError(
        `La période « ${t.name} » (${t.startDate} – ${t.endDate}) sortirait des nouvelles bornes de l’année.`
      );
    }
  }

  if (input.name && input.name !== year.name) {
    const dup = await repo.findAcademicYearByName(input.name);
    if (dup) throw new ConflictError(`L’année scolaire « ${input.name} » existe déjà.`);
  }

  const updated = await repo.updateAcademicYearRecord(id, input);
  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: 'ACADEMIC_YEAR_UPDATED',
    entityType: 'academic_year',
    entityId: updated.id,
    details: { name: updated.name, startDate: updated.startDate, endDate: updated.endDate },
    ipAddress: actor.ipAddress,
  });
  return updated;
}

export async function activateAcademicYear(
  id: number,
  actor: { id: number; email: string; ipAddress?: string | null }
): Promise<AcademicYearItem> {
  const year = await repo.findAcademicYearById(id);
  if (!year) throw new NotFoundError('Année scolaire introuvable.');
  if (year.status === 'CLOSED') {
    throw new ForbiddenError(
      'Cette année scolaire est clôturée. Utilisez la réouverture pour la remettre en service.'
    );
  }
  if (year.status === 'ACTIVE') return year;

  const activated = await repo.activateAcademicYearTransaction(id);
  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: 'ACADEMIC_YEAR_ACTIVATED',
    entityType: 'academic_year',
    entityId: activated.id,
    details: { name: activated.name },
    ipAddress: actor.ipAddress,
  });
  return activated;
}

export async function reopenAcademicYear(
  id: number,
  input: ReopenAcademicYearInput,
  actor: { id: number; email: string; ipAddress?: string | null }
): Promise<AcademicYearItem> {
  const year = await repo.findAcademicYearById(id);
  if (!year) throw new NotFoundError('Année scolaire introuvable.');
  if (year.status !== 'CLOSED') {
    throw new ValidationError('Seule une année scolaire clôturée peut être réouverte.');
  }

  const reopened = await repo.reopenAcademicYearTransaction(id, input.targetStatus);
  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: 'ACADEMIC_YEAR_REOPENED',
    entityType: 'academic_year',
    entityId: reopened.id,
    details: { name: reopened.name, targetStatus: input.targetStatus },
    ipAddress: actor.ipAddress,
  });
  return reopened;
}

export async function closeAcademicYear(
  id: number,
  actor: { id: number; email: string; ipAddress?: string | null }
): Promise<AcademicYearItem> {
  const year = await repo.findAcademicYearById(id);
  if (!year) throw new NotFoundError('Année scolaire introuvable.');
  if (year.status === 'CLOSED') return year;

  const closed = await repo.closeAcademicYearRecord(id);
  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: 'ACADEMIC_YEAR_CLOSED',
    entityType: 'academic_year',
    entityId: closed.id,
    details: { name: closed.name },
    ipAddress: actor.ipAddress,
  });
  return closed;
}

export async function deleteAcademicYear(
  id: number,
  force: boolean,
  actor: { id: number; email: string; ipAddress?: string | null }
): Promise<void> {
  const year = await repo.findAcademicYearById(id);
  if (!year) throw new NotFoundError('Année scolaire introuvable.');

  if (year.status === 'ACTIVE') {
    throw new ConflictError(
      'Impossible de supprimer l’année scolaire active en cours. Clôturez-la ou activez une autre année d’abord.'
    );
  }

  const stats = year.stats ?? {
    classesCount: 0,
    enrollmentsCount: 0,
    assessmentsCount: 0,
    reportCardsCount: 0,
    attendanceCount: 0,
  };
  const totalLinked =
    stats.classesCount +
    stats.enrollmentsCount +
    stats.assessmentsCount +
    stats.reportCardsCount +
    stats.attendanceCount;

  if (totalLinked > 0 && !force) {
    throw new ConflictError(
      `Cette année contient des données liées (${stats.classesCount} classe(s), ${stats.enrollmentsCount} inscription(s), ${stats.assessmentsCount} évaluation(s), ${stats.reportCardsCount} bulletin(s)). Confirmez la suppression complète pour tout effacer.`
    );
  }

  await repo.deleteAcademicYearTransaction(id);

  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: 'ACADEMIC_YEAR_DELETED',
    entityType: 'academic_year',
    entityId: id,
    details: {
      name: year.name,
      previousStatus: year.status,
      force,
      stats,
    },
    ipAddress: actor.ipAddress,
  });
}

export async function duplicateAcademicYear(
  sourceYearId: number,
  input: DuplicateAcademicYearInput,
  actor: { id: number; email: string; ipAddress?: string | null }
): Promise<{ year: AcademicYearItem; copiedClassesCount: number; copiedSubjectsCount: number }> {
  const source = await repo.findAcademicYearById(sourceYearId);
  if (!source) throw new NotFoundError('Année scolaire source introuvable.');

  const existing = await repo.findAcademicYearByName(input.name);
  if (existing) {
    throw new ConflictError(`L’année scolaire « ${input.name} » existe déjà.`);
  }

  let initialTerms: Array<{
    name: string;
    termType: TermType;
    orderIndex: number;
    startDate: string;
    endDate: string;
    isCurrent: boolean;
  }> = [];

  if (input.periodMode === 'COPY_SHIFTED') {
    if (source.terms.length > 0) {
      initialTerms = source.terms.map((t, idx) => {
        const shiftedStart = shiftIsoDateByYears(t.startDate, 1);
        const shiftedEnd = shiftIsoDateByYears(t.endDate, 1);
        const clampedStart = shiftedStart < input.startDate ? input.startDate : shiftedStart;
        const clampedEnd = shiftedEnd > input.endDate ? input.endDate : shiftedEnd;
        if (clampedStart >= clampedEnd) {
          throw new ValidationError(
            `Impossible de transposer automatiquement la période « ${t.name} » dans les dates choisies. Choisissez une génération en trimestres, semestres ou bimestres.`
          );
        }
        return {
          name: t.name,
          termType: t.termType,
          orderIndex: t.orderIndex,
          startDate: clampedStart,
          endDate: clampedEnd,
          isCurrent: idx === 0,
        };
      });
    } else {
      initialTerms = generatePeriodsForYear(input.startDate, input.endDate, 'TRIMESTER');
    }
  } else {
    initialTerms = generatePeriodsForYear(input.startDate, input.endDate, input.periodMode);
  }

  const result = await repo.duplicateAcademicYearTransaction({
    sourceYearId,
    name: input.name,
    slogan: input.slogan ?? null,
    startDate: input.startDate,
    endDate: input.endDate,
    initialTerms,
    copyClasses: input.copyClasses,
    copyCurriculum: input.copyClasses && input.copyCurriculum,
  });

  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: 'ACADEMIC_YEAR_DUPLICATED',
    entityType: 'academic_year',
    entityId: result.year.id,
    details: {
      sourceYearName: source.name,
      targetYearName: result.year.name,
      copiedClassesCount: result.copiedClassesCount,
      copiedSubjectsCount: result.copiedSubjectsCount,
    },
    ipAddress: actor.ipAddress,
  });

  return result;
}

export async function generateYearTerms(
  yearId: number,
  input: GenerateTermsInput,
  actor: { id: number; email: string; ipAddress?: string | null }
): Promise<AcademicYearItem> {
  const year = await repo.findAcademicYearById(yearId);
  if (!year) throw new NotFoundError('Année scolaire introuvable.');
  if (year.status === 'CLOSED') {
    throw new ForbiddenError('Impossible de générer des périodes sur une année clôturée.');
  }

  if (year.terms.length > 0) {
    if (!input.replaceExisting) {
      throw new ConflictError(
        'Cette année contient déjà des périodes. Activez le remplacement pour les régénérer.'
      );
    }
    const deps = await repo.countTermDependencies(year.terms.map((t) => t.id));
    if (deps.assessmentsCount > 0 || deps.reportCardsCount > 0) {
      throw new ConflictError(
        `Impossible de remplacer les périodes existantes : ${deps.assessmentsCount} évaluation(s) et ${deps.reportCardsCount} bulletin(s) y sont déjà rattachés.`
      );
    }
  }

  const generated = generatePeriodsForYear(year.startDate, year.endDate, input.mode);
  const updated = await repo.replaceTermsTransaction(yearId, generated);

  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: 'ACADEMIC_YEAR_TERMS_GENERATED',
    entityType: 'academic_year',
    entityId: yearId,
    details: { mode: input.mode, termsCount: updated.terms.length },
    ipAddress: actor.ipAddress,
  });

  return updated;
}

export async function addTerm(
  academicYearId: number,
  input: CreateTermInput,
  actor: { id: number; email: string; ipAddress?: string | null }
): Promise<TermItem> {
  const year = await repo.findAcademicYearById(academicYearId);
  if (!year) throw new NotFoundError('Année scolaire introuvable.');
  if (year.status === 'CLOSED') {
    throw new ForbiddenError('Impossible d’ajouter une période à une année clôturée.');
  }

  if (year.terms.some((t) => t.orderIndex === input.orderIndex)) {
    throw new ConflictError(`Une période d’ordre ${input.orderIndex} existe déjà.`);
  }

  validateTermDates(year, input, year.terms);
  const created = await repo.insertTermRecord({
    academicYearId,
    ...input,
  });

  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: 'TERM_CREATED',
    entityType: 'term',
    entityId: created.id,
    details: { academicYearId, name: created.name },
    ipAddress: actor.ipAddress,
  });
  return created;
}

export async function updateTerm(
  termId: number,
  input: UpdateTermInput,
  actor: { id: number; email: string; ipAddress?: string | null }
): Promise<TermItem> {
  const existing = await repo.findTermById(termId);
  if (!existing) throw new NotFoundError('Période introuvable.');

  const year = await repo.findAcademicYearById(existing.academicYearId);
  if (!year) throw new NotFoundError('Année scolaire introuvable.');
  if (year.status === 'CLOSED') {
    throw new ForbiddenError('Impossible de modifier une période d’une année clôturée.');
  }

  if (
    input.orderIndex !== undefined &&
    input.orderIndex !== existing.orderIndex &&
    year.terms.some((t) => t.id !== termId && t.orderIndex === input.orderIndex)
  ) {
    throw new ConflictError(`Une période d’ordre ${input.orderIndex} existe déjà.`);
  }

  const nextStart = input.startDate ?? existing.startDate;
  const nextEnd = input.endDate ?? existing.endDate;
  if (nextStart >= nextEnd) {
    throw new ValidationError('La date de fin doit être postérieure à la date de début.');
  }

  validateTermDates(
    year,
    { startDate: nextStart, endDate: nextEnd },
    year.terms,
    termId
  );

  const updated = await repo.updateTermRecord(termId, input);
  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: 'TERM_UPDATED',
    entityType: 'term',
    entityId: updated.id,
    details: { name: updated.name, startDate: updated.startDate, endDate: updated.endDate },
    ipAddress: actor.ipAddress,
  });
  return updated;
}

export async function setCurrentTerm(
  termId: number,
  actor: { id: number; email: string; ipAddress?: string | null }
): Promise<TermItem> {
  const existing = await repo.findTermById(termId);
  if (!existing) throw new NotFoundError('Période introuvable.');

  const year = await repo.findAcademicYearById(existing.academicYearId);
  if (!year) throw new NotFoundError('Année scolaire introuvable.');
  if (year.status === 'CLOSED') {
    throw new ForbiddenError('Impossible d’activer une période sur une année clôturée.');
  }

  const updated = await repo.setCurrentTermTransaction(existing.academicYearId, termId);
  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: 'TERM_SET_CURRENT',
    entityType: 'term',
    entityId: updated.id,
    details: { academicYearId: existing.academicYearId, name: updated.name },
    ipAddress: actor.ipAddress,
  });
  return updated;
}

export async function deleteTerm(
  termId: number,
  actor: { id: number; email: string; ipAddress?: string | null }
): Promise<void> {
  const existing = await repo.findTermById(termId);
  if (!existing) throw new NotFoundError('Période introuvable.');
  const year = await repo.findAcademicYearById(existing.academicYearId);
  if (year?.status === 'CLOSED') {
    throw new ForbiddenError('Impossible de supprimer une période d’une année clôturée.');
  }

  const deps = await repo.countTermDependencies([termId]);
  if (deps.assessmentsCount > 0 || deps.reportCardsCount > 0) {
    throw new ConflictError(
      `Impossible de supprimer « ${existing.name} » : ${deps.assessmentsCount} évaluation(s) et ${deps.reportCardsCount} bulletin(s) y sont rattachés.`
    );
  }

  await repo.deleteTermRecord(termId);
  await recordAuditEvent({
    actorUserId: actor.id,
    actorEmail: actor.email,
    action: 'TERM_DELETED',
    entityType: 'term',
    entityId: termId,
    details: { name: existing.name },
    ipAddress: actor.ipAddress,
  });
}
