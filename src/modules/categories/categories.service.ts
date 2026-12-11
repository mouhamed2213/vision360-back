import { runInTransaction } from '../../infrastructure/database/transaction.js';
import { AppError } from '../../shared/errors/app-error.js';
import { slugify } from '../../shared/utils/slug.js';
import type { AuditRepository } from '../audit/audit.repository.js';
import type {
  AttributeDefinitionRecord,
  CategoriesRepository,
  CategoryRecord,
  CategoryWithAttributes,
} from './categories.repository.js';
import type {
  CreateAttributeInput,
  CreateCategoryInput,
  UpdateAttributeInput,
  UpdateCategoryInput,
} from './categories.validators.js';

export interface CategoryTreeNode extends CategoryWithAttributes {
  children: CategoryTreeNode[];
}

export interface CategoriesServiceDeps {
  categoriesRepository: CategoriesRepository;
  auditRepository: AuditRepository;
}

export class CategoriesService {
  private readonly categoriesRepo: CategoriesRepository;
  private readonly auditRepo: AuditRepository;

  constructor(deps: CategoriesServiceDeps) {
    this.categoriesRepo = deps.categoriesRepository;
    this.auditRepo = deps.auditRepository;
  }

  async listPublicTree(sectorFilter?: string): Promise<CategoryTreeNode[]> {
    const flat = await this.categoriesRepo.findAllActivePublic(sectorFilter);
    const byId = new Map<string, CategoryTreeNode>();
    const roots: CategoryTreeNode[] = [];

    for (const row of flat) {
      byId.set(row.id, { ...row, children: [] });
    }

    for (const node of byId.values()) {
      if (node.parentId && byId.has(node.parentId)) {
        byId.get(node.parentId)?.children.push(node);
      } else {
        roots.push(node);
      }
    }

    return roots;
  }

  async listAdmin(sectorId?: string) {
    const rows = await this.categoriesRepo.findAllAdmin(sectorId);
    return rows.map(({ _count, ...cat }) => ({
      ...cat,
      childrenCount: _count.children,
      productsCount: _count.products,
      attributesCount: _count.attributes,
    }));
  }

  async createCategory(input: CreateCategoryInput, actorId: string): Promise<CategoryRecord> {
    const sectorOk = await this.categoriesRepo.sectorExists(input.sectorId);
    if (!sectorOk) {
      throw AppError.notFound('Secteur introuvable.');
    }

    if (input.parentId) {
      const parent = await this.categoriesRepo.findById(input.parentId);
      if (!parent || parent.sectorId !== input.sectorId) {
        throw AppError.validation([
          {
            path: 'body.parentId',
            message: 'La catégorie parente doit appartenir au même secteur.',
          },
        ]);
      }
    }

    const slug = input.slug ?? slugify(input.name);
    if (!slug) {
      throw AppError.validation([{ path: 'body.name', message: 'Impossible de générer un slug.' }]);
    }

    const existing = await this.categoriesRepo.findBySectorAndSlug(input.sectorId, slug);
    if (existing) {
      throw AppError.conflict(
        'CATEGORY_ALREADY_EXISTS',
        'Une catégorie avec ce slug existe déjà dans ce secteur.',
      );
    }

    return runInTransaction(
      async (tx) => {
        const created = await this.categoriesRepo.create(
          {
            sectorId: input.sectorId,
            parentId: input.parentId ?? null,
            name: input.name,
            slug,
            ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
            ...(input.position !== undefined ? { position: input.position } : {}),
          },
          tx,
        );

        await this.auditRepo.create(
          {
            actorId,
            action: 'CATEGORY_CREATED',
            entity: 'Category',
            entityId: created.id,
            meta: { name: created.name, slug: created.slug, sectorId: created.sectorId },
          },
          tx,
        );

        return created;
      },
      { prisma: this.categoriesRepo.getPrismaClient() },
    );
  }

