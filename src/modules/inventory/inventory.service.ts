import { runInTransaction, type DbClient } from '../../infrastructure/database/transaction.js';
import { AppError } from '../../shared/errors/app-error.js';
import type { AuditRepository } from '../audit/audit.repository.js';
import type { InventoryRepository } from './inventory.repository.js';
import type {
  MovementsQuery,
  StockAdjustmentInput,
  StockListQuery,
  StockReceiptInput,
} from './inventory.validators.js';

export interface InventoryServiceDeps {
  inventoryRepository: InventoryRepository;
  auditRepository: AuditRepository;
}

export class InventoryService {
  private readonly inventoryRepo: InventoryRepository;
  private readonly auditRepo: AuditRepository;

  constructor(deps: InventoryServiceDeps) {
    this.inventoryRepo = deps.inventoryRepository;
    this.auditRepo = deps.auditRepository;
  }

  async reserveStock(variantId: string, quantity: number, db?: DbClient): Promise<void> {
    if (quantity <= 0) {
      throw AppError.validation([
        { path: 'quantity', message: 'La quantité à réserver doit être supérieure à 0.' },
      ]);
    }

    const reserved = await this.inventoryRepo.reserveAtomic(variantId, quantity, db);
    if (!reserved) {
      throw AppError.conflict(
        'STOCK_INSUFFICIENT',
        'Stock disponible insuffisant pour cette variante.',
      );
    }
  }

  async releaseStock(variantId: string, quantity: number, db?: DbClient): Promise<void> {
    if (quantity <= 0) {
      return;
    }
    await this.inventoryRepo.releaseAtomic(variantId, quantity, db);
  }

  async commitSale(
    variantId: string,
    quantity: number,
    orderId: string,
    db?: DbClient,
  ): Promise<void> {
    const committed = await this.inventoryRepo.commitSaleAtomic(variantId, quantity, db);
    if (!committed) {
      throw AppError.conflict(
        'STOCK_COMMIT_FAILED',
        'Impossible de confirmer la sortie de stock pour cette commande.',
      );
    }

    await this.inventoryRepo.createMovement(
      {
        variantId,
        delta: -quantity,
        reason: 'SALE',
        orderId,
        note: 'Sortie de stock après confirmation de paiement',
      },
      db,
    );
  }

  async receiveStock(input: StockReceiptInput, actorId: string) {
    const variant = await this.inventoryRepo.findVariantWithProduct(input.variantId);
    if (!variant) {
      throw AppError.notFound('Variante introuvable.');
    }
    if (variant.product.type !== 'PHYSICAL') {
      throw AppError.conflict(
        'DIGITAL_NO_STOCK',
        'Les produits numériques ne gèrent pas de stock physique.',
      );
    }

    return runInTransaction(
      async (tx) => {
        await this.inventoryRepo.ensureStockItem(input.variantId, tx);
        await this.inventoryRepo.adjustOnHandAtomic(input.variantId, input.quantity, tx);

        await this.inventoryRepo.createMovement(
          {
            variantId: input.variantId,
            delta: input.quantity,
            reason: 'RECEIPT',
            actorId,
            note: input.note ?? 'Réception de stock',
          },
          tx,
        );

        await this.auditRepo.create(
          {
            actorId,
            action: 'STOCK_RECEIPT',
            entity: 'StockItem',
            entityId: input.variantId,
            meta: { delta: input.quantity, sku: variant.sku },
          },
          tx,
        );

        const updated = await this.inventoryRepo.findStockItem(input.variantId, tx);
        return {
          variantId: input.variantId,
          onHand: updated?.onHand ?? 0,
          reserved: updated?.reserved ?? 0,
          available: (updated?.onHand ?? 0) - (updated?.reserved ?? 0),
        };
      },
      { prisma: this.inventoryRepo.getPrismaClient() },
    );
  }

  async adjustStock(input: StockAdjustmentInput, actorId: string) {
    const variant = await this.inventoryRepo.findVariantWithProduct(input.variantId);
    if (!variant) {
      throw AppError.notFound('Variante introuvable.');
    }
    if (variant.product.type !== 'PHYSICAL') {
      throw AppError.conflict(
        'DIGITAL_NO_STOCK',
        'Les produits numériques ne gèrent pas de stock physique.',
      );
    }

    return runInTransaction(
      async (tx) => {
        await this.inventoryRepo.ensureStockItem(input.variantId, tx);
        const ok = await this.inventoryRepo.adjustOnHandAtomic(input.variantId, input.delta, tx);
        if (!ok) {
          throw AppError.conflict(
            'STOCK_BELOW_RESERVED',
            'Impossible d’abaisser le stock physique en dessous du stock réservé ou de zéro.',
          );
        }

        await this.inventoryRepo.createMovement(
          {
            variantId: input.variantId,
            delta: input.delta,
            reason: 'ADJUSTMENT',
            actorId,
            note: input.note,
          },
          tx,
        );

        await this.auditRepo.create(
          {
            actorId,
            action: 'STOCK_ADJUSTMENT',
            entity: 'StockItem',
            entityId: input.variantId,
            meta: { delta: input.delta, note: input.note, sku: variant.sku },
          },
          tx,
        );

        const updated = await this.inventoryRepo.findStockItem(input.variantId, tx);
        return {
          variantId: input.variantId,
          onHand: updated?.onHand ?? 0,
          reserved: updated?.reserved ?? 0,
          available: (updated?.onHand ?? 0) - (updated?.reserved ?? 0),
        };
      },
      { prisma: this.inventoryRepo.getPrismaClient() },
    );
  }

  async expirePendingReservations(now = new Date()): Promise<{ expiredOrderIds: string[] }> {
    const expiredOrders = await this.inventoryRepo.findExpiredPendingOrders(now);
    const expiredOrderIds: string[] = [];

    for (const order of expiredOrders) {
      await runInTransaction(
        async (tx) => {
          const transitioned = await this.inventoryRepo.transitionOrderPendingToExpired(
            order.id,
            tx,
          );
          if (!transitioned) {
            return;
          }

          for (const item of order.items) {
            await this.inventoryRepo.releaseAtomic(item.variantId, item.quantity, tx);
          }

          await this.auditRepo.create(
            {
              actorId: null,
              action: 'ORDER_EXPIRED',
              entity: 'Order',
              entityId: order.id,
              meta: { reference: order.reference, releasedLines: order.items.length },
            },
            tx,
          );

          expiredOrderIds.push(order.id);
        },
        { prisma: this.inventoryRepo.getPrismaClient() },
      );
    }

    return { expiredOrderIds };
  }

  async listStock(query: StockListQuery) {
    const { items, total } = await this.inventoryRepo.listStockItems({
      ...(query.q ? { q: query.q } : {}),
      ...(query.lowStockOnly !== undefined ? { lowStockOnly: query.lowStockOnly === 'true' } : {}),
      page: query.page,
      pageSize: query.pageSize,
    });

    return {
      data: items,
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
      },
    };
  }

  async listMovements(query: MovementsQuery) {
    const { items, total } = await this.inventoryRepo.listMovements({
      ...(query.variantId ? { variantId: query.variantId } : {}),
      page: query.page,
      pageSize: query.pageSize,
    });

    return {
      data: items,
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
      },
    };
  }
}
