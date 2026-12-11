import { randomUUID } from 'node:crypto';
import { runInTransaction } from '../../infrastructure/database/transaction.js';
import type {
  MobileMoneyMethod,
  PaymentProvider,
} from '../../infrastructure/payment/payment-provider.js';
import { AppError } from '../../shared/errors/app-error.js';
import { hashToken } from '../../shared/utils/crypto.js';
import type { AuditRepository } from '../audit/audit.repository.js';
import type { DownloadsService, IssuedDownloadToken } from '../downloads/downloads.service.js';
import type { InventoryService } from '../inventory/inventory.service.js';
import type { PaymentMethodValue, PaymentsRepository } from './payments.repository.js';
import type {
  AdminPaymentsQuery,
  InitiatePaymentBody,
  UpdatePaymentSettingsInput,
} from './payments.validators.js';

export interface PaymentOwnerAuth {
  userId?: string;
  guestToken?: string;
}

export interface PaymentsServiceDeps {
  paymentsRepository: PaymentsRepository;
  inventoryService: InventoryService;
  downloadsService: DownloadsService;
  auditRepository: AuditRepository;
  providers: Record<MobileMoneyMethod, PaymentProvider>;
  paymentMode: 'mock' | 'live';
  frontOrigin: string;
}

export class PaymentsService {
  private readonly paymentsRepo: PaymentsRepository;
  private readonly inventoryService: InventoryService;
  private readonly downloadsService: DownloadsService;
  private readonly auditRepo: AuditRepository;
  private readonly providers: Record<MobileMoneyMethod, PaymentProvider>;
  private readonly paymentMode: 'mock' | 'live';
  private readonly frontOrigin: string;

  constructor(deps: PaymentsServiceDeps) {
    this.paymentsRepo = deps.paymentsRepository;
    this.inventoryService = deps.inventoryService;
    this.downloadsService = deps.downloadsService;
    this.auditRepo = deps.auditRepository;
    this.providers = deps.providers;
    this.paymentMode = deps.paymentMode;
    this.frontOrigin = deps.frontOrigin.replace(/\/$/, '');
  }

  async getPublicPaymentMethods() {
    const settings = await this.paymentsRepo.getOrCreateSettings();
    return {
      waveEnabled: settings.waveEnabled,
      orangeMoneyEnabled: settings.orangeMoneyEnabled,
      cashOnDeliveryEnabled: settings.cashOnDeliveryEnabled,
      paymentMode: this.paymentMode,
    };
  }

  async isMethodEnabled(method: PaymentMethodValue): Promise<boolean> {
    const settings = await this.paymentsRepo.getOrCreateSettings();
    if (method === 'WAVE') return settings.waveEnabled;
    if (method === 'ORANGE_MONEY') return settings.orangeMoneyEnabled;
    return settings.cashOnDeliveryEnabled;
  }

  async updateSettings(input: UpdatePaymentSettingsInput, actorId: string) {
    const current = await this.paymentsRepo.getOrCreateSettings();
    const nextWave = input.waveEnabled ?? current.waveEnabled;
    const nextOm = input.orangeMoneyEnabled ?? current.orangeMoneyEnabled;
    const nextCod = input.cashOnDeliveryEnabled ?? current.cashOnDeliveryEnabled;

    if (!nextWave && !nextOm && !nextCod) {
      throw AppError.validation([
        {
          path: 'body',
          message: 'Au moins un moyen de paiement doit rester activé.',
        },
      ]);
    }

    return runInTransaction(
      async (tx) => {
        const updated = await this.paymentsRepo.updateSettings(input, tx);
        await this.auditRepo.create(
          {
            actorId,
            action: 'PAYMENT_SETTINGS_UPDATED',
            entity: 'PaymentSettings',
            entityId: 'default',
            meta: {
              waveEnabled: updated.waveEnabled,
              orangeMoneyEnabled: updated.orangeMoneyEnabled,
              cashOnDeliveryEnabled: updated.cashOnDeliveryEnabled,
            },
          },
          tx,
        );
        return updated;
      },
      { prisma: this.paymentsRepo.getPrismaClient() },
    );
  }

  private assertOrderAccess(
    order: { userId: string | null; guestAccessTokenHash: string | null },
    auth: PaymentOwnerAuth,
  ): void {
    if (order.userId) {
      if (!auth.userId || order.userId !== auth.userId) {
        throw AppError.forbidden('Accès refusé à cette commande.');
      }
      return;
    }

    if (!auth.guestToken || !order.guestAccessTokenHash) {
      throw AppError.forbidden('Jeton de suivi invité requis.');
    }
    if (hashToken(auth.guestToken) !== order.guestAccessTokenHash) {
      throw AppError.forbidden('Jeton de suivi invité invalide.');
    }
  }

