import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { parseEnv } from '../../config/env.js';
import { ProductType, Role } from '../../generated/prisma/client.js';
import { createPrismaDatabase, type PrismaDatabase } from '../../infrastructure/database/prisma.js';
import {
  MOCK_WEBHOOK_SIGNATURE_HEADER,
  MockPaymentProvider,
  signMockWebhookPayload,
} from '../../infrastructure/payment/mock-provider.js';
import { ACCESS_COOKIE_NAME } from '../../shared/middlewares/auth.js';
import type { UserRole } from '../../shared/permissions/permissions.js';
import { signAccessToken } from '../../shared/utils/crypto.js';

const testDatabaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const TEST_JWT_SECRET = 'e10-test-jwt-secret-at-least-32-characters-long';
const TEST_WEBHOOK_SECRET = 'e10-test-webhook-secret-hmac-256';

function extractCookiePairs(setCookieHeader: string[] | string | undefined): string[] {
  if (!setCookieHeader) return [];
  const list = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
  return list.map((raw) => raw.split(';')[0] ?? '').filter(Boolean);
}

describe('Module paiements simulés, réglage mobile money et téléchargements numériques (E10)', () => {
  let db: PrismaDatabase;
  let app: ReturnType<typeof createApp>;
  let superAdminCookie: string;
  let logisticsCookie: string;
  let physicalVariantId: string;
  let digitalVariantId: string;
  let zoneId: string;

  beforeAll(() => {
    if (!testDatabaseUrl) {
      throw new Error('DATABASE_URL ou TEST_DATABASE_URL est requise.');
    }
    db = createPrismaDatabase(testDatabaseUrl);
    app = createApp({
      prisma: db.client,
      jwtSecret: TEST_JWT_SECRET,
      paymentMode: 'mock',
      paymentWebhookSecret: TEST_WEBHOOK_SECRET,
      rateLimitMax: 1000,
      authRateLimitMax: 1000,
    });
  });

  beforeEach(async () => {
    await db.client.$executeRawUnsafe(`
      TRUNCATE TABLE
        "AuditLog",
        "DownloadToken",
        "DigitalAsset",
        "PaymentEvent",
        "Payment",
        "PaymentSettings",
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

    const sector = await db.client.sector.create({
      data: { name: 'High-tech', slug: 'high-tech' },
    });
    const category = await db.client.category.create({
      data: { sectorId: sector.id, name: 'Accessoires & Guides', slug: 'accessoires-guides' },
    });

    const physicalProduct = await db.client.product.create({
      data: {
        categoryId: category.id,
        type: ProductType.PHYSICAL,
        name: 'Casque Audio Dakar',
        slug: 'casque-audio-dakar',
      },
    });
    const physicalVariant = await db.client.productVariant.create({
      data: { productId: physicalProduct.id, sku: 'CSQ-01', label: 'Noir', priceXof: 25000 },
    });
    physicalVariantId = physicalVariant.id;
    await db.client.stockItem.create({
      data: { variantId: physicalVariantId, onHand: 5, reserved: 0 },
    });

    const digitalProduct = await db.client.product.create({
      data: {
        categoryId: category.id,
        type: ProductType.DIGITAL,
        requiresShipping: false,
        name: 'Guide E-commerce Sénégal PDF',
        slug: 'guide-ecommerce-senegal-pdf',
      },
    });
    const digitalVariant = await db.client.productVariant.create({
      data: { productId: digitalProduct.id, sku: 'PDF-01', label: 'Édition 2026', priceXof: 10000 },
    });
    digitalVariantId = digitalVariant.id;
    await db.client.digitalAsset.create({
      data: {
        variantId: digitalVariantId,
        storageRef: 'digital/guide-ecommerce-2026.pdf',
        fileName: 'guide-ecommerce-2026.pdf',
      },
    });

    const zone = await db.client.deliveryZone.create({
      data: { name: 'Dakar Plateau', feeXof: 2000, isActive: true },
    });
    zoneId = zone.id;
  });

  afterAll(async () => {
    await db.disconnect();
  });

  async function createGuestOrder(
    variantId: string,
    paymentMethod: 'WAVE' | 'ORANGE_MONEY' | 'CASH_ON_DELIVERY',
    quantity = 1,
    requiresShipping = true,
  ) {
    const added = await request(app).post('/api/v1/cart/items').send({ variantId, quantity });
    const guestCookies = extractCookiePairs(added.headers['set-cookie']);
    const orderRes = await request(app)
      .post('/api/v1/orders')
      .set('Cookie', guestCookies)
      .send({
        contactName: 'Awa Diop',
        contactEmail: 'awa@vision360.sn',
        contactPhone: '+221770001122',
        paymentMethod,
        ...(requiresShipping
          ? {
              zoneId,
              shippingAddress: { line: 'Rue 10 Point E, Dakar' },
            }
          : {}),
      });
    return orderRes;
  }

  it('traite un paiement Wave simulé réussi via webhook signé, décrémente le stock et ignore un rejeu identique', async () => {
    const orderRes = await createGuestOrder(physicalVariantId, 'WAVE', 2);
    expect(orderRes.status).toBe(201);
    const { order, guestAccessToken } = orderRes.body.data as {
      order: { id: string; totalXof: number; status: string };
      guestAccessToken: string;
    };
    expect(order.status).toBe('PENDING_PAYMENT');
    expect(order.totalXof).toBe(52000); // 2 * 25000 + 2000

    const initRes = await request(app)
      .post(`/api/v1/payments/${order.id}/initiate`)
      .set('Idempotency-Key', 'idem-wave-001')
      .send({ method: 'WAVE', guestToken: guestAccessToken });
    expect(initRes.status).toBe(201);
    const payment = initRes.body.data.payment as {
      id: string;
      providerRef: string;
      status: string;
    };
    expect(payment.providerRef).toMatch(/^MOCK-WAVE-/);
    expect(payment.status).toBe('PENDING');

    const payload = JSON.stringify({
      eventId: 'evt-wave-001',
      providerRef: payment.providerRef,
      status: 'SUCCEEDED',
      amountXof: 52000,
    });
    const sig = signMockWebhookPayload(payload, TEST_WEBHOOK_SECRET);

    // Signature invalide refusée (401)
    const badSigRes = await request(app)
      .post('/api/v1/webhooks/payments/wave')
      .set('Content-Type', 'application/json')
      .set(MOCK_WEBHOOK_SIGNATURE_HEADER, 'bad-signature')
      .send(payload);
    expect(badSigRes.status).toBe(401);

    // Montant incohérent refusé (400)
    const badAmountPayload = JSON.stringify({
      eventId: 'evt-wave-bad-amount',
      providerRef: payment.providerRef,
      status: 'SUCCEEDED',
      amountXof: 1000,
    });
    const badAmountRes = await request(app)
      .post('/api/v1/webhooks/payments/wave')
      .set('Content-Type', 'application/json')
      .set(
        MOCK_WEBHOOK_SIGNATURE_HEADER,
        signMockWebhookPayload(badAmountPayload, TEST_WEBHOOK_SECRET),
      )
      .send(badAmountPayload);
    expect(badAmountRes.status).toBe(400);
    expect(badAmountRes.body.error.code).toBe('PAYMENT_AMOUNT_MISMATCH');

    // Webhook valide -> SUCCEEDED + commitSale + commande CONFIRMED
    const okRes = await request(app)
      .post('/api/v1/webhooks/payments/wave')
      .set('Content-Type', 'application/json')
      .set(MOCK_WEBHOOK_SIGNATURE_HEADER, sig)
      .send(payload);
    expect(okRes.status).toBe(200);
    expect(okRes.body.data.duplicated).toBe(false);
    expect(okRes.body.data.status).toBe('SUCCEEDED');

    const stockAfter = await db.client.stockItem.findUnique({
      where: { variantId: physicalVariantId },
    });
    expect(stockAfter?.onHand).toBe(3);
    expect(stockAfter?.reserved).toBe(0);

    const statusRes = await request(app).get(
      `/api/v1/payments/${payment.id}/status?token=${guestAccessToken}`,
    );
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.data.status).toBe('SUCCEEDED');
    expect(statusRes.body.data.orderStatus).toBe('CONFIRMED');

    // Rejeu du même webhook -> ignoré (idempotence), stock inchangé
    const replayRes = await request(app)
      .post('/api/v1/webhooks/payments/wave')
      .set('Content-Type', 'application/json')
      .set(MOCK_WEBHOOK_SIGNATURE_HEADER, sig)
      .send(payload);
    expect(replayRes.status).toBe(200);
    expect(replayRes.body.data.duplicated).toBe(true);
    expect(replayRes.body.data.status).toBe('IGNORED_DUPLICATE');

    const stockAfterReplay = await db.client.stockItem.findUnique({
      where: { variantId: physicalVariantId },
    });
    expect(stockAfterReplay?.onHand).toBe(3);
  });

  it('gère un paiement échoué (Orange Money) et une commande expirée', async () => {
    const orderRes = await createGuestOrder(physicalVariantId, 'ORANGE_MONEY', 1);
    expect(orderRes.status).toBe(201);
    const { order, guestAccessToken } = orderRes.body.data as {
      order: { id: string; totalXof: number };
      guestAccessToken: string;
    };

    const initRes = await request(app)
      .post(`/api/v1/payments/${order.id}/initiate`)
      .send({ method: 'ORANGE_MONEY', guestToken: guestAccessToken });
    expect(initRes.status).toBe(201);
    const payment = initRes.body.data.payment as { id: string; providerRef: string };

    const failPayload = JSON.stringify({
      eventId: 'evt-om-fail-001',
      providerRef: payment.providerRef,
      status: 'FAILED',
      amountXof: order.totalXof,
      failureReason: 'Solde insuffisant',
    });
    const failRes = await request(app)
      .post('/api/v1/webhooks/payments/orange-money')
      .set('Content-Type', 'application/json')
      .set(MOCK_WEBHOOK_SIGNATURE_HEADER, signMockWebhookPayload(failPayload, TEST_WEBHOOK_SECRET))
      .send(failPayload);
    expect(failRes.status).toBe(200);
    expect(failRes.body.data.status).toBe('FAILED');

    // Simuler expiration de la commande
    await db.client.order.update({
      where: { id: order.id },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });

    const expiredInitRes = await request(app)
      .post(`/api/v1/payments/${order.id}/initiate`)
      .send({ method: 'ORANGE_MONEY', guestToken: guestAccessToken });
    expect(expiredInitRes.status).toBe(409);
    expect(expiredInitRes.body.error.code).toBe('ORDER_EXPIRED');
  });

  it('livre immédiatement une commande 100% numérique et décrémente le compteur de téléchargement', async () => {
    const orderRes = await createGuestOrder(digitalVariantId, 'WAVE', 1, false);
    expect(orderRes.status).toBe(201);
    const { order, guestAccessToken } = orderRes.body.data as {
      order: { id: string; totalXof: number };
      guestAccessToken: string;
    };
    // Produit numérique uniquement -> frais livraison = 0
    expect(order.totalXof).toBe(10000);

    const initRes = await request(app)
      .post(`/api/v1/payments/${order.id}/initiate`)
      .send({ method: 'WAVE', guestToken: guestAccessToken });
    expect(initRes.status).toBe(201);
    const payment = initRes.body.data.payment as { id: string; providerRef: string };

    const payload = JSON.stringify({
      eventId: 'evt-digital-001',
      providerRef: payment.providerRef,
      status: 'SUCCEEDED',
      amountXof: 10000,
    });
    const webhookRes = await request(app)
      .post('/api/v1/webhooks/payments/wave')
      .set('Content-Type', 'application/json')
      .set(MOCK_WEBHOOK_SIGNATURE_HEADER, signMockWebhookPayload(payload, TEST_WEBHOOK_SECRET))
      .send(payload);
    expect(webhookRes.status).toBe(200);
    const tokens = webhookRes.body.data.downloadTokens as Array<{
      token: string;
      downloadsLeft: number;
    }>;
    expect(tokens).toHaveLength(1);
    const rawToken = tokens[0]?.token;
    expect(rawToken).toBeTruthy();

    const updatedOrder = await db.client.order.findUnique({ where: { id: order.id } });
    expect(updatedOrder?.status).toBe('DELIVERED');

    const dlRes = await request(app).get(`/api/v1/downloads/${rawToken}`);
    expect(dlRes.status).toBe(200);
    expect(dlRes.body.data.fileName).toBe('guide-ecommerce-2026.pdf');
    expect(dlRes.body.data.downloadsLeft).toBe(4);
    expect(dlRes.body.data.signedUrl).toContain('guide-ecommerce-2026.pdf');
  });

  it('permet à LOGISTICS d’encaisser un paiement à la livraison (COD)', async () => {
    const orderRes = await createGuestOrder(physicalVariantId, 'CASH_ON_DELIVERY', 1);
    expect(orderRes.status).toBe(201);
    const { order, guestAccessToken } = orderRes.body.data as {
      order: { id: string; status: string };
      guestAccessToken: string;
    };
    expect(order.status).toBe('CONFIRMED');

    const initRes = await request(app)
      .post(`/api/v1/payments/${order.id}/initiate`)
      .send({ method: 'CASH_ON_DELIVERY', guestToken: guestAccessToken });
    expect(initRes.status).toBe(201);
    const paymentId = initRes.body.data.payment.id as string;

    const collectRes = await request(app)
      .post(`/api/v1/admin/payments/${paymentId}/collect-cod`)
      .set('Cookie', logisticsCookie);
    expect(collectRes.status).toBe(200);
    expect(collectRes.body.data.status).toBe('SUCCEEDED');

    const stock = await db.client.stockItem.findUnique({ where: { variantId: physicalVariantId } });
    expect(stock?.onHand).toBe(4);
    expect(stock?.reserved).toBe(0);
  });

  it('permet à l’admin de désactiver le mobile money : seul COD reste disponible et Wave/OM sont refusés', async () => {
    // Interdit de tout désactiver
    const invalidRes = await request(app)
      .patch('/api/v1/admin/payments/settings')
      .set('Cookie', superAdminCookie)
      .send({ waveEnabled: false, orangeMoneyEnabled: false, cashOnDeliveryEnabled: false });
    expect(invalidRes.status).toBe(400);

    // Désactiver Wave et Orange Money, garder COD
    const patchRes = await request(app)
      .patch('/api/v1/admin/payments/settings')
      .set('Cookie', superAdminCookie)
      .send({ waveEnabled: false, orangeMoneyEnabled: false, cashOnDeliveryEnabled: true });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.waveEnabled).toBe(false);
    expect(patchRes.body.data.orangeMoneyEnabled).toBe(false);
    expect(patchRes.body.data.cashOnDeliveryEnabled).toBe(true);

    // Endpoint public reflète immédiatement le réglage
    const methodsRes = await request(app).get('/api/v1/payments/methods');
    expect(methodsRes.status).toBe(200);
    expect(methodsRes.body.data).toEqual({
      waveEnabled: false,
      orangeMoneyEnabled: false,
      cashOnDeliveryEnabled: true,
      paymentMode: 'mock',
    });

    // Commande avec WAVE refusée (409 PAYMENT_METHOD_DISABLED)
    const blockedOrderRes = await createGuestOrder(physicalVariantId, 'WAVE', 1);
    expect(blockedOrderRes.status).toBe(409);
    expect(blockedOrderRes.body.error.code).toBe('PAYMENT_METHOD_DISABLED');

    // Commande avec COD acceptée
    const codOrderRes = await createGuestOrder(physicalVariantId, 'CASH_ON_DELIVERY', 1);
    expect(codOrderRes.status).toBe(201);
  });

  it('refuse PAYMENT_MODE=mock et MockPaymentProvider lorsque NODE_ENV=production', () => {
    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        PORT: '3000',
        DATABASE_URL: 'postgresql://u:p@localhost:5432/vision360',
        JWT_ACCESS_SECRET: 'prod-secret-at-least-32-characters-long',
        FRONT_ORIGIN: 'https://vision360.sn',
        COOKIE_DOMAIN: 'vision360.sn',
        PAYMENT_MODE: 'mock',
        PAYMENT_WEBHOOK_SECRET: 'prod-webhook-secret-16chars',
      }),
    ).toThrow(/PAYMENT_MODE=mock est strictement interdit/);

    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      expect(() => new MockPaymentProvider('WAVE', TEST_WEBHOOK_SECRET)).toThrow(
        /strictement interdit/,
      );
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });
});
