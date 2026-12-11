import { randomBytes } from 'node:crypto';
import { runInTransaction } from '../../infrastructure/database/transaction.js';
import { AppError } from '../../shared/errors/app-error.js';
import { generateOpaqueToken, hashToken } from '../../shared/utils/crypto.js';
import type { AuditRepository } from '../audit/audit.repository.js';
import type { CartRepository } from '../cart/cart.repository.js';
import type { CartOwner } from '../cart/cart.service.js';
import type { InventoryService } from '../inventory/inventory.service.js';
import type { ShippingRepository } from '../shipping/shipping.repository.js';
import {
  canTransitionOrderStatus,
  shouldReleaseStockOnCancel,
  type OrderStatusValue,
} from './order-status.js';
import type { OrderDetailRecord, OrdersRepository } from './orders.repository.js';
import type { AdminOrdersQuery, CreateOrderInput } from './orders.validators.js';

const RESERVATION_TTL_MS = 15 * 60 * 1000;
const REFERENCE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateOrderReference(now = new Date()): string {
  const yy = String(now.getUTCFullYear()).slice(-2);
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(now.getUTCDate()).padStart(2, '0');
  const bytes = randomBytes(6);
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += REFERENCE_ALPHABET[(bytes[i] ?? 0) % REFERENCE_ALPHABET.length];
  }
  return `V360-${yy}${mm}${dd}-${suffix}`;
}

function sanitizeOrder(order: OrderDetailRecord) {
  const { guestAccessTokenHash: _hidden, ...publicOrder } = order;
  void _hidden;
  return publicOrder;
}

export interface OrdersServiceDeps {
  ordersRepository: OrdersRepository;
  cartRepository: CartRepository;
  shippingRepository: ShippingRepository;
  inventoryService: InventoryService;
  auditRepository: AuditRepository;
  isPaymentMethodEnabled?: (
    method: 'WAVE' | 'ORANGE_MONEY' | 'CASH_ON_DELIVERY',
  ) => Promise<boolean>;
}

export class OrdersService {
  private readonly ordersRepo: OrdersRepository;
  private readonly cartRepo: CartRepository;
  private readonly shippingRepo: ShippingRepository;
  private readonly inventoryService: InventoryService;
  private readonly auditRepo: AuditRepository;
  private readonly isPaymentMethodEnabled:
    ((method: 'WAVE' | 'ORANGE_MONEY' | 'CASH_ON_DELIVERY') => Promise<boolean>) | undefined;

  constructor(deps: OrdersServiceDeps) {
    this.ordersRepo = deps.ordersRepository;
    this.cartRepo = deps.cartRepository;
    this.shippingRepo = deps.shippingRepository;
    this.inventoryService = deps.inventoryService;
    this.auditRepo = deps.auditRepository;
    this.isPaymentMethodEnabled = deps.isPaymentMethodEnabled;
  }

