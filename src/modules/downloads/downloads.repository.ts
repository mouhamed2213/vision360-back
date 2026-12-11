import type { PrismaClient } from '../../generated/prisma/client.js';
import { getPrisma } from '../../infrastructure/database/prisma.js';
import type { DbClient } from '../../infrastructure/database/transaction.js';

export class DownloadsRepository {
  private readonly injectedClient: PrismaClient | undefined;

  constructor(prisma?: PrismaClient) {
    this.injectedClient = prisma;
  }

  getPrismaClient(): PrismaClient {
    return this.injectedClient ?? getPrisma();
  }

  private resolveDb(db?: DbClient): DbClient {
    return db ?? this.getPrismaClient();
  }

  async createToken(
    data: {
      orderItemId: string;
      tokenHash: string;
      expiresAt: Date;
      downloadsLeft: number;
    },
    db?: DbClient,
  ) {
    return this.resolveDb(db).downloadToken.create({ data });
  }

  async findByTokenHash(tokenHash: string, db?: DbClient) {
    return this.resolveDb(db).downloadToken.findUnique({
      where: { tokenHash },
      include: {
        orderItem: {
          include: {
            variant: {
              include: { digitalAsset: true },
            },
          },
        },
      },
    });
  }

  async decrementDownloadAtomic(id: string, now: Date, db?: DbClient): Promise<boolean> {
    const affected = await this.resolveDb(db).$executeRaw`
      UPDATE "DownloadToken"
      SET "downloadsLeft" = "downloadsLeft" - 1
      WHERE "id" = ${id}
        AND "downloadsLeft" > 0
        AND "expiresAt" > ${now}
    `;
    return affected === 1;
  }
}
