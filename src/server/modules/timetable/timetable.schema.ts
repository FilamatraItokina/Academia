import { z } from 'zod';

const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function parseTimeToMinutes(hhmm: string): number {
  const match = TIME_PATTERN.exec(hhmm);
  if (!match) return -1;
  return Number(match[1]) * 60 + Number(match[2]);
}

const slotTypeEnum = z.enum(['COURSE', 'LAB', 'TUTORIAL', 'EXAM_PREP']);

const baseSlotFields = {
  classSubjectId: z.coerce.number().int().positive('Matière de classe invalide.'),
  classroomId: z.preprocess(
    (v) => (v === '' || v === undefined ? null : v),
    z.coerce.number().int().positive('Salle invalide.').nullable()
  ),
  dayOfWeek: z.coerce
    .number()
    .int()
    .min(1, 'Le jour doit être compris entre lundi (1) et samedi (6).')
    .max(6, 'Le jour doit être compris entre lundi (1) et samedi (6).'),
  startTime: z
    .string()
    .trim()
    .regex(TIME_PATTERN, 'Heure de début invalide (format HH:MM requis).'),
  endTime: z
    .string()
    .trim()
    .regex(TIME_PATTERN, 'Heure de fin invalide (format HH:MM requis).'),
  slotType: slotTypeEnum.optional().default('COURSE'),
  notes: z.string().trim().max(300, 'Notes limitées à 300 caractères.').optional().default(''),
};

function validateTimeRange(
  data: { startTime?: string; endTime?: string },
  ctx: z.RefinementCtx
): void {
  if (!data.startTime || !data.endTime) return;
  const startMin = parseTimeToMinutes(data.startTime);
  const endMin = parseTimeToMinutes(data.endTime);

  if (startMin < 6 * 60 || endMin > 21 * 60) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['startTime'],
      message: 'Les créneaux doivent être planifiés entre 06:00 et 21:00.',
    });
    return;
  }

  if (endMin - startMin < 15) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['endTime'],
      message: 'La durée minimale d’un créneau est de 15 minutes.',
    });
  }
}

export const createTimetableSlotSchema = z
  .object(baseSlotFields)
  .superRefine((data, ctx) => validateTimeRange(data, ctx));

export const updateTimetableSlotSchema = z
  .object({
    classSubjectId: baseSlotFields.classSubjectId.optional(),
    classroomId: baseSlotFields.classroomId.optional(),
    dayOfWeek: baseSlotFields.dayOfWeek.optional(),
    startTime: baseSlotFields.startTime.optional(),
    endTime: baseSlotFields.endTime.optional(),
    slotType: slotTypeEnum.optional(),
    notes: z.string().trim().max(300, 'Notes limitées à 300 caractères.').optional(),
  })
  .superRefine((data, ctx) => {
    if (data.startTime && data.endTime) {
      validateTimeRange(data, ctx);
    }
  });

export const teacherTimetableQuerySchema = z.object({
  teacherId: z.coerce.number().int().positive('Identifiant enseignant requis.'),
  academicYearId: z.coerce.number().int().positive().optional(),
});

export const classroomTimetableQuerySchema = z.object({
  classroomId: z.coerce.number().int().positive('Identifiant de salle requis.'),
  academicYearId: z.coerce.number().int().positive().optional(),
});

export const myTimetableQuerySchema = z.object({
  studentId: z.coerce.number().int().positive().optional(),
  academicYearId: z.coerce.number().int().positive().optional(),
});

export const copyTimetableSchema = z.object({
  sourceClassId: z.coerce.number().int().positive('Classe source invalide.'),
  replaceExisting: z.boolean().optional().default(false),
});

export type CreateTimetableSlotInput = z.infer<typeof createTimetableSlotSchema>;
export type UpdateTimetableSlotInput = z.infer<typeof updateTimetableSlotSchema>;
export type TeacherTimetableQuery = z.infer<typeof teacherTimetableQuerySchema>;
export type ClassroomTimetableQuery = z.infer<typeof classroomTimetableQuerySchema>;
export type MyTimetableQuery = z.infer<typeof myTimetableQuerySchema>;
export type CopyTimetableInput = z.infer<typeof copyTimetableSchema>;
