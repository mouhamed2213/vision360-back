import {
  OrderStatus,
  Prisma,
  ProductType,
  StockMovementReason,
  type PrismaClient,
} from '../../generated/prisma/client.js';
import { getPrisma } from '../../infrastructure/database/prisma.js';
import type { DbClient } from '../../infrastructure/database/transaction.js';

export type MovementReason = 'RECEIPT' | 'ADJUSTMENT' | 'SALE' | 'CANCELLATION';

export class InventoryRepository {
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

  async findVariantWithProduct(variantId: string, db?: DbClient) {
    return this.resolveDb(db).productVariant.findUnique({
      where: { id: variantId },
      include: {
        product: { select: { id: true, name: true, type: true } },
        stock: true,
      },
    });
  }

  async ensureStockItem(variantId: string, db?: DbClient): Promise<void> {
    await this.resolveDb(db).stockItem.upsert({
      where: { variantId },
      update: {},
      create: { variantId, onHand: 0, reserved: 0 },
    });
  }

  async reserveAtomic(variantId: string, quantity: number, db?: DbClient): Promise<boolean> {
    const affected = await this.resolveDb(db).$executeRaw`
      UPDATE "StockItem"
      SET "reserved" = "reserved" + ${quantity}, "updatedAt" = NOW()
      WHERE "variantId" = ${variantId}
        AND "onHand" - "reserved" >= ${quantity}
    `;
    return affected === 1;
  }

  async releaseAtomic(variantId: string, quantity: number, db?: DbClient): Promise<boolean> {
    const affected = await this.resolveDb(db).$executeRaw`
      UPDATE "StockItem"
      SET "reserved" = "reserved" - ${quantity}, "updatedAt" = NOW()
      WHERE "variantId" = ${variantId}
        AND "reserved" >= ${quantity}
    `;
    return affected === 1;
  }

  async commitSaleAtomic(variantId: string, quantity: number, db?: DbClient): Promise<boolean> {
    const affected = await this.resolveDb(db).$executeRaw`
      UPDATE "StockItem"
      SET "onHand" = "onHand" - ${quantity},
          "reserved" = "reserved" - ${quantity},
          "updatedAt" = NOW()
      WHERE "variantId" = ${variantId}
        AND "onHand" >= ${quantity}
        AND "reserved" >= ${quantity}
    `;
    return affected === 1;
  }

  async adjustOnHandAtomic(variantId: string, delta: number, db?: DbClient): Promise<boolean> {
    const affected = await this.resolveDb(db).$executeRaw`
      UPDATE "StockItem"
      SET "onHand" = "onHand" + ${delta}, "updatedAt" = NOW()
      WHERE "variantId" = ${variantId}
        AND "onHand" + ${delta} >= "reserved"
        AND "onHand" + ${delta} >= 0
    `;
    return affected === 1;
  }

  async createMovement(
    data: {
      variantId: string;
      delta: number;
      reason: MovementReason;
      orderId?: string | null;
      actorId?: string | null;
      note?: string | null;
    },
    db?: DbClient,
  ) {
    return this.resolveDb(db).stockMovement.create({
      data: {
        variantId: data.variantId,
        delta: data.delta,
        reason: data.reason as StockMovementReason,
        orderId: data.orderId ?? null,
        actorId: data.actorId ?? null,
        note: data.note ?? null,
      },
    });
  }

  async findStockItem(variantId: string, db?: DbClient) {
    return this.resolveDb(db).stockItem.findUnique({ where: { variantId } });
  }

  async listStockItems(
    params: { q?: string; lowStockOnly?: boolean; page: number; pageSize: number },
    db?: DbClient,
  ) {
    const client = this.resolveDb(db);
    const where: Prisma.StockItemWhereInput = {
      variant: {
        product: { type: ProductType.PHYSICAL },
        ...(params.q
          ? {
              OR: [
                { sku: { contains: params.q, mode: 'insensitive' } },
                { label: { contains: params.q, mode: 'insensitive' } },
                { product: { name: { contains: params.q, mode: 'insensitive' } } },
              ],
            }
          : {}),
      },
    };

    const allRows = await client.stockItem.findMany({
      where,
      include: {
        variant: {
          select: {
            id: true,
            sku: true,
            label: true,
            priceXof: true,
            isActive: true,
            product: {
              select: { id: true, name: true, slug: true, isActive: true },
            },
          },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });

    const enriched = allRows.map((row) => ({
      variantId: row.variantId,
      onHand: row.onHand,
      reserved: row.reserved,
      available: row.onHand - row.reserved,
      updatedAt: row.updatedAt,
      variant: row.variant,
    }));

    const filtered = params.lowStockOnly ? enriched.filter((r) => r.available <= 5) : enriched;
    const skip = (params.page - 1) * params.pageSize;

    return {
      items: filtered.slice(skip, skip + params.pageSize),
      total: filtered.length,
    };
  }

  async listMovements(
    params: { variantId?: string; page: number; pageSize: number },
    db?: DbClient,
  ) {
    const client = this.resolveDb(db);
    const where: Prisma.StockMovementWhereInput = params.variantId
      ? { variantId: params.variantId }
      : {};
    const skip = (params.page - 1) * params.pageSize;

    const [items, total] = await Promise.all([
      client.stockMovement.findMany({
        where,
        include: {
          variant: {
            select: {
              id: true,
              sku: true,
              label: true,
              product: { select: { id: true, name: true } },
            },
          },
          actor: { select: { id: true, email: true, firstName: true, lastName: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: params.pageSize,
      }),
      client.stockMovement.count({ where }),
    ]);

    return { items, total };
  }

  async findExpiredPendingOrders(now: Date, db?: DbClient) {
    return this.resolveDb(db).order.findMany({
      where: {
        status: OrderStatus.PENDING_PAYMENT,
        expiresAt: { lte: now },
      },
      include: {
        items: {
          where: { type: ProductType.PHYSICAL },
          select: { variantId: true, quantity: true },
        },
      },
    });
  }

  async transitionOrderPendingToExpired(orderId: string, db?: DbClient): Promise<boolean> {
    const result = await this.resolveDb(db).order.updateMany({
      where: { id: orderId, status: OrderStatus.PENDING_PAYMENT },
      data: { status: OrderStatus.EXPIRED },
    });
    return result.count === 1;
  }
}
