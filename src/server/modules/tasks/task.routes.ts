import { and, asc, desc, eq, or } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../../db/index.ts';
import { internalNotifications, tasks, users } from '../../../db/schema.ts';
import { hasPermission, requireAuth, requirePermission } from '../../middleware/auth.ts';
import { ForbiddenError, NotFoundError, ValidationError } from '../../shared/errors.ts';

export const tasksRouter = Router();

const TASK_STATUSES = ['TODO', 'IN_PROGRESS', 'DONE', 'CANCELLED'] as const;
const TASK_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const;

export function isValidCalendarDate(dateStr: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

export function normalizeAndValidateScheduledAt(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  // Date only: YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return isValidCalendarDate(trimmed) ? trimmed : '__INVALID__';
  }

  // Date + time: YYYY-MM-DDTHH:MM (or space separator, optional :SS)
  const dtMatch = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:Z)?$/.exec(trimmed);
  if (!dtMatch) return '__INVALID__';
  const datePart = dtMatch[1];
  const hour = Number(dtMatch[2]);
  const minute = Number(dtMatch[3]);
  const second = dtMatch[4] !== undefined ? Number(dtMatch[4]) : 0;
  if (!isValidCalendarDate(datePart) || hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59) {
    return '__INVALID__';
  }
  return `${datePart}T${dtMatch[2]}:${dtMatch[3]}`;
}

export function computeTaskTemporalFlags(task: { status: string; dueDate: string | null; scheduledAt: string | null }, now: Date = new Date()) {
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const isClosed = task.status === 'DONE' || task.status === 'CANCELLED';
  const isScheduled = Boolean(task.scheduledAt);
  const effectiveDate = task.dueDate ?? (task.scheduledAt ? task.scheduledAt.slice(0, 10) : null);

  let isOverdue = false;
  if (!isClosed && effectiveDate) {
    if (task.dueDate) {
      isOverdue = task.dueDate < todayStr;
    } else if (task.scheduledAt && task.scheduledAt.includes('T')) {
      const scheduledTime = new Date(task.scheduledAt);
      isOverdue = Number.isFinite(scheduledTime.getTime()) && scheduledTime.getTime() < now.getTime();
    } else if (task.scheduledAt) {
      isOverdue = task.scheduledAt < todayStr;
    }
  }

  const isUpcoming = !isClosed && !isOverdue && Boolean(effectiveDate && effectiveDate >= todayStr);
  return { isOverdue, isUpcoming, isScheduled };
}

const isoDateOpt = z
  .string()
  .trim()
  .transform((v) => (v === '' ? null : v))
  .refine((v) => v === null || isValidCalendarDate(v), {
    message: 'Date d’échéance invalide (format AAAA-MM-JJ).',
  })
  .nullable()
  .optional();

const scheduledAtOpt = z
  .string()
  .trim()
  .max(40)
  .transform((v) => normalizeAndValidateScheduledAt(v))
  .refine((v) => v !== '__INVALID__', {
    message: 'Date/heure planifiée invalide (AAAA-MM-JJ ou AAAA-MM-JJTHH:MM).',
  })
  .nullable()
  .optional();

const createTaskSchema = z.object({
  title: z.string().trim().min(2, 'Titre requis.').max(140),
  description: z.string().trim().max(1500).default(''),
  status: z.enum(TASK_STATUSES).default('TODO'),
  priority: z.enum(TASK_PRIORITIES).default('MEDIUM'),
  dueDate: isoDateOpt,
  scheduledAt: scheduledAtOpt,
  assigneeUserId: z.coerce.number().int().positive().nullable().optional(),
});

const updateTaskSchema = z.object({
  title: z.string().trim().min(2).max(140).optional(),
  description: z.string().trim().max(1500).optional(),
  status: z.enum(TASK_STATUSES).optional(),
  priority: z.enum(TASK_PRIORITIES).optional(),
  dueDate: isoDateOpt,
  scheduledAt: scheduledAtOpt,
  assigneeUserId: z.coerce.number().int().positive().nullable().optional(),
});

async function createInternalNotification(input: {
  userId: number;
  taskId?: number | null;
  notifType: 'TASK_ASSIGNED' | 'TASK_UPDATED' | 'TASK_DUE' | 'SYSTEM';
  title: string;
  message: string;
}) {
  await db.insert(internalNotifications).values({
    userId: input.userId,
    taskId: input.taskId ?? null,
    notifType: input.notifType,
    title: input.title,
    message: input.message,
  });
}

