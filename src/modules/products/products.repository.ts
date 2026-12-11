import {
  Prisma,
  ProductType,
  StockMovementReason,
  type PrismaClient,
} from '../../generated/prisma/client.js';
import { getPrisma } from '../../infrastructure/database/prisma.js';
import type { DbClient } from '../../infrastructure/database/transaction.js';
import type { AttributeDefinitionRecord } from '../categories/categories.repository.js';

const publicProductInclude = {
  category: {
    select: {
      id: true,
      name: true,
      slug: true,
      sector: {
        select: {
          id: true,
          name: true,
          slug: true,
        },
      },
    },
  },
  variants: {
    where: { isActive: true },
    orderBy: { priceXof: 'asc' as const },
    include: {
      stock: {
        select: { onHand: true, reserved: true },
      },
      digitalAsset: {
        select: { id: true, fileName: true },
      },
    },
  },
  images: {
    orderBy: { position: 'asc' as const },
    select: {
      id: true,
      url: true,
      alt: true,
      position: true,
    },
  },
} satisfies Prisma.ProductInclude;

const adminProductInclude = {
  category: {
    select: {
      id: true,
      name: true,
      slug: true,
      sector: {
        select: { id: true, name: true, slug: true },
      },
    },
  },
  variants: {
    orderBy: { createdAt: 'asc' as const },
    include: {
      stock: { select: { onHand: true, reserved: true } },
      digitalAsset: { select: { id: true, storageRef: true, fileName: true } },
    },
  },
  images: {
    orderBy: { position: 'asc' as const },
  },
} satisfies Prisma.ProductInclude;

export type PublicProductRow = Prisma.ProductGetPayload<{ include: typeof publicProductInclude }>;
export type AdminProductRow = Prisma.ProductGetPayload<{ include: typeof adminProductInclude }>;

function parseFilterValue(raw: string): string | number | boolean {
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(raw)) return Number(raw);
  return raw;
}

export class ProductsRepository {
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

  async categoryExists(categoryId: string, db?: DbClient): Promise<boolean> {
    return (await this.resolveDb(db).category.count({ where: { id: categoryId } })) > 0;
  }

  async getInheritedAttributeDefinitions(
    categoryId: string,
    db?: DbClient,
  ): Promise<AttributeDefinitionRecord[]> {
    const client = this.resolveDb(db);
    const chainIds: string[] = [];
    let currentId: string | null = categoryId;
    const visited = new Set<string>();

    while (currentId && !visited.has(currentId)) {
      visited.add(currentId);
      chainIds.push(currentId);
      const row: { parentId: string | null } | null = await client.category.findUnique({
        where: { id: currentId },
        select: { parentId: true },
      });
      currentId = row?.parentId ?? null;
    }

    const definitions = await client.attributeDefinition.findMany({
      where: { categoryId: { in: chainIds } },
    });

    const byKey = new Map<string, AttributeDefinitionRecord>();
    for (const catId of [...chainIds].reverse()) {
      for (const def of definitions) {
        if (def.categoryId === catId) {
          byKey.set(def.key, def);
        }
      }
    }

    return [...byKey.values()];
  }

  async searchProductIdsByFullText(query: string, db?: DbClient): Promise<string[]> {
    const rows = await this.resolveDb(db).$queryRaw<Array<{ id: string }>>`
      SELECT id
      FROM "Product"
      WHERE search @@ plainto_tsquery('french', ${query})
      ORDER BY ts_rank(search, plainto_tsquery('french', ${query})) DESC
    `;
    return rows.map((r) => r.id);
  }

