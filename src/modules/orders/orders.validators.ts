import { z } from 'zod';

export const orderIdParamsSchema = z.object({
  id: z.string().uuid('Identifiant de commande invalide.'),
});

export const orderReferenceParamsSchema = z.object({
  reference: z.string().trim().min(6).max(40),
});

export const guestOrderQuerySchema = z.object({
  token: z.string().trim().min(16).max(256).optional(),
});

export const createOrderSchema = z.object({
  contactName: z.string().trim().min(2, 'Le nom complet est requis.').max(120),
  contactEmail: z.string().trim().email('Adresse e-mail invalide.').max(255),
  contactPhone: z.string().trim().min(6, 'Le téléphone est requis.').max(30),
  paymentMethod: z.enum(['WAVE', 'ORANGE_MONEY', 'CASH_ON_DELIVERY']),
  zoneId: z.string().uuid('Zone de livraison invalide.').optional(),
  shippingAddress: z
    .object({
      line: z.string().trim().min(3, 'Adresse de livraison requise.').max(255),
      landmark: z.string().trim().max(255).optional(),
      recipient: z.string().trim().max(120).optional(),
    })
    .optional(),
});

export const adminOrdersQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  status: z
    .enum([
      'PENDING_PAYMENT',
      'CONFIRMED',
      'PROCESSING',
      'SHIPPED',
      'DELIVERED',
      'CANCELLED',
      'EXPIRED',
    ])
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export const updateOrderStatusSchema = z.object({
  status: z.enum([
    'PENDING_PAYMENT',
    'CONFIRMED',
    'PROCESSING',
    'SHIPPED',
    'DELIVERED',
    'CANCELLED',
    'EXPIRED',
  ]),
});

export type CreateOrderInput = z.infer<typeof createOrderSchema>;
export type AdminOrdersQuery = z.infer<typeof adminOrdersQuerySchema>;
export type UpdateOrderStatusInput = z.infer<typeof updateOrderStatusSchema>;
