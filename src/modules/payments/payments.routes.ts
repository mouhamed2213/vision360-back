import express, { Router, type RequestHandler } from 'express';
import { requirePermission } from '../../shared/middlewares/auth.js';
import { createRateLimiter } from '../../shared/middlewares/rate-limiter.js';
import { validate } from '../../shared/middlewares/validate.js';
import type { PaymentsController } from './payments.controller.js';
import {
  adminPaymentsQuerySchema,
  initiatePaymentSchema,
  orderIdParamSchema,
  paymentIdParamSchema,
  paymentStatusQuerySchema,
  updatePaymentSettingsSchema,
  webhookMethodParamSchema,
} from './payments.validators.js';

export function createPublicPaymentsRouter(
  controller: PaymentsController,
  optionalAuth: RequestHandler,
): Router {
  const router = Router();
  router.get('/methods', controller.getPublicMethods);
  router.post(
    '/:orderId/initiate',
    optionalAuth,
    validate({ params: orderIdParamSchema, body: initiatePaymentSchema }),
    controller.initiate,
  );
  router.get(
    '/:id/status',
    optionalAuth,
    validate({ params: paymentIdParamSchema, query: paymentStatusQuerySchema }),
    controller.getStatus,
  );
  return router;
}

export function createPaymentWebhooksRouter(
  controller: PaymentsController,
  webhookRateLimitMax = 120,
): Router {
  const router = Router();
  const webhookLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    limit: webhookRateLimitMax,
    message: 'Trop de requêtes webhook.',
  });

  router.post(
    '/:method',
    webhookLimiter,
    express.raw({ type: 'application/json', limit: '256kb' }),
    validate({ params: webhookMethodParamSchema }),
    controller.webhook,
  );
  return router;
}

export function createAdminPaymentsRouter(
  controller: PaymentsController,
  requireAuth: RequestHandler,
): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/settings', requirePermission('payments:read'), controller.getAdminSettings);
  router.patch(
    '/settings',
    requirePermission('payments:manage'),
    validate({ body: updatePaymentSettingsSchema }),
    controller.updateAdminSettings,
  );
  router.get(
    '/',
    requirePermission('payments:read'),
    validate({ query: adminPaymentsQuerySchema }),
    controller.listAdmin,
  );
  router.post(
    '/:id/collect-cod',
    requirePermission('payments:collect_cod'),
    validate({ params: paymentIdParamSchema }),
    controller.collectCod,
  );
  return router;
}
