import cookieParser from 'cookie-parser';
import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createLogger } from '../../infrastructure/logger/logger.js';
import { ACCESS_COOKIE_NAME, createRequireAuth, requirePermission } from '../middlewares/auth.js';
import { createErrorHandler } from '../middlewares/error-handler.js';
import { signAccessToken } from '../utils/crypto.js';
import { hasPermission, type Permission, type UserRole } from './permissions.js';

const TEST_SECRET = 'rbac-test-secret-at-least-32-characters-long';

function buildRbacTestApp() {
  const app = express();
  const requireAuth = createRequireAuth(TEST_SECRET);

  app.use(cookieParser());
  app.get('/admin/users', requireAuth, requirePermission('users:manage'), (_req, res) => {
    res.status(200).json({ ok: true });
  });
  app.get('/admin/products', requireAuth, requirePermission('products:manage'), (_req, res) => {
    res.status(200).json({ ok: true });
  });
  app.get('/admin/stock', requireAuth, requirePermission('stock:manage'), (_req, res) => {
    res.status(200).json({ ok: true });
  });
  app.get(
    '/admin/payments/reconcile',
    requireAuth,
    requirePermission('payments:reconcile'),
    (_req, res) => {
      res.status(200).json({ ok: true });
    },
  );
  app.get(
    '/admin/payments/cod',
    requireAuth,
    requirePermission('payments:collect_cod'),
    (_req, res) => {
      res.status(200).json({ ok: true });
    },
  );
  app.use(createErrorHandler(createLogger('silent')));

  return app;
}

function cookieFor(role: UserRole): string {
  const token = signAccessToken({ sub: `user-${role}`, role }, TEST_SECRET);
  return `${ACCESS_COOKIE_NAME}=${token}`;
}

describe('Matrice RBAC et middlewares d’autorisation', () => {
  const app = buildRbacTestApp();

  it('refuse 401 sans cookie d’authentification', async () => {
    const res = await request(app).get('/admin/users');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  const matrixCases: Array<{
    role: UserRole;
    route: string;
    expectedStatus: 200 | 403;
  }> = [
    { role: 'SUPER_ADMIN', route: '/admin/users', expectedStatus: 200 },
    { role: 'SUPER_ADMIN', route: '/admin/products', expectedStatus: 200 },
    { role: 'SUPER_ADMIN', route: '/admin/stock', expectedStatus: 200 },
    { role: 'SUPER_ADMIN', route: '/admin/payments/reconcile', expectedStatus: 200 },
    { role: 'SUPER_ADMIN', route: '/admin/payments/cod', expectedStatus: 200 },

    { role: 'CATALOG_MANAGER', route: '/admin/products', expectedStatus: 200 },
    { role: 'CATALOG_MANAGER', route: '/admin/users', expectedStatus: 403 },
    { role: 'CATALOG_MANAGER', route: '/admin/stock', expectedStatus: 403 },
    { role: 'CATALOG_MANAGER', route: '/admin/payments/reconcile', expectedStatus: 403 },
    { role: 'CATALOG_MANAGER', route: '/admin/payments/cod', expectedStatus: 403 },

    { role: 'LOGISTICS', route: '/admin/stock', expectedStatus: 200 },
    { role: 'LOGISTICS', route: '/admin/payments/cod', expectedStatus: 200 },
    { role: 'LOGISTICS', route: '/admin/users', expectedStatus: 403 },
    { role: 'LOGISTICS', route: '/admin/products', expectedStatus: 403 },
    { role: 'LOGISTICS', route: '/admin/payments/reconcile', expectedStatus: 403 },

    { role: 'ACCOUNTANT', route: '/admin/payments/reconcile', expectedStatus: 200 },
    { role: 'ACCOUNTANT', route: '/admin/users', expectedStatus: 403 },
    { role: 'ACCOUNTANT', route: '/admin/products', expectedStatus: 403 },
    { role: 'ACCOUNTANT', route: '/admin/stock', expectedStatus: 403 },
    { role: 'ACCOUNTANT', route: '/admin/payments/cod', expectedStatus: 403 },

    { role: 'CUSTOMER', route: '/admin/users', expectedStatus: 403 },
    { role: 'CUSTOMER', route: '/admin/products', expectedStatus: 403 },
    { role: 'CUSTOMER', route: '/admin/stock', expectedStatus: 403 },
    { role: 'CUSTOMER', route: '/admin/payments/reconcile', expectedStatus: 403 },
    { role: 'CUSTOMER', route: '/admin/payments/cod', expectedStatus: 403 },
  ];

  for (const { role, route, expectedStatus } of matrixCases) {
    it(`${role} sur ${route} → ${expectedStatus}`, async () => {
      const res = await request(app).get(route).set('Cookie', cookieFor(role));
      expect(res.status).toBe(expectedStatus);
      if (expectedStatus === 403) {
        expect(res.body.error.code).toBe('FORBIDDEN');
      }
    });
  }

  it('respecte les droits de lecture et de tableau de bord par rôle', () => {
    const expectations: Array<[UserRole, Permission, boolean]> = [
      ['CATALOG_MANAGER', 'stock:read', true],
      ['CATALOG_MANAGER', 'orders:read', false],
      ['LOGISTICS', 'orders:update_status', true],
      ['LOGISTICS', 'shipping:manage', true],
      ['ACCOUNTANT', 'orders:read', true],
      ['ACCOUNTANT', 'sectors:read', false],
      ['CUSTOMER', 'dashboard:finance', false],
    ];

    for (const [role, permission, allowed] of expectations) {
      expect(hasPermission(role, permission)).toBe(allowed);
    }
  });
});