// List tasks (scoped to user unless tasks:manage)
tasksRouter.get('/', requireAuth, requirePermission('tasks:read'), async (req, res, next) => {
  try {
    const canManage = hasPermission(req.currentUser!, 'tasks:manage');
    const mineOnly = req.query.mine === 'true' || !canManage;
    const statusFilter = typeof req.query.status === 'string' && req.query.status.trim()
      ? req.query.status.trim().toUpperCase()
      : null;

    const allUsers = await db
      .select({ id: users.id, firstName: users.firstName, lastName: users.lastName, email: users.email })
      .from(users);
    const userMap = new Map(allUsers.map((u) => [u.id, u]));

    const conditions = [];
    if (mineOnly) {
      conditions.push(
        or(
          eq(tasks.assigneeUserId, req.currentUser!.id),
          eq(tasks.createdByUserId, req.currentUser!.id)
        )
      );
    }
    if (statusFilter && TASK_STATUSES.includes(statusFilter as (typeof TASK_STATUSES)[number])) {
      conditions.push(eq(tasks.status, statusFilter));
    }

    const rows = await db
      .select()
      .from(tasks)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(asc(tasks.dueDate), desc(tasks.createdAt));

    const viewFilter = typeof req.query.view === 'string' ? req.query.view.trim().toLowerCase() : '';
    const now = new Date();
    const enriched = rows
      .map((r) => {
        const assignee = r.assigneeUserId ? userMap.get(r.assigneeUserId) ?? null : null;
        const creator = r.createdByUserId ? userMap.get(r.createdByUserId) ?? null : null;
        const flags = computeTaskTemporalFlags(r, now);
        return {
          ...r,
          ...flags,
          assigneeName: assignee ? `${assignee.firstName} ${assignee.lastName}`.trim() : null,
          creatorName: creator ? `${creator.firstName} ${creator.lastName}`.trim() : null,
        };
      })
      .filter((item) => {
        if (viewFilter === 'overdue') return item.isOverdue;
        if (viewFilter === 'upcoming') return item.isUpcoming;
        if (viewFilter === 'scheduled') return item.isScheduled;
        return true;
      });

    res.json({
      items: enriched,
      assignees: allUsers.map((u) => ({
        id: u.id,
        fullName: `${u.firstName} ${u.lastName}`.trim(),
        email: u.email,
      })),
    });
  } catch (error) {
    next(error);
  }
});

// Create task + internal notification for assignee
tasksRouter.post('/', requireAuth, requirePermission('tasks:read'), async (req, res, next) => {
  try {
    const parsed = createTaskSchema.safeParse(req.body);
    if (!parsed.success) throw new ValidationError('Tâche invalide.', parsed.error.flatten());

    const canManage = hasPermission(req.currentUser!, 'tasks:manage');
    const targetAssignee = parsed.data.assigneeUserId ?? req.currentUser!.id;
    if (!canManage && targetAssignee !== req.currentUser!.id) {
      throw new ForbiddenError('Vous ne pouvez créer des tâches que pour vous-même.');
    }

    const [created] = await db
      .insert(tasks)
      .values({
        title: parsed.data.title,
        description: parsed.data.description,
        status: parsed.data.status,
        priority: parsed.data.priority,
        dueDate: parsed.data.dueDate ?? null,
        scheduledAt: parsed.data.scheduledAt ?? null,
        assigneeUserId: targetAssignee,
        createdByUserId: req.currentUser!.id,
        completedAt: parsed.data.status === 'DONE' ? new Date() : null,
      })
      .returning();

    if (targetAssignee) {
      const assignerName = `${req.currentUser!.firstName} ${req.currentUser!.lastName}`.trim();
      await createInternalNotification({
        userId: targetAssignee,
        taskId: created.id,
        notifType: 'TASK_ASSIGNED',
        title: `Nouvelle tâche assignée : ${created.title}`,
        message: `Assignée par ${assignerName}${created.dueDate ? ` — échéance le ${created.dueDate}` : ''}.`,
      });
    }

    res.status(201).json(created);
  } catch (error) {
    next(error);
  }
});

