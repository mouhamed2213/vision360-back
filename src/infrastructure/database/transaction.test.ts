import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createPrismaDatabase, type PrismaDatabase } from './prisma.js';
import { runInTransaction } from './transaction.js';

const testDatabaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;

describe('runInTransaction', () => {
  let db: PrismaDatabase;

  beforeAll(() => {
    if (!testDatabaseUrl) {
      throw new Error('DATABASE_URL ou TEST_DATABASE_URL est requise pour les tests DB.');
    }
    db = createPrismaDatabase(testDatabaseUrl);
  });

  beforeEach(async () => {
    await db.client.$executeRawUnsafe('TRUNCATE TABLE "DeliveryZone" RESTART IDENTITY CASCADE;');
  });

  afterAll(async () => {
    await db.disconnect();
  });

  it('valide les écritures lorsque la transaction réussit', async () => {
    const zone = await runInTransaction(
      (tx) =>
        tx.deliveryZone.create({
          data: { name: 'Dakar Plateau', feeXof: 1500 },
        }),
      { prisma: db.client },
    );

    const found = await db.client.deliveryZone.findUnique({ where: { id: zone.id } });
    expect(found?.name).toBe('Dakar Plateau');
  });

  it('annule toutes les écritures si une erreur survient dans la transaction', async () => {
    await expect(
      runInTransaction(
        async (tx) => {
          await tx.deliveryZone.create({
            data: { name: 'Pikine', feeXof: 2000 },
          });
          throw new Error('Échec volontaire pour tester le rollback');
        },
        { prisma: db.client },
      ),
    ).rejects.toThrow(/rollback/);

    const count = await db.client.deliveryZone.count();
    expect(count).toBe(0);
  });
});
