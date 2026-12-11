import { z } from 'zod';

export const updateProfileSchema = z
  .object({
    firstName: z.string().trim().min(1, 'Le prénom est requis.').max(100).optional(),
    lastName: z.string().trim().min(1, 'Le nom est requis.').max(100).optional(),
    phone: z.string().trim().min(6).max(30).nullable().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Au moins un champ doit être fourni.',
  });

export const createAddressSchema = z
  .object({
    zoneId: z.string().uuid('Zone de livraison invalide.'),
    recipient: z.string().trim().min(2, 'Le destinataire est requis.').max(120),
    phone: z.string().trim().min(6, 'Le téléphone est requis.').max(30),
    line: z.string().trim().min(3, 'L’adresse est requise.').max(255),
    landmark: z.string().trim().max(255).nullable().optional(),
    isDefault: z.boolean().optional().default(false),
  })
  .strict();

export const updateAddressSchema = z
  .object({
    zoneId: z.string().uuid('Zone de livraison invalide.').optional(),
    recipient: z.string().trim().min(2).max(120).optional(),
    phone: z.string().trim().min(6).max(30).optional(),
    line: z.string().trim().min(3).max(255).optional(),
    landmark: z.string().trim().max(255).nullable().optional(),
    isDefault: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Au moins un champ doit être fourni.',
  });

export const addressIdParamSchema = z.object({
  id: z.string().uuid('Identifiant d’adresse invalide.'),
});

export const myOrdersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export const orderReferenceParamSchema = z.object({
  reference: z.string().trim().min(6).max(40),
});

export const orderDownloadParamSchema = z.object({
  reference: z.string().trim().min(6).max(40),
  orderItemId: z.string().uuid('Identifiant d’article invalide.'),
});

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type CreateAddressInput = z.infer<typeof createAddressSchema>;
export type UpdateAddressInput = z.infer<typeof updateAddressSchema>;
export type MyOrdersQuery = z.infer<typeof myOrdersQuerySchema>;