  async updateCategory(
    id: string,
    input: UpdateCategoryInput,
    actorId: string,
  ): Promise<CategoryRecord> {
    const current = await this.categoriesRepo.findById(id);
    if (!current) {
      throw AppError.notFound('Catégorie introuvable.');
    }

    if (input.parentId !== undefined && input.parentId !== null) {
      if (input.parentId === id) {
        throw AppError.validation([
          { path: 'body.parentId', message: 'Une catégorie ne peut pas être son propre parent.' },
        ]);
      }
      const parent = await this.categoriesRepo.findById(input.parentId);
      if (!parent || parent.sectorId !== current.sectorId) {
        throw AppError.validation([
          {
            path: 'body.parentId',
            message: 'La catégorie parente doit appartenir au même secteur.',
          },
        ]);
      }
    }

    const nextSlug = input.slug ?? (input.name ? slugify(input.name) : current.slug);
    const conflict = await this.categoriesRepo.findBySectorAndSlug(current.sectorId, nextSlug, id);
    if (conflict) {
      throw AppError.conflict(
        'CATEGORY_ALREADY_EXISTS',
        'Une catégorie avec ce slug existe déjà dans ce secteur.',
      );
    }

    return runInTransaction(
      async (tx) => {
        const updated = await this.categoriesRepo.update(
          id,
          {
            ...(input.parentId !== undefined ? { parentId: input.parentId } : {}),
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.slug !== undefined || input.name !== undefined ? { slug: nextSlug } : {}),
            ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
            ...(input.position !== undefined ? { position: input.position } : {}),
          },
          tx,
        );

        await this.auditRepo.create(
          {
            actorId,
            action: 'CATEGORY_UPDATED',
            entity: 'Category',
            entityId: updated.id,
            meta: { name: updated.name, isActive: updated.isActive },
          },
          tx,
        );

        return updated;
      },
      { prisma: this.categoriesRepo.getPrismaClient() },
    );
  }

  async deleteCategory(id: string, actorId: string): Promise<void> {
    const current = await this.categoriesRepo.findById(id);
    if (!current) {
      throw AppError.notFound('Catégorie introuvable.');
    }

    const [childrenCount, productsCount, orderedCount] = await Promise.all([
      this.categoriesRepo.countChildren(id),
      this.categoriesRepo.countProducts(id),
      this.categoriesRepo.countOrderedItems(id),
    ]);

    if (orderedCount > 0) {
      throw AppError.conflict(
        'CATEGORY_HAS_ORDERS',
        'Impossible de supprimer une catégorie liée à des commandes passées. Désactivez-la à la place.',
      );
    }

    if (productsCount > 0) {
      throw AppError.conflict(
        'CATEGORY_HAS_PRODUCTS',
        'Impossible de supprimer une catégorie contenant des produits. Désactivez-la à la place.',
      );
    }

    if (childrenCount > 0) {
      throw AppError.conflict(
        'CATEGORY_HAS_CHILDREN',
        'Impossible de supprimer une catégorie contenant des sous-catégories.',
      );
    }

    await runInTransaction(
      async (tx) => {
        await this.categoriesRepo.delete(id, tx);
        await this.auditRepo.create(
          {
            actorId,
            action: 'CATEGORY_DELETED',
            entity: 'Category',
            entityId: id,
            meta: { name: current.name, slug: current.slug },
          },
          tx,
        );
      },
      { prisma: this.categoriesRepo.getPrismaClient() },
    );
  }

  async listAttributes(categoryId?: string): Promise<AttributeDefinitionRecord[]> {
    return this.categoriesRepo.listAttributes(categoryId);
  }

  async createAttribute(
    input: CreateAttributeInput,
    actorId: string,
  ): Promise<AttributeDefinitionRecord> {
    const category = await this.categoriesRepo.findById(input.categoryId);
    if (!category) {
      throw AppError.notFound('Catégorie introuvable.');
    }

    const existing = await this.categoriesRepo.findAttributeByCategoryAndKey(
      input.categoryId,
      input.key,
    );
    if (existing) {
      throw AppError.conflict(
        'ATTRIBUTE_KEY_ALREADY_EXISTS',
        'Un attribut avec cette clé existe déjà pour cette catégorie.',
      );
    }

    return runInTransaction(
      async (tx) => {
        const created = await this.categoriesRepo.createAttribute(
          {
            categoryId: input.categoryId,
            key: input.key,
            label: input.label,
            type: input.type,
            options: input.type === 'ENUM' ? (input.options ?? []) : null,
            ...(input.isFilterable !== undefined ? { isFilterable: input.isFilterable } : {}),
            ...(input.isRequired !== undefined ? { isRequired: input.isRequired } : {}),
          },
          tx,
        );

        await this.auditRepo.create(
          {
            actorId,
            action: 'ATTRIBUTE_CREATED',
            entity: 'AttributeDefinition',
            entityId: created.id,
            meta: { categoryId: created.categoryId, key: created.key, type: created.type },
          },
          tx,
        );

        return created;
      },
      { prisma: this.categoriesRepo.getPrismaClient() },
    );
  }

  async updateAttribute(
    id: string,
    input: UpdateAttributeInput,
    actorId: string,
  ): Promise<AttributeDefinitionRecord> {
    const current = await this.categoriesRepo.findAttributeById(id);
    if (!current) {
      throw AppError.notFound("Définition d'attribut introuvable.");
    }

    const nextType = input.type ?? current.type;
    const nextOptions =
      input.options !== undefined
        ? input.options
        : Array.isArray(current.options)
          ? (current.options as string[])
          : null;

    if (nextType === 'ENUM' && (!nextOptions || nextOptions.length === 0)) {
      throw AppError.validation([
        {
          path: 'body.options',
          message: 'Un attribut de type ENUM doit définir au moins une option.',
        },
      ]);
    }

    return runInTransaction(
      async (tx) => {
        const updated = await this.categoriesRepo.updateAttribute(
          id,
          {
            ...(input.label !== undefined ? { label: input.label } : {}),
            ...(input.type !== undefined ? { type: input.type } : {}),
            ...(input.options !== undefined ? { options: input.options } : {}),
            ...(input.isFilterable !== undefined ? { isFilterable: input.isFilterable } : {}),
            ...(input.isRequired !== undefined ? { isRequired: input.isRequired } : {}),
          },
          tx,
        );

        await this.auditRepo.create(
          {
            actorId,
            action: 'ATTRIBUTE_UPDATED',
            entity: 'AttributeDefinition',
            entityId: updated.id,
            meta: { key: updated.key, type: updated.type },
          },
          tx,
        );

        return updated;
      },
      { prisma: this.categoriesRepo.getPrismaClient() },
    );
  }

  async deleteAttribute(id: string, actorId: string): Promise<void> {
    const current = await this.categoriesRepo.findAttributeById(id);
    if (!current) {
      throw AppError.notFound("Définition d'attribut introuvable.");
    }

    await runInTransaction(
      async (tx) => {
        await this.categoriesRepo.deleteAttribute(id, tx);
        await this.auditRepo.create(
          {
            actorId,
            action: 'ATTRIBUTE_DELETED',
            entity: 'AttributeDefinition',
            entityId: id,
            meta: { key: current.key, categoryId: current.categoryId },
          },
          tx,
        );
      },
      { prisma: this.categoriesRepo.getPrismaClient() },
    );
  }
}
