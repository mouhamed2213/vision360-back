import { runInTransaction } from '../../infrastructure/database/transaction.js';
import { AppError } from '../../shared/errors/app-error.js';
import type { AuditRepository } from '../audit/audit.repository.js';
import type { ShippingRepository } from './shipping.repository.js';
import type {
  CreateZoneInput,
  UpdateShipmentInput,
  UpdateZoneInput,
} from './shipping.validators.js';

export interface ShippingServiceDeps {
  shippingRepository: ShippingRepository;
  auditRepository: AuditRepository;
}

export class ShippingService {
  private readonly shippingRepo: ShippingRepository;
  private readonly auditRepo: AuditRepository;

  constructor(deps: ShippingServiceDeps) {
    this.shippingRepo = deps.shippingRepository;
    this.auditRepo = deps.auditRepository;
  }

  async listPublicZones() {
    return this.shippingRepo.findAllActiveZones();
  }

  async listAdminZones() {
    return this.shippingRepo.findAllZones();
  }

  async createZone(input: CreateZoneInput, actorId: string) {
    const existing = await this.shippingRepo.findZoneByName(input.name);
    if (existing) {
      throw AppError.conflict(
        'ZONE_ALREADY_EXISTS',
        'Une zone de livraison avec ce nom existe déjà.',
      );
    }

    return runInTransaction(
      async (tx) => {
        const created = await this.shippingRepo.createZone(
          { name: input.name, feeXof: input.feeXof, isActive: input.isActive ?? true },
          tx,
        );
        await this.auditRepo.create(
          {
            actorId,
            action: 'DELIVERY_ZONE_CREATED',
            entity: 'DeliveryZone',
            entityId: created.id,
            meta: { name: created.name, feeXof: created.feeXof },
          },
          tx,
        );
        return created;
      },
      { prisma: this.shippingRepo.getPrismaClient() },
    );
  }

  async updateZone(id: string, input: UpdateZoneInput, actorId: string) {
    const current = await this.shippingRepo.findZoneById(id);
    if (!current) {
      throw AppError.notFound('Zone de livraison introuvable.');
    }

    if (input.name) {
      const conflict = await this.shippingRepo.findZoneByName(input.name, id);
      if (conflict) {
        throw AppError.conflict(
          'ZONE_ALREADY_EXISTS',
          'Une zone de livraison avec ce nom existe déjà.',
        );
      }
    }

    return runInTransaction(
      async (tx) => {
        const updated = await this.shippingRepo.updateZone(id, input, tx);
        await this.auditRepo.create(
          {
            actorId,
            action: 'DELIVERY_ZONE_UPDATED',
            entity: 'DeliveryZone',
            entityId: id,
            meta: { name: updated.name, feeXof: updated.feeXof, isActive: updated.isActive },
          },
          tx,
        );
        return updated;
      },
      { prisma: this.shippingRepo.getPrismaClient() },
    );
  }

  async deleteZone(id: string, actorId: string): Promise<void> {
    const current = await this.shippingRepo.findZoneById(id);
    if (!current) {
      throw AppError.notFound('Zone de livraison introuvable.');
    }

    const refs = await this.shippingRepo.countZoneReferences(id);
    if (refs > 0) {
      throw AppError.conflict(
        'ZONE_IN_USE',
        'Impossible de supprimer une zone liée à des commandes ou adresses. Désactivez-la à la place.',
      );
    }

    await runInTransaction(
      async (tx) => {
        await this.shippingRepo.deleteZone(id, tx);
        await this.auditRepo.create(
          {
            actorId,
            action: 'DELIVERY_ZONE_DELETED',
            entity: 'DeliveryZone',
            entityId: id,
            meta: { name: current.name },
          },
          tx,
        );
      },
      { prisma: this.shippingRepo.getPrismaClient() },
    );
  }

  async updateShipment(orderId: string, input: UpdateShipmentInput, actorId: string) {
    const order = await this.shippingRepo.findOrderForShipment(orderId);
    if (!order) {
      throw AppError.notFound('Commande introuvable.');
    }

    const now = new Date();
    const shippedAt = input.status === 'SHIPPED' && !order.shipment?.shippedAt ? now : undefined;
    const deliveredAt =
      input.status === 'DELIVERED' && !order.shipment?.deliveredAt ? now : undefined;

    return runInTransaction(
      async (tx) => {
        const shipment = await this.shippingRepo.upsertShipment(
          orderId,
          {
            status: input.status,
            ...(input.trackingNote !== undefined ? { trackingNote: input.trackingNote } : {}),
            ...(shippedAt !== undefined ? { shippedAt } : {}),
            ...(deliveredAt !== undefined ? { deliveredAt } : {}),
          },
          tx,
        );

        await this.auditRepo.create(
          {
            actorId,
            action: 'SHIPMENT_UPDATED',
            entity: 'Shipment',
            entityId: shipment.id,
            meta: { orderId, status: shipment.status },
          },
          tx,
        );

        return shipment;
      },
      { prisma: this.shippingRepo.getPrismaClient() },
    );
  }
}
