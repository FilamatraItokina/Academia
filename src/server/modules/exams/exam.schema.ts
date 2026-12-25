import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format AAAA-MM-JJ requis.');
const timeStr = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Format HH:MM requis.');

export const EXAM_TYPES = ['TRIMESTRIEL', 'BLANC', 'NATIONAL', 'RATTRAPAGE', 'INTERNE'] as const;
export const EXAM_STATUSES = ['PLANNED', 'IN_PROGRESS', 'DELIBERATION', 'CLOSED'] as const;
export const CANDIDATE_STATUSES = ['REGISTERED', 'PRESENT', 'ABSENT', 'DISQUALIFIED'] as const;
export const PROMOTION_DECISIONS = [
  'ADMIS',
  'REDOUBLE',
  'ORIENTE',
  'EXCLU',
  'A_DELIBERER',
] as const;

export const createExamSessionSchema = z
  .object({
    academicYearId: z.coerce.number().int().positive(),
    termId: z.coerce.number().int().positive().nullable().optional(),
    levelId: z.coerce.number().int().positive().nullable().optional(),
    seriesId: z.coerce.number().int().positive().nullable().optional(),
    name: z.string().trim().min(3).max(140),
    examType: z.enum(EXAM_TYPES).default('TRIMESTRIEL'),
    startDate: isoDate,
    endDate: isoDate,
    status: z.enum(EXAM_STATUSES).default('PLANNED'),
    notes: z.string().trim().max(1000).default(''),
  })
  .refine((d) => d.endDate >= d.startDate, {
    message: 'La date de fin doit être postérieure ou égale à la date de début.',
    path: ['endDate'],
  });

export const updateExamSessionSchema = z.object({
  termId: z.coerce.number().int().positive().nullable().optional(),
  levelId: z.coerce.number().int().positive().nullable().optional(),
  seriesId: z.coerce.number().int().positive().nullable().optional(),
  name: z.string().trim().min(3).max(140).optional(),
  examType: z.enum(EXAM_TYPES).optional(),
  startDate: isoDate.optional(),
  endDate: isoDate.optional(),
  status: z.enum(EXAM_STATUSES).optional(),
  notes: z.string().trim().max(1000).optional(),
});

export const createExamPaperSchema = z.object({
  subjectId: z.coerce.number().int().positive(),
  classId: z.coerce.number().int().positive().nullable().optional(),
  classroomId: z.coerce.number().int().positive().nullable().optional(),
  examDate: isoDate,
  startTime: timeStr,
  endTime: timeStr,
  maxScore: z.coerce.number().min(5).max(100).default(20),
  coefficient: z.coerce.number().min(0.5).max(20).default(1),
  notes: z.string().trim().max(500).default(''),
});

export const addCandidatesSchema = z.object({
  classId: z.coerce.number().int().positive(),
  studentIds: z.array(z.coerce.number().int().positive()).optional(),
});

export const assignInvigilatorSchema = z
  .object({
    teacherId: z.coerce.number().int().positive().nullable().optional(),
    userId: z.coerce.number().int().positive().nullable().optional(),
    role: z.enum(['CHIEF', 'INVIGILATOR']).default('INVIGILATOR'),
    notes: z.string().trim().max(300).default(''),
  })
  .refine((d) => Boolean(d.teacherId || d.userId), {
    message: 'Sélectionnez un enseignant ou un membre du personnel comme surveillant.',
  });

export const recordExamResultsSchema = z.object({
  entries: z
    .array(
      z.object({
        candidateId: z.coerce.number().int().positive(),
        score: z.coerce.number().min(0).max(100).nullable().optional(),
        isAbsent: z.boolean().default(false),
        comment: z.string().trim().max(300).default(''),
      })
    )
    .min(1),
});

export const createDeliberationSchema = z.object({
  deliberationDate: isoDate,
  presidentName: z.string().trim().max(120).default(''),
  secretaryName: z.string().trim().max(120).default(''),
  summaryNotes: z.string().trim().max(2000).default(''),
  passThreshold: z.coerce.number().min(0).max(20).default(10),
  validateAndApply: z.boolean().default(false),
  decisions: z
    .array(
      z.object({
        candidateId: z.coerce.number().int().positive(),
        decision: z.enum(PROMOTION_DECISIONS),
        mention: z.string().trim().max(80).optional(),
        notes: z.string().trim().max(300).optional(),
      })
    )
    .optional(),
});
