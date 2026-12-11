import { Prisma, type PrismaClient } from '../../generated/prisma/client.js';
import { getPrisma } from '../../infrastructure/database/prisma.js';
import type { DbClient } from '../../infrastructure/database/transaction.js';

const cartInclude = {
  items: {
    orderBy: { createdAt: 'asc' as const },
    include: {
      variant: {
        include: {
          stock: { select: { onHand: true, reserved: true } },
          product: {
            select: {
              id: true,
              name: true,
              slug: true,
              type: true,
              requiresShipping: true,
              isActive: true,
              images: {
                orderBy: { position: 'asc' as const },
                take: 1,
                select: { url: true, alt: true },
              },
              category: {
                select: {
                  isActive: true,
                  sector: { select: { isActive: true } },
                },
              },
            },
          },
        },
      },
    },
  },
} satisfies Prisma.CartInclude;

export type CartWithItems = Prisma.CartGetPayload<{ include: typeof cartInclude }>;

export class CartRepository {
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

  async findByUserId(userId: string, db?: DbClient): Promise<CartWithItems | null> {
    return this.resolveDb(db).cart.findUnique({
      where: { userId },
      include: cartInclude,
    });
  }

  async findByGuestToken(guestToken: string, db?: DbClient): Promise<CartWithItems | null> {
    return this.resolveDb(db).cart.findUnique({
      where: { guestToken },
      include: cartInclude,
    });
  }

  async findById(id: string, db?: DbClient): Promise<CartWithItems | null> {
    return this.resolveDb(db).cart.findUnique({
      where: { id },
      include: cartInclude,
    });
  }

  async createCart(
    data: { userId?: string; guestToken?: string; expiresAt: Date },
    db?: DbClient,
  ): Promise<CartWithItems> {
    return this.resolveDb(db).cart.create({
      data: {
        userId: data.userId ?? null,
        guestToken: data.guestToken ?? null,
        expiresAt: data.expiresAt,
      },
      include: cartInclude,
    });
  }

  async touchCartExpiry(cartId: string, expiresAt: Date, db?: DbClient): Promise<void> {
    await this.resolveDb(db).cart.update({
      where: { id: cartId },
      data: { expiresAt },
    });
  }

  async reassignGuestCartToUser(
    cartId: string,
    userId: string,
    expiresAt: Date,
    db?: DbClient,
  ): Promise<void> {
    await this.resolveDb(db).cart.update({
      where: { id: cartId },
      data: { userId, guestToken: null, expiresAt },
    });
  }

  async deleteCart(cartId: string, db?: DbClient): Promise<void> {
    await this.resolveDb(db).cart.delete({ where: { id: cartId } });
  }

  async findPurchasableVariant(variantId: string, db?: DbClient) {
    return this.resolveDb(db).productVariant.findUnique({
      where: { id: variantId },
      include: {
        stock: { select: { onHand: true, reserved: true } },
        product: {
          select: {
            id: true,
            name: true,
            type: true,
            isActive: true,
            category: {
              select: {
                isActive: true,
                sector: { select: { isActive: true } },
              },
            },
          },
        },
      },
    });
  }

  async findCartItem(cartId: string, itemId: string, db?: DbClient) {
    return this.resolveDb(db).cartItem.findFirst({
      where: { id: itemId, cartId },
    });
  }

  async upsertCartItem(
    cartId: string,
    variantId: string,
    quantity: number,
    db?: DbClient,
  ): Promise<void> {
    await this.resolveDb(db).cartItem.upsert({
      where: { cartId_variantId: { cartId, variantId } },
      update: { quantity },
      create: { cartId, variantId, quantity },
    });
  }

  async updateCartItemQuantity(itemId: string, quantity: number, db?: DbClient): Promise<void> {
    await this.resolveDb(db).cartItem.update({
      where: { id: itemId },
      data: { quantity },
    });
  }

  async deleteCartItem(itemId: string, db?: DbClient): Promise<void> {
    await this.resolveDb(db).cartItem.delete({ where: { id: itemId } });
  }

  async clearCartItems(cartId: string, db?: DbClient): Promise<void> {
    await this.resolveDb(db).cartItem.deleteMany({ where: { cartId } });
  }
}
