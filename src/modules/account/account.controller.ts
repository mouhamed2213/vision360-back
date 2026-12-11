import type { Request, Response } from 'express';
import {
  ACCESS_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  type AuthContext,
} from '../../shared/middlewares/auth.js';
import type { AccountService } from './account.service.js';
import type {
  CreateAddressInput,
  MyOrdersQuery,
  UpdateAddressInput,
  UpdateProfileInput,
} from './account.validators.js';

export class AccountController {
  private readonly accountService: AccountService;
  private readonly cookieDomain: string;

  constructor(accountService: AccountService, cookieDomain: string) {
    this.accountService = accountService;
    this.cookieDomain = cookieDomain;
  }

  private getAuth(res: Response): AuthContext {
    return res.locals.auth as AuthContext;
  }

  getProfile = async (_req: Request, res: Response): Promise<void> => {
    const auth = this.getAuth(res);
    const data = await this.accountService.getProfile(auth.userId);
    res.status(200).json({ data });
  };

  updateProfile = async (_req: Request, res: Response): Promise<void> => {
    const auth = this.getAuth(res);
    const body = (res.locals.validated as { body: UpdateProfileInput }).body;
    const data = await this.accountService.updateProfile(auth.userId, body);
    res.status(200).json({ data });
  };

  deleteAccount = async (_req: Request, res: Response): Promise<void> => {
    const auth = this.getAuth(res);
    await this.accountService.deleteAccount(auth.userId);

    const cookieOptions = {
      httpOnly: true,
      secure: true,
      sameSite: 'strict' as const,
      path: '/',
      ...(this.cookieDomain !== 'localhost' ? { domain: this.cookieDomain } : {}),
    };
    res.clearCookie(ACCESS_COOKIE_NAME, cookieOptions);
    res.clearCookie(REFRESH_COOKIE_NAME, cookieOptions);
    res.status(204).send();
  };

  listAddresses = async (_req: Request, res: Response): Promise<void> => {
    const auth = this.getAuth(res);
    const data = await this.accountService.listAddresses(auth.userId);
    res.status(200).json({ data });
  };

  createAddress = async (_req: Request, res: Response): Promise<void> => {
    const auth = this.getAuth(res);
    const body = (res.locals.validated as { body: CreateAddressInput }).body;
    const data = await this.accountService.createAddress(auth.userId, body);
    res.status(201).json({ data });
  };

  updateAddress = async (_req: Request, res: Response): Promise<void> => {
    const auth = this.getAuth(res);
    const { params, body } = res.locals.validated as {
      params: { id: string };
      body: UpdateAddressInput;
    };
    const data = await this.accountService.updateAddress(auth.userId, params.id, body);
    res.status(200).json({ data });
  };

  deleteAddress = async (_req: Request, res: Response): Promise<void> => {
    const auth = this.getAuth(res);
    const { params } = res.locals.validated as { params: { id: string } };
    await this.accountService.deleteAddress(auth.userId, params.id);
    res.status(204).send();
  };

  listOrders = async (_req: Request, res: Response): Promise<void> => {
    const auth = this.getAuth(res);
    const query = (res.locals.validated as { query: MyOrdersQuery }).query;
    const result = await this.accountService.listOrders(auth.userId, query);
    res.status(200).json(result);
  };

  getOrderDetail = async (_req: Request, res: Response): Promise<void> => {
    const auth = this.getAuth(res);
    const { params } = res.locals.validated as { params: { reference: string } };
    const data = await this.accountService.getOrderDetail(auth.userId, params.reference);
    res.status(200).json({ data });
  };

  downloadOrderItem = async (_req: Request, res: Response): Promise<void> => {
    const auth = this.getAuth(res);
    const { params } = res.locals.validated as {
      params: { reference: string; orderItemId: string };
    };
    const data = await this.accountService.requestOrderItemDownload(
      auth.userId,
      params.reference,
      params.orderItemId,
    );
    res.status(200).json({ data });
  };
}
