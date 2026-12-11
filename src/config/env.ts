import { z } from 'zod';

const logLevels = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    DATABASE_URL: z.string().min(1, 'DATABASE_URL est requise'),
    DIRECT_URL: z.string().min(1).optional(),
    JWT_ACCESS_SECRET: z
      .string()
      .min(1)
      .default('dev-only-jwt-secret-change-me-in-production-32chars'),
    COOKIE_DOMAIN: z.string().min(1).default('localhost'),
    FRONT_ORIGIN: z.string().min(1).default('http://localhost:5173'),
    CLOUDINARY_CLOUD_NAME: z.string().optional(),
    CLOUDINARY_API_KEY: z.string().optional(),
    CLOUDINARY_API_SECRET: z.string().optional(),
    RESEND_API_KEY: z.string().optional(),
    MAIL_FROM: z.string().min(1).default('no-reply@vision360.sn'),
    PAYMENT_MODE: z.enum(['mock', 'live']).default('mock'),
    LOG_LEVEL: z.enum(logLevels).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV === 'production' && data.PAYMENT_MODE === 'mock') {
      ctx.addIssue({
        code: 'custom',
        path: ['PAYMENT_MODE'],
        message: 'PAYMENT_MODE=mock est strictement interdit lorsque NODE_ENV=production.',
      });
    }

    if (data.NODE_ENV === 'production' && data.JWT_ACCESS_SECRET.length < 32) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_ACCESS_SECRET'],
        message: 'JWT_ACCESS_SECRET doit contenir au moins 32 caractères en production.',
      });
    }

    try {
      new URL(data.FRONT_ORIGIN);
    } catch {
      ctx.addIssue({
        code: 'custom',
        path: ['FRONT_ORIGIN'],
        message: 'FRONT_ORIGIN doit être une URL valide.',
      });
    }
  });

export type AppEnv = z.infer<typeof envSchema>;

export function parseEnv(rawEnv: Record<string, string | undefined>): AppEnv {
  const result = envSchema.safeParse(rawEnv);

  if (!result.success) {
    const formatted = result.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join(' ; ');
    throw new Error(`Configuration d'environnement invalide : ${formatted}`);
  }

  return result.data;
}

export function loadEnv(): AppEnv {
  return parseEnv(process.env);
}
