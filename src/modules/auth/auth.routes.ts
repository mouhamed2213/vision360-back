import { Router, type RequestHandler } from 'express';
import { createRateLimiter } from '../../shared/middlewares/rate-limiter.js';
import { validate } from '../../shared/middlewares/validate.js';
import type { AuthController } from './auth.controller.js';
import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resendVerificationSchema,
  resetPasswordSchema,
  verifyEmailSchema,
} from './auth.validators.js';

export interface AuthRouterOptions {
  controller: AuthController;
  requireAuth: RequestHandler;
  authRateLimitMax?: number;
}

export function createAuthRouter(options: AuthRouterOptions): Router {
  const router = Router();
  const authLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    limit: options.authRateLimitMax ?? 30,
    message: 'Trop de tentatives d’authentification, veuillez réessayer plus tard.',
  });

  router.post(
    '/register',
    authLimiter,
    validate({ body: registerSchema }),
    options.controller.register,
  );
  router.post('/login', authLimiter, validate({ body: loginSchema }), options.controller.login);
  router.post('/logout', options.controller.logout);
  router.post('/refresh', authLimiter, options.controller.refresh);
  router.post(
    '/verify-email',
    authLimiter,
    validate({ body: verifyEmailSchema }),
    options.controller.verifyEmail,
  );
  router.post(
    '/resend-verification',
    authLimiter,
    validate({ body: resendVerificationSchema }),
    options.controller.resendVerification,
  );
  router.post(
    '/forgot-password',
    authLimiter,
    validate({ body: forgotPasswordSchema }),
    options.controller.forgotPassword,
  );
  router.post(
    '/reset-password',
    authLimiter,
    validate({ body: resetPasswordSchema }),
    options.controller.resetPassword,
  );
  router.get('/me', options.requireAuth, options.controller.me);

  return router;
}
