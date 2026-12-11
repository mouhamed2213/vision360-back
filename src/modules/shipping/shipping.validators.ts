import { z } from 'zod';

export const zoneIdParamsSchema = z.object({
  id: z.string().uuid('Identifiant de zone invalide.'),
});

export const shipmentOrderIdParamsSchema = z.object({
  orderId: z.string().uuid('Identifiant de commande invalide.'),
});

export const createZoneSchema = z.object({
  name: z.string().trim().min(2, 'Le nom de la zone est requis.').max(120),
  feeXof: z.number().int('Les frais doivent être un entier en XOF.').min(0),
  isActive: z.boolean().optional(),
});

export const updateZoneSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    feeXof: z.number().int('Les frais doivent être un entier en XOF.').min(0).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Au moins un champ doit être fourni.',
  });

export const updateShipmentSchema = z.object({
  status: z.enum(['PENDING', 'PREPARING', 'SHIPPED', 'DELIVERED']),
  trackingNote: z.string().trim().max(500).nullable().optional(),
});

export type CreateZoneInput = z.infer<typeof createZoneSchema>;
export type UpdateZoneInput = z.infer<typeof updateZoneSchema>;
export type UpdateShipmentInput = z.infer<typeof updateShipmentSchema>;
