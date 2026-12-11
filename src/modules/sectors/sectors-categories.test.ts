import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { ProductType, Role } from '../../generated/prisma/client.js';
import { createPrismaDatabase, type PrismaDatabase } from '../../infrastructure/database/prisma.js';
import { ACCESS_COOKIE_NAME } from '../../shared/middlewares/auth.js';
import type { UserRole } from '../../shared/permissions/permissions.js';
import { signAccessToken } from '../../shared/utils/crypto.js';

const testDatabaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const TEST_JWT_SECRET = 'e5-test-jwt-secret-at-least-32-characters-long';

describe('Secteurs, catégories et attributs — tests d’intégration', () => {
  let db: PrismaDatabase;
  let app: ReturnType<typeof createApp>;
  let catalogManagerCookie: string;
  let logisticsCookie: string;
  let customerCookie: string;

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
  });

  beforeEach(async () => {
    await db.client.$executeRawUnsafe(`
      TRUNCATE TABLE
        "AuditLog",
        "OrderItem",
        "Order",
        "ProductVariant",
        "Product",
        "AttributeDefinition",
        "Category",
        "Sector",
        "User"
      RESTART IDENTITY CASCADE;
    `);

    const makeActor = async (email: string, role: Role): Promise<string> => {
      const user = await db.client.user.create({
        data: {
          email,
          passwordHash: 'not-used-in-jwt-test',
          firstName: 'Test',
          lastName: role,
          role,
        },
      });
      const token = signAccessToken({ sub: user.id, role: role as UserRole }, TEST_JWT_SECRET);
      return `${ACCESS_COOKIE_NAME}=${token}`;
    };

    catalogManagerCookie = await makeActor('catalog@vision360.sn', Role.CATALOG_MANAGER);
    logisticsCookie = await makeActor('logistics@vision360.sn', Role.LOGISTICS);
    customerCookie = await makeActor('client@vision360.sn', Role.CUSTOMER);
  });

  afterAll(async () => {
    await db.disconnect();
  });

  it('crée, renomme et désactive un secteur et reflète immédiatement le changement côté public', async () => {
    const createRes = await request(app)
      .post('/api/v1/admin/sectors')
      .set('Cookie', catalogManagerCookie)
      .send({ name: 'Artisanat Local', description: 'Objets fabriqués au Sénégal', position: 1 });

    expect(createRes.status).toBe(201);
    const sectorId = createRes.body.data.id as string;
    expect(createRes.body.data.slug).toBe('artisanat-local');

    const catRes = await request(app)
      .post('/api/v1/admin/categories')
      .set('Cookie', catalogManagerCookie)
      .send({ sectorId, name: 'Vannerie' });
    expect(catRes.status).toBe(201);

    const publicList = await request(app).get('/api/v1/sectors');
    expect(publicList.status).toBe(200);
    expect(publicList.body.data).toHaveLength(1);
    expect(publicList.body.data[0].categories).toHaveLength(1);

    const renameRes = await request(app)
      .patch(`/api/v1/admin/sectors/${sectorId}`)
      .set('Cookie', catalogManagerCookie)
      .send({ name: 'Maison & Artisanat' });
    expect(renameRes.status).toBe(200);
    expect(renameRes.body.data.slug).toBe('maison-artisanat');

    const bySlug = await request(app).get('/api/v1/sectors/maison-artisanat');
    expect(bySlug.status).toBe(200);
    expect(bySlug.body.data.name).toBe('Maison & Artisanat');

    const deactivate = await request(app)
      .patch(`/api/v1/admin/sectors/${sectorId}`)
      .set('Cookie', catalogManagerCookie)
      .send({ isActive: false });
    expect(deactivate.status).toBe(200);

    const publicAfterDeactivate = await request(app).get('/api/v1/sectors');
    expect(publicAfterDeactivate.body.data).toHaveLength(0);

    const publicSlugAfterDeactivate = await request(app).get('/api/v1/sectors/maison-artisanat');
    expect(publicSlugAfterDeactivate.status).toBe(404);

    const publicCategoriesAfterDeactivate = await request(app).get('/api/v1/categories');
    expect(publicCategoriesAfterDeactivate.body.data).toHaveLength(0);
  });

  it('applique les règles de suppression conditionnelle sur les secteurs et catégories', async () => {
    const emptySector = await request(app)
      .post('/api/v1/admin/sectors')
      .set('Cookie', catalogManagerCookie)
      .send({ name: 'Secteur Vide' });
    const emptySectorId = emptySector.body.data.id as string;

    const deleteEmpty = await request(app)
      .delete(`/api/v1/admin/sectors/${emptySectorId}`)
      .set('Cookie', catalogManagerCookie);
    expect(deleteEmpty.status).toBe(204);

    const sectorRes = await request(app)
      .post('/api/v1/admin/sectors')
      .set('Cookie', catalogManagerCookie)
      .send({ name: 'Mode' });
    const sectorId = sectorRes.body.data.id as string;

    const parentCat = await request(app)
      .post('/api/v1/admin/categories')
      .set('Cookie', catalogManagerCookie)
      .send({ sectorId, name: 'Vêtements' });
    const parentCatId = parentCat.body.data.id as string;

    const deleteSectorWithCat = await request(app)
      .delete(`/api/v1/admin/sectors/${sectorId}`)
      .set('Cookie', catalogManagerCookie);
    expect(deleteSectorWithCat.status).toBe(409);
    expect(deleteSectorWithCat.body.error.code).toBe('SECTOR_HAS_CATEGORIES');

    const childCat = await request(app)
      .post('/api/v1/admin/categories')
      .set('Cookie', catalogManagerCookie)
      .send({ sectorId, parentId: parentCatId, name: 'Chemises' });
    const childCatId = childCat.body.data.id as string;

    const deleteParentWithChild = await request(app)
      .delete(`/api/v1/admin/categories/${parentCatId}`)
      .set('Cookie', catalogManagerCookie);
    expect(deleteParentWithChild.status).toBe(409);
    expect(deleteParentWithChild.body.error.code).toBe('CATEGORY_HAS_CHILDREN');

    const product = await db.client.product.create({
      data: {
        categoryId: childCatId,
        type: ProductType.PHYSICAL,
        name: 'Chemise Dakar',
        slug: 'chemise-dakar',
      },
    });
    const variant = await db.client.productVariant.create({
      data: { productId: product.id, sku: 'CHM-DKR-01', priceXof: 15000 },
    });

    const deleteCatWithProduct = await request(app)
      .delete(`/api/v1/admin/categories/${childCatId}`)
      .set('Cookie', catalogManagerCookie);
    expect(deleteCatWithProduct.status).toBe(409);
    expect(deleteCatWithProduct.body.error.code).toBe('CATEGORY_HAS_PRODUCTS');

    const order = await db.client.order.create({
      data: {
        reference: 'V360-261211-100001',
        contactName: 'Client Test',
        contactEmail: 'client@example.sn',
        contactPhone: '+221770000000',
        subtotalXof: 15000,
        shippingFeeXof: 0,
        totalXof: 15000,
      },
    });
    await db.client.orderItem.create({
      data: {
        orderId: order.id,
        variantId: variant.id,
        productName: product.name,
        sku: variant.sku,
        type: ProductType.PHYSICAL,
        unitPriceXof: 15000,
        quantity: 1,
        lineTotalXof: 15000,
      },
    });

    const deleteOrderedCategory = await request(app)
      .delete(`/api/v1/admin/categories/${childCatId}`)
      .set('Cookie', catalogManagerCookie);
    expect(deleteOrderedCategory.status).toBe(409);
    expect(deleteOrderedCategory.body.error.code).toBe('CATEGORY_HAS_ORDERS');

    const deleteOrderedSector = await request(app)
      .delete(`/api/v1/admin/sectors/${sectorId}`)
      .set('Cookie', catalogManagerCookie);
    expect(deleteOrderedSector.status).toBe(409);
    expect(deleteOrderedSector.body.error.code).toBe('SECTOR_HAS_ORDERS');
  });

  it('gère les définitions d’attributs (ENUM avec options requises) et respecte les rôles RBAC', async () => {
    const forbiddenCustomer = await request(app)
      .get('/api/v1/admin/sectors')
      .set('Cookie', customerCookie);
    expect(forbiddenCustomer.status).toBe(403);

    const logisticsRead = await request(app)
      .get('/api/v1/admin/sectors')
      .set('Cookie', logisticsCookie);
    expect(logisticsRead.status).toBe(200);

    const logisticsWrite = await request(app)
      .post('/api/v1/admin/sectors')
      .set('Cookie', logisticsCookie)
      .send({ name: 'Refusé' });
    expect(logisticsWrite.status).toBe(403);

    const sector = await request(app)
      .post('/api/v1/admin/sectors')
      .set('Cookie', catalogManagerCookie)
      .send({ name: 'High-tech' });
    const cat = await request(app)
      .post('/api/v1/admin/categories')
      .set('Cookie', catalogManagerCookie)
      .send({ sectorId: sector.body.data.id, name: 'Smartphones' });
    const categoryId = cat.body.data.id as string;

    const invalidEnum = await request(app)
      .post('/api/v1/admin/attribute-definitions')
      .set('Cookie', catalogManagerCookie)
      .send({ categoryId, key: 'stockage', label: 'Stockage', type: 'ENUM' });
    expect(invalidEnum.status).toBe(400);

    const validEnum = await request(app)
      .post('/api/v1/admin/attribute-definitions')
      .set('Cookie', catalogManagerCookie)
      .send({
        categoryId,
        key: 'stockage',
        label: 'Stockage',
        type: 'ENUM',
        options: ['64 Go', '128 Go', '256 Go'],
        isFilterable: true,
        isRequired: true,
      });
    expect(validEnum.status).toBe(201);
    const attrId = validEnum.body.data.id as string;

    const dupKey = await request(app)
      .post('/api/v1/admin/attribute-definitions')
      .set('Cookie', catalogManagerCookie)
      .send({ categoryId, key: 'stockage', label: 'Doublon', type: 'TEXT' });
    expect(dupKey.status).toBe(409);

    const tree = await request(app).get('/api/v1/categories?sector=high-tech');
    expect(tree.status).toBe(200);
    expect(tree.body.data[0].attributes).toHaveLength(1);

    const delAttr = await request(app)
      .delete(`/api/v1/admin/attribute-definitions/${attrId}`)
      .set('Cookie', catalogManagerCookie);
    expect(delAttr.status).toBe(204);
  });
});
