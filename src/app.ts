import cors from 'cors';
import express, { type Request, type Response } from 'express';
import helmet from 'helmet';
import type { Logger } from 'pino';
import swaggerUi from 'swagger-ui-express';
import { z } from 'zod';
import { openApiSpec } from './config/openapi.js';
import { logger as defaultLogger } from './infrastructure/logger/logger.js';
import { createErrorHandler } from './shared/middlewares/error-handler.js';
import { notFoundMiddleware } from './shared/middlewares/not-found.js';
import { createRateLimiter } from './shared/middlewares/rate-limiter.js';
import { createRequestIdMiddleware } from './shared/middlewares/request-id.js';
import { validate } from './shared/middlewares/validate.js';

export interface CreateAppOptions {
  frontOrigin?: string;
  logger?: Logger;
  rateLimitMax?: number;
  rateLimitWindowMs?: number;
}

const healthQuerySchema = z
  .object({
    verbose: z.enum(['true', 'false']).optional(),
  })
  .strict();

function healthHandler(_req: Request, res: Response): void {
  const validatedQuery = (res.locals.validated as { query?: { verbose?: 'true' | 'false' } })
    ?.query;
  const payload: { status: 'ok'; timestamp: string; uptimeSeconds?: number } = {
    status: 'ok',
    timestamp: new Date().toISOString(),
  };

  if (validatedQuery?.verbose === 'true') {
    payload.uptimeSeconds = Math.round(process.uptime());
  }

  res.status(200).json(payload);
}

export function createApp(options: CreateAppOptions = {}): express.Express {
  const app = express();
  const appLogger = options.logger ?? defaultLogger;
  const frontOrigin = options.frontOrigin ?? process.env.FRONT_ORIGIN ?? 'http://localhost:5173';

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(
    cors({
      origin: frontOrigin,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(createRequestIdMiddleware(appLogger));
  app.use(
    createRateLimiter({
      windowMs: options.rateLimitWindowMs ?? 15 * 60 * 1000,
      limit: options.rateLimitMax ?? 300,
    }),
  );

  app.get('/api/docs.json', (_req, res) => {
    res.status(200).json(openApiSpec);
  });
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));

  const healthValidator = validate({ query: healthQuerySchema });
  app.get('/health', healthValidator, healthHandler);
  app.get('/api/v1/health', healthValidator, healthHandler);

  app.use(notFoundMiddleware);
  app.use(createErrorHandler(appLogger));

  return app;
}
