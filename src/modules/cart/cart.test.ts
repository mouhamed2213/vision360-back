import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { ProductType } from '../../generated/prisma/client.js';
import { createPrismaDatabase, type PrismaDatabase } from '../../infrastructure/database/prisma.js';
import { GUEST_CART_COOKIE_NAME } from '../../shared/middlewares/auth.js';

const testDatabaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const TEST_JWT_SECRET = 'e8-test-jwt-secret-at-least-32-characters-long';

function extractCookiePairs(setCookieHeader: string[] | string | undefined): string[] {
  if (!setCookieHeader) return [];
  const list = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
  return list.map((raw) => raw.split(';')[0] ?? '').filter(Boolean);
}

describe('Module panier — invité, disponibilité, quantités et fusion à la connexion', () => {
  let db: PrismaDatabase;
  let app: ReturnType<typeof createApp>;
  let physicalVariantId: string;
  let digitalVariantId: string;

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
        "CartItem",
        "Cart",
        "StockItem",
        "ProductVariant",
        "Product",
        "Category",
        "Sector",
        "RefreshToken",
        "EmailToken",
        "User"
      RESTART IDENTITY CASCADE;
    `);

    const sector = await db.client.sector.create({ data: { name: 'Mode', slug: 'mode' } });
    const category = await db.client.category.create({
      data: { sectorId: sector.id, name: 'Vêtements', slug: 'vetements' },
    });

    const physical = await db.client.product.create({
      data: {
        categoryId: category.id,
        type: ProductType.PHYSICAL,
        name: 'Chemise Dakar',
        slug: 'chemise-dakar',
      },
    });
    const physVar = await db.client.productVariant.create({
      data: { productId: physical.id, sku: 'CHM-01', priceXof: 15000 },
    });
    await db.client.stockItem.create({
      data: { variantId: physVar.id, onHand: 5, reserved: 1 },
    });
    physicalVariantId = physVar.id;

    const digital = await db.client.product.create({
      data: {
        categoryId: category.id,
        type: ProductType.DIGITAL,
        name: 'Guide PDF',
        slug: 'guide-pdf',
        requiresShipping: false,
      },
    });
    const digVar = await db.client.productVariant.create({
      data: { productId: digital.id, sku: 'DIG-01', priceXof: 5000 },
    });
    digitalVariantId = digVar.id;
  });

  afterAll(async () => {
    await db.disconnect();
  });

  it('crée un panier invité persistant, contrôle le stock et gère les quantités', async () => {
    const empty = await request(app).get('/api/v1/cart');
    expect(empty.status).toBe(200);
    expect(empty.body.data.items).toHaveLength(0);

    const tooMany = await request(app)
      .post('/api/v1/cart/items')
      .send({ variantId: physicalVariantId, quantity: 5 });
    expect(tooMany.status).toBe(409);
    expect(tooMany.body.error.code).toBe('STOCK_INSUFFICIENT');

    const added = await request(app)
      .post('/api/v1/cart/items')
      .send({ variantId: physicalVariantId, quantity: 2 });
    expect(added.status).toBe(200);
    expect(added.body.data.subtotalXof).toBe(30000);
    expect(added.body.data.itemCount).toBe(2);
    expect(added.body.data.requiresShipping).toBe(true);

    const setCookies = Array.isArray(added.headers['set-cookie'])
      ? added.headers['set-cookie']
      : [added.headers['set-cookie'] ?? ''];
    const guestCookieRaw = setCookies.find((c) => c.startsWith(`${GUEST_CART_COOKIE_NAME}=`));
    expect(guestCookieRaw).toContain('HttpOnly');
    expect(guestCookieRaw).toContain('Secure');
    expect(guestCookieRaw).toContain('SameSite=Strict');

    const guestCookies = extractCookiePairs(added.headers['set-cookie']);
    const reloaded = await request(app).get('/api/v1/cart').set('Cookie', guestCookies);
    expect(reloaded.status).toBe(200);
    expect(reloaded.body.data.items).toHaveLength(1);
    const itemId = reloaded.body.data.items[0].id as string;

    const updated = await request(app)
      .patch(`/api/v1/cart/items/${itemId}`)
      .set('Cookie', guestCookies)
      .send({ quantity: 4 });
    expect(updated.status).toBe(200);
    expect(updated.body.data.subtotalXof).toBe(60000);

    const overStockUpdate = await request(app)
      .patch(`/api/v1/cart/items/${itemId}`)
      .set('Cookie', guestCookies)
      .send({ quantity: 5 });
    expect(overStockUpdate.status).toBe(409);

    const removed = await request(app)
      .delete(`/api/v1/cart/items/${itemId}`)
      .set('Cookie', guestCookies);
    expect(removed.status).toBe(200);
    expect(removed.body.data.items).toHaveLength(0);
  });

  it('fusionne le panier invité dans le panier du compte lors de la connexion', async () => {
    await request(app).post('/api/v1/auth/register').send({
      email: 'fusion@example.sn',
      password: 'PasswordSolide123!',
      firstName: 'Moussa',
      lastName: 'Diallo',
    });

    const firstLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'fusion@example.sn',
      password: 'PasswordSolide123!',
    });
    const userCookies = extractCookiePairs(firstLogin.headers['set-cookie']);

    await request(app)
      .post('/api/v1/cart/items')
      .set('Cookie', userCookies)
      .send({ variantId: physicalVariantId, quantity: 3 });

    const guestAddPhys = await request(app)
      .post('/api/v1/cart/items')
      .send({ variantId: physicalVariantId, quantity: 2 });
    const guestCookies = extractCookiePairs(guestAddPhys.headers['set-cookie']);

    await request(app)
      .post('/api/v1/cart/items')
      .set('Cookie', guestCookies)
      .send({ variantId: digitalVariantId, quantity: 1 });

    const secondLogin = await request(app)
      .post('/api/v1/auth/login')
      .set('Cookie', guestCookies)
      .send({
        email: 'fusion@example.sn',
        password: 'PasswordSolide123!',
      });
    expect(secondLogin.status).toBe(200);
    const mergedUserCookies = extractCookiePairs(secondLogin.headers['set-cookie']);

    const mergedCart = await request(app).get('/api/v1/cart').set('Cookie', mergedUserCookies);
    expect(mergedCart.status).toBe(200);
    expect(mergedCart.body.data.items).toHaveLength(2);

    const physItem = mergedCart.body.data.items.find(
      (i: { variantId: string }) => i.variantId === physicalVariantId,
    );
    const digItem = mergedCart.body.data.items.find(
      (i: { variantId: string }) => i.variantId === digitalVariantId,
    );
    expect(physItem.quantity).toBe(4);
    expect(digItem.quantity).toBe(1);
    expect(mergedCart.body.data.subtotalXof).toBe(4 * 15000 + 5000);

    const guestCartRemaining = await db.client.cart.count({
      where: { guestToken: { not: null } },
    });
    expect(guestCartRemaining).toBe(0);
  });
});
