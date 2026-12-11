import { z } from 'zod';

const slugRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const keyRegex = /^[a-z][a-z0-9_]{0,63}$/;

export const categoryIdParamsSchema = z.object({
  id: z.string().uuid('Identifiant de catégorie invalide.'),
});

export const publicCategoriesQuerySchema = z.object({
  sector: z.string().trim().min(1).max(120).optional(),
});

export const adminCategoriesQuerySchema = z.object({
  sectorId: z.string().uuid('Identifiant de secteur invalide.').optional(),
});

export const createCategorySchema = z.object({
  sectorId: z.string().uuid('Identifiant de secteur invalide.'),
  parentId: z.string().uuid('Identifiant de catégorie parente invalide.').nullable().optional(),
  name: z.string().trim().min(2, 'Le nom doit contenir au moins 2 caractères.').max(100),
  slug: z.string().trim().regex(slugRegex, 'Slug invalide.').optional(),
  isActive: z.boolean().optional(),
  position: z.number().int().min(0).optional(),
});

export const updateCategorySchema = z
  .object({
    parentId: z.string().uuid('Identifiant de catégorie parente invalide.').nullable().optional(),
    name: z
      .string()
      .trim()
      .min(2, 'Le nom doit contenir au moins 2 caractères.')
      .max(100)
      .optional(),
    slug: z.string().trim().regex(slugRegex, 'Slug invalide.').optional(),
    isActive: z.boolean().optional(),
    position: z.number().int().min(0).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Au moins un champ doit être fourni pour la mise à jour.',
  });

export const attributeIdParamsSchema = z.object({
  id: z.string().uuid("Identifiant d'attribut invalide."),
});

export const adminAttributesQuerySchema = z.object({
  categoryId: z.string().uuid('Identifiant de catégorie invalide.').optional(),
});

export const createAttributeSchema = z
  .object({
    categoryId: z.string().uuid('Identifiant de catégorie invalide.'),
    key: z
      .string()
      .trim()
      .regex(keyRegex, 'La clé doit être en minuscules (lettres, chiffres, underscore).'),
    label: z.string().trim().min(1, 'Le libellé est requis.').max(100),
    type: z.enum(['TEXT', 'NUMBER', 'ENUM', 'BOOLEAN']),
    options: z.array(z.string().trim().min(1)).nullable().optional(),
    isFilterable: z.boolean().optional(),
    isRequired: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.type === 'ENUM' && (!data.options || data.options.length === 0)) {
      ctx.addIssue({
        code: 'custom',
        path: ['options'],
        message: 'Un attribut de type ENUM doit définir au moins une option.',
      });
    }
  });

export const updateAttributeSchema = z
  .object({
    label: z.string().trim().min(1).max(100).optional(),
    type: z.enum(['TEXT', 'NUMBER', 'ENUM', 'BOOLEAN']).optional(),
    options: z.array(z.string().trim().min(1)).nullable().optional(),
    isFilterable: z.boolean().optional(),
    isRequired: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Au moins un champ doit être fourni pour la mise à jour.',
  });

export type CreateCategoryInput = z.infer<typeof createCategorySchema>;
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;
export type CreateAttributeInput = z.infer<typeof createAttributeSchema>;
export type UpdateAttributeInput = z.infer<typeof updateAttributeSchema>;
