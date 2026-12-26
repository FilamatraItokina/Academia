import { z } from 'zod';
import { paginationQuerySchema } from '../../shared/pagination.ts';

export const listUsersQuerySchema = paginationQuerySchema.extend({
  search: z.string().trim().max(120).optional(),
  roleCode: z.string().trim().max(40).optional(),
  isActive: z
    .enum(['true', 'false'])
    .transform((val) => val === 'true')
    .optional(),
});

export const createUserSchema = z
  .object({
    email: z.string().trim().toLowerCase().email('Adresse e-mail invalide.'),
    firstName: z.string().trim().min(1, 'Prénom requis.').max(80),
    lastName: z.string().trim().min(1, 'Nom requis.').max(80),
    phone: z.string().trim().max(30).optional().nullable(),
    isActive: z.boolean().default(true),
    roleCodes: z
      .array(z.string().trim().min(1))
      .min(1, 'Au moins un rôle doit être attribué.'),
    localPassword: z
      .string()
      .min(10, 'Le mot de passe doit contenir au moins 10 caractères.')
      .max(128, 'Le mot de passe ne doit pas dépasser 128 caractères.'),
    confirmLocalPassword: z.string().min(1, 'La confirmation du mot de passe est requise.'),
  })
  .refine((d) => d.confirmLocalPassword === d.localPassword, {
    message: 'La confirmation du mot de passe ne correspond pas.',
    path: ['confirmLocalPassword'],
  });

export const updateUserSchema = z.object({
  firstName: z.string().trim().min(1).max(80).optional(),
  lastName: z.string().trim().min(1).max(80).optional(),
  phone: z.string().trim().max(30).optional().nullable(),
  isActive: z.boolean().optional(),
  roleCodes: z.array(z.string().trim().min(1)).min(1).optional(),
});

export const setUserLocalPasswordSchema = z
  .object({
    password: z
      .string()
      .min(10, 'Le mot de passe doit contenir au moins 10 caractères.')
      .max(128, 'Le mot de passe ne doit pas dépasser 128 caractères.'),
    confirmPassword: z.string().optional(),
  })
  .refine(
    (d) => d.confirmPassword === undefined || d.confirmPassword === d.password,
    {
      message: 'La confirmation du mot de passe ne correspond pas.',
      path: ['confirmPassword'],
    }
  );

export const updateRolePermissionsSchema = z.object({
  permissionCodes: z.array(z.string().trim().min(1)),
});

export const updateUserAvatarSchema = z.object({
  avatarUrl: z
    .string()
    .trim()
    .max(550_000, 'La photo est trop volumineuse (max 400 Ko).')
    .refine(
      (val) => /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(val),
      'Format de photo invalide (PNG, JPEG, WEBP ou GIF uniquement).'
    ),
});

export const updateUserScopesSchema = z.object({
  scopes: z
    .array(
      z.object({
        scopeType: z.enum(['CYCLE', 'LEVEL', 'CLASS']),
        scopeValue: z.string().trim().min(1).max(40),
      })
    )
    .max(100),
});

export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;
export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
export type SetUserLocalPasswordInput = z.infer<typeof setUserLocalPasswordSchema>;
export type UpdateRolePermissionsInput = z.infer<typeof updateRolePermissionsSchema>;