  async findPublicPaginated(
    params: {
      sector?: string;
      category?: string;
      idsFilter?: string[];
      type?: 'PHYSICAL' | 'DIGITAL';
      featured?: boolean;
      filters?: Record<string, string>;
      sort: 'newest' | 'price_asc' | 'price_desc' | 'name_asc';
      page: number;
      pageSize: number;
    },
    db?: DbClient,
  ): Promise<{ items: PublicProductRow[]; total: number }> {
    const client = this.resolveDb(db);
    const andConditions: Prisma.ProductWhereInput[] = [
      { isActive: true },
      { category: { isActive: true, sector: { isActive: true } } },
    ];

    if (params.sector) {
      andConditions.push({ category: { sector: { slug: params.sector } } });
    }
    if (params.category) {
      andConditions.push({ category: { slug: params.category } });
    }
    if (params.type) {
      andConditions.push({
        type: params.type === 'PHYSICAL' ? ProductType.PHYSICAL : ProductType.DIGITAL,
      });
    }
    if (params.featured !== undefined) {
      andConditions.push({ isFeatured: params.featured });
    }
    if (params.idsFilter !== undefined) {
      if (params.idsFilter.length === 0) {
        return { items: [], total: 0 };
      }
      andConditions.push({ id: { in: params.idsFilter } });
    }
    if (params.filters) {
      for (const [key, rawValue] of Object.entries(params.filters)) {
        if (rawValue.trim().length > 0) {
          andConditions.push({
            attributes: {
              path: [key],
              equals: parseFilterValue(rawValue),
            },
          });
        }
      }
    }

    const where: Prisma.ProductWhereInput = { AND: andConditions };
    const skip = (params.page - 1) * params.pageSize;

    if (params.sort === 'price_asc' || params.sort === 'price_desc') {
      const allMatching = await client.product.findMany({
        where,
        include: publicProductInclude,
      });
      const sorted = [...allMatching].sort((a, b) => {
        const minA = a.variants[0]?.priceXof ?? Number.MAX_SAFE_INTEGER;
        const minB = b.variants[0]?.priceXof ?? Number.MAX_SAFE_INTEGER;
        return params.sort === 'price_asc' ? minA - minB : minB - minA;
      });
      return {
        items: sorted.slice(skip, skip + params.pageSize),
        total: sorted.length,
      };
    }

    const orderBy: Prisma.ProductOrderByWithRelationInput =
      params.sort === 'name_asc' ? { name: 'asc' } : { createdAt: 'desc' };

    const [items, total] = await Promise.all([
      client.product.findMany({
        where,
        include: publicProductInclude,
        orderBy,
        skip,
        take: params.pageSize,
      }),
      client.product.count({ where }),
    ]);

    return { items, total };
  }

  async findPublicBySlug(slug: string, db?: DbClient): Promise<PublicProductRow | null> {
    return this.resolveDb(db).product.findFirst({
      where: {
        slug,
        isActive: true,
        category: { isActive: true, sector: { isActive: true } },
      },
      include: publicProductInclude,
    });
  }

  async findSimilarPublic(
    productId: string,
    sectorId: string,
    limit = 4,
    db?: DbClient,
  ): Promise<PublicProductRow[]> {
    return this.resolveDb(db).product.findMany({
      where: {
        id: { not: productId },
        isActive: true,
        category: { isActive: true, sectorId, sector: { isActive: true } },
      },
      include: publicProductInclude,
      orderBy: [{ isFeatured: 'desc' }, { createdAt: 'desc' }],
      take: limit,
    });
  }

  async findAdminPaginated(
    params: {
      sectorId?: string;
      categoryId?: string;
      q?: string;
      isActive?: boolean;
      page: number;
      pageSize: number;
    },
    db?: DbClient,
  ): Promise<{ items: AdminProductRow[]; total: number }> {
    const client = this.resolveDb(db);
    const where: Prisma.ProductWhereInput = {
      ...(params.categoryId ? { categoryId: params.categoryId } : {}),
      ...(params.sectorId ? { category: { sectorId: params.sectorId } } : {}),
      ...(params.isActive !== undefined ? { isActive: params.isActive } : {}),
      ...(params.q
        ? {
            OR: [
              { name: { contains: params.q, mode: 'insensitive' } },
              { slug: { contains: params.q, mode: 'insensitive' } },
              { variants: { some: { sku: { contains: params.q, mode: 'insensitive' } } } },
            ],
          }
        : {}),
    };

    const skip = (params.page - 1) * params.pageSize;
    const [items, total] = await Promise.all([
      client.product.findMany({
        where,
        include: adminProductInclude,
        orderBy: { createdAt: 'desc' },
        skip,
        take: params.pageSize,
      }),
      client.product.count({ where }),
    ]);

    return { items, total };
  }

  async findById(id: string, db?: DbClient): Promise<AdminProductRow | null> {
    return this.resolveDb(db).product.findUnique({
      where: { id },
      include: adminProductInclude,
    });
  }

  async findBySlug(
    slug: string,
    excludeId?: string,
    db?: DbClient,
  ): Promise<{ id: string } | null> {
    return this.resolveDb(db).product.findFirst({
      where: {
        slug,
        ...(excludeId ? { NOT: { id: excludeId } } : {}),
      },
      select: { id: true },
    });
  }

