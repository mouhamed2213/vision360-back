import { Prisma, type AttributeType, type PrismaClient } from '../../generated/prisma/client.js';
import { getPrisma } from '../../infrastructure/database/prisma.js';
import type { DbClient } from '../../infrastructure/database/transaction.js';

export interface AttributeDefinitionRecord {
  id: string;
  categoryId: string;
  key: string;
  label: string;
  type: AttributeType;
  options: Prisma.JsonValue | null;
  isFilterable: boolean;
  isRequired: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface CategoryRecord {
  id: string;
  sectorId: string;
  parentId: string | null;
  name: string;
  slug: string;
  isActive: boolean;
  position: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface CategoryWithAttributes extends CategoryRecord {
  attributes: AttributeDefinitionRecord[];
}

export interface AdminCategoryRow extends CategoryRecord {
  sector: { id: string; name: string; slug: string; isActive: boolean };
  _count: { children: number; products: number; attributes: number };
}

export class CategoriesRepository {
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

  async findAllActivePublic(
    sectorFilter?: string,
    db?: DbClient,
  ): Promise<CategoryWithAttributes[]> {
    return this.resolveDb(db).category.findMany({
      where: {
        isActive: true,
        sector: {
          isActive: true,
          ...(sectorFilter
            ? {
                OR: [{ slug: sectorFilter }, { id: sectorFilter }],
              }
            : {}),
        },
      },
      orderBy: [{ position: 'asc' }, { name: 'asc' }],
      include: {
        attributes: {
          orderBy: { label: 'asc' },
        },
      },
    });
  }

  async findAllAdmin(sectorId?: string, db?: DbClient): Promise<AdminCategoryRow[]> {
    return this.resolveDb(db).category.findMany({
      where: sectorId ? { sectorId } : {},
      orderBy: [{ sector: { position: 'asc' } }, { position: 'asc' }, { name: 'asc' }],
      include: {
        sector: { select: { id: true, name: true, slug: true, isActive: true } },
        _count: { select: { children: true, products: true, attributes: true } },
      },
    });
  }

  async findById(id: string, db?: DbClient): Promise<CategoryRecord | null> {
    return this.resolveDb(db).category.findUnique({ where: { id } });
  }

  async findBySectorAndSlug(
    sectorId: string,
    slug: string,
    excludeId?: string,
    db?: DbClient,
  ): Promise<CategoryRecord | null> {
    return this.resolveDb(db).category.findFirst({
      where: {
        sectorId,
        slug,
        ...(excludeId ? { NOT: { id: excludeId } } : {}),
      },
    });
  }

  async sectorExists(sectorId: string, db?: DbClient): Promise<boolean> {
    const count = await this.resolveDb(db).sector.count({ where: { id: sectorId } });
    return count > 0;
  }

  async countChildren(categoryId: string, db?: DbClient): Promise<number> {
    return this.resolveDb(db).category.count({ where: { parentId: categoryId } });
  }

  async countProducts(categoryId: string, db?: DbClient): Promise<number> {
    return this.resolveDb(db).product.count({ where: { categoryId } });
  }

  async countOrderedItems(categoryId: string, db?: DbClient): Promise<number> {
    return this.resolveDb(db).orderItem.count({
      where: {
        variant: {
          product: { categoryId },
        },
      },
    });
  }

  async create(
    data: {
      sectorId: string;
      parentId?: string | null;
      name: string;
      slug: string;
      isActive?: boolean;
      position?: number;
    },
    db?: DbClient,
  ): Promise<CategoryRecord> {
    return this.resolveDb(db).category.create({
      data: {
        sectorId: data.sectorId,
        parentId: data.parentId ?? null,
        name: data.name,
        slug: data.slug,
        isActive: data.isActive ?? true,
        position: data.position ?? 0,
      },
    });
  }

  async update(
    id: string,
    data: {
      parentId?: string | null;
      name?: string;
      slug?: string;
      isActive?: boolean;
      position?: number;
    },
    db?: DbClient,
  ): Promise<CategoryRecord> {
    return this.resolveDb(db).category.update({
      where: { id },
      data,
    });
  }

  async delete(id: string, db?: DbClient): Promise<void> {
    await this.resolveDb(db).category.delete({ where: { id } });
  }

  async listAttributes(categoryId?: string, db?: DbClient): Promise<AttributeDefinitionRecord[]> {
    return this.resolveDb(db).attributeDefinition.findMany({
      where: categoryId ? { categoryId } : {},
      orderBy: [{ categoryId: 'asc' }, { label: 'asc' }],
    });
  }

  async findAttributeById(id: string, db?: DbClient): Promise<AttributeDefinitionRecord | null> {
    return this.resolveDb(db).attributeDefinition.findUnique({ where: { id } });
  }

  async findAttributeByCategoryAndKey(
    categoryId: string,
    key: string,
    db?: DbClient,
  ): Promise<AttributeDefinitionRecord | null> {
    return this.resolveDb(db).attributeDefinition.findUnique({
      where: { categoryId_key: { categoryId, key } },
    });
  }

  async createAttribute(
    data: {
      categoryId: string;
      key: string;
      label: string;
      type: AttributeType;
      options?: string[] | null;
      isFilterable?: boolean;
      isRequired?: boolean;
    },
    db?: DbClient,
  ): Promise<AttributeDefinitionRecord> {
    return this.resolveDb(db).attributeDefinition.create({
      data: {
        categoryId: data.categoryId,
        key: data.key,
        label: data.label,
        type: data.type,
        options:
          data.options === null || data.options === undefined ? Prisma.JsonNull : data.options,
        isFilterable: data.isFilterable ?? false,
        isRequired: data.isRequired ?? false,
      },
    });
  }

  async updateAttribute(
    id: string,
    data: {
      label?: string;
      type?: AttributeType;
      options?: string[] | null;
      isFilterable?: boolean;
      isRequired?: boolean;
    },
    db?: DbClient,
  ): Promise<AttributeDefinitionRecord> {
    const updatePayload: Prisma.AttributeDefinitionUpdateInput = {
      ...(data.label !== undefined ? { label: data.label } : {}),
      ...(data.type !== undefined ? { type: data.type } : {}),
      ...(data.options !== undefined
        ? { options: data.options === null ? Prisma.JsonNull : data.options }
        : {}),
      ...(data.isFilterable !== undefined ? { isFilterable: data.isFilterable } : {}),
      ...(data.isRequired !== undefined ? { isRequired: data.isRequired } : {}),
    };

    return this.resolveDb(db).attributeDefinition.update({
      where: { id },
      data: updatePayload,
    });
  }

  async deleteAttribute(id: string, db?: DbClient): Promise<void> {
    await this.resolveDb(db).attributeDefinition.delete({ where: { id } });
  }
}
