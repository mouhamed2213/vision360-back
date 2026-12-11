import { Router, type RequestHandler } from 'express';
import { validate } from '../../shared/middlewares/validate.js';
import type { CartController } from './cart.controller.js';
import {
  addCartItemSchema,
  cartItemIdParamsSchema,
  updateCartItemSchema,
} from './cart.validators.js';

export function createCartRouter(controller: CartController, optionalAuth: RequestHandler): Router {
  const router = Router();
  router.use(optionalAuth);

  router.get('/', controller.getCart);
  router.delete('/', controller.clearCart);
  router.post('/items', validate({ body: addCartItemSchema }), controller.addItem);
  router.patch(
    '/items/:id',
    validate({ params: cartItemIdParamsSchema, body: updateCartItemSchema }),
    controller.updateItem,
  );
  router.delete('/items/:id', validate({ params: cartItemIdParamsSchema }), controller.removeItem);

  return router;
}