  async findExistingSkus(
    skus: string[],
    excludeVariantId?: string,
    db?: DbClient,
  ): Promise<string[]> {
    const rows = await this.resolveDb(db).productVariant.findMany({
      where: {
        sku: { in: skus },
        ...(excludeVariantId ? { NOT: { id: excludeVariantId } } : {}),
      },
      select: { sku: true },
    });
    return rows.map((r) => r.sku);
  }

  async createProductWithVariants(
    data: {
      categoryId: string;
      type: 'PHYSICAL' | 'DIGITAL';
      name: string;
      slug: string;
      description: string | null;
      attributes: Record<string, unknown>;
      requiresShipping: boolean;
      isFeatured: boolean;
      isActive: boolean;
      actorId: string;
      variants: Array<{
        sku: string;
        label: string | null;
        priceXof: number;
        options: Record<string, unknown>;
        isActive: boolean;
        initialStock: number;
        digitalAsset?: { storageRef: string; fileName: string };
      }>;
    },
    db?: DbClient,
  ): Promise<AdminProductRow> {
    const client = this.resolveDb(db);
    const product = await client.product.create({
      data: {
        categoryId: data.categoryId,
        type: data.type === 'PHYSICAL' ? ProductType.PHYSICAL : ProductType.DIGITAL,
        name: data.name,
        slug: data.slug,
        description: data.description,
        attributes: data.attributes as Prisma.InputJsonValue,
        requiresShipping: data.requiresShipping,
        isFeatured: data.isFeatured,
        isActive: data.isActive,
      },
    });

    for (const v of data.variants) {
      const variant = await client.productVariant.create({
        data: {
          productId: product.id,
          sku: v.sku,
          label: v.label,
          priceXof: v.priceXof,
          options: v.options as Prisma.InputJsonValue,
          isActive: v.isActive,
        },
      });

      if (data.type === 'PHYSICAL') {
        await client.stockItem.create({
          data: {
            variantId: variant.id,
            onHand: v.initialStock,
            reserved: 0,
          },
        });
        if (v.initialStock > 0) {
          await client.stockMovement.create({
            data: {
              variantId: variant.id,
              delta: v.initialStock,
              reason: StockMovementReason.RECEIPT,
              actorId: data.actorId,
              note: 'Stock initial à la création du produit',
            },
          });
        }
      } else if (v.digitalAsset) {
        await client.digitalAsset.create({
          data: {
            variantId: variant.id,
            storageRef: v.digitalAsset.storageRef,
            fileName: v.digitalAsset.fileName,
          },
        });
      }
    }

    const full = await client.product.findUniqueOrThrow({
      where: { id: product.id },
      include: adminProductInclude,
    });
    return full;
  }

  async updateProduct(
    id: string,
    data: {
      categoryId?: string;
      name?: string;
      slug?: string;
      description?: string | null;
      attributes?: Record<string, unknown>;
      requiresShipping?: boolean;
      isFeatured?: boolean;
      isActive?: boolean;
    },
    db?: DbClient,
  ): Promise<AdminProductRow> {
    const payload: Prisma.ProductUpdateInput = {
      ...(data.categoryId !== undefined ? { category: { connect: { id: data.categoryId } } } : {}),
      ...(data.name !== undefined ? { name: data.name } : {}),
      ...(data.slug !== undefined ? { slug: data.slug } : {}),
      ...(data.description !== undefined ? { description: data.description } : {}),
      ...(data.attributes !== undefined
        ? { attributes: data.attributes as Prisma.InputJsonValue }
        : {}),
      ...(data.requiresShipping !== undefined ? { requiresShipping: data.requiresShipping } : {}),
      ...(data.isFeatured !== undefined ? { isFeatured: data.isFeatured } : {}),
      ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
    };

    return this.resolveDb(db).product.update({
      where: { id },
      data: payload,
      include: adminProductInclude,
    });
  }

  async countProductOrderItems(productId: string, db?: DbClient): Promise<number> {
    return this.resolveDb(db).orderItem.count({
      where: { variant: { productId } },
    });
  }

  async deleteProductCascade(productId: string, db?: DbClient): Promise<void> {
    const client = this.resolveDb(db);
    const variants = await client.productVariant.findMany({
      where: { productId },
      select: { id: true },
    });
    const variantIds = variants.map((v) => v.id);

    if (variantIds.length > 0) {
      await client.cartItem.deleteMany({ where: { variantId: { in: variantIds } } });
      await client.stockMovement.deleteMany({ where: { variantId: { in: variantIds } } });
      await client.stockItem.deleteMany({ where: { variantId: { in: variantIds } } });
      await client.digitalAsset.deleteMany({ where: { variantId: { in: variantIds } } });
      await client.productVariant.deleteMany({ where: { id: { in: variantIds } } });
    }
    await client.product.delete({ where: { id: productId } });
  }

