import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { PrismaClient } from '../../generated/prisma/client.js';

export interface PrismaDatabase {
  client: PrismaClient;
  disconnect: () => Promise<void>;
}

export function createPrismaDatabase(connectionString?: string): PrismaDatabase {
  const url = connectionString ?? process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL est requise pour initialiser le client Prisma.');
  }

  const pool = new Pool({ connectionString: url });
  const adapter = new PrismaPg(pool);
  const client = new PrismaClient({ adapter });

  return {
    client,
    disconnect: async () => {
      await client.$disconnect();
      await pool.end();
    },
  };
}

let singleton: PrismaDatabase | undefined;

export function getPrisma(): PrismaClient {
  if (!singleton) {
    singleton = createPrismaDatabase();
  }
  return singleton.client;
}

export async function disconnectPrisma(): Promise<void> {
  if (singleton) {
    const current = singleton;
    singleton = undefined;
    await current.disconnect();
  }
}
