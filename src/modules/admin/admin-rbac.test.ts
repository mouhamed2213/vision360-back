import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { Role } from '../../generated/prisma/client.js';
import { createPrismaDatabase, type PrismaDatabase } from '../../infrastructure/database/prisma.js';
import { ACCESS_COOKIE_NAME } from '../../shared/middlewares/auth.js';
import type { UserRole } from '../../shared/permissions/permissions.js';
import { signAccessToken } from '../../shared/utils/crypto.js';

const testDatabaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const TEST_JWT_SECRET = 'e12-test-jwt-secret-at-least-32-characters-long';

describe('Administration complète — matrice RBAC par rôle, utilisateurs et tableau de bord (E12)', () => {
  let db: PrismaDatabase;
  let app: ReturnType<typeof createApp>;
  let cookies: Record<UserRole, string>;
  let superAdminId: string;
  let customerId: string;

  beforeAll(() => {
    if (!testDatabaseUrl) {
      throw new Error('DATABASE_URL ou TEST_DATABASE_URL est requise.');
    }
    db = createPrismaDatabase(testDatabaseUrl);
    app = createApp({
      prisma: db.client,
      jwtSecret: TEST_JWT_SECRET,
      rateLimitMax: 1000,
      authRateLimitMax: 1000,
    });
  });

  beforeEach(async () => {
    await db.client.$executeRawUnsafe(`
      TRUNCATE TABLE
        "AuditLog",
        "Payment",
        "OrderItem",
        "Order",
        "StockItem",
        "ProductVariant",
        "Product",
        "Category",
        "Sector",
        "DeliveryZone",
        "RefreshToken",
        "User"
      RESTART IDENTITY CASCADE;
    `);

    const makeUser = async (email: string, role: Role) => {
      const user = await db.client.user.create({
        data: { email, passwordHash: 'unused', firstName: 'Role', lastName: role, role },
      });
      return {
        id: user.id,
        cookie: `${ACCESS_COOKIE_NAME}=${signAccessToken(
          { sub: user.id, role: role as UserRole },
          TEST_JWT_SECRET,
        )}`,
      };
    };

    const sa = await makeUser('sa@vision360.sn', Role.SUPER_ADMIN);
    const cm = await makeUser('cm@vision360.sn', Role.CATALOG_MANAGER);
    const lg = await makeUser('lg@vision360.sn', Role.LOGISTICS);
    const ac = await makeUser('ac@vision360.sn', Role.ACCOUNTANT);
    const cu = await makeUser('cu@vision360.sn', Role.CUSTOMER);

    superAdminId = sa.id;
    customerId = cu.id;
    cookies = {
      SUPER_ADMIN: sa.cookie,
      CATALOG_MANAGER: cm.cookie,
      LOGISTICS: lg.cookie,
      ACCOUNTANT: ac.cookie,
      CUSTOMER: cu.cookie,
    };
  });

  afterAll(async () => {
    await db.disconnect();
  });

  it('filtre strictement les blocs du tableau de bord selon le rôle connecté', async () => {
    // SUPER_ADMIN : tous les blocs
    const saDash = await request(app)
      .get('/api/v1/admin/dashboard')
      .set('Cookie', [cookies.SUPER_ADMIN]);
    expect(saDash.status).toBe(200);
    expect(saDash.body.data.catalog).toBeDefined();
    expect(saDash.body.data.logistics).toBeDefined();
    expect(saDash.body.data.finance).toBeDefined();
    expect(saDash.body.data.users).toBeDefined();

    // CATALOG_MANAGER : uniquement catalog
    const cmDash = await request(app)
      .get('/api/v1/admin/dashboard')
      .set('Cookie', [cookies.CATALOG_MANAGER]);
    expect(cmDash.status).toBe(200);
    expect(cmDash.body.data.catalog).toBeDefined();
    expect(cmDash.body.data.logistics).toBeUndefined();
    expect(cmDash.body.data.finance).toBeUndefined();
    expect(cmDash.body.data.users).toBeUndefined();

    // LOGISTICS : uniquement logistics
    const lgDash = await request(app)
      .get('/api/v1/admin/dashboard')
      .set('Cookie', [cookies.LOGISTICS]);
    expect(lgDash.status).toBe(200);
    expect(lgDash.body.data.logistics).toBeDefined();
    expect(lgDash.body.data.catalog).toBeUndefined();
    expect(lgDash.body.data.finance).toBeUndefined();

    // ACCOUNTANT : uniquement finance
    const acDash = await request(app)
      .get('/api/v1/admin/dashboard')
      .set('Cookie', [cookies.ACCOUNTANT]);
    expect(acDash.status).toBe(200);
    expect(acDash.body.data.finance).toBeDefined();
    expect(acDash.body.data.catalog).toBeUndefined();
    expect(acDash.body.data.logistics).toBeUndefined();

    // CUSTOMER : 403
    const cuDash = await request(app)
      .get('/api/v1/admin/dashboard')
      .set('Cookie', [cookies.CUSTOMER]);
    expect(cuDash.status).toBe(403);
  });

  it('réserve la gestion des utilisateurs (/admin/users) à SUPER_ADMIN et interdit l’auto-verrouillage', async () => {
    for (const forbiddenRole of [
      'CATALOG_MANAGER',
      'LOGISTICS',
      'ACCOUNTANT',
      'CUSTOMER',
    ] as const) {
      const res = await request(app)
        .get('/api/v1/admin/users')
        .set('Cookie', [cookies[forbiddenRole]]);
      expect(res.status).toBe(403);
    }

    const listRes = await request(app)
      .get('/api/v1/admin/users?q=cu@vision360.sn')
      .set('Cookie', [cookies.SUPER_ADMIN]);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toHaveLength(1);
    expect(listRes.body.data[0].id).toBe(customerId);

    // Changement de rôle + désactivation autorisé pour SUPER_ADMIN sur un autre compte
    const updateRes = await request(app)
      .patch(`/api/v1/admin/users/${customerId}`)
      .set('Cookie', [cookies.SUPER_ADMIN])
      .send({ role: 'LOGISTICS', isActive: false });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.data.role).toBe('LOGISTICS');
    expect(updateRes.body.data.isActive).toBe(false);

    // Auto-désactivation refusée (409)
    const selfDeactivate = await request(app)
      .patch(`/api/v1/admin/users/${superAdminId}`)
      .set('Cookie', [cookies.SUPER_ADMIN])
      .send({ isActive: false });
    expect(selfDeactivate.status).toBe(409);
  });

  it('applique la matrice RBAC sur les secteurs, zones de livraison, commandes et réglages paiements', async () => {
    // Secteurs (création) : SUPER_ADMIN + CATALOG_MANAGER OK ; LOGISTICS + ACCOUNTANT + CUSTOMER -> 403
    const cmSector = await request(app)
      .post('/api/v1/admin/sectors')
      .set('Cookie', [cookies.CATALOG_MANAGER])
      .send({ name: 'Maison', slug: 'maison' });
    expect(cmSector.status).toBe(201);

    for (const role of ['LOGISTICS', 'ACCOUNTANT', 'CUSTOMER'] as const) {
      const res = await request(app)
        .post('/api/v1/admin/sectors')
        .set('Cookie', [cookies[role]])
        .send({ name: `S-${role}`, slug: `s-${role.toLowerCase()}` });
      expect(res.status).toBe(403);
    }

    // Zones de livraison (création) : LOGISTICS OK ; CATALOG_MANAGER + ACCOUNTANT -> 403
    const lgZone = await request(app)
      .post('/api/v1/admin/delivery-zones')
      .set('Cookie', [cookies.LOGISTICS])
      .send({ name: 'Almadies', feeXof: 2500, isActive: true });
    expect(lgZone.status).toBe(201);

    for (const role of ['CATALOG_MANAGER', 'ACCOUNTANT', 'CUSTOMER'] as const) {
      const res = await request(app)
        .post('/api/v1/admin/delivery-zones')
        .set('Cookie', [cookies[role]])
        .send({ name: `Zone-${role}`, feeXof: 2000, isActive: true });
      expect(res.status).toBe(403);
    }

    // Lecture paiements : SUPER_ADMIN + ACCOUNTANT OK ; CATALOG_MANAGER + CUSTOMER -> 403
    const acPayments = await request(app)
      .get('/api/v1/admin/payments')
      .set('Cookie', [cookies.ACCOUNTANT]);
    expect(acPayments.status).toBe(200);

    const cmPayments = await request(app)
      .get('/api/v1/admin/payments')
      .set('Cookie', [cookies.CATALOG_MANAGER]);
    expect(cmPayments.status).toBe(403);

    // Modification réglages paiements : SUPER_ADMIN seul (ACCOUNTANT, LOGISTICS, CATALOG_MANAGER -> 403)
    for (const role of ['CATALOG_MANAGER', 'LOGISTICS', 'ACCOUNTANT', 'CUSTOMER'] as const) {
      const res = await request(app)
        .patch('/api/v1/admin/payments/settings')
        .set('Cookie', [cookies[role]])
        .send({ waveEnabled: false });
      expect(res.status).toBe(403);
    }
  });
});
