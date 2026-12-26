import { z } from 'zod';

export const DECISIONS = ['ADMIS', 'REDOUBLE', 'ORIENTE', 'EXCLU', 'A_DELIBERER'] as const;
export type Decision = (typeof DECISIONS)[number];

const id = z.coerce.number().int().positive();
export const contextSchema = z.object({ classId: id, termId: id });
export const generateSchema = contextSchema.extend({
  passThreshold: z.coerce.number().min(0).max(20).optional(),
});
export const decideSchema = contextSchema.extend({
  version: z.coerce.number().int().positive(),
  studentIds: z.array(z.number().int().positive()).min(1).max(500),
  decision: z.enum(DECISIONS),
  justification: z.string().trim().min(5, 'Justification obligatoire (5 caractères minimum).').max(500),
});
export const validateSchema = contextSchema.extend({ version: z.coerce.number().int().positive() });
export const reopenSchema = contextSchema.extend({
  reason: z.string().trim().min(10, 'Motif obligatoire (10 caractères minimum).').max(500),
});
