import { Router, type RequestHandler } from 'express';
import { requirePermission } from '../../shared/middlewares/auth.js';
import { validate } from '../../shared/middlewares/validate.js';
import type { CategoriesController } from './categories.controller.js';
import {
  adminAttributesQuerySchema,
  adminCategoriesQuerySchema,
  attributeIdParamsSchema,
  categoryIdParamsSchema,
  createAttributeSchema,
  createCategorySchema,
  publicCategoriesQuerySchema,
  updateAttributeSchema,
  updateCategorySchema,
} from './categories.validators.js';

export function createPublicCategoriesRouter(controller: CategoriesController): Router {
  const router = Router();
  router.get('/', validate({ query: publicCategoriesQuerySchema }), controller.listPublic);
  return router;
}

export function createAdminCategoriesRouter(
  controller: CategoriesController,
  requireAuth: RequestHandler,
): Router {
  const router = Router();
  router.use(requireAuth);
  router.get(
    '/',
    requirePermission('categories:read'),
    validate({ query: adminCategoriesQuerySchema }),
    controller.listAdmin,
  );
  router.post(
    '/',
    requirePermission('categories:manage'),
    validate({ body: createCategorySchema }),
    controller.createCategory,
  );
  router.patch(
    '/:id',
    requirePermission('categories:manage'),
    validate({ params: categoryIdParamsSchema, body: updateCategorySchema }),
    controller.updateCategory,
  );
  router.delete(
    '/:id',
    requirePermission('categories:manage'),
    validate({ params: categoryIdParamsSchema }),
    controller.deleteCategory,
  );
  return router;
}

export function createAdminAttributesRouter(
  controller: CategoriesController,
  requireAuth: RequestHandler,
): Router {
  const router = Router();
  router.use(requireAuth);
  router.get(
    '/',
    requirePermission('attributes:read'),
    validate({ query: adminAttributesQuerySchema }),
    controller.listAttributes,
  );
  router.post(
    '/',
    requirePermission('attributes:manage'),
    validate({ body: createAttributeSchema }),
    controller.createAttribute,
  );
  router.patch(
    '/:id',
    requirePermission('attributes:manage'),
    validate({ params: attributeIdParamsSchema, body: updateAttributeSchema }),
    controller.updateAttribute,
  );
  router.delete(
    '/:id',
    requirePermission('attributes:manage'),
    validate({ params: attributeIdParamsSchema }),
    controller.deleteAttribute,
  );
  return router;
}
