import { Router, type RequestHandler } from 'express';
import { requirePermission } from '../../shared/middlewares/auth.js';
import { validate } from '../../shared/middlewares/validate.js';
import type { AdminController } from './admin.controller.js';
import {
  adminUsersQuerySchema,
  updateAdminUserSchema,
  userIdParamSchema,
} from './admin.validators.js';

export function createAdminUsersRouter(
  controller: AdminController,
  requireAuth: RequestHandler,
): Router {
  const router = Router();
  router.use(requireAuth);
  router.use(requirePermission('users:manage'));

  router.get('/', validate({ query: adminUsersQuerySchema }), controller.listUsers);
  router.patch(
    '/:id',
    validate({ params: userIdParamSchema, body: updateAdminUserSchema }),
    controller.updateUser,
  );
  return router;
}

export function createAdminDashboardRouter(
  controller: AdminController,
  requireAuth: RequestHandler,
): Router {
  const router = Router();
  router.use(requireAuth);
  router.get('/', controller.getDashboard);
  return router;
}
