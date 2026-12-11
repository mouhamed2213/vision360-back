import { runInTransaction } from '../../infrastructure/database/transaction.js';
import { AppError } from '../../shared/errors/app-error.js';
import type { AuditRepository } from '../audit/audit.repository.js';
import type { AccountRepository } from './account.repository.js';
import type {
  CreateAddressInput,
  MyOrdersQuery,
  UpdateAddressInput,
  UpdateProfileInput,
} from './account.validators.js';

export interface AccountServiceDeps {
  accountRepository: AccountRepository;
  auditRepository: AuditRepository;
}

export class AccountService {
  private readonly accountRepo: AccountRepository;
  private readonly auditRepo: AuditRepository;

  constructor(deps: AccountServiceDeps) {
    this.accountRepo = deps.accountRepository;
    this.auditRepo = deps.auditRepository;
  }

  async getProfile(userId: string) {
    const user = await this.accountRepo.findUserById(userId);
    if (!user || !user.isActive) {
      throw AppError.unauthorized('Compte introuvable ou désactivé.');
    }
    return user;
  }

  async updateProfile(userId: string, input: UpdateProfileInput) {
    const user = await this.accountRepo.findUserById(userId);
    if (!user || !user.isActive) {
      throw AppError.unauthorized('Compte introuvable ou désactivé.');
    }

    const data: { firstName?: string; lastName?: string; phone?: string | null } = {};
    if (input.firstName !== undefined) data.firstName = input.firstName;
    if (input.lastName !== undefined) data.lastName = input.lastName;
    if (input.phone !== undefined) data.phone = input.phone;

    return this.accountRepo.updateUserProfile(userId, data);
  }

  async deleteAccount(userId: string) {
    const user = await this.accountRepo.findUserById(userId);
    if (!user || !user.isActive) {
      throw AppError.unauthorized('Compte introuvable ou déjà supprimé.');
    }

    await runInTransaction(
      async (tx) => {
        await this.accountRepo.anonymizeAndDeactivateUser(userId, tx);
        await this.auditRepo.create(
          {
            actorId: userId,
            action: 'ACCOUNT_DELETED',
            entity: 'User',
            entityId: userId,
            meta: { preservedOrders: true },
          },
          tx,
        );
      },
      { prisma: this.accountRepo.getPrismaClient() },
    );
  }

  async listAddresses(userId: string) {
    return this.accountRepo.listAddresses(userId);
  }

  async createAddress(userId: string, input: CreateAddressInput) {
    const zone = await this.accountRepo.findActiveZoneById(input.zoneId);
    if (!zone) {
      throw AppError.notFound('Zone de livraison introuvable ou inactive.');
    }

    return runInTransaction(
      async (tx) => {
        if (input.isDefault) {
          await this.accountRepo.clearDefaultAddresses(userId, tx);
        }
        return this.accountRepo.createAddress(
          {
            userId,
            zoneId: input.zoneId,
            recipient: input.recipient,
            phone: input.phone,
            line: input.line,
            landmark: input.landmark ?? null,
            isDefault: input.isDefault ?? false,
          },
          tx,
        );
      },
      { prisma: this.accountRepo.getPrismaClient() },
    );
  }

  async updateAddress(userId: string, addressId: string, input: UpdateAddressInput) {
    const existing = await this.accountRepo.findAddressById(addressId);
    if (!existing || existing.userId !== userId) {
      throw AppError.notFound('Adresse introuvable.');
    }

    if (input.zoneId) {
      const zone = await this.accountRepo.findActiveZoneById(input.zoneId);
      if (!zone) {
        throw AppError.notFound('Zone de livraison introuvable ou inactive.');
      }
    }

    const data: {
      zoneId?: string;
      recipient?: string;
      phone?: string;
      line?: string;
      landmark?: string | null;
      isDefault?: boolean;
    } = {};
    if (input.zoneId !== undefined) data.zoneId = input.zoneId;
    if (input.recipient !== undefined) data.recipient = input.recipient;
    if (input.phone !== undefined) data.phone = input.phone;
    if (input.line !== undefined) data.line = input.line;
    if (input.landmark !== undefined) data.landmark = input.landmark;
    if (input.isDefault !== undefined) data.isDefault = input.isDefault;

    return runInTransaction(
      async (tx) => {
        if (input.isDefault) {
          await this.accountRepo.clearDefaultAddresses(userId, tx);
        }
        return this.accountRepo.updateAddress(addressId, data, tx);
      },
      { prisma: this.accountRepo.getPrismaClient() },
    );
  }

