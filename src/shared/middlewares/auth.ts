import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors/app-error.js';
import { hasPermission, type Permission, type UserRole } from '../permissions/permissions.js';
import { verifyAccessToken } from '../utils/crypto.js';

export interface AuthContext {
  userId: string;
  role: UserRole;
}

export const ACCESS_COOKIE_NAME = 'v360_access_token';
export const REFRESH_COOKIE_NAME = 'v360_refresh_token';
export const GUEST_CART_COOKIE_NAME = 'v360_guest_cart';

export function createOptionalAuth(jwtSecret: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const cookies = req.cookies as Record<string, unknown> | undefined;
    const rawToken = cookies?.[ACCESS_COOKIE_NAME];

    if (typeof rawToken === 'string' && rawToken.length > 0) {
      const payload = verifyAccessToken(rawToken, jwtSecret);
      if (payload) {
        res.locals.auth = {
          userId: payload.sub,
          role: payload.role,
        } satisfies AuthContext;
      }
    }

    next();
  };
}

export function createRequireAuth(jwtSecret: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const cookies = req.cookies as Record<string, unknown> | undefined;
    const rawToken = cookies?.[ACCESS_COOKIE_NAME];

    if (typeof rawToken !== 'string' || rawToken.length === 0) {
      next(AppError.unauthorized('Authentification requise.'));
      return;
    }

    const payload = verifyAccessToken(rawToken, jwtSecret);
    if (!payload) {
      next(AppError.unauthorized('Session invalide ou expirée.'));
      return;
    }

    const auth: AuthContext = {
      userId: payload.sub,
      role: payload.role,
    };
    res.locals.auth = auth;
    next();
  };
}

export function requirePermission(permission: Permission) {
  return (_req: Request, res: Response, next: NextFunction): void => {
    const auth = res.locals.auth as AuthContext | undefined;
    if (!auth) {
      next(AppError.unauthorized('Authentification requise.'));
      return;
    }

    if (!hasPermission(auth.role, permission)) {
      next(AppError.forbidden('Permissions insuffisantes pour cette action.'));
      return;
    }

    next();
  };
}
