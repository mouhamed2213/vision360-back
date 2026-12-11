import jwt from 'jsonwebtoken';
import { createHash, randomBytes } from 'node:crypto';
import type { UserRole } from '../permissions/permissions.js';

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
export const REFRESH_TOKEN_TTL_DAYS = 7;

export interface AccessTokenPayload {
  sub: string;
  role: UserRole;
}

export function generateOpaqueToken(bytes = 32): string {
  return randomBytes(bytes).toString('hex');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function signAccessToken(payload: AccessTokenPayload, secret: string): string {
  return jwt.sign(payload, secret, {
    algorithm: 'HS256',
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
  });
}

export function verifyAccessToken(token: string, secret: string): AccessTokenPayload | null {
  try {
    const decoded = jwt.verify(token, secret, { algorithms: ['HS256'] });
    if (typeof decoded !== 'object' || decoded === null) {
      return null;
    }
    const sub = decoded.sub;
    const role = (decoded as Record<string, unknown>).role;
    if (
      typeof sub !== 'string' ||
      (role !== 'SUPER_ADMIN' &&
        role !== 'CATALOG_MANAGER' &&
        role !== 'LOGISTICS' &&
        role !== 'ACCOUNTANT' &&
        role !== 'CUSTOMER')
    ) {
      return null;
    }
    return { sub, role };
  } catch {
    return null;
  }
}
