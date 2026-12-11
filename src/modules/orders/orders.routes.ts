import { Router, type RequestHandler } from 'express';
import { requirePermission } from '../../shared/middlewares/auth.js';
import { createRateLimiter } from '../../shared/middlewares/rate-limiter.js';
import { validate } from '../../shared/middlewares/validate.js';
import type { OrdersController } from './orders.controller.js';
import {
  adminOrdersQuerySchema,
  createOrderSchema,
  guestOrderQuerySchema,
  orderIdParamsSchema,
  orderReferenceParamsSchema,
  updateOrderStatusSchema,
} from './orders.validators.js';

export function createPublicOrdersRouter(
  controller: OrdersController,
  optionalAuth: RequestHandler,
  checkoutRateLimitMax = 30,
): Router {
  const router = Router();
  const checkoutLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    limit: checkoutRateLimitMax,
    message: 'Trop de tentatives de commande, veuillez réessayer plus tard.',
  });

  router.use(optionalAuth);
  router.post('/', checkoutLimiter, validate({ body: createOrderSchema }), controller.createOrder);
  router.get(
    '/:reference',
    validate({ params: orderReferenceParamsSchema, query: guestOrderQuerySchema }),
    controller.getPublicOrder,
  );
  return router;
}

export function createAdminOrdersRouter(
  controller: OrdersController,
  requireAuth: RequestHandler,
): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/',
    requirePermission('orders:read'),
    validate({ query: adminOrdersQuerySchema }),
    controller.listAdminOrders,
  );
  router.get(
    '/:id',
    requirePermission('orders:read'),
    validate({ params: orderIdParamsSchema }),
    controller.getAdminOrder,
  );
  router.patch(
    '/:id/status',
    requirePermission('orders:update_status'),
    validate({ params: orderIdParamsSchema, body: updateOrderStatusSchema }),
    controller.updateOrderStatus,
  );

  return router;
}
