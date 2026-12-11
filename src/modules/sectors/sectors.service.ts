import { runInTransaction } from '../../infrastructure/database/transaction.js';
import { AppError } from '../../shared/errors/app-error.js';
import { slugify } from '../../shared/utils/slug.js';
import type { AuditRepository } from '../audit/audit.repository.js';
import type {
  SectorRecord,
  SectorWithCategories,
  SectorsRepository,
  UpdateSectorData,
} from './sectors.repository.js';
import type { CreateSectorInput, UpdateSectorInput } from './sectors.validators.js';

export interface SectorsServiceDeps {
  sectorsRepository: SectorsRepository;
  auditRepository: AuditRepository;
}

export class SectorsService {
  private readonly sectorsRepo: SectorsRepository;
  private readonly auditRepo: AuditRepository;

  constructor(deps: SectorsServiceDeps) {
    this.sectorsRepo = deps.sectorsRepository;
    this.auditRepo = deps.auditRepository;
  }

  async listPublic(): Promise<SectorWithCategories[]> {
    return this.sectorsRepo.findAllActive();
  }

  async getPublicBySlug(slug: string): Promise<SectorWithCategories> {
    const sector = await this.sectorsRepo.findActiveBySlug(slug);
    if (!sector) {
      throw AppError.notFound('Secteur introuvable.');
    }
    return sector;
  }

  async listAdmin(): Promise<Array<SectorRecord & { categoriesCount: number }>> {
    const rows = await this.sectorsRepo.findAll();
    return rows.map(({ _count, ...sector }) => ({
      ...sector,
      categoriesCount: _count.categories,
    }));
  }

  async create(input: CreateSectorInput, actorId: string): Promise<SectorRecord> {
    const slug = input.slug ?? slugify(input.name);
    if (!slug) {
      throw AppError.validation([{ path: 'body.name', message: 'Impossible de générer un slug.' }]);
    }

    const existing = await this.sectorsRepo.findByNameOrSlug(input.name, slug);
    if (existing) {
      throw AppError.conflict(
        'SECTOR_ALREADY_EXISTS',
        'Un secteur avec ce nom ou ce slug existe déjà.',
      );
    }

    return runInTransaction(
      async (tx) => {
        const created = await this.sectorsRepo.create(
          {
            name: input.name,
            slug,
            ...(input.description !== undefined ? { description: input.description } : {}),
            ...(input.imageUrl !== undefined ? { imageUrl: input.imageUrl } : {}),
            ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
            ...(input.position !== undefined ? { position: input.position } : {}),
          },
          tx,
        );

        await this.auditRepo.create(
          {
            actorId,
            action: 'SECTOR_CREATED',
            entity: 'Sector',
            entityId: created.id,
            meta: { name: created.name, slug: created.slug },
          },
          tx,
        );

        return created;
      },
      { prisma: this.sectorsRepo.getPrismaClient() },
    );
  }

  async update(id: string, input: UpdateSectorInput, actorId: string): Promise<SectorRecord> {
    const current = await this.sectorsRepo.findById(id);
    if (!current) {
      throw AppError.notFound('Secteur introuvable.');
    }

    const nextName = input.name ?? current.name;
    const nextSlug = input.slug ?? (input.name ? slugify(input.name) : current.slug);

    const conflict = await this.sectorsRepo.findByNameOrSlug(nextName, nextSlug, id);
    if (conflict) {
      throw AppError.conflict(
        'SECTOR_ALREADY_EXISTS',
        'Un secteur avec ce nom ou ce slug existe déjà.',
      );
    }

    const updateData: UpdateSectorData = {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.slug !== undefined || input.name !== undefined ? { slug: nextSlug } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.imageUrl !== undefined ? { imageUrl: input.imageUrl } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      ...(input.position !== undefined ? { position: input.position } : {}),
    };

    return runInTransaction(
      async (tx) => {
        const updated = await this.sectorsRepo.update(id, updateData, tx);
        await this.auditRepo.create(
          {
            actorId,
            action: 'SECTOR_UPDATED',
            entity: 'Sector',
            entityId: updated.id,
            meta: { name: updated.name, isActive: updated.isActive },
          },
          tx,
        );
        return updated;
      },
      { prisma: this.sectorsRepo.getPrismaClient() },
    );
  }

  async remove(id: string, actorId: string): Promise<void> {
    const current = await this.sectorsRepo.findById(id);
    if (!current) {
      throw AppError.notFound('Secteur introuvable.');
    }

    const [categoriesCount, orderedCount] = await Promise.all([
      this.sectorsRepo.countCategories(id),
      this.sectorsRepo.countOrderedItems(id),
    ]);

    if (orderedCount > 0) {
      throw AppError.conflict(
        'SECTOR_HAS_ORDERS',
        'Impossible de supprimer un secteur lié à des commandes passées. Désactivez-le à la place.',
      );
    }

    if (categoriesCount > 0) {
      throw AppError.conflict(
        'SECTOR_HAS_CATEGORIES',
        'Impossible de supprimer un secteur contenant encore des catégories. Supprimez ou déplacez les catégories, ou désactivez le secteur.',
      );
    }

    await runInTransaction(
      async (tx) => {
        await this.sectorsRepo.delete(id, tx);
        await this.auditRepo.create(
          {
            actorId,
            action: 'SECTOR_DELETED',
            entity: 'Sector',
            entityId: id,
            meta: { name: current.name, slug: current.slug },
          },
          tx,
        );
      },
      { prisma: this.sectorsRepo.getPrismaClient() },
    );
  }
}
