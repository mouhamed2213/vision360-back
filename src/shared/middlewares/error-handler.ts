import type { NextFunction, Request, Response } from 'express';
import type { Logger } from 'pino';
import { ZodError } from 'zod';
import { AppError, type ErrorResponseBody } from '../errors/app-error.js';

interface JsonSyntaxError extends SyntaxError {
  status?: number;
  body?: unknown;
}

function isJsonSyntaxError(err: unknown): err is JsonSyntaxError {
  return err instanceof SyntaxError && 'body' in err;
}

export function createErrorHandler(appLogger: Logger) {
  return (err: unknown, req: Request, res: Response, _next: NextFunction): void => {
    void _next;
    const requestId = typeof res.locals.requestId === 'string' ? res.locals.requestId : undefined;

    if (err instanceof AppError) {
      const body: ErrorResponseBody = {
        error: {
          code: err.code,
          message: err.message,
          details: err.details,
        },
      };
      res.status(err.statusCode).json(body);
      return;
    }

    if (err instanceof ZodError) {
      const body: ErrorResponseBody = {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Les données envoyées sont invalides.',
          details: err.issues.map((issue) => ({
            path: issue.path.join('.'),
            message: issue.message,
          })),
        },
      };
      res.status(400).json(body);
      return;
    }

    if (isJsonSyntaxError(err)) {
      const body: ErrorResponseBody = {
        error: {
          code: 'INVALID_JSON',
          message: 'Le corps JSON de la requête est mal formé.',
          details: [],
        },
      };
      res.status(400).json(body);
      return;
    }

    appLogger.error(
      {
        err,
        requestId,
        method: req.method,
        path: req.originalUrl,
      },
      'Erreur interne non gérée',
    );

    const body: ErrorResponseBody = {
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Une erreur interne est survenue.',
        details: [],
      },
    };
    res.status(500).json(body);
  };
}
