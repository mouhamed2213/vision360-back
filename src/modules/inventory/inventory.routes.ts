import { Router, type RequestHandler } from 'express';
import { requirePermission } from '../../shared/middlewares/auth.js';
import { validate } from '../../shared/middlewares/validate.js';
import type { InventoryController } from './inventory.controller.js';
import {
  movementsQuerySchema,
  stockAdjustmentSchema,
  stockListQuerySchema,
  stockReceiptSchema,
} from './inventory.validators.js';

export function createAdminStockRouter(
  controller: InventoryController,
  requireAuth: RequestHandler,
): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/',
    requirePermission('stock:read'),
    validate({ query: stockListQuerySchema }),
    controller.listStock,
  );
  router.get(
    '/movements',
    requirePermission('stock:read'),
    validate({ query: movementsQuerySchema }),
    controller.listMovements,
  );
  router.post(
    '/receipt',
    requirePermission('stock:manage'),
    validate({ body: stockReceiptSchema }),
    controller.receive,
  );
  router.post(
    '/adjustment',
    requirePermission('stock:manage'),
    validate({ body: stockAdjustmentSchema }),
    controller.adjust,
  );
  router.post('/expire', requirePermission('stock:manage'), controller.expireReservations);

  return router;
}
