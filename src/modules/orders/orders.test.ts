import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { ProductType, Role } from '../../generated/prisma/client.js';
import { createPrismaDatabase, type PrismaDatabase } from '../../infrastructure/database/prisma.js';
import { ACCESS_COOKIE_NAME } from '../../shared/middlewares/auth.js';
import type { UserRole } from '../../shared/permissions/permissions.js';
import { signAccessToken } from '../../shared/utils/crypto.js';

const testDatabaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const TEST_JWT_SECRET = 'e9-test-jwt-secret-at-least-32-characters-long';

function extractCookiePairs(setCookieHeader: string[] | string | undefined): string[] {
  if (!setCookieHeader) return [];
  const list = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
  return list.map((raw) => raw.split(';')[0] ?? '').filter(Boolean);
}

describe('Module livraison et commandes — snapshots, transitions et suivi invité', () => {
  let db: PrismaDatabase;
  let app: ReturnType<typeof createApp>;
  let superAdminCookie: string;
  let logisticsCookie: string;
  let productId: string;
  let variantId: string;
  let zoneId: string;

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
        "Shipment",
        "OrderItem",
        "Order",
        "CartItem",
        "Cart",
        "StockMovement",
        "StockItem",
        "ProductVariant",
        "Product",
        "Category",
        "Sector",
        "DeliveryZone",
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

    superAdminCookie = await makeCookie('super@vision360.sn', Role.SUPER_ADMIN);
    logisticsCookie = await makeCookie('log@vision360.sn', Role.LOGISTICS);

    const sector = await db.client.sector.create({ data: { name: 'Mode', slug: 'mode' } });
    const category = await db.client.category.create({
      data: { sectorId: sector.id, name: 'Vêtements', slug: 'vetements' },
    });
    const product = await db.client.product.create({
      data: {
        categoryId: category.id,
        type: ProductType.PHYSICAL,
        name: 'Chemise Dakar',
        slug: 'chemise-dakar',
      },
    });
    productId = product.id;

    const variant = await db.client.productVariant.create({
      data: { productId: product.id, sku: 'CHM-01', label: 'Taille M', priceXof: 18500 },
    });
    variantId = variant.id;

    await db.client.stockItem.create({
      data: { variantId, onHand: 5, reserved: 0 },
    });

    const zone = await db.client.deliveryZone.create({
      data: { name: 'Dakar Plateau', feeXof: 2000, isActive: true },
    });
    zoneId = zone.id;
  });

  afterAll(async () => {
    await db.disconnect();
  });

  it('fige les snapshots de commande même si le produit et son prix changent ensuite, et sécurise le suivi invité', async () => {
    const added = await request(app).post('/api/v1/cart/items').send({ variantId, quantity: 2 });
    const guestCookies = extractCookiePairs(added.headers['set-cookie']);

    const orderRes = await request(app)
      .post('/api/v1/orders')
      .set('Cookie', guestCookies)
      .send({
        contactName: 'Fatou Ndiaye',
        contactEmail: 'fatou@example.sn',
        contactPhone: '+221774128810',
        paymentMethod: 'WAVE',
        zoneId,
        shippingAddress: { line: 'Rue MZ-42, Mermoz' },
      });

    expect(orderRes.status).toBe(201);
    const { order, guestAccessToken } = orderRes.body.data;
    expect(order.reference).toMatch(/^V360-\d{6}-[A-Z0-9]{6}$/);
    expect(order.status).toBe('PENDING_PAYMENT');
    expect(order.subtotalXof).toBe(37000);
    expect(order.shippingFeeXof).toBe(2000);
    expect(order.totalXof).toBe(39000);
    expect(order.expiresAt).not.toBeNull();
    expect(guestAccessToken).toEqual(expect.any(String));

    const stockAfterOrder = await db.client.stockItem.findUniqueOrThrow({ where: { variantId } });
    expect(stockAfterOrder.reserved).toBe(2);

    await request(app)
      .patch(`/api/v1/admin/products/${productId}`)
      .set('Cookie', superAdminCookie)
      .send({ name: 'Chemise Renommée' });
    await request(app)
      .patch(`/api/v1/admin/variants/${variantId}`)
      .set('Cookie', superAdminCookie)
      .send({ priceXof: 99000 });

    const forbiddenNoToken = await request(app).get(`/api/v1/orders/${order.reference}`);
    expect(forbiddenNoToken.status).toBe(403);

    const fetched = await request(app).get(
      `/api/v1/orders/${order.reference}?token=${guestAccessToken}`,
    );
    expect(fetched.status).toBe(200);
    expect(fetched.body.data.totalXof).toBe(39000);
    expect(fetched.body.data.items[0]).toMatchObject({
      productName: 'Chemise Dakar',
      unitPriceXof: 18500,
      quantity: 2,
      lineTotalXof: 37000,
    });

    const delUsedZone = await request(app)
      .delete(`/api/v1/admin/delivery-zones/${zoneId}`)
      .set('Cookie', superAdminCookie);
    expect(delUsedZone.status).toBe(409);
    expect(delUsedZone.body.error.code).toBe('ZONE_IN_USE');
  });

  it('refuse toute transition de statut illégale, gère l’expédition et libère le stock à l’annulation', async () => {
    const added = await request(app).post('/api/v1/cart/items').send({ variantId, quantity: 1 });
    const guestCookies = extractCookiePairs(added.headers['set-cookie']);

    const codOrderRes = await request(app)
      .post('/api/v1/orders')
      .set('Cookie', guestCookies)
      .send({
        contactName: 'Mamadou Sarr',
        contactEmail: 'mamadou@example.sn',
        contactPhone: '+221763051944',
        paymentMethod: 'CASH_ON_DELIVERY',
        zoneId,
        shippingAddress: { line: 'Avenue Lamine Guèye' },
      });

    expect(codOrderRes.status).toBe(201);
    const orderId = codOrderRes.body.data.order.id as string;
    expect(codOrderRes.body.data.order.status).toBe('CONFIRMED');

    const illegalJump = await request(app)
      .patch(`/api/v1/admin/orders/${orderId}/status`)
      .set('Cookie', logisticsCookie)
      .send({ status: 'DELIVERED' });
    expect(illegalJump.status).toBe(409);
    expect(illegalJump.body.error.code).toBe('INVALID_STATUS_TRANSITION');

    const toProcessing = await request(app)
      .patch(`/api/v1/admin/orders/${orderId}/status`)
      .set('Cookie', logisticsCookie)
      .send({ status: 'PROCESSING' });
    expect(toProcessing.status).toBe(200);

    const shipRes = await request(app)
      .patch(`/api/v1/admin/shipments/${orderId}`)
      .set('Cookie', logisticsCookie)
      .send({ status: 'SHIPPED', trackingNote: 'Livreur Dakar #12' });
    expect(shipRes.status).toBe(200);
    expect(shipRes.body.data.shippedAt).not.toBeNull();

    const toShipped = await request(app)
      .patch(`/api/v1/admin/orders/${orderId}/status`)
      .set('Cookie', logisticsCookie)
      .send({ status: 'SHIPPED' });
    expect(toShipped.status).toBe(200);

    const toDelivered = await request(app)
      .patch(`/api/v1/admin/orders/${orderId}/status`)
      .set('Cookie', logisticsCookie)
      .send({ status: 'DELIVERED' });
    expect(toDelivered.status).toBe(200);

    const cancelAfterDelivered = await request(app)
      .patch(`/api/v1/admin/orders/${orderId}/status`)
      .set('Cookie', logisticsCookie)
      .send({ status: 'CANCELLED' });
    expect(cancelAfterDelivered.status).toBe(409);

    const added2 = await request(app).post('/api/v1/cart/items').send({ variantId, quantity: 2 });
    const guest2 = extractCookiePairs(added2.headers['set-cookie']);
    const waveOrder = await request(app)
      .post('/api/v1/orders')
      .set('Cookie', guest2)
      .send({
        contactName: 'Ibrahima Fall',
        contactEmail: 'ibrahima@example.sn',
        contactPhone: '+221778801129',
        paymentMethod: 'WAVE',
        zoneId,
        shippingAddress: { line: 'Almadies' },
      });
    const waveOrderId = waveOrder.body.data.order.id as string;

    const cancelled = await request(app)
      .patch(`/api/v1/admin/orders/${waveOrderId}/status`)
      .set('Cookie', logisticsCookie)
      .send({ status: 'CANCELLED' });
    expect(cancelled.status).toBe(200);

    const stockAfterCancel = await db.client.stockItem.findUniqueOrThrow({ where: { variantId } });
    expect(stockAfterCancel.reserved).toBe(1);
  });
});