  async findVariantById(id: string, db?: DbClient) {
    return this.resolveDb(db).productVariant.findUnique({
      where: { id },
      include: { product: { select: { id: true, type: true } } },
    });
  }

  async createVariant(
    productId: string,
    productType: ProductType,
    data: {
      sku: string;
      label: string | null;
      priceXof: number;
      options: Record<string, unknown>;
      isActive: boolean;
      initialStock: number;
      actorId: string;
      digitalAsset?: { storageRef: string; fileName: string };
    },
    db?: DbClient,
  ) {
    const client = this.resolveDb(db);
    const variant = await client.productVariant.create({
      data: {
        productId,
        sku: data.sku,
        label: data.label,
        priceXof: data.priceXof,
        options: data.options as Prisma.InputJsonValue,
        isActive: data.isActive,
      },
    });

    if (productType === ProductType.PHYSICAL) {
      await client.stockItem.create({
        data: { variantId: variant.id, onHand: data.initialStock, reserved: 0 },
      });
      if (data.initialStock > 0) {
        await client.stockMovement.create({
          data: {
            variantId: variant.id,
            delta: data.initialStock,
            reason: StockMovementReason.RECEIPT,
            actorId: data.actorId,
            note: 'Stock initial de la variante',
          },
        });
      }
    } else if (data.digitalAsset) {
      await client.digitalAsset.create({
        data: {
          variantId: variant.id,
          storageRef: data.digitalAsset.storageRef,
          fileName: data.digitalAsset.fileName,
        },
      });
    }

    return client.productVariant.findUniqueOrThrow({
      where: { id: variant.id },
      include: {
        stock: { select: { onHand: true, reserved: true } },
        digitalAsset: { select: { id: true, storageRef: true, fileName: true } },
      },
    });
  }

  async updateVariant(
    id: string,
    data: {
      sku?: string;
      label?: string | null;
      priceXof?: number;
      options?: Record<string, unknown>;
      isActive?: boolean;
    },
    db?: DbClient,
  ) {
    const payload: Prisma.ProductVariantUpdateInput = {
      ...(data.sku !== undefined ? { sku: data.sku } : {}),
      ...(data.label !== undefined ? { label: data.label } : {}),
      ...(data.priceXof !== undefined ? { priceXof: data.priceXof } : {}),
      ...(data.options !== undefined ? { options: data.options as Prisma.InputJsonValue } : {}),
      ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
    };
    return this.resolveDb(db).productVariant.update({
      where: { id },
      data: payload,
      include: { stock: { select: { onHand: true, reserved: true } } },
    });
  }

  async countProductVariants(productId: string, db?: DbClient): Promise<number> {
    return this.resolveDb(db).productVariant.count({ where: { productId } });
  }

  async countVariantOrderItems(variantId: string, db?: DbClient): Promise<number> {
    return this.resolveDb(db).orderItem.count({ where: { variantId } });
  }

  async deleteVariantCascade(variantId: string, db?: DbClient): Promise<void> {
    const client = this.resolveDb(db);
    await client.cartItem.deleteMany({ where: { variantId } });
    await client.stockMovement.deleteMany({ where: { variantId } });
    await client.stockItem.deleteMany({ where: { variantId } });
    await client.digitalAsset.deleteMany({ where: { variantId } });
    await client.productVariant.delete({ where: { id: variantId } });
  }

  async createImage(
    data: {
      productId: string;
      cloudinaryPublicId: string;
      url: string;
      alt: string;
      position: number;
    },
    db?: DbClient,
  ) {
    return this.resolveDb(db).productImage.create({ data });
  }

  async findImageById(imageId: string, productId: string, db?: DbClient) {
    return this.resolveDb(db).productImage.findFirst({
      where: { id: imageId, productId },
    });
  }

  async deleteImage(imageId: string, db?: DbClient): Promise<void> {
    await this.resolveDb(db).productImage.delete({ where: { id: imageId } });
  }

  async getSitemapEntries(db?: DbClient) {
    const client = this.resolveDb(db);
    const [sectors, products] = await Promise.all([
      client.sector.findMany({
        where: { isActive: true },
        select: { slug: true, updatedAt: true },
      }),
      client.product.findMany({
        where: { isActive: true, category: { isActive: true, sector: { isActive: true } } },
        select: { slug: true, updatedAt: true },
      }),
    ]);
    return { sectors, products };
  }
}
