import { z } from 'zod';

export const cartItemIdParamsSchema = z.object({
  id: z.string().uuid('Identifiant de ligne panier invalide.'),
});

export const addCartItemSchema = z.object({
  variantId: z.string().uuid('Identifiant de variante invalide.'),
  quantity: z.number().int('La quantité doit être un entier.').min(1).max(99),
});

export const updateCartItemSchema = z.object({
  quantity: z.number().int('La quantité doit être un entier.').min(0).max(99),
});

export type AddCartItemInput = z.infer<typeof addCartItemSchema>;
export type UpdateCartItemInput = z.infer<typeof updateCartItemSchema>;
