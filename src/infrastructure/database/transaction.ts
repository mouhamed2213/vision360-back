import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import { getPrisma } from './prisma.js';

export type DbClient = PrismaClient | Prisma.TransactionClient;

export interface TransactionOptions {
  prisma?: PrismaClient;
  maxWait?: number;
  timeout?: number;
}

export async function runInTransaction<T>(
  operation: (tx: Prisma.TransactionClient) => Promise<T>,
  options: TransactionOptions = {},
): Promise<T> {
  const client = options.prisma ?? getPrisma();
  const txOptions: { maxWait?: number; timeout?: number } = {};

  if (options.maxWait !== undefined) {
    txOptions.maxWait = options.maxWait;
  }
  if (options.timeout !== undefined) {
    txOptions.timeout = options.timeout;
  }

  return client.$transaction((tx) => operation(tx), txOptions);
}
