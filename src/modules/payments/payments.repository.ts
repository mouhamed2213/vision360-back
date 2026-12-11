import {
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  Prisma,
  type PrismaClient,
} from '../../generated/prisma/client.js';
import { getPrisma } from '../../infrastructure/database/prisma.js';
import type { DbClient } from '../../infrastructure/database/transaction.js';

export type PaymentMethodValue = 'WAVE' | 'ORANGE_MONEY' | 'CASH_ON_DELIVERY';
export type PaymentStatusValue = 'PENDING' | 'SUCCEEDED' | 'FAILED' | 'EXPIRED';

export class PaymentsRepository {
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

  async getOrCreateSettings(db?: DbClient) {
    return this.resolveDb(db).paymentSettings.upsert({
      where: { id: 'default' },
      update: {},
      create: {
        id: 'default',
        waveEnabled: true,
        orangeMoneyEnabled: true,
        cashOnDeliveryEnabled: true,
      },
    });
  }

  async updateSettings(
    data: {
      waveEnabled?: boolean;
      orangeMoneyEnabled?: boolean;
      cashOnDeliveryEnabled?: boolean;
    },
    db?: DbClient,
  ) {
    return this.resolveDb(db).paymentSettings.upsert({
      where: { id: 'default' },
      create: {
        id: 'default',
        waveEnabled: data.waveEnabled ?? true,
        orangeMoneyEnabled: data.orangeMoneyEnabled ?? true,
        cashOnDeliveryEnabled: data.cashOnDeliveryEnabled ?? true,
      },
      update: data,
    });
  }

  async findOrderWithItems(orderId: string, db?: DbClient) {
    return this.resolveDb(db).order.findUnique({
      where: { id: orderId },
      include: { items: true },
    });
  }

  async findPaymentById(id: string, db?: DbClient) {
    return this.resolveDb(db).payment.findUnique({
      where: { id },
      include: {
        order: {
          include: { items: true },
        },
      },
    });
  }

  async findPaymentByIdempotencyKey(idempotencyKey: string, db?: DbClient) {
    return this.resolveDb(db).payment.findUnique({ where: { idempotencyKey } });
  }

  async findPaymentByProviderRef(
    method: 'WAVE' | 'ORANGE_MONEY',
    providerRef: string,
    db?: DbClient,
  ) {
    return this.resolveDb(db).payment.findUnique({
      where: {
        method_providerRef: {
          method: method as PaymentMethod,
          providerRef,
        },
      },
      include: {
        order: {
          include: { items: true },
        },
      },
    });
  }

  async createPayment(
    data: {
      orderId: string;
      method: PaymentMethodValue;
      amountXof: number;
      providerRef: string | null;
      idempotencyKey: string;
    },
    db?: DbClient,
  ) {
    return this.resolveDb(db).payment.create({
      data: {
        orderId: data.orderId,
        method: data.method as PaymentMethod,
        status: PaymentStatus.PENDING,
        amountXof: data.amountXof,
        providerRef: data.providerRef,
        idempotencyKey: data.idempotencyKey,
      },
    });
  }

  async updatePaymentStatus(
    id: string,
    data: {
      status: PaymentStatusValue;
      paidAt?: Date | null;
      failureReason?: string | null;
    },
    db?: DbClient,
  ) {
    return this.resolveDb(db).payment.update({
      where: { id },
      data: {
        status: data.status as PaymentStatus,
        ...(data.paidAt !== undefined ? { paidAt: data.paidAt } : {}),
        ...(data.failureReason !== undefined ? { failureReason: data.failureReason } : {}),
      },
    });
  }

  async updateOrderStatus(orderId: string, status: 'CONFIRMED' | 'DELIVERED', db?: DbClient) {
    return this.resolveDb(db).order.update({
      where: { id: orderId },
      data: { status: status as OrderStatus },
    });
  }

  async findPaymentEvent(method: 'WAVE' | 'ORANGE_MONEY', eventId: string, db?: DbClient) {
    return this.resolveDb(db).paymentEvent.findUnique({
      where: {
        method_eventId: {
          method: method as PaymentMethod,
          eventId,
        },
      },
    });
  }

  async createPaymentEvent(
    data: {
      paymentId: string | null;
      method: 'WAVE' | 'ORANGE_MONEY';
      eventId: string;
      payload: Record<string, unknown>;
      processedAt: Date | null;
    },
    db?: DbClient,
  ) {
    return this.resolveDb(db).paymentEvent.create({
      data: {
        paymentId: data.paymentId,
        method: data.method as PaymentMethod,
        eventId: data.eventId,
        payload: data.payload as Prisma.InputJsonValue,
        processedAt: data.processedAt,
      },
    });
  }

  async findAdminPaginated(
    params: {
      status?: PaymentStatusValue;
      method?: PaymentMethodValue;
      page: number;
      pageSize: number;
    },
    db?: DbClient,
  ) {
    const client = this.resolveDb(db);
    const where: Prisma.PaymentWhereInput = {
      ...(params.status ? { status: params.status as PaymentStatus } : {}),
      ...(params.method ? { method: params.method as PaymentMethod } : {}),
    };
    const skip = (params.page - 1) * params.pageSize;

    const [items, total] = await Promise.all([
      client.payment.findMany({
        where,
        include: {
          order: {
            select: {
              id: true,
              reference: true,
              contactName: true,
              status: true,
              totalXof: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: params.pageSize,
      }),
      client.payment.count({ where }),
    ]);

    return { items, total };
  }
}
