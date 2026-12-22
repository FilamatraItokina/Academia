import { z } from 'zod';

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;
const optionalSloganSchema = z.preprocess(
  (value) => (typeof value === 'string' ? value.trim() || null : value),
  z.string().max(160, 'Le slogan doit faire au maximum 160 caractères.').nullable().optional()
);

export const createAcademicYearSchema = z
  .object({
    name: z.string().trim().min(4, 'Libellé requis (ex: 2026-2027).').max(40),
    slogan: optionalSloganSchema,
    startDate: z.string().regex(isoDateRegex, 'Date de début invalide (AAAA-MM-JJ).'),
    endDate: z.string().regex(isoDateRegex, 'Date de fin invalide (AAAA-MM-JJ).'),
    autoGeneratePeriods: z.enum(['TRIMESTER', 'SEMESTER', 'BIMESTER', 'NONE']).default('TRIMESTER'),
  })
  .refine((data) => data.startDate < data.endDate, {
    message: 'La date de fin doit être postérieure à la date de début.',
    path: ['endDate'],
  });

export const updateAcademicYearSchema = z
  .object({
    name: z.string().trim().min(4).max(40).optional(),
    slogan: optionalSloganSchema,
    startDate: z.string().regex(isoDateRegex).optional(),
    endDate: z.string().regex(isoDateRegex).optional(),
  })
  .refine(
    (data) => {
      if (data.startDate && data.endDate) {
        return data.startDate < data.endDate;
      }
      return true;
    },
    {
      message: 'La date de fin doit être postérieure à la date de début.',
      path: ['endDate'],
    }
  );

export const reopenAcademicYearSchema = z.object({
  targetStatus: z.enum(['DRAFT', 'ACTIVE']).default('DRAFT'),
});

export const duplicateAcademicYearSchema = z
  .object({
    name: z.string().trim().min(4, 'Libellé requis (ex: 2027-2028).').max(40),
    slogan: optionalSloganSchema,
    startDate: z.string().regex(isoDateRegex, 'Date de début invalide (AAAA-MM-JJ).'),
    endDate: z.string().regex(isoDateRegex, 'Date de fin invalide (AAAA-MM-JJ).'),
    periodMode: z.enum(['COPY_SHIFTED', 'TRIMESTER', 'SEMESTER', 'BIMESTER', 'NONE']).default('COPY_SHIFTED'),
    copyClasses: z.boolean().default(true),
    copyCurriculum: z.boolean().default(true),
  })
  .refine((data) => data.startDate < data.endDate, {
    message: 'La date de fin doit être postérieure à la date de début.',
    path: ['endDate'],
  });

export const generateTermsSchema = z.object({
  mode: z.enum(['TRIMESTER', 'SEMESTER', 'BIMESTER']),
  replaceExisting: z.boolean().default(false),
});

export const createTermSchema = z
  .object({
    name: z.string().trim().min(2, 'Nom de période requis.').max(60),
    termType: z.enum(['TRIMESTER', 'SEMESTER', 'BIMESTER']).default('TRIMESTER'),
    orderIndex: z.number().int().min(1).max(6),
    startDate: z.string().regex(isoDateRegex, 'Date de début invalide.'),
    endDate: z.string().regex(isoDateRegex, 'Date de fin invalide.'),
  })
  .refine((data) => data.startDate < data.endDate, {
    message: 'La date de fin de la période doit être postérieure à la date de début.',
    path: ['endDate'],
  });

export const updateTermSchema = z
  .object({
    name: z.string().trim().min(2).max(60).optional(),
    termType: z.enum(['TRIMESTER', 'SEMESTER', 'BIMESTER']).optional(),
    orderIndex: z.number().int().min(1).max(6).optional(),
    startDate: z.string().regex(isoDateRegex).optional(),
    endDate: z.string().regex(isoDateRegex).optional(),
  })
  .refine(
    (data) => {
      if (data.startDate && data.endDate) {
        return data.startDate < data.endDate;
      }
      return true;
    },
    {
      message: 'La date de fin de la période doit être postérieure à la date de début.',
      path: ['endDate'],
    }
  );

export type CreateAcademicYearInput = z.infer<typeof createAcademicYearSchema>;
export type UpdateAcademicYearInput = z.infer<typeof updateAcademicYearSchema>;
export type ReopenAcademicYearInput = z.infer<typeof reopenAcademicYearSchema>;
export type DuplicateAcademicYearInput = z.infer<typeof duplicateAcademicYearSchema>;
export type GenerateTermsInput = z.infer<typeof generateTermsSchema>;
export type CreateTermInput = z.infer<typeof createTermSchema>;
export type UpdateTermInput = z.infer<typeof updateTermSchema>;
