import { runInTransaction } from '../../infrastructure/database/transaction.js';
import { AppError } from '../../shared/errors/app-error.js';
import { generateOpaqueToken } from '../../shared/utils/crypto.js';
import type { CartRepository, CartWithItems } from './cart.repository.js';
import type { AddCartItemInput } from './cart.validators.js';

const CART_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface CartOwner {
  userId?: string;
  guestToken?: string;
}

export interface CartItemView {
  id: string;
  variantId: string;
  sku: string;
  variantLabel: string | null;
  productId: string;
  productName: string;
  productSlug: string;
  type: 'PHYSICAL' | 'DIGITAL';
  unitPriceXof: number;
  quantity: number;
  lineTotalXof: number;
  availableStock: number | null;
  imageUrl: string | null;
  imageAlt: string | null;
}

export interface CartView {
  id: string | null;
  items: CartItemView[];
  subtotalXof: number;
  itemCount: number;
  requiresShipping: boolean;
}

function emptyCartView(): CartView {
  return {
    id: null,
    items: [],
    subtotalXof: 0,
    itemCount: 0,
    requiresShipping: false,
  };
}

function toCartView(cart: CartWithItems | null): CartView {
  if (!cart) {
    return emptyCartView();
  }

  const items: CartItemView[] = cart.items.map((item) => {
    const isPhysical = item.variant.product.type === 'PHYSICAL';
    const availableStock = isPhysical
      ? Math.max(0, (item.variant.stock?.onHand ?? 0) - (item.variant.stock?.reserved ?? 0))
      : null;
    const cover = item.variant.product.images[0];

    return {
      id: item.id,
      variantId: item.variantId,
      sku: item.variant.sku,
      variantLabel: item.variant.label,
      productId: item.variant.product.id,
      productName: item.variant.product.name,
      productSlug: item.variant.product.slug,
      type: item.variant.product.type,
      unitPriceXof: item.variant.priceXof,
      quantity: item.quantity,
      lineTotalXof: item.variant.priceXof * item.quantity,
      availableStock,
      imageUrl: cover?.url ?? null,
      imageAlt: cover?.alt ?? null,
    };
  });

  const subtotalXof = items.reduce((sum, i) => sum + i.lineTotalXof, 0);
  const itemCount = items.reduce((sum, i) => sum + i.quantity, 0);
  const requiresShipping = cart.items.some((i) => i.variant.product.requiresShipping);

  return {
    id: cart.id,
    items,
    subtotalXof,
    itemCount,
    requiresShipping,
  };
}

export class CartService {
  private readonly cartRepo: CartRepository;

  constructor(cartRepository: CartRepository) {
    this.cartRepo = cartRepository;
  }

  private async findOwnerCart(owner: CartOwner): Promise<CartWithItems | null> {
    if (owner.userId) {
      return this.cartRepo.findByUserId(owner.userId);
    }
    if (owner.guestToken) {
      return this.cartRepo.findByGuestToken(owner.guestToken);
    }
    return null;
  }

  private assertAvailability(
    variant: Awaited<ReturnType<CartRepository['findPurchasableVariant']>>,
    requestedQty: number,
  ): void {
    if (
      !variant ||
      !variant.isActive ||
      !variant.product.isActive ||
      !variant.product.category.isActive ||
      !variant.product.category.sector.isActive
    ) {
      throw AppError.notFound('Variante indisponible ou introuvable.');
    }

    if (variant.product.type === 'PHYSICAL') {
      const available = Math.max(0, (variant.stock?.onHand ?? 0) - (variant.stock?.reserved ?? 0));
      if (requestedQty > available) {
        throw AppError.conflict(
          'STOCK_INSUFFICIENT',
          `Stock disponible insuffisant (${available} restant${available > 1 ? 's' : ''}).`,
        );
      }
    }
  }

  async getCart(owner: CartOwner): Promise<CartView> {
    const cart = await this.findOwnerCart(owner);
    return toCartView(cart);
  }

