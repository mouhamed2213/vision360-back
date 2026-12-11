import { Router, type RequestHandler } from 'express';
import multer from 'multer';
import { MAX_IMAGE_SIZE_BYTES } from '../../infrastructure/storage/cloudinary.service.js';
import { requirePermission } from '../../shared/middlewares/auth.js';
import { validate } from '../../shared/middlewares/validate.js';
import type { ProductsController } from './products.controller.js';
import {
  adminProductsQuerySchema,
  createProductSchema,
  createVariantSchema,
  productIdParamsSchema,
  productImageParamsSchema,
  productSlugParamsSchema,
  publicProductsQuerySchema,
  updateProductSchema,
  updateVariantSchema,
  uploadImageBodySchema,
  variantIdParamsSchema,
} from './products.validators.js';

const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_SIZE_BYTES },
});

export function createPublicProductsRouter(controller: ProductsController): Router {
  const router = Router();
  router.get('/', validate({ query: publicProductsQuerySchema }), controller.listPublic);
  router.get('/:slug', validate({ params: productSlugParamsSchema }), controller.getPublicBySlug);
  return router;
}

export function createAdminProductsRouter(
  controller: ProductsController,
  requireAuth: RequestHandler,
): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/',
    requirePermission('products:read'),
    validate({ query: adminProductsQuerySchema }),
    controller.listAdmin,
  );
  router.post(
    '/',
    requirePermission('products:manage'),
    validate({ body: createProductSchema }),
    controller.createProduct,
  );
  router.patch(
    '/:id',
    requirePermission('products:manage'),
    validate({ params: productIdParamsSchema, body: updateProductSchema }),
    controller.updateProduct,
  );
  router.delete(
    '/:id',
    requirePermission('products:manage'),
    validate({ params: productIdParamsSchema }),
    controller.deleteProduct,
  );
  router.post(
    '/:id/variants',
    requirePermission('products:manage'),
    validate({ params: productIdParamsSchema, body: createVariantSchema }),
    controller.addVariant,
  );
  router.post(
    '/:id/images',
    requirePermission('products:manage'),
    validate({ params: productIdParamsSchema }),
    imageUpload.single('file'),
    validate({ body: uploadImageBodySchema }),
    controller.uploadImage,
  );
  router.delete(
    '/:id/images/:imageId',
    requirePermission('products:manage'),
    validate({ params: productImageParamsSchema }),
    controller.deleteImage,
  );

  return router;
}

export function createAdminVariantsRouter(
  controller: ProductsController,
  requireAuth: RequestHandler,
): Router {
  const router = Router();
  router.use(requireAuth);
  router.patch(
    '/:id',
    requirePermission('products:manage'),
    validate({ params: variantIdParamsSchema, body: updateVariantSchema }),
    controller.updateVariant,
  );
  router.delete(
    '/:id',
    requirePermission('products:manage'),
    validate({ params: variantIdParamsSchema }),
    controller.deleteVariant,
  );
  return router;
}
