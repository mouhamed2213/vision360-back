import { runInTransaction } from '../../infrastructure/database/transaction.js';
import type { StorageService } from '../../infrastructure/storage/cloudinary.service.js';
import { AppError } from '../../shared/errors/app-error.js';
import { slugify } from '../../shared/utils/slug.js';
import type { AuditRepository } from '../audit/audit.repository.js';
import { validateProductAttributes } from './attributes-validator.js';
import type { ProductsRepository } from './products.repository.js';
import type {
  AdminProductsQuery,
  CreateProductInput,
  CreateVariantInput,
  PublicProductsQuery,
  UpdateProductInput,
  UpdateVariantInput,
} from './products.validators.js';

export interface ProductsServiceDeps {
  productsRepository: ProductsRepository;
  auditRepository: AuditRepository;
  storageService: StorageService;
  frontOrigin: string;
}

export class ProductsService {
  private readonly productsRepo: ProductsRepository;
  private readonly auditRepo: AuditRepository;
  private readonly storageService: StorageService;
  private readonly frontOrigin: string;

  constructor(deps: ProductsServiceDeps) {
    this.productsRepo = deps.productsRepository;
    this.auditRepo = deps.auditRepository;
    this.storageService = deps.storageService;
    this.frontOrigin = deps.frontOrigin.replace(/\/$/, '');
  }

