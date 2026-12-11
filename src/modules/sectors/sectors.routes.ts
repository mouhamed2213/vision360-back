import { Router, type RequestHandler } from 'express';
import { requirePermission } from '../../shared/middlewares/auth.js';
import { validate } from '../../shared/middlewares/validate.js';
import type { SectorsController } from './sectors.controller.js';
import {
  createSectorSchema,
  sectorIdParamsSchema,
  sectorSlugParamsSchema,
  updateSectorSchema,
} from './sectors.validators.js';

export function createPublicSectorsRouter(controller: SectorsController): Router {
  const router = Router();
  router.get('/', controller.listPublic);
  router.get('/:slug', validate({ params: sectorSlugParamsSchema }), controller.getPublicBySlug);
  return router;
}

export function createAdminSectorsRouter(
  controller: SectorsController,
  requireAuth: RequestHandler,
): Router {
  const router = Router();
  router.use(requireAuth);
  router.get('/', requirePermission('sectors:read'), controller.listAdmin);
  router.post(
    '/',
    requirePermission('sectors:manage'),
    validate({ body: createSectorSchema }),
    controller.create,
  );
  router.patch(
    '/:id',
    requirePermission('sectors:manage'),
    validate({ params: sectorIdParamsSchema, body: updateSectorSchema }),
    controller.update,
  );
  router.delete(
    '/:id',
    requirePermission('sectors:manage'),
    validate({ params: sectorIdParamsSchema }),
    controller.remove,
  );
  return router;
}