  async createOrder(owner: CartOwner, input: CreateOrderInput) {
    if (this.isPaymentMethodEnabled) {
      const enabled = await this.isPaymentMethodEnabled(input.paymentMethod);
      if (!enabled) {
        throw AppError.conflict(
          'PAYMENT_METHOD_DISABLED',
          'Ce moyen de paiement est actuellement désactivé.',
        );
      }
    }
    const cart = owner.userId
      ? await this.cartRepo.findByUserId(owner.userId)
      : owner.guestToken
        ? await this.cartRepo.findByGuestToken(owner.guestToken)
        : null;

    if (!cart || cart.items.length === 0) {
      throw new AppError(400, 'CART_EMPTY', 'Votre panier est vide.');
    }

    const requiresShipping = cart.items.some((item) => item.variant.product.requiresShipping);

    if (!requiresShipping && input.paymentMethod === 'CASH_ON_DELIVERY') {
      throw new AppError(
        400,
        'COD_NOT_AVAILABLE_FOR_DIGITAL',
        'Le paiement à la livraison n’est pas disponible pour une commande uniquement numérique.',
      );
    }

    let shippingFeeXof = 0;
    let zoneId: string | null = null;
    let shippingAddress: Record<string, unknown> | null = null;

    if (requiresShipping) {
      if (!input.zoneId || !input.shippingAddress) {
        throw AppError.validation([
          {
            path: 'body.zoneId',
            message: 'La zone et l’adresse de livraison sont requises pour les articles physiques.',
          },
        ]);
      }

      const zone = await this.shippingRepo.findZoneById(input.zoneId);
      if (!zone || !zone.isActive) {
        throw AppError.notFound('Zone de livraison introuvable ou inactive.');
      }

      zoneId = zone.id;
      shippingFeeXof = zone.feeXof;
      shippingAddress = {
        line: input.shippingAddress.line,
        ...(input.shippingAddress.landmark ? { landmark: input.shippingAddress.landmark } : {}),
        recipient: input.shippingAddress.recipient ?? input.contactName,
      };
    }

    const isGuest = !owner.userId;
    const rawGuestToken = isGuest ? generateOpaqueToken(24) : undefined;
    const guestAccessTokenHash = rawGuestToken ? hashToken(rawGuestToken) : null;
    const initialStatus: OrderStatusValue =
      input.paymentMethod === 'CASH_ON_DELIVERY' ? 'CONFIRMED' : 'PENDING_PAYMENT';
    const expiresAt =
      initialStatus === 'PENDING_PAYMENT' ? new Date(Date.now() + RESERVATION_TTL_MS) : null;

    const order = await runInTransaction(
      async (tx) => {
        const snapshotItems = [];
        let subtotalXof = 0;

        for (const line of cart.items) {
          const variant = line.variant;
          if (
            !variant.isActive ||
            !variant.product.isActive ||
            !variant.product.category.isActive ||
            !variant.product.category.sector.isActive
          ) {
            throw AppError.conflict(
              'PRODUCT_UNAVAILABLE',
              `L’article « ${variant.product.name} » n’est plus disponible.`,
            );
          }

          if (variant.product.type === 'PHYSICAL') {
            await this.inventoryService.reserveStock(variant.id, line.quantity, tx);
          }

          const lineTotalXof = variant.priceXof * line.quantity;
          subtotalXof += lineTotalXof;

          snapshotItems.push({
            variantId: variant.id,
            productName: variant.product.name,
            variantLabel: variant.label,
            sku: variant.sku,
            type: variant.product.type,
            unitPriceXof: variant.priceXof,
            quantity: line.quantity,
            lineTotalXof,
          });
        }

        const totalXof = subtotalXof + shippingFeeXof;
        const reference = generateOrderReference();

        const created = await this.ordersRepo.createOrder(
          {
            reference,
            userId: owner.userId ?? null,
            contactName: input.contactName,
            contactEmail: input.contactEmail.toLowerCase(),
            contactPhone: input.contactPhone,
            guestAccessTokenHash,
            status: initialStatus,
            zoneId,
            shippingAddress,
            subtotalXof,
            shippingFeeXof,
            totalXof,
            expiresAt,
            createShipment: requiresShipping,
            items: snapshotItems,
          },
          tx,
        );

        await this.cartRepo.clearCartItems(cart.id, tx);

        await this.auditRepo.create(
          {
            actorId: owner.userId ?? null,
            action: 'ORDER_CREATED',
            entity: 'Order',
            entityId: created.id,
            meta: {
              reference: created.reference,
              totalXof,
              paymentMethod: input.paymentMethod,
            },
          },
          tx,
        );

        return created;
      },
      { prisma: this.ordersRepo.getPrismaClient() },
    );

    return {
      order: sanitizeOrder(order),
      ...(rawGuestToken ? { guestAccessToken: rawGuestToken } : {}),
    };
  }

  async getPublicOrder(reference: string, authUserId?: string, guestToken?: string) {
    const order = await this.ordersRepo.findByReference(reference);
    if (!order) {
      throw AppError.notFound('Commande introuvable.');
    }

    if (order.userId) {
      if (!authUserId || order.userId !== authUserId) {
        throw AppError.forbidden('Accès refusé à cette commande.');
      }
      return sanitizeOrder(order);
    }

    if (!guestToken || !order.guestAccessTokenHash) {
      throw AppError.forbidden('Jeton de suivi requis pour cette commande invité.');
    }

    if (hashToken(guestToken) !== order.guestAccessTokenHash) {
      throw AppError.forbidden('Jeton de suivi invalide.');
    }

    return sanitizeOrder(order);
  }

  async listAdminOrders(query: AdminOrdersQuery) {
    const { items, total } = await this.ordersRepo.findAdminPaginated({
      ...(query.q ? { q: query.q } : {}),
      ...(query.status ? { status: query.status } : {}),
      page: query.page,
      pageSize: query.pageSize,
    });

    return {
      data: items.map(sanitizeOrder),
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
      },
    };
  }

  async getAdminOrderById(id: string) {
    const order = await this.ordersRepo.findById(id);
    if (!order) {
      throw AppError.notFound('Commande introuvable.');
    }
    return sanitizeOrder(order);
  }

  async updateOrderStatus(id: string, nextStatus: OrderStatusValue, actorId: string) {
    const order = await this.ordersRepo.findById(id);
    if (!order) {
      throw AppError.notFound('Commande introuvable.');
    }

    const currentStatus = order.status as OrderStatusValue;
    const isDigitalOnly = order.items.every((item) => item.type === 'DIGITAL');

    if (!canTransitionOrderStatus(currentStatus, nextStatus, isDigitalOnly)) {
      throw AppError.conflict(
        'INVALID_STATUS_TRANSITION',
        `Transition de statut interdite : ${currentStatus} → ${nextStatus}.`,
      );
    }

    const updated = await runInTransaction(
      async (tx) => {
        if (nextStatus === 'CANCELLED' && shouldReleaseStockOnCancel(currentStatus)) {
          for (const item of order.items) {
            if (item.type === 'PHYSICAL') {
              await this.inventoryService.releaseStock(item.variantId, item.quantity, tx);
            }
          }
        }

        const saved = await this.ordersRepo.updateStatus(id, nextStatus, tx);

        await this.auditRepo.create(
          {
            actorId,
            action: 'ORDER_STATUS_UPDATED',
            entity: 'Order',
            entityId: id,
            meta: { from: currentStatus, to: nextStatus, reference: order.reference },
          },
          tx,
        );

        return saved;
      },
      { prisma: this.ordersRepo.getPrismaClient() },
    );

    return sanitizeOrder(updated);
  }
}
