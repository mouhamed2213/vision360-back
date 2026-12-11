import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { OrderStatus, ProductType, Role } from '../../generated/prisma/client.js';
import { createPrismaDatabase, type PrismaDatabase } from '../../infrastructure/database/prisma.js';
import { ACCESS_COOKIE_NAME } from '../../shared/middlewares/auth.js';
import type { UserRole } from '../../shared/permissions/permissions.js';
import { signAccessToken } from '../../shared/utils/crypto.js';
import { AuditRepository } from '../audit/audit.repository.js';
import { InventoryRepository } from './inventory.repository.js';
import { InventoryService } from './inventory.service.js';

const testDatabaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const TEST_JWT_SECRET = 'e7-test-jwt-secret-at-least-32-characters-long';

describe('Module stock — concurrence, expiration et mouvements', () => {
  let db: PrismaDatabase;
  let app: ReturnType<typeof createApp>;
  let inventoryService: InventoryService;
  let logisticsCookie: string;
  let catalogCookie: string;
  let variantId: string;

  beforeAll(() => {
    if (!testDatabaseUrl) {
      throw new Error('DATABASE_URL ou TEST_DATABASE_URL est requise.');
    }
    db = createPrismaDatabase(testDatabaseUrl);
    app = createApp({
      prisma: db.client,
      jwtSecret: TEST_JWT_SECRET,
      rateLimitMax: 1000,
    });
    inventoryService = new InventoryService({
      inventoryRepository: new InventoryRepository(db.client),
      auditRepository: new AuditRepository(db.client),
    });
  });

  beforeEach(async () => {
    await db.client.$executeRawUnsafe(`
      TRUNCATE TABLE
        "AuditLog",
        "OrderItem",
        "Order",
        "StockMovement",
        "StockItem",
        "ProductVariant",
        "Product",
        "Category",
        "Sector",
        "User"
      RESTART IDENTITY CASCADE;
    `);

    const makeCookie = async (email: string, role: Role): Promise<string> => {
      const user = await db.client.user.create({
        data: { email, passwordHash: 'unused', firstName: 'Test', lastName: role, role },
      });
      return `${ACCESS_COOKIE_NAME}=${signAccessToken(
        { sub: user.id, role: role as UserRole },
        TEST_JWT_SECRET,
      )}`;
    };

    logisticsCookie = await makeCookie('logistics@vision360.sn', Role.LOGISTICS);
    catalogCookie = await makeCookie('catalog@vision360.sn', Role.CATALOG_MANAGER);

    const sector = await db.client.sector.create({ data: { name: 'Mode', slug: 'mode' } });
    const category = await db.client.category.create({
      data: { sectorId: sector.id, name: 'Vêtements', slug: 'vetements' },
    });
    const product = await db.client.product.create({
      data: {
        categoryId: category.id,
        type: ProductType.PHYSICAL,
        name: 'Chemise limitée',
        slug: 'chemise-limitee',
      },
    });
    const variant = await db.client.productVariant.create({
      data: { productId: product.id, sku: 'LIM-01', priceXof: 20000 },
    });
    variantId = variant.id;

    await db.client.stockItem.create({
      data: { variantId, onHand: 3, reserved: 0 },
    });
  });

  afterAll(async () => {
    await db.disconnect();
  });

  it('empêche toute survente sous concurrence (10 réservations simultanées sur un stock de 3)', async () => {
    const attempts = Array.from({ length: 10 }, () => inventoryService.reserveStock(variantId, 1));
    const results = await Promise.allSettled(attempts);

    const succeeded = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    expect(succeeded).toHaveLength(3);
    expect(rejected).toHaveLength(7);

    const stock = await db.client.stockItem.findUniqueOrThrow({ where: { variantId } });
    expect(stock.onHand).toBe(3);
    expect(stock.reserved).toBe(3);
    expect(stock.reserved).toBeLessThanOrEqual(stock.onHand);
  });

  it('gère réception, ajustement, protection sous réservé, mouvements et permissions RBAC', async () => {
    const catalogRead = await request(app).get('/api/v1/admin/stock').set('Cookie', catalogCookie);
    expect(catalogRead.status).toBe(200);
    expect(catalogRead.body.data[0].available).toBe(3);

    const catalogForbidden = await request(app)
      .post('/api/v1/admin/stock/receipt')
      .set('Cookie', catalogCookie)
      .send({ variantId, quantity: 5 });
    expect(catalogForbidden.status).toBe(403);

    const receipt = await request(app)
      .post('/api/v1/admin/stock/receipt')
      .set('Cookie', logisticsCookie)
      .send({ variantId, quantity: 5, note: 'Réapprovisionnement Dakar' });
    expect(receipt.status).toBe(200);
    expect(receipt.body.data).toMatchObject({ onHand: 8, reserved: 0, available: 8 });

    await inventoryService.reserveStock(variantId, 6);

    const invalidAdjust = await request(app)
      .post('/api/v1/admin/stock/adjustment')
      .set('Cookie', logisticsCookie)
      .send({ variantId, delta: -4, note: 'Casse inventaire' });
    expect(invalidAdjust.status).toBe(409);
    expect(invalidAdjust.body.error.code).toBe('STOCK_BELOW_RESERVED');

    const validAdjust = await request(app)
      .post('/api/v1/admin/stock/adjustment')
      .set('Cookie', logisticsCookie)
      .send({ variantId, delta: -2, note: 'Casse inventaire' });
    expect(validAdjust.status).toBe(200);
    expect(validAdjust.body.data).toMatchObject({ onHand: 6, reserved: 6, available: 0 });

    const movements = await request(app)
      .get(`/api/v1/admin/stock/movements?variantId=${variantId}`)
      .set('Cookie', logisticsCookie);
    expect(movements.status).toBe(200);
    expect(movements.body.data).toHaveLength(2);
  });

  it('expire les commandes PENDING_PAYMENT dépassées et libère leur stock réservé', async () => {
    await inventoryService.reserveStock(variantId, 3);

    const expiredOrder = await db.client.order.create({
      data: {
        reference: 'V360-261211-EXP001',
        contactName: 'Client Expiré',
        contactEmail: 'exp@example.sn',
        contactPhone: '+221770000000',
        status: OrderStatus.PENDING_PAYMENT,
        subtotalXof: 40000,
        shippingFeeXof: 0,
        totalXof: 40000,
        expiresAt: new Date(Date.now() - 60_000),
        items: {
          create: {
            variantId,
            productName: 'Chemise limitée',
            sku: 'LIM-01',
            type: ProductType.PHYSICAL,
            unitPriceXof: 20000,
            quantity: 2,
            lineTotalXof: 40000,
          },
        },
      },
    });

    const activeOrder = await db.client.order.create({
      data: {
        reference: 'V360-261211-ACT001',
        contactName: 'Client Actif',
        contactEmail: 'act@example.sn',
        contactPhone: '+221770000001',
        status: OrderStatus.PENDING_PAYMENT,
        subtotalXof: 20000,
        shippingFeeXof: 0,
        totalXof: 20000,
        expiresAt: new Date(Date.now() + 15 * 60_000),
        items: {
          create: {
            variantId,
            productName: 'Chemise limitée',
            sku: 'LIM-01',
            type: ProductType.PHYSICAL,
            unitPriceXof: 20000,
            quantity: 1,
            lineTotalXof: 20000,
          },
        },
      },
    });

    const expireRes = await request(app)
      .post('/api/v1/admin/stock/expire')
      .set('Cookie', logisticsCookie);
    expect(expireRes.status).toBe(200);
    expect(expireRes.body.data.expiredOrderIds).toEqual([expiredOrder.id]);

    const stockAfter = await db.client.stockItem.findUniqueOrThrow({ where: { variantId } });
    expect(stockAfter.onHand).toBe(3);
    expect(stockAfter.reserved).toBe(1);

    const updatedExpired = await db.client.order.findUniqueOrThrow({
      where: { id: expiredOrder.id },
    });
    const untouchedActive = await db.client.order.findUniqueOrThrow({
      where: { id: activeOrder.id },
    });
    expect(updatedExpired.status).toBe(OrderStatus.EXPIRED);
    expect(untouchedActive.status).toBe(OrderStatus.PENDING_PAYMENT);
  });
});
