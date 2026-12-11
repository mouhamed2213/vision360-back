import type { PrismaClient } from '../../generated/prisma/client.js';
import { getPrisma } from '../../infrastructure/database/prisma.js';
import type { DbClient } from '../../infrastructure/database/transaction.js';

export interface SectorRecord {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  imageUrl: string | null;
  isActive: boolean;
  position: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface SectorCategorySummary {
  id: string;
  sectorId: string;
  parentId: string | null;
  name: string;
  slug: string;
  isActive: boolean;
  position: number;
}

export interface SectorWithCategories extends SectorRecord {
  categories: SectorCategorySummary[];
}

export interface CreateSectorData {
  name: string;
  slug: string;
  description?: string | null;
  imageUrl?: string | null;
  isActive?: boolean;
  position?: number;
}

export interface UpdateSectorData {
  name?: string;
  slug?: string;
  description?: string | null;
  imageUrl?: string | null;
  isActive?: boolean;
  position?: number;
}

export class SectorsRepository {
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

  async findAllActive(db?: DbClient): Promise<SectorWithCategories[]> {
    return this.resolveDb(db).sector.findMany({
      where: { isActive: true },
      orderBy: [{ position: 'asc' }, { name: 'asc' }],
      include: {
        categories: {
          where: { isActive: true },
          orderBy: [{ position: 'asc' }, { name: 'asc' }],
          select: {
            id: true,
            sectorId: true,
            parentId: true,
            name: true,
            slug: true,
            isActive: true,
            position: true,
          },
        },
      },
    });
  }

  async findActiveBySlug(slug: string, db?: DbClient): Promise<SectorWithCategories | null> {
    return this.resolveDb(db).sector.findFirst({
      where: { slug, isActive: true },
      include: {
        categories: {
          where: { isActive: true },
          orderBy: [{ position: 'asc' }, { name: 'asc' }],
          select: {
            id: true,
            sectorId: true,
            parentId: true,
            name: true,
            slug: true,
            isActive: true,
            position: true,
          },
        },
      },
    });
  }

  async findAll(db?: DbClient): Promise<Array<SectorRecord & { _count: { categories: number } }>> {
    return this.resolveDb(db).sector.findMany({
      orderBy: [{ position: 'asc' }, { name: 'asc' }],
      include: {
        _count: {
          select: { categories: true },
        },
      },
    });
  }

  async findById(id: string, db?: DbClient): Promise<SectorRecord | null> {
    return this.resolveDb(db).sector.findUnique({ where: { id } });
  }

  async findByNameOrSlug(
    name: string,
    slug: string,
    excludeId?: string,
    db?: DbClient,
  ): Promise<SectorRecord | null> {
    return this.resolveDb(db).sector.findFirst({
      where: {
        OR: [{ name }, { slug }],
        ...(excludeId ? { NOT: { id: excludeId } } : {}),
      },
    });
  }

  async countCategories(sectorId: string, db?: DbClient): Promise<number> {
    return this.resolveDb(db).category.count({ where: { sectorId } });
  }

  async countOrderedItems(sectorId: string, db?: DbClient): Promise<number> {
    return this.resolveDb(db).orderItem.count({
      where: {
        variant: {
          product: {
            category: { sectorId },
          },
        },
      },
    });
  }

  async create(data: CreateSectorData, db?: DbClient): Promise<SectorRecord> {
    return this.resolveDb(db).sector.create({
      data: {
        name: data.name,
        slug: data.slug,
        description: data.description ?? null,
        imageUrl: data.imageUrl ?? null,
        isActive: data.isActive ?? true,
        position: data.position ?? 0,
      },
    });
  }

  async update(id: string, data: UpdateSectorData, db?: DbClient): Promise<SectorRecord> {
    return this.resolveDb(db).sector.update({
      where: { id },
      data,
    });
  }

  async delete(id: string, db?: DbClient): Promise<void> {
    await this.resolveDb(db).sector.delete({ where: { id } });
  }
}
