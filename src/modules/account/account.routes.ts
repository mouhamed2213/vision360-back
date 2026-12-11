import { Router, type RequestHandler } from 'express';
import { validate } from '../../shared/middlewares/validate.js';
import type { AccountController } from './account.controller.js';
import {
  addressIdParamSchema,
  createAddressSchema,
  myOrdersQuerySchema,
  orderDownloadParamSchema,
  orderReferenceParamSchema,
  updateAddressSchema,
  updateProfileSchema,
} from './account.validators.js';

export function createAccountRouter(
  controller: AccountController,
  requireAuth: RequestHandler,
): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/', controller.getProfile);
  router.patch('/', validate({ body: updateProfileSchema }), controller.updateProfile);
  router.delete('/', controller.deleteAccount);

  router.get('/addresses', controller.listAddresses);
  router.post('/addresses', validate({ body: createAddressSchema }), controller.createAddress);
  router.patch(
    '/addresses/:id',
    validate({ params: addressIdParamSchema, body: updateAddressSchema }),
    controller.updateAddress,
  );
  router.delete(
    '/addresses/:id',
    validate({ params: addressIdParamSchema }),
    controller.deleteAddress,
  );

  router.get('/orders', validate({ query: myOrdersQuerySchema }), controller.listOrders);
  router.get(
    '/orders/:reference',
    validate({ params: orderReferenceParamSchema }),
    controller.getOrderDetail,
  );
  router.post(
    '/orders/:reference/downloads/:orderItemId',
    validate({ params: orderDownloadParamSchema }),
    controller.downloadOrderItem,
  );

  return router;
}
