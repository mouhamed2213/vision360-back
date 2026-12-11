import { ShipmentStatus, type PrismaClient } from '../../generated/prisma/client.js';
import { getPrisma } from '../../infrastructure/database/prisma.js';
import type { DbClient } from '../../infrastructure/database/transaction.js';

export class ShippingRepository {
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

  async findAllActiveZones(db?: DbClient) {
    return this.resolveDb(db).deliveryZone.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
    });
  }

  async findAllZones(db?: DbClient) {
    return this.resolveDb(db).deliveryZone.findMany({
      orderBy: { name: 'asc' },
    });
  }

  async findZoneById(id: string, db?: DbClient) {
    return this.resolveDb(db).deliveryZone.findUnique({ where: { id } });
  }

  async findZoneByName(name: string, excludeId?: string, db?: DbClient) {
    return this.resolveDb(db).deliveryZone.findFirst({
      where: {
        name,
        ...(excludeId ? { NOT: { id: excludeId } } : {}),
      },
    });
  }

  async countZoneReferences(zoneId: string, db?: DbClient): Promise<number> {
    const client = this.resolveDb(db);
    const [orders, addresses] = await Promise.all([
      client.order.count({ where: { zoneId } }),
      client.address.count({ where: { zoneId } }),
    ]);
    return orders + addresses;
  }

  async createZone(data: { name: string; feeXof: number; isActive: boolean }, db?: DbClient) {
    return this.resolveDb(db).deliveryZone.create({ data });
  }

  async updateZone(
    id: string,
    data: { name?: string; feeXof?: number; isActive?: boolean },
    db?: DbClient,
  ) {
    return this.resolveDb(db).deliveryZone.update({ where: { id }, data });
  }

  async deleteZone(id: string, db?: DbClient): Promise<void> {
    await this.resolveDb(db).deliveryZone.delete({ where: { id } });
  }

  async findOrderForShipment(orderId: string, db?: DbClient) {
    return this.resolveDb(db).order.findUnique({
      where: { id: orderId },
      include: { shipment: true },
    });
  }

  async upsertShipment(
    orderId: string,
    data: {
      status: 'PENDING' | 'PREPARING' | 'SHIPPED' | 'DELIVERED';
      trackingNote?: string | null;
      shippedAt?: Date | null;
      deliveredAt?: Date | null;
    },
    db?: DbClient,
  ) {
    return this.resolveDb(db).shipment.upsert({
      where: { orderId },
      create: {
        orderId,
        status: data.status as ShipmentStatus,
        trackingNote: data.trackingNote ?? null,
        shippedAt: data.shippedAt ?? null,
        deliveredAt: data.deliveredAt ?? null,
      },
      update: {
        status: data.status as ShipmentStatus,
        ...(data.trackingNote !== undefined ? { trackingNote: data.trackingNote } : {}),
        ...(data.shippedAt !== undefined ? { shippedAt: data.shippedAt } : {}),
        ...(data.deliveredAt !== undefined ? { deliveredAt: data.deliveredAt } : {}),
      },
    });
  }
}
