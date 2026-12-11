import { z } from 'zod';

export const stockListQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  lowStockOnly: z.enum(['true', 'false']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export const movementsQuerySchema = z.object({
  variantId: z.string().uuid('Identifiant de variante invalide.').optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export const stockReceiptSchema = z.object({
  variantId: z.string().uuid('Identifiant de variante invalide.'),
  quantity: z.number().int('La quantité doit être un entier.').min(1, 'Quantité minimale : 1.'),
  note: z.string().trim().max(300).optional(),
});

export const stockAdjustmentSchema = z.object({
  variantId: z.string().uuid('Identifiant de variante invalide.'),
  delta: z
    .number()
    .int("L'ajustement doit être un entier.")
    .refine((n) => n !== 0, "L'ajustement ne peut pas être égal à zéro."),
  note: z.string().trim().min(2, 'Un motif est requis pour tout ajustement.').max(300),
});

export type StockListQuery = z.infer<typeof stockListQuerySchema>;
export type MovementsQuery = z.infer<typeof movementsQuerySchema>;
export type StockReceiptInput = z.infer<typeof stockReceiptSchema>;
export type StockAdjustmentInput = z.infer<typeof stockAdjustmentSchema>;
