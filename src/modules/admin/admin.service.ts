import { runInTransaction } from '../../infrastructure/database/transaction.js';
import { AppError } from '../../shared/errors/app-error.js';
import { hasPermission, type UserRole } from '../../shared/permissions/permissions.js';
import type { AuditRepository } from '../audit/audit.repository.js';
import type { AdminRepository } from './admin.repository.js';
import type { AdminUsersQuery, UpdateAdminUserInput } from './admin.validators.js';

export interface AdminServiceDeps {
  adminRepository: AdminRepository;
  auditRepository: AuditRepository;
}

export class AdminService {
  private readonly adminRepo: AdminRepository;
  private readonly auditRepo: AuditRepository;

  constructor(deps: AdminServiceDeps) {
    this.adminRepo = deps.adminRepository;
    this.auditRepo = deps.auditRepository;
  }

  async listUsers(query: AdminUsersQuery) {
    const { items, total } = await this.adminRepo.listUsersPaginated({
      ...(query.q ? { q: query.q } : {}),
      ...(query.role ? { role: query.role } : {}),
      ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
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

  async updateUser(targetUserId: string, input: UpdateAdminUserInput, actorId: string) {
    if (targetUserId === actorId) {
      if (input.isActive === false) {
        throw AppError.conflict(
          'SELF_DEACTIVATION_FORBIDDEN',
          'Vous ne pouvez pas désactiver votre propre compte administrateur.',
        );
      }
      if (input.role && input.role !== 'SUPER_ADMIN') {
        throw AppError.conflict(
          'SELF_ROLE_CHANGE_FORBIDDEN',
          'Vous ne pouvez pas rétrograder votre propre rôle.',
        );
      }
    }

    const existing = await this.adminRepo.findUserById(targetUserId);
    if (!existing) {
      throw AppError.notFound('Utilisateur introuvable.');
    }

    return runInTransaction(
      async (tx) => {
        const updated = await this.adminRepo.updateUser(
          targetUserId,
          {
            ...(input.role ? { role: input.role } : {}),
            ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          },
          tx,
        );

        await this.auditRepo.create(
          {
            actorId,
            action: 'ADMIN_USER_UPDATED',
            entity: 'User',
            entityId: targetUserId,
            meta: {
              previousRole: existing.role,
              nextRole: updated.role,
              previousActive: existing.isActive,
              nextActive: updated.isActive,
            },
          },
          tx,
        );

        return updated;
      },
      { prisma: this.adminRepo.getPrismaClient() },
    );
  }

  async getDashboard(role: UserRole) {
    const canFull = hasPermission(role, 'dashboard:full');
    const canCatalog = canFull || hasPermission(role, 'dashboard:catalog');
    const canLogistics = canFull || hasPermission(role, 'dashboard:logistics');
    const canFinance = canFull || hasPermission(role, 'dashboard:finance');

    if (!canCatalog && !canLogistics && !canFinance) {
      throw AppError.forbidden('Accès refusé au tableau de bord.');
    }

    const [
      catalog,
      logistics,
      finance,
      users,
      salesLast7Days,
      salesBySector,
      topProducts,
      recentOrders,
      lowStockItems,
    ] = await Promise.all([
      canCatalog ? this.adminRepo.getCatalogStats() : Promise.resolve(undefined),
      canLogistics ? this.adminRepo.getLogisticsStats() : Promise.resolve(undefined),
      canFinance ? this.adminRepo.getFinanceStats() : Promise.resolve(undefined),
      canFull ? this.adminRepo.getUsersStats() : Promise.resolve(undefined),
      canFinance ? this.adminRepo.getSalesLast7Days() : Promise.resolve(undefined),
      canFinance || canCatalog ? this.adminRepo.getSalesBySector() : Promise.resolve(undefined),
      canFinance || canCatalog ? this.adminRepo.getTopProducts() : Promise.resolve(undefined),
      canLogistics || canFinance ? this.adminRepo.getRecentOrders() : Promise.resolve(undefined),
      canCatalog || canLogistics ? this.adminRepo.getLowStockItems() : Promise.resolve(undefined),
    ]);

    return {
      role,
      ...(catalog ? { catalog } : {}),
      ...(logistics ? { logistics } : {}),
      ...(finance ? { finance } : {}),
      ...(users ? { users } : {}),
      ...(salesLast7Days ? { salesLast7Days } : {}),
      ...(salesBySector ? { salesBySector } : {}),
      ...(topProducts ? { topProducts } : {}),
      ...(recentOrders ? { recentOrders } : {}),
      ...(lowStockItems ? { lowStockItems } : {}),
    };
  }
}