  async addItem(
    owner: CartOwner,
    input: AddCartItemInput,
  ): Promise<{ cart: CartView; newGuestToken?: string }> {
    const variant = await this.cartRepo.findPurchasableVariant(input.variantId);
    const existingCart = await this.findOwnerCart(owner);
    const existingQty =
      existingCart?.items.find((i) => i.variantId === input.variantId)?.quantity ?? 0;
    const targetQty = existingQty + input.quantity;

    this.assertAvailability(variant, targetQty);

    const expiresAt = new Date(Date.now() + CART_TTL_MS);
    let newGuestToken: string | undefined;

    const updatedCart = await runInTransaction(
      async (tx) => {
        let cartId = existingCart?.id;

        if (!cartId) {
          if (owner.userId) {
            const created = await this.cartRepo.createCart({ userId: owner.userId, expiresAt }, tx);
            cartId = created.id;
          } else {
            const token = owner.guestToken ?? generateOpaqueToken(24);
            if (!owner.guestToken) {
              newGuestToken = token;
            }
            const created = await this.cartRepo.createCart({ guestToken: token, expiresAt }, tx);
            cartId = created.id;
          }
        } else {
          await this.cartRepo.touchCartExpiry(cartId, expiresAt, tx);
        }

        await this.cartRepo.upsertCartItem(cartId, input.variantId, targetQty, tx);
        return this.cartRepo.findById(cartId, tx);
      },
      { prisma: this.cartRepo.getPrismaClient() },
    );

    return {
      cart: toCartView(updatedCart),
      ...(newGuestToken ? { newGuestToken } : {}),
    };
  }

  async updateItem(owner: CartOwner, itemId: string, quantity: number): Promise<CartView> {
    const cart = await this.findOwnerCart(owner);
    if (!cart) {
      throw AppError.notFound('Panier introuvable.');
    }

    const item = await this.cartRepo.findCartItem(cart.id, itemId);
    if (!item) {
      throw AppError.notFound('Article introuvable dans le panier.');
    }

    if (quantity === 0) {
      await this.cartRepo.deleteCartItem(item.id);
      const refreshed = await this.cartRepo.findById(cart.id);
      return toCartView(refreshed);
    }

    const variant = await this.cartRepo.findPurchasableVariant(item.variantId);
    this.assertAvailability(variant, quantity);

    await this.cartRepo.updateCartItemQuantity(item.id, quantity);
    const refreshed = await this.cartRepo.findById(cart.id);
    return toCartView(refreshed);
  }

  async removeItem(owner: CartOwner, itemId: string): Promise<CartView> {
    const cart = await this.findOwnerCart(owner);
    if (!cart) {
      throw AppError.notFound('Panier introuvable.');
    }

    const item = await this.cartRepo.findCartItem(cart.id, itemId);
    if (!item) {
      throw AppError.notFound('Article introuvable dans le panier.');
    }

    await this.cartRepo.deleteCartItem(item.id);
    const refreshed = await this.cartRepo.findById(cart.id);
    return toCartView(refreshed);
  }

  async clearCart(owner: CartOwner): Promise<CartView> {
    const cart = await this.findOwnerCart(owner);
    if (!cart) {
      return emptyCartView();
    }

    await this.cartRepo.clearCartItems(cart.id);
    const refreshed = await this.cartRepo.findById(cart.id);
    return toCartView(refreshed);
  }

  async mergeGuestCartIntoUser(guestToken: string, userId: string): Promise<void> {
    const guestCart = await this.cartRepo.findByGuestToken(guestToken);
    if (!guestCart) {
      return;
    }

    const expiresAt = new Date(Date.now() + CART_TTL_MS);

    await runInTransaction(
      async (tx) => {
        const userCart = await this.cartRepo.findByUserId(userId, tx);

        if (!userCart) {
          await this.cartRepo.reassignGuestCartToUser(guestCart.id, userId, expiresAt, tx);
          return;
        }

        if (userCart.id === guestCart.id) {
          return;
        }

        for (const guestItem of guestCart.items) {
          const existing = userCart.items.find((i) => i.variantId === guestItem.variantId);
          let mergedQty = (existing?.quantity ?? 0) + guestItem.quantity;

          if (guestItem.variant.product.type === 'PHYSICAL') {
            const available = Math.max(
              0,
              (guestItem.variant.stock?.onHand ?? 0) - (guestItem.variant.stock?.reserved ?? 0),
            );
            mergedQty = Math.min(mergedQty, available);
          }

          if (mergedQty > 0) {
            await this.cartRepo.upsertCartItem(userCart.id, guestItem.variantId, mergedQty, tx);
          }
        }

        await this.cartRepo.touchCartExpiry(userCart.id, expiresAt, tx);
        await this.cartRepo.deleteCart(guestCart.id, tx);
      },
      { prisma: this.cartRepo.getPrismaClient() },
    );
  }
}