  async initiatePayment(
    orderId: string,
    input: InitiatePaymentBody,
    ownerAuth: PaymentOwnerAuth,
    headerIdempotencyKey?: string,
  ) {
    const enabled = await this.isMethodEnabled(input.method);
    if (!enabled) {
      throw AppError.conflict(
        'PAYMENT_METHOD_DISABLED',
        'Ce moyen de paiement est actuellement désactivé.',
      );
    }

    const order = await this.paymentsRepo.findOrderWithItems(orderId);
    if (!order) {
      throw AppError.notFound('Commande introuvable.');
    }

    this.assertOrderAccess(order, {
      ...(ownerAuth.userId ? { userId: ownerAuth.userId } : {}),
      ...(ownerAuth.guestToken || input.guestToken
        ? { guestToken: ownerAuth.guestToken ?? input.guestToken }
        : {}),
    });

    const idempotencyKey = headerIdempotencyKey ?? input.idempotencyKey ?? randomUUID();
    const existing = await this.paymentsRepo.findPaymentByIdempotencyKey(idempotencyKey);
    if (existing) {
      return { payment: existing, redirectUrl: undefined };
    }

    if (order.status === 'EXPIRED' || (order.expiresAt && order.expiresAt <= new Date())) {
      await this.inventoryService.expirePendingReservations();
      throw AppError.conflict('ORDER_EXPIRED', 'La réservation de cette commande a expiré.');
    }

    if (input.method === 'CASH_ON_DELIVERY') {
      const payment = await this.paymentsRepo.createPayment({
        orderId: order.id,
        method: 'CASH_ON_DELIVERY',
        amountXof: order.totalXof,
        providerRef: null,
        idempotencyKey,
      });
      return { payment, redirectUrl: undefined };
    }

    if (order.status !== 'PENDING_PAYMENT') {
      throw AppError.conflict(
        'ORDER_NOT_PAYABLE',
        'Cette commande n’est pas en attente de paiement.',
      );
    }

    const provider = this.providers[input.method];
    const initResult = await provider.initiate({
      orderId: order.id,
      amountXof: order.totalXof,
      idempotencyKey,
      returnUrl: input.returnUrl ?? `${this.frontOrigin}/commandes/${order.reference}`,
    });

    const payment = await this.paymentsRepo.createPayment({
      orderId: order.id,
      method: input.method,
      amountXof: order.totalXof,
      providerRef: initResult.providerRef,
      idempotencyKey,
    });

    return {
      payment,
      redirectUrl: initResult.redirectUrl,
    };
  }

  async getPaymentStatus(paymentId: string, ownerAuth: PaymentOwnerAuth) {
    const payment = await this.paymentsRepo.findPaymentById(paymentId);
    if (!payment) {
      throw AppError.notFound('Paiement introuvable.');
    }

    this.assertOrderAccess(payment.order, ownerAuth);

    return {
      id: payment.id,
      orderId: payment.orderId,
      orderReference: payment.order.reference,
      orderStatus: payment.order.status,
      method: payment.method,
      status: payment.status,
      amountXof: payment.amountXof,
      paidAt: payment.paidAt,
      failureReason: payment.failureReason,
    };
  }

