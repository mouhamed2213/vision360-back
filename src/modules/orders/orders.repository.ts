import {
  OrderStatus,
  Prisma,
  ProductType,
  ShipmentStatus,
  type PrismaClient,
} from '../../generated/prisma/client.js';
import { getPrisma } from '../../infrastructure/database/prisma.js';
import type { DbClient } from '../../infrastructure/database/transaction.js';
import type { OrderStatusValue } from './order-status.js';

const orderInclude = {
  zone: { select: { id: true, name: true, feeXof: true } },
  items: { orderBy: { id: 'asc' as const } },
  shipment: true,
  payments: {
    orderBy: { createdAt: 'desc' as const },
    select: {
      id: true,
      method: true,
      status: true,
      amountXof: true,
      paidAt: true,
      createdAt: true,
    },
  },
} satisfies Prisma.OrderInclude;

export type OrderDetailRecord = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;

export interface CreateOrderData {
  reference: string;
  userId: string | null;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  guestAccessTokenHash: string | null;
  status: OrderStatusValue;
  zoneId: string | null;
  shippingAddress: Record<string, unknown> | null;
  subtotalXof: number;
  shippingFeeXof: number;
  totalXof: number;
  expiresAt: Date | null;
  createShipment: boolean;
  items: Array<{
    variantId: string;
    productName: string;
    variantLabel: string | null;
    sku: string;
    type: 'PHYSICAL' | 'DIGITAL';
    unitPriceXof: number;
    quantity: number;
    lineTotalXof: number;
  }>;
}

export class OrdersRepository {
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

  async createOrder(data: CreateOrderData, db?: DbClient): Promise<OrderDetailRecord> {
    return this.resolveDb(db).order.create({
      data: {
        reference: data.reference,
        userId: data.userId,
        contactName: data.contactName,
        contactEmail: data.contactEmail,
        contactPhone: data.contactPhone,
        guestAccessTokenHash: data.guestAccessTokenHash,
        status: data.status as OrderStatus,
        zoneId: data.zoneId,
        shippingAddress:
          data.shippingAddress === null
            ? Prisma.JsonNull
            : (data.shippingAddress as Prisma.InputJsonValue),
        subtotalXof: data.subtotalXof,
        shippingFeeXof: data.shippingFeeXof,
        totalXof: data.totalXof,
        expiresAt: data.expiresAt,
        items: {
          create: data.items.map((item) => ({
            variantId: item.variantId,
            productName: item.productName,
            variantLabel: item.variantLabel,
            sku: item.sku,
            type: item.type === 'PHYSICAL' ? ProductType.PHYSICAL : ProductType.DIGITAL,
            unitPriceXof: item.unitPriceXof,
            quantity: item.quantity,
            lineTotalXof: item.lineTotalXof,
          })),
        },
        ...(data.createShipment
          ? {
              shipment: {
                create: { status: ShipmentStatus.PENDING },
              },
            }
          : {}),
      },
      include: orderInclude,
    });
  }

  async findByReference(reference: string, db?: DbClient): Promise<OrderDetailRecord | null> {
    return this.resolveDb(db).order.findUnique({
      where: { reference },
      include: orderInclude,
    });
  }

  async findById(id: string, db?: DbClient): Promise<OrderDetailRecord | null> {
    return this.resolveDb(db).order.findUnique({
      where: { id },
      include: orderInclude,
    });
  }

  async updateStatus(
    id: string,
    status: OrderStatusValue,
    db?: DbClient,
  ): Promise<OrderDetailRecord> {
    return this.resolveDb(db).order.update({
      where: { id },
      data: { status: status as OrderStatus },
      include: orderInclude,
    });
  }

  async findAdminPaginated(
    params: { q?: string; status?: OrderStatusValue; page: number; pageSize: number },
    db?: DbClient,
  ) {
    const client = this.resolveDb(db);
    const where: Prisma.OrderWhereInput = {
      ...(params.status ? { status: params.status as OrderStatus } : {}),
      ...(params.q
        ? {
            OR: [
              { reference: { contains: params.q, mode: 'insensitive' } },
              { contactName: { contains: params.q, mode: 'insensitive' } },
              { contactEmail: { contains: params.q, mode: 'insensitive' } },
              { contactPhone: { contains: params.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const skip = (params.page - 1) * params.pageSize;

    const [items, total] = await Promise.all([
      client.order.findMany({
        where,
        include: orderInclude,
        orderBy: { createdAt: 'desc' },
        skip,
        take: params.pageSize,
      }),
      client.order.count({ where }),
    ]);

    return { items, total };
  }
}
