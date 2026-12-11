import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { ProductType, Role } from '../../generated/prisma/client.js';
import { createPrismaDatabase, type PrismaDatabase } from '../../infrastructure/database/prisma.js';
import { ACCESS_COOKIE_NAME } from '../../shared/middlewares/auth.js';
import type { UserRole } from '../../shared/permissions/permissions.js';
import { signAccessToken } from '../../shared/utils/crypto.js';

const testDatabaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const TEST_JWT_SECRET = 'e6-test-jwt-secret-at-least-32-characters-long';

describe('Catalogue produits — tests d’intégration', () => {
  let db: PrismaDatabase;
  let app: ReturnType<typeof createApp>;
  let adminCookie: string;
  let parentCategoryId: string;
  let childCategoryId: string;
  let digitalCategoryId: string;

  beforeAll(() => {
    if (!testDatabaseUrl) {
      throw new Error('DATABASE_URL ou TEST_DATABASE_URL est requise.');
    }
    db = createPrismaDatabase(testDatabaseUrl);
    app = createApp({
      prisma: db.client,
      jwtSecret: TEST_JWT_SECRET,
      frontOrigin: 'https://vision360.sn',
      rateLimitMax: 1000,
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
        "DigitalAsset",
        "ProductImage",
        "ProductVariant",
        "Product",
        "AttributeDefinition",
        "Category",
        "Sector",
        "User"
      RESTART IDENTITY CASCADE;
    `);

    const user = await db.client.user.create({
      data: {
        email: 'catalog@vision360.sn',
        passwordHash: 'unused',
        firstName: 'Admin',
        lastName: 'Catalogue',
        role: Role.CATALOG_MANAGER,
      },
    });
    adminCookie = `${ACCESS_COOKIE_NAME}=${signAccessToken(
      { sub: user.id, role: Role.CATALOG_MANAGER as UserRole },
      TEST_JWT_SECRET,
    )}`;

    const modeSector = await db.client.sector.create({
      data: { name: 'Mode', slug: 'mode' },
    });
    const techSector = await db.client.sector.create({
      data: { name: 'High-tech', slug: 'high-tech' },
    });

    const parentCat = await db.client.category.create({
      data: { sectorId: modeSector.id, name: 'Vêtements', slug: 'vetements' },
    });
    parentCategoryId = parentCat.id;

    const childCat = await db.client.category.create({
      data: {
        sectorId: modeSector.id,
        parentId: parentCat.id,
        name: 'Chemises',
        slug: 'chemises',
      },
    });
    childCategoryId = childCat.id;

    const digCat = await db.client.category.create({
      data: { sectorId: techSector.id, name: 'Guides PDF', slug: 'guides-pdf' },
    });
    digitalCategoryId = digCat.id;

    await db.client.attributeDefinition.create({
      data: {
        categoryId: parentCategoryId,
        key: 'matiere',
        label: 'Matière',
        type: 'ENUM',
        options: ['coton', 'lin'],
        isRequired: true,
        isFilterable: true,
      },
    });
  });

  afterAll(async () => {
    await db.disconnect();
  });

  it('crée un produit physique et un produit numérique, valide les attributs hérités et rejette les attributs invalides', async () => {
    const invalidAttr = await request(app)
      .post('/api/v1/admin/products')
      .set('Cookie', adminCookie)
      .send({
        categoryId: childCategoryId,
        type: 'PHYSICAL',
        name: 'Chemise invalide',
        attributes: { matiere: 'polyester' },
        variants: [{ sku: 'INV-01', priceXof: 12000 }],
      });
    expect(invalidAttr.status).toBe(400);
    expect(invalidAttr.body.error.code).toBe('VALIDATION_ERROR');

    const physicalRes = await request(app)
      .post('/api/v1/admin/products')
      .set('Cookie', adminCookie)
      .send({
        categoryId: childCategoryId,
        type: 'PHYSICAL',
        name: 'Chemise Dakar en coton',
        description: 'Confectionnée en coton respirant au Sénégal.',
        attributes: { matiere: 'coton' },
        isFeatured: true,
        variants: [{ sku: 'CHM-01', label: 'Taille M', priceXof: 18500, initialStock: 8 }],
      });
    expect(physicalRes.status).toBe(201);
    expect(physicalRes.body.data.requiresShipping).toBe(true);
    expect(physicalRes.body.data.variants[0].stock.onHand).toBe(8);

    const digitalRes = await request(app)
      .post('/api/v1/admin/products')
      .set('Cookie', adminCookie)
      .send({
        categoryId: digitalCategoryId,
        type: 'DIGITAL',
        name: 'Guide comptabilité PME',
        description: 'Manuel numérique complet pour commerçants à Dakar.',
        requiresShipping: true,
        variants: [
          {
            sku: 'DIG-01',
            label: 'PDF',
            priceXof: 7500,
            digitalAsset: {
              storageRef: 'vision360/private/guide-pme.pdf',
              fileName: 'guide-pme.pdf',
            },
          },
        ],
      });
    expect(digitalRes.status).toBe(201);
    expect(digitalRes.body.data.requiresShipping).toBe(false);
    expect(digitalRes.body.data.variants[0].digitalAsset.fileName).toBe('guide-pme.pdf');
  });

  it('contrôle le type MIME à l’upload d’image et permet ajout/suppression', async () => {
    const created = await request(app)
      .post('/api/v1/admin/products')
      .set('Cookie', adminCookie)
      .send({
        categoryId: digitalCategoryId,
        type: 'DIGITAL',
        name: 'Ebook Dakar',
        variants: [{ sku: 'EBK-01', priceXof: 5000 }],
      });
    const productId = created.body.data.id as string;

    const badMime = await request(app)
      .post(`/api/v1/admin/products/${productId}/images`)
      .set('Cookie', adminCookie)
      .field('alt', 'Image invalide')
      .attach('file', Buffer.from('pas une image'), {
        filename: 'test.txt',
        contentType: 'text/plain',
      });
    expect(badMime.status).toBe(400);
    expect(badMime.body.error.code).toBe('INVALID_FILE_TYPE');

    const okUpload = await request(app)
      .post(`/api/v1/admin/products/${productId}/images`)
      .set('Cookie', adminCookie)
      .field('alt', 'Couverture de Ebook Dakar')
      .attach('file', Buffer.from([0x89, 0x50, 0x4e, 0x47]), {
        filename: 'cover.png',
        contentType: 'image/png',
      });
    expect(okUpload.status).toBe(201);
    const imageId = okUpload.body.data.id as string;
    expect(okUpload.body.data.alt).toBe('Couverture de Ebook Dakar');

    const delImg = await request(app)
      .delete(`/api/v1/admin/products/${productId}/images/${imageId}`)
      .set('Cookie', adminCookie);
    expect(delImg.status).toBe(204);
  });

  it('supporte la recherche plein texte française, filtres JSONB, tri, pagination, similaires et SEO', async () => {
    await request(app)
      .post('/api/v1/admin/products')
      .set('Cookie', adminCookie)
      .send({
        categoryId: childCategoryId,
        type: 'PHYSICAL',
        name: 'Chemise brodée traditionnelle',
        description: 'Tissu coton léger',
        attributes: { matiere: 'coton' },
        isFeatured: true,
        variants: [{ sku: 'P1', priceXof: 25000, initialStock: 5 }],
      });

    await request(app)
      .post('/api/v1/admin/products')
      .set('Cookie', adminCookie)
      .send({
        categoryId: childCategoryId,
        type: 'PHYSICAL',
        name: 'Tunique en lin naturel',
        description: 'Coupe fluide',
        attributes: { matiere: 'lin' },
        variants: [{ sku: 'P2', priceXof: 15000, initialStock: 3 }],
      });

    const searchRes = await request(app).get('/api/v1/search?q=traditionnelle');
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data).toHaveLength(1);
    expect(searchRes.body.data[0].slug).toBe('chemise-brodee-traditionnelle');

    const filterJsonb = await request(app).get('/api/v1/products?filters[matiere]=lin');
    expect(filterJsonb.status).toBe(200);
    expect(filterJsonb.body.data).toHaveLength(1);
    expect(filterJsonb.body.data[0].slug).toBe('tunique-en-lin-naturel');

    const sorted = await request(app).get('/api/v1/products?sort=price_asc&page=1&pageSize=1');
    expect(sorted.status).toBe(200);
    expect(sorted.body.data[0].slug).toBe('tunique-en-lin-naturel');
    expect(sorted.body.meta).toEqual({ page: 1, pageSize: 1, total: 2, totalPages: 2 });

    const detail = await request(app).get('/api/v1/products/chemise-brodee-traditionnelle');
    expect(detail.status).toBe(200);
    expect(detail.body.data.similar).toHaveLength(1);
    expect(detail.body.data.similar[0].slug).toBe('tunique-en-lin-naturel');

    const sitemap = await request(app).get('/sitemap.xml');
    expect(sitemap.status).toBe(200);
    expect(sitemap.text).toContain('https://vision360.sn/produits/chemise-brodee-traditionnelle');

    const robots = await request(app).get('/robots.txt');
    expect(robots.status).toBe(200);
    expect(robots.text).toContain('Disallow: /admin');
  });

  it('protège contre la suppression d’un produit commandé ou de la dernière variante', async () => {
    const created = await request(app)
      .post('/api/v1/admin/products')
      .set('Cookie', adminCookie)
      .send({
        categoryId: digitalCategoryId,
        type: 'DIGITAL',
        name: 'Produit commandé',
        variants: [{ sku: 'CMD-01', priceXof: 9000 }],
      });
    const productId = created.body.data.id as string;
    const variantId = created.body.data.variants[0].id as string;

    const delLastVariant = await request(app)
      .delete(`/api/v1/admin/variants/${variantId}`)
      .set('Cookie', adminCookie);
    expect(delLastVariant.status).toBe(409);
    expect(delLastVariant.body.error.code).toBe('LAST_VARIANT_REQUIRED');

    const order = await db.client.order.create({
      data: {
        reference: 'V360-261211-600001',
        contactName: 'Client',
        contactEmail: 'c@example.sn',
        contactPhone: '+221770000000',
        subtotalXof: 9000,
        shippingFeeXof: 0,
        totalXof: 9000,
      },
    });
    await db.client.orderItem.create({
      data: {
        orderId: order.id,
        variantId,
        productName: 'Produit commandé',
        sku: 'CMD-01',
        type: ProductType.DIGITAL,
        unitPriceXof: 9000,
        quantity: 1,
        lineTotalXof: 9000,
      },
    });

    const delOrderedProduct = await request(app)
      .delete(`/api/v1/admin/products/${productId}`)
      .set('Cookie', adminCookie);
    expect(delOrderedProduct.status).toBe(409);
    expect(delOrderedProduct.body.error.code).toBe('PRODUCT_HAS_ORDERS');
  });
});
