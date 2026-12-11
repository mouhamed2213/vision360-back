import { z } from 'zod';

const slugRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const productIdParamsSchema = z.object({
  id: z.string().uuid('Identifiant de produit invalide.'),
});

export const productSlugParamsSchema = z.object({
  slug: z.string().trim().min(1).max(160),
});

export const variantIdParamsSchema = z.object({
  id: z.string().uuid('Identifiant de variante invalide.'),
});

export const productImageParamsSchema = z.object({
  id: z.string().uuid('Identifiant de produit invalide.'),
  imageId: z.string().uuid("Identifiant d'image invalide."),
});

export const publicProductsQuerySchema = z.object({
  sector: z.string().trim().min(1).max(120).optional(),
  category: z.string().trim().min(1).max(120).optional(),
  q: z.string().trim().max(120).optional(),
  type: z.enum(['PHYSICAL', 'DIGITAL']).optional(),
  featured: z.enum(['true', 'false']).optional(),
  sort: z.enum(['newest', 'price_asc', 'price_desc', 'name_asc']).default('newest'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(12),
  filters: z.record(z.string(), z.string()).optional(),
});

export const adminProductsQuerySchema = z.object({
  sectorId: z.string().uuid().optional(),
  categoryId: z.string().uuid().optional(),
  q: z.string().trim().max(120).optional(),
  isActive: z.enum(['true', 'false']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export const digitalAssetSchema = z.object({
  storageRef: z.string().trim().min(1, 'Référence de stockage requise.').max(500),
  fileName: z.string().trim().min(1, 'Nom de fichier requis.').max(255),
});

export const createVariantSchema = z.object({
  sku: z.string().trim().min(2, 'SKU requis (2 caractères minimum).').max(80),
  label: z.string().trim().max(120).nullable().optional(),
  priceXof: z.number().int('Le prix doit être un entier en XOF.').min(0),
  options: z.record(z.string(), z.unknown()).optional(),
  isActive: z.boolean().optional(),
  initialStock: z.number().int().min(0).optional(),
  digitalAsset: digitalAssetSchema.optional(),
});

export const updateVariantSchema = z
  .object({
    sku: z.string().trim().min(2).max(80).optional(),
    label: z.string().trim().max(120).nullable().optional(),
    priceXof: z.number().int('Le prix doit être un entier en XOF.').min(0).optional(),
    options: z.record(z.string(), z.unknown()).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Au moins un champ doit être fourni pour la mise à jour.',
  });

export const createProductSchema = z.object({
  categoryId: z.string().uuid('Identifiant de catégorie invalide.'),
  type: z.enum(['PHYSICAL', 'DIGITAL']),
  name: z.string().trim().min(2, 'Le nom doit contenir au moins 2 caractères.').max(180),
  slug: z.string().trim().regex(slugRegex, 'Slug invalide.').optional(),
  description: z.string().trim().max(5000).nullable().optional(),
  attributes: z.record(z.string(), z.unknown()).optional(),
  requiresShipping: z.boolean().optional(),
  isFeatured: z.boolean().optional(),
  isActive: z.boolean().optional(),
  variants: z.array(createVariantSchema).min(1, 'Au moins une variante est requise.').max(50),
});

export const updateProductSchema = z
  .object({
    categoryId: z.string().uuid('Identifiant de catégorie invalide.').optional(),
    name: z.string().trim().min(2).max(180).optional(),
    slug: z.string().trim().regex(slugRegex, 'Slug invalide.').optional(),
    description: z.string().trim().max(5000).nullable().optional(),
    attributes: z.record(z.string(), z.unknown()).optional(),
    requiresShipping: z.boolean().optional(),
    isFeatured: z.boolean().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Au moins un champ doit être fourni pour la mise à jour.',
  });

export const uploadImageBodySchema = z.object({
  alt: z.string().trim().min(2, 'Le texte alternatif (alt) est obligatoire.').max(200),
  position: z.coerce.number().int().min(0).optional(),
});

export type PublicProductsQuery = z.infer<typeof publicProductsQuerySchema>;
export type AdminProductsQuery = z.infer<typeof adminProductsQuerySchema>;
export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
export type CreateVariantInput = z.infer<typeof createVariantSchema>;
export type UpdateVariantInput = z.infer<typeof updateVariantSchema>;
export type UploadImageBodyInput = z.infer<typeof uploadImageBodySchema>;
