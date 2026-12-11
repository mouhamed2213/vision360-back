import 'dotenv/config';
import argon2 from 'argon2';
import { fileURLToPath } from 'node:url';
import { Role, type PrismaClient } from '../src/generated/prisma/client.js';
import { createPrismaDatabase } from '../src/infrastructure/database/prisma.js';

interface SeedSector {
  name: string;
  slug: string;
  position: number;
  categories: Array<{ name: string; slug: string; position: number }>;
}

const INITIAL_SECTORS: SeedSector[] = [
  {
    name: 'Mode',
    slug: 'mode',
    position: 1,
    categories: [
      { name: 'Vêtements', slug: 'vetements', position: 1 },
      { name: 'Chaussures', slug: 'chaussures', position: 2 },
      { name: 'Accessoires', slug: 'accessoires', position: 3 },
    ],
  },
  {
    name: 'Maison',
    slug: 'maison',
    position: 2,
    categories: [
      { name: 'Décoration', slug: 'decoration', position: 1 },
      { name: 'Cuisine', slug: 'cuisine', position: 2 },
      { name: 'Linge de maison', slug: 'linge-de-maison', position: 3 },
    ],
  },
  {
    name: 'High-tech',
    slug: 'high-tech',
    position: 3,
    categories: [
      { name: 'Smartphones', slug: 'smartphones', position: 1 },
      { name: 'Informatique', slug: 'informatique', position: 2 },
      { name: 'Audio & accessoires', slug: 'audio-accessoires', position: 3 },
    ],
  },
  {
    name: 'Alimentation',
    slug: 'alimentation',
    position: 4,
    categories: [
      { name: 'Épicerie', slug: 'epicerie', position: 1 },
      { name: 'Boissons', slug: 'boissons', position: 2 },
      { name: 'Produits locaux', slug: 'produits-locaux', position: 3 },
    ],
  },
];

export interface SeedOptions {
  adminEmail: string;
  adminPassword: string;
}

export async function runSeed(prisma: PrismaClient, options: SeedOptions): Promise<void> {
  for (const sectorData of INITIAL_SECTORS) {
    const sector = await prisma.sector.upsert({
      where: { slug: sectorData.slug },
      update: {},
      create: {
        name: sectorData.name,
        slug: sectorData.slug,
        position: sectorData.position,
        isActive: true,
      },
    });

    for (const categoryData of sectorData.categories) {
      await prisma.category.upsert({
        where: {
          sectorId_slug: {
            sectorId: sector.id,
            slug: categoryData.slug,
          },
        },
        update: {},
        create: {
          sectorId: sector.id,
          name: categoryData.name,
          slug: categoryData.slug,
          position: categoryData.position,
          isActive: true,
        },
      });
    }
  }

  await prisma.deliveryZone.upsert({
    where: { name: 'Dakar' },
    update: {},
    create: {
      name: 'Dakar',
      feeXof: 0,
      isActive: true,
    },
  });

  const existingAdmin = await prisma.user.findUnique({
    where: { email: options.adminEmail },
  });

  if (!existingAdmin) {
    const passwordHash = await argon2.hash(options.adminPassword, {
      type: argon2.argon2id,
    });

    await prisma.user.create({
      data: {
        email: options.adminEmail,
        passwordHash,
        firstName: 'Super',
        lastName: 'Admin',
        role: Role.SUPER_ADMIN,
        emailVerifiedAt: new Date(),
        isActive: true,
      },
    });
  }
}

async function main(): Promise<void> {
  const adminEmail = process.env.SEED_ADMIN_EMAIL;
  const adminPassword = process.env.SEED_ADMIN_PASSWORD;

  if (!adminEmail || !adminPassword) {
    throw new Error('SEED_ADMIN_EMAIL et SEED_ADMIN_PASSWORD sont requis pour le seed.');
  }

  const db = createPrismaDatabase();
  try {
    await runSeed(db.client, { adminEmail, adminPassword });
    console.log('Seed Vision 360 exécuté avec succès.');
  } finally {
    await db.disconnect();
  }
}

const isDirectExecution = process.argv[1] === fileURLToPath(import.meta.url);
if (isDirectExecution) {
  main().catch((error: unknown) => {
    console.error('Échec du seed Vision 360 :', error);
    process.exit(1);
  });
}