  async handleWebhook(
    method: MobileMoneyMethod,
    headers: Record<string, string | string[] | undefined>,
    rawBody: Buffer,
  ): Promise<{ duplicated: boolean; status: string; downloadTokens?: IssuedDownloadToken[] }> {
    const provider = this.providers[method];
    const parsed = await provider.parseWebhook(headers, rawBody);

    const existingEvent = await this.paymentsRepo.findPaymentEvent(method, parsed.eventId);
    if (existingEvent) {
      return { duplicated: true, status: 'IGNORED_DUPLICATE' };
    }

    const payment = await this.paymentsRepo.findPaymentByProviderRef(method, parsed.providerRef);
    if (!payment) {
      throw AppError.notFound('Paiement introuvable pour cette référence fournisseur.');
    }

    if (parsed.amountXof !== payment.amountXof) {
      await this.auditRepo.create({
        actorId: null,
        action: 'PAYMENT_WEBHOOK_AMOUNT_MISMATCH',
        entity: 'Payment',
        entityId: payment.id,
        meta: {
          expectedXof: payment.amountXof,
          receivedXof: parsed.amountXof,
          eventId: parsed.eventId,
        },
      });
      throw new AppError(
        400,
        'PAYMENT_AMOUNT_MISMATCH',
        'Le montant du webhook ne correspond pas.',
      );
    }

    if (payment.order.status === 'EXPIRED' || payment.order.status === 'CANCELLED') {
      await this.paymentsRepo.createPaymentEvent({
        paymentId: payment.id,
        method,
        eventId: parsed.eventId,
        payload: { ...parsed },
        processedAt: new Date(),
      });
      await this.paymentsRepo.updatePaymentStatus(payment.id, {
        status: 'EXPIRED',
        failureReason: 'Commande déjà expirée ou annulée',
      });
      return { duplicated: false, status: 'EXPIRED' };
    }

    let issuedTokens: IssuedDownloadToken[] = [];

    await runInTransaction(
      async (tx) => {
        const now = new Date();
        await this.paymentsRepo.createPaymentEvent(
          {
            paymentId: payment.id,
            method,
            eventId: parsed.eventId,
            payload: { ...parsed },
            processedAt: now,
          },
          tx,
        );

        if (parsed.status === 'FAILED') {
          await this.paymentsRepo.updatePaymentStatus(
            payment.id,
            {
              status: 'FAILED',
              failureReason: parsed.failureReason ?? 'Paiement refusé par le fournisseur.',
            },
            tx,
          );
          await this.auditRepo.create(
            {
              actorId: null,
              action: 'PAYMENT_FAILED',
              entity: 'Payment',
              entityId: payment.id,
              meta: { method, eventId: parsed.eventId },
            },
            tx,
          );
          return;
        }

        await this.paymentsRepo.updatePaymentStatus(
          payment.id,
          { status: 'SUCCEEDED', paidAt: now },
          tx,
        );

        const digitalItemIds: string[] = [];
        for (const item of payment.order.items) {
          if (item.type === 'PHYSICAL') {
            await this.inventoryService.commitSale(
              item.variantId,
              item.quantity,
              payment.orderId,
              tx,
            );
          } else {
            digitalItemIds.push(item.id);
          }
        }

        if (digitalItemIds.length > 0) {
          issuedTokens = await this.downloadsService.issueTokensForDigitalItems(digitalItemIds, tx);
        }

        const isDigitalOnly = payment.order.items.every((item) => item.type === 'DIGITAL');
        const nextOrderStatus = isDigitalOnly ? 'DELIVERED' : 'CONFIRMED';
        await this.paymentsRepo.updateOrderStatus(payment.orderId, nextOrderStatus, tx);

        await this.auditRepo.create(
          {
            actorId: null,
            action: 'PAYMENT_SUCCEEDED',
            entity: 'Payment',
            entityId: payment.id,
            meta: {
              method,
              amountXof: payment.amountXof,
              orderId: payment.orderId,
              nextOrderStatus,
            },
          },
          tx,
        );
      },
      { prisma: this.paymentsRepo.getPrismaClient() },
    );

    return {
      duplicated: false,
      status: parsed.status,
      ...(issuedTokens.length > 0 ? { downloadTokens: issuedTokens } : {}),
    };
  }

  async collectCashOnDelivery(paymentId: string, actorId: string) {
    const payment = await this.paymentsRepo.findPaymentById(paymentId);
    if (!payment) {
      throw AppError.notFound('Paiement introuvable.');
    }
    if (payment.method !== 'CASH_ON_DELIVERY') {
      throw AppError.conflict(
        'NOT_CASH_ON_DELIVERY',
        'Seul un paiement à la livraison peut être encaissé manuellement.',
      );
    }
    if (payment.status !== 'PENDING') {
      throw AppError.conflict('PAYMENT_ALREADY_FINALIZED', 'Ce paiement est déjà finalisé.');
    }

    return runInTransaction(
      async (tx) => {
        const now = new Date();
        const updated = await this.paymentsRepo.updatePaymentStatus(
          payment.id,
          { status: 'SUCCEEDED', paidAt: now },
          tx,
        );

        for (const item of payment.order.items) {
          if (item.type === 'PHYSICAL') {
            await this.inventoryService.commitSale(
              item.variantId,
              item.quantity,
              payment.orderId,
              tx,
            );
          }
        }

        await this.auditRepo.create(
          {
            actorId,
            action: 'PAYMENT_COD_COLLECTED',
            entity: 'Payment',
            entityId: payment.id,
            meta: { orderId: payment.orderId, amountXof: payment.amountXof },
          },
          tx,
        );

        return updated;
      },
      { prisma: this.paymentsRepo.getPrismaClient() },
    );
  }

  async listAdminPayments(query: AdminPaymentsQuery) {
    const { items, total } = await this.paymentsRepo.findAdminPaginated({
      ...(query.status ? { status: query.status } : {}),
      ...(query.method ? { method: query.method } : {}),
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
