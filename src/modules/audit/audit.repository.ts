import type { Prisma } from '../../generated/prisma/client.js';
import { getPrisma } from '../../infrastructure/database/prisma.js';
import type { DbClient } from '../../infrastructure/database/transaction.js';

export interface CreateAuditLogInput {
  actorId?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  meta?: Record<string, unknown>;
}

export class AuditRepository {
  private readonly injectedDb: DbClient | undefined;

  constructor(db?: DbClient) {
    this.injectedDb = db;
  }

  private resolveDb(db?: DbClient): DbClient {
    return db ?? this.injectedDb ?? getPrisma();
  }

  async create(input: CreateAuditLogInput, db?: DbClient): Promise<void> {
    await this.resolveDb(db).auditLog.create({
      data: {
        actorId: input.actorId ?? null,
        action: input.action,
        entity: input.entity,
        entityId: input.entityId ?? null,
        ...(input.meta !== undefined ? { meta: input.meta as Prisma.InputJsonValue } : {}),
      },
    });
  }
}
