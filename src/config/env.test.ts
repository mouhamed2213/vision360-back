import { describe, expect, it } from 'vitest';
import { parseEnv } from './env.js';

const baseValidEnv = {
  DATABASE_URL: 'postgresql://vision360:vision360@localhost:5432/vision360',
};

describe('parseEnv', () => {
  it('accepte une configuration minimale valide en développement', () => {
    const env = parseEnv(baseValidEnv);

    expect(env.NODE_ENV).toBe('development');
    expect(env.PORT).toBe(3000);
    expect(env.PAYMENT_MODE).toBe('mock');
    expect(env.FRONT_ORIGIN).toBe('http://localhost:5173');
  });

  it('refuse une configuration sans DATABASE_URL', () => {
    expect(() => parseEnv({})).toThrow(/DATABASE_URL/);
  });

  it('interdit PAYMENT_MODE=mock lorsque NODE_ENV=production', () => {
    expect(() =>
      parseEnv({
        ...baseValidEnv,
        NODE_ENV: 'production',
        PAYMENT_MODE: 'mock',
        JWT_ACCESS_SECRET: 'a-very-long-production-secret-at-least-32-chars',
      }),
    ).toThrow(/PAYMENT_MODE=mock/);
  });

  it('exige un JWT_ACCESS_SECRET de 32 caractères minimum en production', () => {
    expect(() =>
      parseEnv({
        ...baseValidEnv,
        NODE_ENV: 'production',
        PAYMENT_MODE: 'live',
        JWT_ACCESS_SECRET: 'trop-court',
      }),
    ).toThrow(/JWT_ACCESS_SECRET/);
  });

  it('refuse une URL FRONT_ORIGIN invalide', () => {
    expect(() =>
      parseEnv({
        ...baseValidEnv,
        FRONT_ORIGIN: 'pas-une-url',
      }),
    ).toThrow(/FRONT_ORIGIN/);
  });
});
