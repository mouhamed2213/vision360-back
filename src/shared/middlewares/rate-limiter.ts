import { rateLimit, type RateLimitRequestHandler } from 'express-rate-limit';
import type { ErrorResponseBody } from '../errors/app-error.js';

export interface RateLimiterOptions {
  windowMs: number;
  limit: number;
  message?: string;
}

export function createRateLimiter(options: RateLimiterOptions): RateLimitRequestHandler {
  const errorBody: ErrorResponseBody = {
    error: {
      code: 'RATE_LIMIT_EXCEEDED',
      message: options.message ?? 'Trop de requêtes, veuillez réessayer plus tard.',
      details: [],
    },
  };

  return rateLimit({
    windowMs: options.windowMs,
    limit: options.limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: errorBody,
  });
}
