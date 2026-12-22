import { z } from 'zod';

export const updateProfileSchema = z.object({
  firstName: z.string().trim().min(1, 'Prénom requis.').max(80),
  lastName: z.string().trim().min(1, 'Nom requis.').max(80),
  phone: z.string().trim().max(30).optional().nullable(),
});

export const sessionAuditSchema = z.object({
  event: z.enum(['AUTH_LOGIN', 'AUTH_LOGOUT']),
});

export const localSetupSchema = z.object({
  email: z.string().trim().toLowerCase().email('Adresse e-mail invalide.'),
  firstName: z.string().trim().min(1, 'Prénom requis.').max(80),
  lastName: z.string().trim().min(1, 'Nom requis.').max(80),
  password: z
    .string()
    .min(10, 'Le mot de passe doit contenir au moins 10 caractères.')
    .max(128, 'Le mot de passe ne doit pas dépasser 128 caractères.'),
});

export const localLoginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Adresse e-mail invalide.'),
  password: z.string().min(1, 'Mot de passe requis.').max(128),
});

export const localPasswordSchema = z.object({
  currentPassword: z.string().max(128).optional(),
  newPassword: z
    .string()
    .min(10, 'Le nouveau mot de passe doit contenir au moins 10 caractères.')
    .max(128, 'Le nouveau mot de passe ne doit pas dépasser 128 caractères.'),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Mot de passe actuel requis.').max(128),
  newPassword: z
    .string()
    .min(10, 'Le nouveau mot de passe doit contenir au moins 10 caractères.')
    .max(128, 'Le nouveau mot de passe ne doit pas dépasser 128 caractères.'),
});

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type SessionAuditInput = z.infer<typeof sessionAuditSchema>;
export type LocalSetupInput = z.infer<typeof localSetupSchema>;
export type LocalLoginInput = z.infer<typeof localLoginSchema>;
export type LocalPasswordInput = z.infer<typeof localPasswordSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
