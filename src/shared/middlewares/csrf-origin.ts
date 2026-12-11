import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors/app-error.js';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function createCsrfOriginMiddleware(allowedOrigin: string) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!MUTATING_METHODS.has(req.method.toUpperCase())) {
      next();
      return;
    }

    const origin = req.header('origin');
    if (origin && origin !== allowedOrigin) {
      next(new AppError(403, 'CSRF_ORIGIN_MISMATCH', 'Origine de requête non autorisée.'));
      return;
    }

    next();
  };
}
