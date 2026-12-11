import type { PrismaClient } from '../../generated/prisma/client.js';
import { getPrisma } from '../../infrastructure/database/prisma.js';
import type { DbClient } from '../../infrastructure/database/transaction.js';

export class AccountRepository {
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

  async findUserById(userId: string, db?: DbClient) {
    return this.resolveDb(db).user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        phone: true,
        role: true,
        emailVerifiedAt: true,
        isActive: true,
        createdAt: true,
      },
    });
  }

  async updateUserProfile(
    userId: string,
    data: { firstName?: string; lastName?: string; phone?: string | null },
    db?: DbClient,
  ) {
    return this.resolveDb(db).user.update({
      where: { id: userId },
      data,
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        phone: true,
        role: true,
        emailVerifiedAt: true,
        isActive: true,
        createdAt: true,
      },
    });
  }

  async anonymizeAndDeactivateUser(userId: string, db?: DbClient) {
    const client = this.resolveDb(db);
    await client.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await client.address.deleteMany({ where: { userId } });
    await client.cart.deleteMany({ where: { userId } });
    return client.user.update({
      where: { id: userId },
      data: {
        email: `deleted-${userId}@deleted.vision360.local`,
        passwordHash: '!ACCOUNT_DELETED!',
        firstName: 'Compte',
        lastName: 'Supprimé',
        phone: null,
        isActive: false,
      },
      select: { id: true, isActive: true },
    });
  }

  async findActiveZoneById(zoneId: string, db?: DbClient) {
    return this.resolveDb(db).deliveryZone.findFirst({
      where: { id: zoneId, isActive: true },
    });
  }

  async listAddresses(userId: string, db?: DbClient) {
    return this.resolveDb(db).address.findMany({
      where: { userId },
      include: {
        zone: {
          select: { id: true, name: true, feeXof: true },
        },
      },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
    });
  }

  async findAddressById(id: string, db?: DbClient) {
    return this.resolveDb(db).address.findUnique({
      where: { id },
      include: {
        zone: {
          select: { id: true, name: true, feeXof: true },
        },
      },
    });
  }

  async clearDefaultAddresses(userId: string, db?: DbClient) {
    return this.resolveDb(db).address.updateMany({
      where: { userId, isDefault: true },
      data: { isDefault: false },
    });
  }

  async createAddress(
    data: {
      userId: string;
      zoneId: string;
      recipient: string;
      phone: string;
      line: string;
      landmark: string | null;
      isDefault: boolean;
    },
    db?: DbClient,
  ) {
    return this.resolveDb(db).address.create({
      data,
      include: {
        zone: {
          select: { id: true, name: true, feeXof: true },
        },
      },
    });
  }

  async updateAddress(
    id: string,
    data: {
      zoneId?: string;
      recipient?: string;
      phone?: string;
      line?: string;
      landmark?: string | null;
      isDefault?: boolean;
    },
    db?: DbClient,
  ) {
    return this.resolveDb(db).address.update({
      where: { id },
      data,
      include: {
        zone: {
          select: { id: true, name: true, feeXof: true },
        },
      },
    });
  }

  async deleteAddress(id: string, db?: DbClient) {
    return this.resolveDb(db).address.delete({ where: { id } });
  }

  async listUserOrders(userId: string, page: number, pageSize: number, db?: DbClient) {
    const client = this.resolveDb(db);
    const skip = (page - 1) * pageSize;

    const [items, total] = await Promise.all([
      client.order.findMany({
        where: { userId },
        include: {
          zone: { select: { id: true, name: true, feeXof: true } },
          payments: {
            select: { id: true, method: true, status: true, paidAt: true },
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
          _count: { select: { items: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: pageSize,
      }),
      client.order.count({ where: { userId } }),
    ]);

    return { items, total };
  }

  async findUserOrderByReference(userId: string, reference: string, db?: DbClient) {
    return this.resolveDb(db).order.findFirst({
      where: { userId, reference },
      include: {
        zone: { select: { id: true, name: true, feeXof: true } },
        shipment: true,
        payments: {
          select: {
            id: true,
            method: true,
            status: true,
            amountXof: true,
            paidAt: true,
            createdAt: true,
          },
          orderBy: { createdAt: 'desc' },
        },
        items: {
          include: {
            variant: {
              select: {
                digitalAsset: {
                  select: { fileName: true, storageRef: true },
                },
              },
            },
            downloadTokens: {
              select: {
                id: true,
                expiresAt: true,
                downloadsLeft: true,
                createdAt: true,
              },
              orderBy: { createdAt: 'desc' },
              take: 1,
            },
          },
        },
      },
    });
  }

  async decrementDownloadTokenById(tokenId: string, now: Date, db?: DbClient): Promise<boolean> {
    const updated = await this.resolveDb(db).downloadToken.updateMany({
      where: {
        id: tokenId,
        downloadsLeft: { gt: 0 },
        expiresAt: { gt: now },
      },
      data: {
        downloadsLeft: { decrement: 1 },
      },
    });
    return updated.count === 1;
  }
}
