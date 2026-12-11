import { z } from 'zod';

const slugRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const sectorIdParamsSchema = z.object({
  id: z.string().uuid('Identifiant de secteur invalide.'),
});

export const sectorSlugParamsSchema = z.object({
  slug: z.string().trim().min(1, 'Slug requis.').max(120),
});

export const createSectorSchema = z.object({
  name: z.string().trim().min(2, 'Le nom doit contenir au moins 2 caractères.').max(100),
  slug: z
    .string()
    .trim()
    .regex(slugRegex, 'Slug invalide (minuscules, chiffres et tirets).')
    .optional(),
  description: z.string().trim().max(500).nullable().optional(),
  imageUrl: z.string().trim().url("L'URL de l'image est invalide.").nullable().optional(),
  isActive: z.boolean().optional(),
  position: z.number().int().min(0).optional(),
});

export const updateSectorSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Le nom doit contenir au moins 2 caractères.')
      .max(100)
      .optional(),
    slug: z
      .string()
      .trim()
      .regex(slugRegex, 'Slug invalide (minuscules, chiffres et tirets).')
      .optional(),
    description: z.string().trim().max(500).nullable().optional(),
    imageUrl: z.string().trim().url("L'URL de l'image est invalide.").nullable().optional(),
    isActive: z.boolean().optional(),
    position: z.number().int().min(0).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Au moins un champ doit être fourni pour la mise à jour.',
  });

export type CreateSectorInput = z.infer<typeof createSectorSchema>;
export type UpdateSectorInput = z.infer<typeof updateSectorSchema>;