// Update task (including mark complete)
tasksRouter.patch('/:id', requireAuth, requirePermission('tasks:read'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new ValidationError('Identifiant invalide.');
    const parsed = updateTaskSchema.safeParse(req.body);
    if (!parsed.success) throw new ValidationError('Données invalides.', parsed.error.flatten());

    const [existing] = await db.select().from(tasks).where(eq(tasks.id, id)).limit(1);
    if (!existing) throw new NotFoundError('Tâche introuvable.');

    const canManage = hasPermission(req.currentUser!, 'tasks:manage');
    if (
      !canManage &&
      existing.assigneeUserId !== req.currentUser!.id &&
      existing.createdByUserId !== req.currentUser!.id
    ) {
      throw new ForbiddenError('Vous ne pouvez pas modifier cette tâche.');
    }

    const nextStatus = parsed.data.status ?? existing.status;
    const completedAt =
      nextStatus === 'DONE'
        ? existing.completedAt ?? new Date()
        : nextStatus !== 'DONE'
          ? null
          : existing.completedAt;

    const setPayload: Partial<typeof tasks.$inferInsert> = {
      completedAt,
      updatedAt: new Date(),
    };
    if (parsed.data.title !== undefined) setPayload.title = parsed.data.title;
    if (parsed.data.description !== undefined) setPayload.description = parsed.data.description;
    if (parsed.data.status !== undefined) setPayload.status = parsed.data.status;
    if (parsed.data.priority !== undefined) setPayload.priority = parsed.data.priority;
    if (parsed.data.dueDate !== undefined) setPayload.dueDate = parsed.data.dueDate;
    if (parsed.data.scheduledAt !== undefined) setPayload.scheduledAt = parsed.data.scheduledAt;
    if (parsed.data.assigneeUserId !== undefined) setPayload.assigneeUserId = parsed.data.assigneeUserId;

    const [updated] = await db
      .update(tasks)
      .set(setPayload)
      .where(eq(tasks.id, id))
      .returning();

    if (
      parsed.data.assigneeUserId &&
      parsed.data.assigneeUserId !== existing.assigneeUserId
    ) {
      const actor = `${req.currentUser!.firstName} ${req.currentUser!.lastName}`.trim();
      await createInternalNotification({
        userId: parsed.data.assigneeUserId,
        taskId: updated.id,
        notifType: 'TASK_ASSIGNED',
        title: `Tâche réassignée : ${updated.title}`,
        message: `Assignée par ${actor}${updated.dueDate ? ` — échéance le ${updated.dueDate}` : ''}.`,
      });
    } else if (
      parsed.data.status === 'DONE' &&
      existing.status !== 'DONE' &&
      existing.createdByUserId &&
      existing.createdByUserId !== req.currentUser!.id
    ) {
      const actor = `${req.currentUser!.firstName} ${req.currentUser!.lastName}`.trim();
      await createInternalNotification({
        userId: existing.createdByUserId,
        taskId: updated.id,
        notifType: 'TASK_UPDATED',
        title: `Tâche terminée : ${updated.title}`,
        message: `Marquée comme terminée par ${actor}.`,
      });
    }

    res.json(updated);
  } catch (error) {
    next(error);
  }
});

// Delete task
tasksRouter.delete('/:id', requireAuth, requirePermission('tasks:read'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new ValidationError('Identifiant invalide.');
    const [existing] = await db.select().from(tasks).where(eq(tasks.id, id)).limit(1);
    if (!existing) throw new NotFoundError('Tâche introuvable.');
    const canManage = hasPermission(req.currentUser!, 'tasks:manage');
    if (
      !canManage &&
      existing.createdByUserId !== req.currentUser!.id &&
      existing.assigneeUserId !== req.currentUser!.id
    ) {
      throw new ForbiddenError('Vous ne pouvez pas supprimer cette tâche.');
    }
    await db.delete(tasks).where(eq(tasks.id, id));
    res.status(204).send();
  } catch (error) {
    next(error);
  }
});

// Internal notifications inbox
tasksRouter.get('/inbox', requireAuth, async (req, res, next) => {
  try {
    const items = await db
      .select()
      .from(internalNotifications)
      .where(eq(internalNotifications.userId, req.currentUser!.id))
      .orderBy(desc(internalNotifications.createdAt))
      .limit(50);

    const unreadCount = items.filter((i) => !i.isRead).length;
    res.json({ items, unreadCount });
  } catch (error) {
    next(error);
  }
});

tasksRouter.patch('/inbox/:notifId/read', requireAuth, async (req, res, next) => {
  try {
    const notifId = Number(req.params.notifId);
    if (!Number.isInteger(notifId) || notifId <= 0) throw new ValidationError('Identifiant invalide.');
    await db
      .update(internalNotifications)
      .set({ isRead: true, readAt: new Date() })
      .where(
        and(
          eq(internalNotifications.id, notifId),
          eq(internalNotifications.userId, req.currentUser!.id)
        )
      );
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

tasksRouter.post('/inbox/read-all', requireAuth, async (req, res, next) => {
  try {
    await db
      .update(internalNotifications)
      .set({ isRead: true, readAt: new Date() })
      .where(
        and(
          eq(internalNotifications.userId, req.currentUser!.id),
          eq(internalNotifications.isRead, false)
        )
      );
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});
