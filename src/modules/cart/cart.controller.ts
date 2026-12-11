import type { CookieOptions, Request, Response } from 'express';
import { GUEST_CART_COOKIE_NAME, type AuthContext } from '../../shared/middlewares/auth.js';
import type { CartOwner, CartService } from './cart.service.js';
import type { AddCartItemInput, UpdateCartItemInput } from './cart.validators.js';

const GUEST_CART_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export class CartController {
  private readonly cartService: CartService;
  private readonly cookieDomain: string | undefined;

  constructor(cartService: CartService, cookieDomain?: string) {
    this.cartService = cartService;
    this.cookieDomain = cookieDomain && cookieDomain !== 'localhost' ? cookieDomain : undefined;
  }

  private resolveOwner(req: Request, res: Response): CartOwner {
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

  private guestCookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      secure: true,
      sameSite: 'strict',
      path: '/',
      maxAge: GUEST_CART_MAX_AGE_MS,
      ...(this.cookieDomain ? { domain: this.cookieDomain } : {}),
    };
  }

  getCart = async (req: Request, res: Response): Promise<void> => {
    const cart = await this.cartService.getCart(this.resolveOwner(req, res));
    res.status(200).json({ data: cart });
  };

  addItem = async (req: Request, res: Response): Promise<void> => {
    const body = req.body as AddCartItemInput;
    const { cart, newGuestToken } = await this.cartService.addItem(
      this.resolveOwner(req, res),
      body,
    );

    if (newGuestToken) {
      res.cookie(GUEST_CART_COOKIE_NAME, newGuestToken, this.guestCookieOptions());
    }

    res.status(200).json({ data: cart });
  };

  updateItem = async (req: Request, res: Response): Promise<void> => {
    const id = req.params.id as string;
    const body = req.body as UpdateCartItemInput;
    const cart = await this.cartService.updateItem(this.resolveOwner(req, res), id, body.quantity);
    res.status(200).json({ data: cart });
  };

  removeItem = async (req: Request, res: Response): Promise<void> => {
    const id = req.params.id as string;
    const cart = await this.cartService.removeItem(this.resolveOwner(req, res), id);
    res.status(200).json({ data: cart });
  };

  clearCart = async (req: Request, res: Response): Promise<void> => {
    const cart = await this.cartService.clearCart(this.resolveOwner(req, res));
    res.status(200).json({ data: cart });
  };
}
