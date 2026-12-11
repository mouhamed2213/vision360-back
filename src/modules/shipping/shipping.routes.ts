import { Router, type RequestHandler } from 'express';
import { requirePermission } from '../../shared/middlewares/auth.js';
import { validate } from '../../shared/middlewares/validate.js';
import type { ShippingController } from './shipping.controller.js';
import {
  createZoneSchema,
  shipmentOrderIdParamsSchema,
  updateShipmentSchema,
  updateZoneSchema,
  zoneIdParamsSchema,
} from './shipping.validators.js';

export function createPublicZonesRouter(controller: ShippingController): Router {
  const router = Router();
  router.get('/', controller.listPublicZones);
  return router;
}

export function createAdminZonesRouter(
  controller: ShippingController,
  requireAuth: RequestHandler,
): Router {
  const router = Router();
  router.use(requireAuth);
  router.get('/', requirePermission('shipping:read'), controller.listAdminZones);
  router.post(
    '/',
    requirePermission('shipping:manage'),
    validate({ body: createZoneSchema }),
    controller.createZone,
  );
  router.patch(
    '/:id',
    requirePermission('shipping:manage'),
    validate({ params: zoneIdParamsSchema, body: updateZoneSchema }),
    controller.updateZone,
  );
  router.delete(
    '/:id',
    requirePermission('shipping:manage'),
    validate({ params: zoneIdParamsSchema }),
    controller.deleteZone,
  );
  return router;
}

export function createAdminShipmentsRouter(
  controller: ShippingController,
  requireAuth: RequestHandler,
): Router {
  const router = Router();
  router.use(requireAuth);
  router.patch(
    '/:orderId',
    requirePermission('shipping:manage'),
    validate({ params: shipmentOrderIdParamsSchema, body: updateShipmentSchema }),
    controller.updateShipment,
  );
  return router;
}
