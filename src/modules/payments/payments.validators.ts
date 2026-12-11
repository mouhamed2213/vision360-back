import { z } from 'zod';

export const orderIdParamSchema = z.object({
  orderId: z.string().uuid('Identifiant de commande invalide.'),
});

export const paymentIdParamSchema = z.object({
  id: z.string().uuid('Identifiant de paiement invalide.'),
});

export const webhookMethodParamSchema = z.object({
  method: z.enum(['wave', 'orange-money', 'WAVE', 'ORANGE_MONEY']),
});

export const initiatePaymentSchema = z.object({
  method: z.enum(['WAVE', 'ORANGE_MONEY', 'CASH_ON_DELIVERY']),
  idempotencyKey: z.string().trim().min(8).max(128).optional(),
  returnUrl: z.string().trim().url().optional(),
  guestToken: z.string().trim().min(16).max(256).optional(),
});

export const paymentStatusQuerySchema = z.object({
  token: z.string().trim().min(16).max(256).optional(),
});

export const adminPaymentsQuerySchema = z.object({
  status: z.enum(['PENDING', 'SUCCEEDED', 'FAILED', 'EXPIRED']).optional(),
  method: z.enum(['WAVE', 'ORANGE_MONEY', 'CASH_ON_DELIVERY']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export const updatePaymentSettingsSchema = z
  .object({
    waveEnabled: z.boolean().optional(),
    orangeMoneyEnabled: z.boolean().optional(),
    cashOnDeliveryEnabled: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Au moins un paramètre doit être fourni.',
  });

export type InitiatePaymentBody = z.infer<typeof initiatePaymentSchema>;
export type AdminPaymentsQuery = z.infer<typeof adminPaymentsQuerySchema>;
export type UpdatePaymentSettingsInput = z.infer<typeof updatePaymentSettingsSchema>;
