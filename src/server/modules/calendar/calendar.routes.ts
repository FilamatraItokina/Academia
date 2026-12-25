import { and, asc, eq, gte, lte } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../../db/index.ts';
import { academicYears, examSessions, schoolEvents, terms } from '../../../db/schema.ts';
import { requireAuth, requirePermission } from '../../middleware/auth.ts';
import { NotFoundError, ValidationError } from '../../shared/errors.ts';

export const calendarRouter = Router();

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format AAAA-MM-JJ requis.');
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#1e4ed8');

const createCalendarEventSchema = z
  .object({
    title: z.string().trim().min(2).max(140),
    category: z.enum(['EXAM', 'MEETING', 'HOLIDAY', 'OTHER']).default('OTHER'),
    description: z.string().trim().max(1000).default(''),
    startDate: isoDate,
    endDate: isoDate.nullable().optional(),
    startTime: z.string().trim().max(10).default(''),
    location: z.string().trim().max(120).default(''),
    targetAudience: z.enum(['ALL', 'STAFF', 'TEACHERS', 'STUDENTS_PARENTS']).default('ALL'),
    isAdministrative: z.boolean().default(false),
    color: hexColor,
    academicYearId: z.coerce.number().int().positive().nullable().optional(),
  })
  .refine((d) => !d.endDate || d.endDate >= d.startDate, {
    message: 'La date de fin doit être postérieure ou égale à la date de début.',
    path: ['endDate'],
  });

const updateCalendarEventSchema = z.object({
  title: z.string().trim().min(2).max(140).optional(),
  category: z.enum(['EXAM', 'MEETING', 'HOLIDAY', 'OTHER']).optional(),
  description: z.string().trim().max(1000).optional(),
  startDate: isoDate.optional(),
  endDate: isoDate.nullable().optional(),
  startTime: z.string().trim().max(10).optional(),
  location: z.string().trim().max(120).optional(),
  targetAudience: z.enum(['ALL', 'STAFF', 'TEACHERS', 'STUDENTS_PARENTS']).optional(),
  isAdministrative: z.boolean().optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  academicYearId: z.coerce.number().int().positive().nullable().optional(),
});

