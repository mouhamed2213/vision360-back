import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors/app-error.js';

export function notFoundMiddleware(_req: Request, _res: Response, next: NextFunction): void {
  next(AppError.notFound('Route introuvable.'));
}