  async deleteAddress(userId: string, addressId: string) {
    const existing = await this.accountRepo.findAddressById(addressId);
    if (!existing || existing.userId !== userId) {
      throw AppError.notFound('Adresse introuvable.');
    }
    await this.accountRepo.deleteAddress(addressId);
  }

  async listOrders(userId: string, query: MyOrdersQuery) {
    const { items, total } = await this.accountRepo.listUserOrders(
      userId,
      query.page,
      query.pageSize,
    );

    return {
      data: items.map((order) => ({
        id: order.id,
        reference: order.reference,
        status: order.status,
        subtotalXof: order.subtotalXof,
        shippingFeeXof: order.shippingFeeXof,
        totalXof: order.totalXof,
        createdAt: order.createdAt,
        itemsCount: order._count.items,
        zone: order.zone,
        latestPayment: order.payments[0] ?? null,
      })),
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
      },
    };
  }

  async getOrderDetail(userId: string, reference: string) {
    const order = await this.accountRepo.findUserOrderByReference(userId, reference);
    if (!order) {
      throw AppError.notFound('Commande introuvable.');
    }

    return {
      id: order.id,
      reference: order.reference,
      status: order.status,
      contactName: order.contactName,
      contactEmail: order.contactEmail,
      contactPhone: order.contactPhone,
      shippingAddress: order.shippingAddress,
      subtotalXof: order.subtotalXof,
      shippingFeeXof: order.shippingFeeXof,
      totalXof: order.totalXof,
      expiresAt: order.expiresAt,
      createdAt: order.createdAt,
      zone: order.zone,
      shipment: order.shipment,
      payments: order.payments,
      items: order.items.map((item) => {
        const latestToken = item.downloadTokens[0] ?? null;
        return {
          id: item.id,
          variantId: item.variantId,
          productName: item.productName,
          variantLabel: item.variantLabel,
          sku: item.sku,
          type: item.type,
          unitPriceXof: item.unitPriceXof,
          quantity: item.quantity,
          lineTotalXof: item.lineTotalXof,
          digitalDownload:
            item.type === 'DIGITAL' && latestToken
              ? {
                  fileName: item.variant.digitalAsset?.fileName ?? null,
                  downloadsLeft: latestToken.downloadsLeft,
                  expiresAt: latestToken.expiresAt,
                }
              : null,
        };
      }),
    };
  }

  async requestOrderItemDownload(userId: string, reference: string, orderItemId: string) {
    const order = await this.accountRepo.findUserOrderByReference(userId, reference);
    if (!order) {
      throw AppError.notFound('Commande introuvable.');
    }

    const item = order.items.find((it) => it.id === orderItemId);
    if (!item || item.type !== 'DIGITAL') {
      throw AppError.notFound('Article numérique introuvable dans cette commande.');
    }

    const token = item.downloadTokens[0];
    if (!token) {
      throw AppError.conflict(
        'DOWNLOAD_NOT_AVAILABLE',
        'Aucun lien de téléchargement n’est disponible pour cet article.',
      );
    }

    const now = new Date();
    if (token.expiresAt <= now) {
      throw new AppError(410, 'DOWNLOAD_TOKEN_EXPIRED', 'Ce lien de téléchargement a expiré.');
    }
    if (token.downloadsLeft <= 0) {
      throw new AppError(
        410,
        'DOWNLOAD_LIMIT_REACHED',
        'Le nombre maximal de téléchargements est atteint.',
      );
    }

    const asset = item.variant.digitalAsset;
    if (!asset) {
      throw AppError.notFound('Fichier numérique introuvable.');
    }

    const decremented = await this.accountRepo.decrementDownloadTokenById(token.id, now);
    if (!decremented) {
      throw new AppError(410, 'DOWNLOAD_LIMIT_REACHED', 'Téléchargement non disponible.');
    }

    return {
      fileName: asset.fileName,
      signedUrl: `https://download.vision360.local/private/${encodeURIComponent(asset.storageRef)}?exp=${Math.floor(Date.now() / 1000) + 300}`,
      downloadsLeft: token.downloadsLeft - 1,
      expiresAt: token.expiresAt.toISOString(),
    };
  }
}
