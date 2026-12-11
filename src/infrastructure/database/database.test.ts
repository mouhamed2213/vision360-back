import argon2 from 'argon2';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runSeed } from '../../../prisma/seed.js';
import { ProductType, Role } from '../../generated/prisma/client.js';
import { createPrismaDatabase, type PrismaDatabase } from './prisma.js';

const testDatabaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;

describe('Base de données — seed, contraintes CHECK et recherche plein texte', () => {
  let db: PrismaDatabase;

  beforeAll(() => {
    if (!testDatabaseUrl) {
      throw new Error('DATABASE_URL ou TEST_DATABASE_URL est requise pour les tests DB.');
    }
    db = createPrismaDatabase(testDatabaseUrl);
  });

  beforeEach(async () => {
    await db.client.$executeRawUnsafe(`
      TRUNCATE TABLE
        "AuditLog",
        "DownloadToken",
        "PaymentEvent",
        "Payment",
        "Shipment",
        "OrderItem",
        "Order",
        "CartItem",
        "Cart",
        "StockMovement",
        "StockItem",
        "DigitalAsset",
        "ProductImage",
        "ProductVariant",
        "Product",
        "AttributeDefinition",
        "Category",
        "Sector",
        "Address",
        "DeliveryZone",
        "EmailToken",
        "RefreshToken",
        "User"
      RESTART IDENTITY CASCADE;
    `);
  });

  afterAll(async () => {
    await db.disconnect();
  });

  async function createBaseVariant() {
    const sector = await db.client.sector.create({
      data: { name: 'Mode', slug: 'mode' },
    });
    const category = await db.client.category.create({
      data: { sectorId: sector.id, name: 'Vêtements', slug: 'vetements' },
    });
    const product = await db.client.product.create({
      data: {
        categoryId: category.id,
        type: ProductType.PHYSICAL,
        name: 'Boubou brodé',
        slug: 'boubou-brode',
        description: 'Tenue traditionnelle sénégalaise en coton.',
      },
    });
    const variant = await db.client.productVariant.create({
      data: {
        productId: product.id,
        sku: 'SKU-BOUBOU-01',
        priceXof: 25000,
      },
    });
    return { sector, category, product, variant };
  }

  it('exécute le seed sur une base vide de manière idempotente', async () => {
    const options = {
      adminEmail: 'admin@vision360.sn',
      adminPassword: 'SuperSecretPassword123!',
    };

    await runSeed(db.client, options);
    await runSeed(db.client, options);

    const sectors = await db.client.sector.findMany();
    const categories = await db.client.category.findMany();
    const dakar = await db.client.deliveryZone.findUnique({ where: { name: 'Dakar' } });
    const admin = await db.client.user.findUnique({ where: { email: options.adminEmail } });

    expect(sectors).toHaveLength(4);
    expect(categories).toHaveLength(12);
    expect(dakar).not.toBeNull();
    expect(dakar?.feeXof).toBe(0);
    expect(admin).not.toBeNull();
    expect(admin?.role).toBe(Role.SUPER_ADMIN);
    expect(await argon2.verify(admin?.passwordHash ?? '', options.adminPassword)).toBe(true);
  });

  it('refuse un prix négatif sur ProductVariant (variant_price_nonneg)', async () => {
    const { product } = await createBaseVariant();

    await expect(
      db.client.productVariant.create({
        data: {
          productId: product.id,
          sku: 'SKU-NEG-PRICE',
          priceXof: -1,
        },
      }),
    ).rejects.toThrow(/variant_price_nonneg/);
  });

  it('refuse un stock invalide sur StockItem (stock_nonneg)', async () => {
    const { variant } = await createBaseVariant();

    await expect(
      db.client.stockItem.create({
        data: { variantId: variant.id, onHand: -1, reserved: 0 },
      }),
    ).rejects.toThrow(/stock_nonneg/);

    await expect(
      db.client.stockItem.create({
        data: { variantId: variant.id, onHand: 5, reserved: -1 },
      }),
    ).rejects.toThrow(/stock_nonneg/);

    await expect(
      db.client.stockItem.create({
        data: { variantId: variant.id, onHand: 2, reserved: 3 },
      }),
    ).rejects.toThrow(/stock_nonneg/);
  });

  it('refuse une quantité <= 0 sur CartItem (cartitem_qty)', async () => {
    const { variant } = await createBaseVariant();
    const cart = await db.client.cart.create({
      data: {
        guestToken: 'guest-token-1',
        expiresAt: new Date(Date.now() + 3600_000),
      },
    });

    await expect(
      db.client.cartItem.create({
        data: { cartId: cart.id, variantId: variant.id, quantity: 0 },
      }),
    ).rejects.toThrow(/cartitem_qty/);
  });

  it('refuse une quantité <= 0 ou un prix unitaire négatif sur OrderItem (orderitem_qty)', async () => {
    const { variant } = await createBaseVariant();
    const order = await db.client.order.create({
      data: {
        reference: 'V360-261211-000001',
        contactName: 'Aminata Diallo',
        contactEmail: 'aminata@example.sn',
        contactPhone: '+221770000000',
        subtotalXof: 25000,
        shippingFeeXof: 2000,
        totalXof: 27000,
      },
    });

    await expect(
      db.client.orderItem.create({
        data: {
          orderId: order.id,
          variantId: variant.id,
          productName: 'Boubou brodé',
          sku: variant.sku,
          type: ProductType.PHYSICAL,
          unitPriceXof: 25000,
          quantity: 0,
          lineTotalXof: 0,
        },
      }),
    ).rejects.toThrow(/orderitem_qty/);

    await expect(
      db.client.orderItem.create({
        data: {
          orderId: order.id,
          variantId: variant.id,
          productName: 'Boubou brodé',
          sku: variant.sku,
          type: ProductType.PHYSICAL,
          unitPriceXof: -100,
          quantity: 1,
          lineTotalXof: -100,
        },
      }),
    ).rejects.toThrow(/orderitem_qty/);
  });

  it('refuse des montants incohérents ou négatifs sur Order (order_amounts)', async () => {
    await expect(
      db.client.order.create({
        data: {
          reference: 'V360-261211-000002',
          contactName: 'Moussa Ndiaye',
          contactEmail: 'moussa@example.sn',
          contactPhone: '+221770000001',
          subtotalXof: 10000,
          shippingFeeXof: 1500,
          totalXof: 99999,
        },
      }),
    ).rejects.toThrow(/order_amounts/);

    await expect(
      db.client.order.create({
        data: {
          reference: 'V360-261211-000003',
          contactName: 'Moussa Ndiaye',
          contactEmail: 'moussa@example.sn',
          contactPhone: '+221770000001',
          subtotalXof: -1000,
          shippingFeeXof: 1500,
          totalXof: 500,
        },
      }),
    ).rejects.toThrow(/order_amounts/);
  });

  it('refuse des frais négatifs sur DeliveryZone (zone_fee_nonneg)', async () => {
    await expect(
      db.client.deliveryZone.create({
        data: { name: 'Zone Invalide', feeXof: -500 },
      }),
    ).rejects.toThrow(/zone_fee_nonneg/);
  });

  it('alimente la colonne tsvector française search sur Product', async () => {
    const { product } = await createBaseVariant();

    const matches = await db.client.$queryRaw<Array<{ id: string }>>`
      SELECT id
      FROM "Product"
      WHERE search @@ plainto_tsquery('french', 'traditionnelle coton')
    `;

    expect(matches).toEqual([{ id: product.id }]);
  });
});