// Unified synchronized calendar view (NO duplication: aggregates directly from live tables)
calendarRouter.get('/', requireAuth, requirePermission('calendar:read'), async (req, res, next) => {
  try {
    const start = typeof req.query.start === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.start) ? req.query.start : null;
    const end = typeof req.query.end === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.end) ? req.query.end : null;
    const yearId = req.query.academicYearId ? Number(req.query.academicYearId) : null;

    const eventConds = [];
    if (start) eventConds.push(gte(schoolEvents.startDate, start));
    if (end) eventConds.push(lte(schoolEvents.startDate, end));
    if (yearId && Number.isInteger(yearId)) eventConds.push(eq(schoolEvents.academicYearId, yearId));

    const [eventRows, termRows, examRows] = await Promise.all([
      db
        .select()
        .from(schoolEvents)
        .where(eventConds.length > 0 ? and(...eventConds) : undefined)
        .orderBy(asc(schoolEvents.startDate)),
      db
        .select({
          id: terms.id,
          name: terms.name,
          startDate: terms.startDate,
          endDate: terms.endDate,
          academicYearId: terms.academicYearId,
          academicYearName: academicYears.name,
          isCurrent: terms.isCurrent,
        })
        .from(terms)
        .innerJoin(academicYears, eq(terms.academicYearId, academicYears.id))
        .where(yearId && Number.isInteger(yearId) ? eq(terms.academicYearId, yearId) : undefined)
        .orderBy(asc(terms.startDate)),
      db
        .select({
          id: examSessions.id,
          name: examSessions.name,
          examType: examSessions.examType,
          startDate: examSessions.startDate,
          endDate: examSessions.endDate,
          status: examSessions.status,
          academicYearId: examSessions.academicYearId,
          academicYearName: academicYears.name,
        })
        .from(examSessions)
        .innerJoin(academicYears, eq(examSessions.academicYearId, academicYears.id))
        .where(yearId && Number.isInteger(yearId) ? eq(examSessions.academicYearId, yearId) : undefined)
        .orderBy(asc(examSessions.startDate)),
    ]);

    const items = [
      ...eventRows.map((e) => ({
        uid: `event:${e.id}`,
        sourceId: e.id,
        sourceType: e.isAdministrative ? 'ADMIN_DATE' : 'EVENT',
        title: e.title,
        category: e.category,
        description: e.description,
        startDate: e.startDate,
        endDate: e.endDate || e.startDate,
        startTime: e.startTime,
        location: e.location,
        color: e.color || (e.isAdministrative ? '#b45309' : '#1e4ed8'),
        isAdministrative: Boolean(e.isAdministrative),
        editable: true,
        academicYearId: e.academicYearId,
      })),
      ...termRows
        .filter((t) => (!start || t.endDate >= start) && (!end || t.startDate <= end))
        .map((t) => ({
          uid: `term:${t.id}`,
          sourceId: t.id,
          sourceType: 'TERM',
          title: `${t.name} (${t.academicYearName})`,
          category: 'TERM',
          description: t.isCurrent ? 'Période scolaire en cours' : 'Période académique',
          startDate: t.startDate,
          endDate: t.endDate,
          startTime: '',
          location: '',
          color: '#0f766e',
          isAdministrative: false,
          editable: false,
          academicYearId: t.academicYearId,
        })),
      ...examRows
        .filter((ex) => (!start || ex.endDate >= start) && (!end || ex.startDate <= end))
        .map((ex) => ({
          uid: `exam:${ex.id}`,
          sourceId: ex.id,
          sourceType: 'EXAM_SESSION',
          title: ex.name,
          category: 'EXAM',
          description: `Session d’examen (${ex.examType}) — ${ex.academicYearName}`,
          startDate: ex.startDate,
          endDate: ex.endDate,
          startTime: '',
          location: '',
          color: '#be123c',
          isAdministrative: false,
          editable: false,
          academicYearId: ex.academicYearId,
        })),
    ].sort((a, b) => a.startDate.localeCompare(b.startDate));

    // Deduplicate strictly by uid
    const uniqueMap = new Map(items.map((item) => [item.uid, item]));
    res.json({ items: Array.from(uniqueMap.values()) });
  } catch (error) {
    next(error);
  }
});

calendarRouter.post('/events', requireAuth, requirePermission('calendar:manage'), async (req, res, next) => {
  try {
    const parsed = createCalendarEventSchema.safeParse(req.body);
    if (!parsed.success) throw new ValidationError('Événement invalide.', parsed.error.flatten());
    const [created] = await db
      .insert(schoolEvents)
      .values({
        title: parsed.data.title,
        category: parsed.data.category,
        description: parsed.data.description,
        startDate: parsed.data.startDate,
        endDate: parsed.data.endDate ?? null,
        startTime: parsed.data.startTime,
        location: parsed.data.location,
        targetAudience: parsed.data.targetAudience,
        isAdministrative: parsed.data.isAdministrative,
        color: parsed.data.color,
        academicYearId: parsed.data.academicYearId ?? null,
        createdByUserId: req.currentUser!.id,
      })
      .returning();
    res.status(201).json(created);
  } catch (error) {
    next(error);
  }
});

calendarRouter.patch('/events/:id', requireAuth, requirePermission('calendar:manage'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new ValidationError('Identifiant invalide.');
    const parsed = updateCalendarEventSchema.safeParse(req.body);
    if (!parsed.success) throw new ValidationError('Données invalides.', parsed.error.flatten());
    const [updated] = await db
      .update(schoolEvents)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(schoolEvents.id, id))
      .returning();
    if (!updated) throw new NotFoundError('Événement introuvable.');
    res.json(updated);
  } catch (error) {
    next(error);
  }
});

calendarRouter.delete('/events/:id', requireAuth, requirePermission('calendar:manage'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new ValidationError('Identifiant invalide.');
    await db.delete(schoolEvents).where(eq(schoolEvents.id, id));
    res.status(204).send();
  } catch (error) {
    next(error);
  }
});
