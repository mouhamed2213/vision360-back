import type { CookieOptions, Request, Response } from 'express';
import {
  ACCESS_COOKIE_NAME,
  GUEST_CART_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  type AuthContext,
} from '../../shared/middlewares/auth.js';
import { ACCESS_TOKEN_TTL_SECONDS, REFRESH_TOKEN_TTL_DAYS } from '../../shared/utils/crypto.js';
import type { CartService } from '../cart/cart.service.js';
import type { AuthService } from './auth.service.js';
import type {
  ForgotPasswordInput,
  LoginInput,
  RegisterInput,
  ResendVerificationInput,
  ResetPasswordInput,
  VerifyEmailInput,
} from './auth.validators.js';

const REFRESH_COOKIE_MAX_AGE_MS = REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000;
const ACCESS_COOKIE_MAX_AGE_MS = ACCESS_TOKEN_TTL_SECONDS * 1000;

export class AuthController {
  private readonly authService: AuthService;
  private readonly cookieDomain: string | undefined;
  private readonly cartService: CartService | undefined;

  constructor(authService: AuthService, cookieDomain?: string, cartService?: CartService) {
    this.authService = authService;
    this.cookieDomain = cookieDomain && cookieDomain !== 'localhost' ? cookieDomain : undefined;
    this.cartService = cartService;
  }

  private buildCookieOptions(maxAge?: number): CookieOptions {
    return {
      httpOnly: true,
      secure: true,
      sameSite: 'strict',
      path: '/',
      ...(this.cookieDomain ? { domain: this.cookieDomain } : {}),
      ...(maxAge !== undefined ? { maxAge } : {}),
    };
  }

  private setSessionCookies(res: Response, accessToken: string, refreshToken: string): void {
    res.cookie(ACCESS_COOKIE_NAME, accessToken, this.buildCookieOptions(ACCESS_COOKIE_MAX_AGE_MS));
    res.cookie(
      REFRESH_COOKIE_NAME,
      refreshToken,
      this.buildCookieOptions(REFRESH_COOKIE_MAX_AGE_MS),
    );
  }

  private clearSessionCookies(res: Response): void {
    const clearOptions = this.buildCookieOptions();
    res.clearCookie(ACCESS_COOKIE_NAME, clearOptions);
    res.clearCookie(REFRESH_COOKIE_NAME, clearOptions);
  }

  register = async (req: Request, res: Response): Promise<void> => {
    const body = req.body as RegisterInput;
    const user = await this.authService.register(body);
    res.status(201).json({ user });
  };

  login = async (req: Request, res: Response): Promise<void> => {
    const body = req.body as LoginInput;
    const session = await this.authService.login(body);

    const cookies = req.cookies as Record<string, unknown> | undefined;
    const guestToken =
      typeof cookies?.[GUEST_CART_COOKIE_NAME] === 'string'
        ? cookies[GUEST_CART_COOKIE_NAME]
        : undefined;

    if (guestToken && this.cartService) {
      await this.cartService.mergeGuestCartIntoUser(guestToken, session.user.id);
      res.clearCookie(GUEST_CART_COOKIE_NAME, this.buildCookieOptions());
    }

    this.setSessionCookies(res, session.accessToken, session.refreshToken);
    res.status(200).json({ user: session.user });
  };

  refresh = async (req: Request, res: Response): Promise<void> => {
    const cookies = req.cookies as Record<string, unknown> | undefined;
    const rawRefreshToken =
      typeof cookies?.[REFRESH_COOKIE_NAME] === 'string' ? cookies[REFRESH_COOKIE_NAME] : undefined;

    try {
      const session = await this.authService.refresh(rawRefreshToken);
      this.setSessionCookies(res, session.accessToken, session.refreshToken);
      res.status(200).json({ user: session.user });
    } catch (error) {
      this.clearSessionCookies(res);
      throw error;
    }
  };

  logout = async (req: Request, res: Response): Promise<void> => {
    const cookies = req.cookies as Record<string, unknown> | undefined;
    const rawRefreshToken =
      typeof cookies?.[REFRESH_COOKIE_NAME] === 'string' ? cookies[REFRESH_COOKIE_NAME] : undefined;

    await this.authService.logout(rawRefreshToken);
    this.clearSessionCookies(res);
    res.status(200).json({ message: 'Déconnexion réussie.' });
  };

  verifyEmail = async (req: Request, res: Response): Promise<void> => {
    const body = req.body as VerifyEmailInput;
    await this.authService.verifyEmail(body);
    res.status(200).json({ message: 'Adresse e-mail vérifiée avec succès.' });
  };

  resendVerification = async (req: Request, res: Response): Promise<void> => {
    const body = req.body as ResendVerificationInput;
    await this.authService.resendVerification(body);
    res.status(200).json({
      message:
        'Si un compte non vérifié correspond à cette adresse, un nouvel e-mail de vérification a été envoyé.',
    });
  };

  forgotPassword = async (req: Request, res: Response): Promise<void> => {
    const body = req.body as ForgotPasswordInput;
    await this.authService.forgotPassword(body);
    res.status(200).json({
      message:
        'Si un compte actif correspond à cette adresse, un e-mail de réinitialisation a été envoyé.',
    });
  };

  resetPassword = async (req: Request, res: Response): Promise<void> => {
    const body = req.body as ResetPasswordInput;
    await this.authService.resetPassword(body);
    this.clearSessionCookies(res);
    res.status(200).json({ message: 'Mot de passe réinitialisé avec succès.' });
  };

  me = async (_req: Request, res: Response): Promise<void> => {
    const auth = res.locals.auth as AuthContext;
    const user = await this.authService.getMe(auth.userId);
    res.status(200).json({ user });
  };
}
