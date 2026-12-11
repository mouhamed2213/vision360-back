import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { ProductType, Role } from '../../generated/prisma/client.js';
import { createPrismaDatabase, type PrismaDatabase } from '../../infrastructure/database/prisma.js';
import {
  MOCK_WEBHOOK_SIGNATURE_HEADER,
  signMockWebhookPayload,
} from '../../infrastructure/payment/mock-provider.js';
import { ACCESS_COOKIE_NAME } from '../../shared/middlewares/auth.js';
import type { UserRole } from '../../shared/permissions/permissions.js';
import { signAccessToken } from '../../shared/utils/crypto.js';

const testDatabaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const TEST_JWT_SECRET = 'e11-test-jwt-secret-at-least-32-characters-long';
const TEST_WEBHOOK_SECRET = 'e11-test-webhook-secret-hmac-256';

describe('Module compte client (/api/v1/me) — profil, adresses, commandes, isolation et suppression non destructive', () => {
  let db: PrismaDatabase;
  let app: ReturnType<typeof createApp>;
  let clientAId: string;
  let clientACookie: string;
  let clientBCookie: string;
  let zoneId: string;
  let digitalVariantId: string;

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
        "Address",
        "RefreshToken",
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

    const clientA = await db.client.user.create({
      data: {
        email: 'fatou@vision360.sn',
        passwordHash: 'unused',
        firstName: 'Fatou',
        lastName: 'Ndiaye',
        phone: '+221771112233',
        role: Role.CUSTOMER,
      },
    });
    clientAId = clientA.id;
    clientACookie = `${ACCESS_COOKIE_NAME}=${signAccessToken(
      { sub: clientA.id, role: 'CUSTOMER' as UserRole },
      TEST_JWT_SECRET,
    )}`;

    const clientB = await db.client.user.create({
      data: {
        email: 'moussa@vision360.sn',
        passwordHash: 'unused',
        firstName: 'Moussa',
        lastName: 'Fall',
        phone: '+221779998877',
        role: Role.CUSTOMER,
      },
    });
    clientBCookie = `${ACCESS_COOKIE_NAME}=${signAccessToken(
      { sub: clientB.id, role: 'CUSTOMER' as UserRole },
      TEST_JWT_SECRET,
    )}`;

    const zone = await db.client.deliveryZone.create({
      data: { name: 'Mermoz Sacré-Cœur', feeXof: 1500, isActive: true },
    });
    zoneId = zone.id;

    const sector = await db.client.sector.create({ data: { name: 'Guides', slug: 'guides' } });
    const category = await db.client.category.create({
      data: { sectorId: sector.id, name: 'Ebooks', slug: 'ebooks' },
    });
    const digitalProduct = await db.client.product.create({
      data: {
        categoryId: category.id,
        type: ProductType.DIGITAL,
        requiresShipping: false,
        name: 'Manuel Dakar Tech',
        slug: 'manuel-dakar-tech',
      },
    });
    const digitalVariant = await db.client.productVariant.create({
      data: { productId: digitalProduct.id, sku: 'MAN-01', label: 'PDF', priceXof: 7500 },
    });
    digitalVariantId = digitalVariant.id;
    await db.client.digitalAsset.create({
      data: {
        variantId: digitalVariantId,
        storageRef: 'digital/manuel-dakar-tech.pdf',
        fileName: 'manuel-dakar-tech.pdf',
      },
    });
  });

  afterAll(async () => {
    await db.disconnect();
  });

  it('permet au client de gérer son profil et ses adresses, tout en isolant strictement les données d’un autre client', async () => {
    // Non connecté -> 401
    const unauthRes = await request(app).get('/api/v1/me');
    expect(unauthRes.status).toBe(401);

    // Profil A
    const profileRes = await request(app).get('/api/v1/me').set('Cookie', [clientACookie]);
    expect(profileRes.status).toBe(200);
    expect(profileRes.body.data.email).toBe('fatou@vision360.sn');

    const patchProfile = await request(app)
      .patch('/api/v1/me')
      .set('Cookie', [clientACookie])
      .send({ firstName: 'Fatoumata', phone: '+221780001122' });
    expect(patchProfile.status).toBe(200);
    expect(patchProfile.body.data.firstName).toBe('Fatoumata');
    expect(patchProfile.body.data.phone).toBe('+221780001122');

    // Création de 2 adresses pour A (la seconde devient par défaut)
    const addr1Res = await request(app)
      .post('/api/v1/me/addresses')
      .set('Cookie', [clientACookie])
      .send({
        zoneId,
        recipient: 'Fatoumata Ndiaye',
        phone: '+221780001122',
        line: 'Rue MZ-42, Mermoz',
        isDefault: true,
      });
    expect(addr1Res.status).toBe(201);
    const addr1Id = addr1Res.body.data.id as string;

    const addr2Res = await request(app)
      .post('/api/v1/me/addresses')
      .set('Cookie', [clientACookie])
      .send({
        zoneId,
        recipient: 'Bureau Plateau',
        phone: '+221780001122',
        line: 'Avenue Léopold Sédar Senghor',
        isDefault: true,
      });
    expect(addr2Res.status).toBe(201);

    const listA = await request(app).get('/api/v1/me/addresses').set('Cookie', [clientACookie]);
    expect(listA.status).toBe(200);
    expect(listA.body.data).toHaveLength(2);
    const defaultCount = (listA.body.data as Array<{ isDefault: boolean }>).filter(
      (a) => a.isDefault,
    ).length;
    expect(defaultCount).toBe(1);

    // ISOLATION : Client B ne voit aucune adresse de A et ne peut ni modifier ni supprimer celle de A
    const listB = await request(app).get('/api/v1/me/addresses').set('Cookie', [clientBCookie]);
    expect(listB.status).toBe(200);
    expect(listB.body.data).toHaveLength(0);

    const patchByB = await request(app)
      .patch(`/api/v1/me/addresses/${addr1Id}`)
      .set('Cookie', [clientBCookie])
      .send({ recipient: 'Pirate' });
    expect(patchByB.status).toBe(404);

    const deleteByB = await request(app)
      .delete(`/api/v1/me/addresses/${addr1Id}`)
      .set('Cookie', [clientBCookie]);
    expect(deleteByB.status).toBe(404);

    // A peut supprimer sa propre adresse
    const deleteByA = await request(app)
      .delete(`/api/v1/me/addresses/${addr1Id}`)
      .set('Cookie', [clientACookie]);
    expect(deleteByA.status).toBe(204);
  });

  it('affiche l’historique, le détail et les téléchargements au propriétaire uniquement, et préserve les commandes après suppression de compte', async () => {
    // Client A ajoute le produit numérique au panier et commande
    const addRes = await request(app)
      .post('/api/v1/cart/items')
      .set('Cookie', [clientACookie])
      .send({ variantId: digitalVariantId, quantity: 1 });
    expect(addRes.status).toBe(200);

    const orderRes = await request(app).post('/api/v1/orders').set('Cookie', [clientACookie]).send({
      contactName: 'Fatou Ndiaye',
      contactEmail: 'fatou@vision360.sn',
      contactPhone: '+221771112233',
      paymentMethod: 'WAVE',
    });
    expect(orderRes.status).toBe(201);
    const order = orderRes.body.data.order as { id: string; reference: string; totalXof: number };

    // Paiement simulé -> SUCCEEDED -> commande DELIVERED + DownloadToken émis
    const initRes = await request(app)
      .post(`/api/v1/payments/${order.id}/initiate`)
      .set('Cookie', [clientACookie])
      .send({ method: 'WAVE' });
    expect(initRes.status).toBe(201);
    const providerRef = initRes.body.data.payment.providerRef as string;

    const payload = JSON.stringify({
      eventId: 'evt-e11-digital-001',
      providerRef,
      status: 'SUCCEEDED',
      amountXof: order.totalXof,
    });
    const webhookRes = await request(app)
      .post('/api/v1/webhooks/payments/wave')
      .set('Content-Type', 'application/json')
      .set(MOCK_WEBHOOK_SIGNATURE_HEADER, signMockWebhookPayload(payload, TEST_WEBHOOK_SECRET))
      .send(payload);
    expect(webhookRes.status).toBe(200);

    // Client A voit sa commande dans /me/orders et /me/orders/:reference
    const ordersA = await request(app).get('/api/v1/me/orders').set('Cookie', [clientACookie]);
    expect(ordersA.status).toBe(200);
    expect(ordersA.body.data).toHaveLength(1);
    expect(ordersA.body.data[0].reference).toBe(order.reference);

    const detailA = await request(app)
      .get(`/api/v1/me/orders/${order.reference}`)
      .set('Cookie', [clientACookie]);
    expect(detailA.status).toBe(200);
    const orderItemId = detailA.body.data.items[0].id as string;
    expect(detailA.body.data.items[0].digitalDownload.downloadsLeft).toBe(5);

    // Client A télécharge depuis son espace compte -> downloadsLeft passe à 4
    const dlA = await request(app)
      .post(`/api/v1/me/orders/${order.reference}/downloads/${orderItemId}`)
      .set('Cookie', [clientACookie]);
    expect(dlA.status).toBe(200);
    expect(dlA.body.data.fileName).toBe('manuel-dakar-tech.pdf');
    expect(dlA.body.data.downloadsLeft).toBe(4);

    // ISOLATION : Client B ne voit ni l’historique, ni le détail, ni le téléchargement de A
    const ordersB = await request(app).get('/api/v1/me/orders').set('Cookie', [clientBCookie]);
    expect(ordersB.status).toBe(200);
    expect(ordersB.body.data).toHaveLength(0);

    const detailB = await request(app)
      .get(`/api/v1/me/orders/${order.reference}`)
      .set('Cookie', [clientBCookie]);
    expect(detailB.status).toBe(404);

    const dlB = await request(app)
      .post(`/api/v1/me/orders/${order.reference}/downloads/${orderItemId}`)
      .set('Cookie', [clientBCookie]);
    expect(dlB.status).toBe(404);

    // Suppression de compte non destructive pour les commandes
    const delAccount = await request(app).delete('/api/v1/me').set('Cookie', [clientACookie]);
    expect(delAccount.status).toBe(204);

    // Le compte est anonymisé et inactif -> GET /me refusé (401)
    const afterDelProfile = await request(app).get('/api/v1/me').set('Cookie', [clientACookie]);
    expect(afterDelProfile.status).toBe(401);

    const anonymizedUser = await db.client.user.findUnique({ where: { id: clientAId } });
    expect(anonymizedUser?.isActive).toBe(false);
    expect(anonymizedUser?.email).toContain('@deleted.vision360.local');

    // La commande et ses snapshots sont intégralement préservés en base
    const preservedOrder = await db.client.order.findUnique({
      where: { id: order.id },
      include: { items: true },
    });
    expect(preservedOrder).not.toBeNull();
    expect(preservedOrder?.reference).toBe(order.reference);
    expect(preservedOrder?.items).toHaveLength(1);
    expect(preservedOrder?.items[0]?.productName).toBe('Manuel Dakar Tech');
  });
});