  async listPublic(query: PublicProductsQuery) {
    let idsFilter: string[] | undefined;
    if (query.q && query.q.trim().length > 0) {
      idsFilter = await this.productsRepo.searchProductIdsByFullText(query.q.trim());
    }

    const { items, total } = await this.productsRepo.findPublicPaginated({
      ...(query.sector ? { sector: query.sector } : {}),
      ...(query.category ? { category: query.category } : {}),
      ...(idsFilter !== undefined ? { idsFilter } : {}),
      ...(query.type ? { type: query.type } : {}),
      ...(query.featured !== undefined ? { featured: query.featured === 'true' } : {}),
      ...(query.filters ? { filters: query.filters } : {}),
      sort: query.sort,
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

  async getPublicBySlug(slug: string) {
    const product = await this.productsRepo.findPublicBySlug(slug);
    if (!product) {
      throw AppError.notFound('Produit introuvable.');
    }

    const similar = await this.productsRepo.findSimilarPublic(
      product.id,
      product.category.sector.id,
      4,
    );

    return { ...product, similar };
  }

  async listAdmin(query: AdminProductsQuery) {
    const { items, total } = await this.productsRepo.findAdminPaginated({
      ...(query.sectorId ? { sectorId: query.sectorId } : {}),
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      ...(query.q ? { q: query.q } : {}),
      ...(query.isActive !== undefined ? { isActive: query.isActive === 'true' } : {}),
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

  async createProduct(input: CreateProductInput, actorId: string) {
    const categoryOk = await this.productsRepo.categoryExists(input.categoryId);
    if (!categoryOk) {
      throw AppError.notFound('Catégorie introuvable.');
    }

    const slug = input.slug ?? slugify(input.name);
    if (!slug) {
      throw AppError.validation([{ path: 'body.name', message: 'Impossible de générer un slug.' }]);
    }

    const existingSlug = await this.productsRepo.findBySlug(slug);
    if (existingSlug) {
      throw AppError.conflict(
        'PRODUCT_SLUG_ALREADY_EXISTS',
        'Un produit avec ce slug existe déjà.',
      );
    }

    const skus = input.variants.map((v) => v.sku);
    if (new Set(skus).size !== skus.length) {
      throw AppError.validation([
        { path: 'body.variants', message: 'Les SKU doivent être uniques.' },
      ]);
    }
    const existingSkus = await this.productsRepo.findExistingSkus(skus);
    if (existingSkus.length > 0) {
      throw AppError.conflict(
        'SKU_ALREADY_EXISTS',
        `SKU déjà utilisé : ${existingSkus.join(', ')}.`,
      );
    }

    const definitions = await this.productsRepo.getInheritedAttributeDefinitions(input.categoryId);
    const validatedAttributes = validateProductAttributes(definitions, input.attributes ?? {});

    const requiresShipping = input.type === 'DIGITAL' ? false : (input.requiresShipping ?? true);

    return runInTransaction(
      async (tx) => {
        const created = await this.productsRepo.createProductWithVariants(
          {
            categoryId: input.categoryId,
            type: input.type,
            name: input.name,
            slug,
            description: input.description ?? null,
            attributes: validatedAttributes,
            requiresShipping,
            isFeatured: input.isFeatured ?? false,
            isActive: input.isActive ?? true,
            actorId,
            variants: input.variants.map((v) => ({
              sku: v.sku,
              label: v.label ?? null,
              priceXof: v.priceXof,
              options: v.options ?? {},
              isActive: v.isActive ?? true,
              initialStock: v.initialStock ?? 0,
              ...(v.digitalAsset ? { digitalAsset: v.digitalAsset } : {}),
            })),
          },
          tx,
        );

        await this.auditRepo.create(
          {
            actorId,
            action: 'PRODUCT_CREATED',
            entity: 'Product',
            entityId: created.id,
            meta: { name: created.name, slug: created.slug, type: created.type },
          },
          tx,
        );

        return created;
      },
      { prisma: this.productsRepo.getPrismaClient() },
    );
  }

  async updateProduct(id: string, input: UpdateProductInput, actorId: string) {
    const current = await this.productsRepo.findById(id);
    if (!current) {
      throw AppError.notFound('Produit introuvable.');
    }

    const targetCategoryId = input.categoryId ?? current.categoryId;
    if (input.categoryId) {
      const ok = await this.productsRepo.categoryExists(input.categoryId);
      if (!ok) {
        throw AppError.notFound('Catégorie introuvable.');
      }
    }

    const nextSlug = input.slug ?? (input.name ? slugify(input.name) : current.slug);
    const slugConflict = await this.productsRepo.findBySlug(nextSlug, id);
    if (slugConflict) {
      throw AppError.conflict(
        'PRODUCT_SLUG_ALREADY_EXISTS',
        'Un produit avec ce slug existe déjà.',
      );
    }

    let validatedAttributes: Record<string, unknown> | undefined;
    if (input.attributes !== undefined || input.categoryId !== undefined) {
      const definitions =
        await this.productsRepo.getInheritedAttributeDefinitions(targetCategoryId);
      const rawAttrs =
        input.attributes ??
        (typeof current.attributes === 'object' && current.attributes !== null
          ? (current.attributes as Record<string, unknown>)
          : {});
      validatedAttributes = validateProductAttributes(definitions, rawAttrs);
    }

    return runInTransaction(
      async (tx) => {
        const updated = await this.productsRepo.updateProduct(
          id,
          {
            ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.slug !== undefined || input.name !== undefined ? { slug: nextSlug } : {}),
            ...(input.description !== undefined ? { description: input.description } : {}),
            ...(validatedAttributes !== undefined ? { attributes: validatedAttributes } : {}),
            ...(input.requiresShipping !== undefined
              ? {
                  requiresShipping: current.type === 'DIGITAL' ? false : input.requiresShipping,
                }
              : {}),
            ...(input.isFeatured !== undefined ? { isFeatured: input.isFeatured } : {}),
            ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          },
          tx,
        );

        await this.auditRepo.create(
          {
            actorId,
            action: 'PRODUCT_UPDATED',
            entity: 'Product',
            entityId: updated.id,
            meta: { name: updated.name, isActive: updated.isActive },
          },
          tx,
        );

        return updated;
      },
      { prisma: this.productsRepo.getPrismaClient() },
    );
  }

  async deleteProduct(id: string, actorId: string): Promise<void> {
    const current = await this.productsRepo.findById(id);
    if (!current) {
      throw AppError.notFound('Produit introuvable.');
    }

    const orderedCount = await this.productsRepo.countProductOrderItems(id);
    if (orderedCount > 0) {
      throw AppError.conflict(
        'PRODUCT_HAS_ORDERS',
        'Impossible de supprimer un produit déjà commandé. Désactivez-le à la place.',
      );
    }

    for (const img of current.images) {
      await this.storageService.deleteAsset(img.cloudinaryPublicId);
    }

    await runInTransaction(
      async (tx) => {
        await this.productsRepo.deleteProductCascade(id, tx);
        await this.auditRepo.create(
          {
            actorId,
            action: 'PRODUCT_DELETED',
            entity: 'Product',
            entityId: id,
            meta: { name: current.name, slug: current.slug },
          },
          tx,
        );
      },
      { prisma: this.productsRepo.getPrismaClient() },
    );
  }

  async addVariant(productId: string, input: CreateVariantInput, actorId: string) {
    const product = await this.productsRepo.findById(productId);
    if (!product) {
      throw AppError.notFound('Produit introuvable.');
    }

    const existingSkus = await this.productsRepo.findExistingSkus([input.sku]);
    if (existingSkus.length > 0) {
      throw AppError.conflict('SKU_ALREADY_EXISTS', `SKU déjà utilisé : ${input.sku}.`);
    }

    return runInTransaction(
      async (tx) => {
        const variant = await this.productsRepo.createVariant(
          productId,
          product.type,
          {
            sku: input.sku,
            label: input.label ?? null,
            priceXof: input.priceXof,
            options: input.options ?? {},
            isActive: input.isActive ?? true,
            initialStock: input.initialStock ?? 0,
            actorId,
            ...(input.digitalAsset ? { digitalAsset: input.digitalAsset } : {}),
          },
          tx,
        );

        await this.auditRepo.create(
          {
            actorId,
            action: 'VARIANT_CREATED',
            entity: 'ProductVariant',
            entityId: variant.id,
            meta: { productId, sku: variant.sku, priceXof: variant.priceXof },
          },
          tx,
        );

        return variant;
      },
      { prisma: this.productsRepo.getPrismaClient() },
    );
  }

  async updateVariant(variantId: string, input: UpdateVariantInput, actorId: string) {
    const existing = await this.productsRepo.findVariantById(variantId);
    if (!existing) {
      throw AppError.notFound('Variante introuvable.');
    }

    if (input.sku) {
      const conflicts = await this.productsRepo.findExistingSkus([input.sku], variantId);
      if (conflicts.length > 0) {
        throw AppError.conflict('SKU_ALREADY_EXISTS', `SKU déjà utilisé : ${input.sku}.`);
      }
    }

    return runInTransaction(
      async (tx) => {
        const updated = await this.productsRepo.updateVariant(variantId, input, tx);
        await this.auditRepo.create(
          {
            actorId,
            action: 'VARIANT_UPDATED',
            entity: 'ProductVariant',
            entityId: variantId,
            meta: { sku: updated.sku, priceXof: updated.priceXof },
          },
          tx,
        );
        return updated;
      },
      { prisma: this.productsRepo.getPrismaClient() },
    );
  }

  async deleteVariant(variantId: string, actorId: string): Promise<void> {
    const existing = await this.productsRepo.findVariantById(variantId);
    if (!existing) {
      throw AppError.notFound('Variante introuvable.');
    }

    const [orderedCount, totalVariants] = await Promise.all([
      this.productsRepo.countVariantOrderItems(variantId),
      this.productsRepo.countProductVariants(existing.productId),
    ]);

    if (orderedCount > 0) {
      throw AppError.conflict(
        'VARIANT_HAS_ORDERS',
        'Impossible de supprimer une variante déjà commandée. Désactivez-la à la place.',
      );
    }

    if (totalVariants <= 1) {
      throw AppError.conflict(
        'LAST_VARIANT_REQUIRED',
        'Un produit doit conserver au moins une variante.',
      );
    }

    await runInTransaction(
      async (tx) => {
        await this.productsRepo.deleteVariantCascade(variantId, tx);
        await this.auditRepo.create(
          {
            actorId,
            action: 'VARIANT_DELETED',
            entity: 'ProductVariant',
            entityId: variantId,
            meta: { productId: existing.productId, sku: existing.sku },
          },
          tx,
        );
      },
      { prisma: this.productsRepo.getPrismaClient() },
    );
  }

  async uploadProductImage(
    productId: string,
    file: { buffer: Buffer; mimetype: string; originalname: string },
    meta: { alt: string; position?: number },
    actorId: string,
  ) {
    const product = await this.productsRepo.findById(productId);
    if (!product) {
      throw AppError.notFound('Produit introuvable.');
    }

    const uploaded = await this.storageService.uploadProductImage({
      buffer: file.buffer,
      mimeType: file.mimetype,
      originalName: file.originalname,
    });

    return runInTransaction(
      async (tx) => {
        const image = await this.productsRepo.createImage(
          {
            productId,
            cloudinaryPublicId: uploaded.publicId,
            url: uploaded.url,
            alt: meta.alt,
            position: meta.position ?? product.images.length,
          },
          tx,
        );

        await this.auditRepo.create(
          {
            actorId,
            action: 'PRODUCT_IMAGE_ADDED',
            entity: 'ProductImage',
            entityId: image.id,
            meta: { productId, publicId: uploaded.publicId },
          },
          tx,
        );

        return image;
      },
      { prisma: this.productsRepo.getPrismaClient() },
    );
  }

  async deleteProductImage(productId: string, imageId: string, actorId: string): Promise<void> {
    const image = await this.productsRepo.findImageById(imageId, productId);
    if (!image) {
      throw AppError.notFound('Image introuvable.');
    }

    await this.storageService.deleteAsset(image.cloudinaryPublicId);

    await runInTransaction(
      async (tx) => {
        await this.productsRepo.deleteImage(imageId, tx);
        await this.auditRepo.create(
          {
            actorId,
            action: 'PRODUCT_IMAGE_DELETED',
            entity: 'ProductImage',
            entityId: imageId,
            meta: { productId },
          },
          tx,
        );
      },
      { prisma: this.productsRepo.getPrismaClient() },
    );
  }

  async buildSitemapXml(): Promise<string> {
    const { sectors, products } = await this.productsRepo.getSitemapEntries();
    const urls: Array<{ loc: string; lastmod?: string }> = [
      { loc: `${this.frontOrigin}/` },
      { loc: `${this.frontOrigin}/catalogue` },
      ...sectors.map((s) => ({
        loc: `${this.frontOrigin}/secteurs/${s.slug}`,
        lastmod: s.updatedAt.toISOString(),
      })),
      ...products.map((p) => ({
        loc: `${this.frontOrigin}/produits/${p.slug}`,
        lastmod: p.updatedAt.toISOString(),
      })),
    ];

    const body = urls
      .map(
        (u) =>
          `  <url><loc>${u.loc}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}</url>`,
      )
      .join('\n');

    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
  }

  buildRobotsTxt(): string {
    return `User-agent: *\nAllow: /\nDisallow: /admin\nSitemap: ${this.frontOrigin}/sitemap.xml\n`;
  }
}
