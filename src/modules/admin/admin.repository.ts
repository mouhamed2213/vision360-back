import {
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  Prisma,
  Role,
  type PrismaClient,
} from '../../generated/prisma/client.js';
import { getPrisma } from '../../infrastructure/database/prisma.js';
import type { DbClient } from '../../infrastructure/database/transaction.js';
import type { UserRole } from '../../shared/permissions/permissions.js';

export class AdminRepository {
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

  async listUsersPaginated(
    params: {
      q?: string;
      role?: UserRole;
      isActive?: boolean;
      page: number;
      pageSize: number;
    },
    db?: DbClient,
  ) {
    const client = this.resolveDb(db);
    const where: Prisma.UserWhereInput = {
      ...(params.role ? { role: params.role as Role } : {}),
      ...(params.isActive !== undefined ? { isActive: params.isActive } : {}),
      ...(params.q
        ? {
            OR: [
              { email: { contains: params.q, mode: 'insensitive' } },
              { firstName: { contains: params.q, mode: 'insensitive' } },
              { lastName: { contains: params.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const skip = (params.page - 1) * params.pageSize;

    const [items, total] = await Promise.all([
      client.user.findMany({
        where,
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          phone: true,
          role: true,
          isActive: true,
          emailVerifiedAt: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: params.pageSize,
      }),
      client.user.count({ where }),
    ]);

    return { items, total };
  }

  async findUserById(id: string, db?: DbClient) {
    return this.resolveDb(db).user.findUnique({
      where: { id },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        isActive: true,
      },
    });
  }

  async updateUser(id: string, data: { role?: UserRole; isActive?: boolean }, db?: DbClient) {
    const client = this.resolveDb(db);
    if (data.isActive === false) {
      await client.refreshToken.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    return client.user.update({
      where: { id },
      data: {
        ...(data.role ? { role: data.role as Role } : {}),
        ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
      },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        phone: true,
        role: true,
        isActive: true,
        emailVerifiedAt: true,
        createdAt: true,
      },
    });
  }

  async getCatalogStats(db?: DbClient) {
    const client = this.resolveDb(db);
    const [activeSectors, activeCategories, activeProducts, lowStockVariants] = await Promise.all([
      client.sector.count({ where: { isActive: true } }),
      client.category.count({ where: { isActive: true } }),
      client.product.count({ where: { isActive: true } }),
      client.stockItem.count({ where: { onHand: { lte: 5 } } }),
    ]);
    return { activeSectors, activeCategories, activeProducts, lowStockVariants };
  }

  async getLogisticsStats(db?: DbClient) {
    const client = this.resolveDb(db);
    const [ordersToPrepare, ordersShipped, activeZones, lowStockVariants] = await Promise.all([
      client.order.count({
        where: { status: { in: [OrderStatus.CONFIRMED, OrderStatus.PROCESSING] } },
      }),
      client.order.count({ where: { status: OrderStatus.SHIPPED } }),
      client.deliveryZone.count({ where: { isActive: true } }),
      client.stockItem.count({ where: { onHand: { lte: 5 } } }),
    ]);
    return { ordersToPrepare, ordersShipped, activeZones, lowStockVariants };
  }

  async getFinanceStats(db?: DbClient) {
    const client = this.resolveDb(db);
    const [succeededAgg, pendingPayments, pendingCodPayments] = await Promise.all([
      client.payment.aggregate({
        where: { status: PaymentStatus.SUCCEEDED },
        _sum: { amountXof: true },
        _count: { id: true },
      }),
      client.payment.count({ where: { status: PaymentStatus.PENDING } }),
      client.payment.count({
        where: {
          method: PaymentMethod.CASH_ON_DELIVERY,
          status: PaymentStatus.PENDING,
        },
      }),
    ]);
    return {
      collectedRevenueXof: succeededAgg._sum.amountXof ?? 0,
      succeededPaymentsCount: succeededAgg._count.id,
      pendingPaymentsCount: pendingPayments,
      pendingCodCount: pendingCodPayments,
    };
  }

  async getUsersStats(db?: DbClient) {
    const client = this.resolveDb(db);
    const [totalUsers, activeUsers] = await Promise.all([
      client.user.count(),
      client.user.count({ where: { isActive: true } }),
    ]);
    return { totalUsers, activeUsers };
  }
}
