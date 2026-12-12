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

  async getSalesLast7Days(db?: DbClient) {
    const client = this.resolveDb(db);
    const now = new Date();
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - 6);

    const orders = await client.order.findMany({
      where: {
        createdAt: { gte: start },
        status: { notIn: [OrderStatus.CANCELLED, OrderStatus.EXPIRED] },
      },
      select: { createdAt: true, totalXof: true },
    });

    const dayLabels = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];
    const buckets: Array<{ date: string; label: string; revenueXof: number; ordersCount: number }> =
      [];

    for (let i = 0; i < 7; i += 1) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      const isoDate = d.toISOString().slice(0, 10);
      buckets.push({
        date: isoDate,
        label: dayLabels[d.getDay()] ?? isoDate,
        revenueXof: 0,
        ordersCount: 0,
      });
    }

    const byDate = new Map(buckets.map((b) => [b.date, b]));
    for (const order of orders) {
      const key = order.createdAt.toISOString().slice(0, 10);
      const bucket = byDate.get(key);
      if (bucket) {
        bucket.revenueXof += order.totalXof;
        bucket.ordersCount += 1;
      }
    }

    return buckets;
  }

  async getSalesBySector(db?: DbClient) {
    const client = this.resolveDb(db);
    const items = await client.orderItem.findMany({
      where: {
        order: {
          status: { notIn: [OrderStatus.CANCELLED, OrderStatus.EXPIRED] },
        },
      },
      select: {
        lineTotalXof: true,
        quantity: true,
        variant: {
          select: {
            product: {
              select: {
                category: {
                  select: {
                    sector: { select: { name: true } },
                  },
                },
              },
            },
          },
        },
      },
      take: 500,
    });

    const map = new Map<string, { sectorName: string; revenueXof: number; unitsSold: number }>();
    for (const item of items) {
      const sectorName = item.variant.product.category.sector.name;
      const entry = map.get(sectorName) ?? { sectorName, revenueXof: 0, unitsSold: 0 };
      entry.revenueXof += item.lineTotalXof;
      entry.unitsSold += item.quantity;
      map.set(sectorName, entry);
    }

    return Array.from(map.values())
      .sort((a, b) => b.revenueXof - a.revenueXof)
      .slice(0, 5);
  }

  async getTopProducts(db?: DbClient) {
    const client = this.resolveDb(db);
    const grouped = await client.orderItem.groupBy({
      by: ['productName'],
      where: {
        order: {
          status: { notIn: [OrderStatus.CANCELLED, OrderStatus.EXPIRED] },
        },
      },
      _sum: { quantity: true, lineTotalXof: true },
      orderBy: { _sum: { lineTotalXof: 'desc' } },
      take: 5,
    });

    return grouped.map((row) => ({
      productName: row.productName,
      unitsSold: row._sum.quantity ?? 0,
      revenueXof: row._sum.lineTotalXof ?? 0,
    }));
  }

  async getRecentOrders(db?: DbClient) {
    const client = this.resolveDb(db);
    return client.order.findMany({
      select: {
        id: true,
        reference: true,
        contactName: true,
        status: true,
        totalXof: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 6,
    });
  }

  async getLowStockItems(db?: DbClient) {
    const client = this.resolveDb(db);
    const items = await client.stockItem.findMany({
      where: { onHand: { lte: 5 } },
      include: {
        variant: {
          select: {
            sku: true,
            label: true,
            product: { select: { name: true } },
          },
        },
      },
      orderBy: { onHand: 'asc' },
      take: 5,
    });

    return items.map((item) => ({
      variantId: item.variantId,
      sku: item.variant.sku,
      label: item.variant.label,
      productName: item.variant.product.name,
      onHand: item.onHand,
      reserved: item.reserved,
    }));
  }
}
