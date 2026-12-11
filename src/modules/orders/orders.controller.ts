import type { Request, Response } from 'express';
import { GUEST_CART_COOKIE_NAME, type AuthContext } from '../../shared/middlewares/auth.js';
import type { CartOwner } from '../cart/cart.service.js';
import type { OrdersService } from './orders.service.js';
import type {
  AdminOrdersQuery,
  CreateOrderInput,
  UpdateOrderStatusInput,
} from './orders.validators.js';

export class OrdersController {
  private readonly ordersService: OrdersService;

  constructor(ordersService: OrdersService) {
    this.ordersService = ordersService;
  }

  private resolveCartOwner(req: Request, res: Response): CartOwner {
    const auth = res.locals.auth as AuthContext | undefined;
    const cookies = req.cookies as Record<string, unknown> | undefined;
    const guestToken =
      typeof cookies?.[GUEST_CART_COOKIE_NAME] === 'string'
        ? cookies[GUEST_CART_COOKIE_NAME]
        : undefined;

    return {
      ...(auth?.userId ? { userId: auth.userId } : {}),
      ...(guestToken ? { guestToken } : {}),
    };
  }

  createOrder = async (req: Request, res: Response): Promise<void> => {
    const body = req.body as CreateOrderInput;
    const result = await this.ordersService.createOrder(this.resolveCartOwner(req, res), body);
    res.status(201).json({ data: result });
  };

  getPublicOrder = async (req: Request, res: Response): Promise<void> => {
    const reference = req.params.reference as string;
    const auth = res.locals.auth as AuthContext | undefined;
    const validatedQuery = (res.locals.validated as { query?: { token?: string } })?.query;
    const headerToken = req.header('x-order-token');
    const guestToken = validatedQuery?.token ?? headerToken ?? undefined;

    const order = await this.ordersService.getPublicOrder(reference, auth?.userId, guestToken);
    res.status(200).json({ data: order });
  };

  listAdminOrders = async (_req: Request, res: Response): Promise<void> => {
    const query = (res.locals.validated as { query: AdminOrdersQuery }).query;
    const result = await this.ordersService.listAdminOrders(query);
    res.status(200).json(result);
  };

  getAdminOrder = async (req: Request, res: Response): Promise<void> => {
    const id = req.params.id as string;
    const order = await this.ordersService.getAdminOrderById(id);
    res.status(200).json({ data: order });
  };

  updateOrderStatus = async (req: Request, res: Response): Promise<void> => {
    const auth = res.locals.auth as AuthContext;
    const id = req.params.id as string;
    const body = req.body as UpdateOrderStatusInput;
    const order = await this.ordersService.updateOrderStatus(id, body.status, auth.userId);
    res.status(200).json({ data: order });
  };
}
