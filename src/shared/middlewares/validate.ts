import type { NextFunction, Request, Response } from 'express';
import type { ZodType } from 'zod';
import { AppError, type ErrorDetail } from '../errors/app-error.js';

export interface ValidationSchemas {
  body?: ZodType;
  query?: ZodType;
  params?: ZodType;
}

export function validate(schemas: ValidationSchemas) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const details: ErrorDetail[] = [];
    const validated: { body?: unknown; query?: unknown; params?: unknown } = {};

    if (schemas.body) {
      const parsed = schemas.body.safeParse(req.body);
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          const suffix = issue.path.length > 0 ? `.${issue.path.join('.')}` : '';
          details.push({ path: `body${suffix}`, message: issue.message });
        }
      } else {
        req.body = parsed.data;
        validated.body = parsed.data;
      }
    }

    if (schemas.query) {
      const parsed = schemas.query.safeParse(req.query);
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          const suffix = issue.path.length > 0 ? `.${issue.path.join('.')}` : '';
          details.push({ path: `query${suffix}`, message: issue.message });
        }
      } else {
        validated.query = parsed.data;
      }
    }

    if (schemas.params) {
      const parsed = schemas.params.safeParse(req.params);
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          const suffix = issue.path.length > 0 ? `.${issue.path.join('.')}` : '';
          details.push({ path: `params${suffix}`, message: issue.message });
        }
      } else {
        validated.params = parsed.data;
      }
    }

    if (details.length > 0) {
      next(AppError.validation(details));
      return;
    }

    res.locals.validated = validated;
    next();
  };
}
