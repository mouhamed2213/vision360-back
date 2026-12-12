import type { Request, Response } from 'express';
import type { AuthContext } from '../../shared/middlewares/auth.js';
import type { AdminService } from './admin.service.js';
import type { AdminUsersQuery, UpdateAdminUserInput } from './admin.validators.js';

export class AdminController {
  private readonly adminService: AdminService;

  constructor(adminService: AdminService) {
    this.adminService = adminService;
  }

  listUsers = async (_req: Request, res: Response): Promise<void> => {
    const query = (res.locals.validated as { query: AdminUsersQuery }).query;
    const result = await this.adminService.listUsers(query);
    res.status(200).json(result);
  };

  updateUser = async (_req: Request, res: Response): Promise<void> => {
    const auth = res.locals.auth as AuthContext;
    const { params, body } = res.locals.validated as {
      params: { id: string };
      body: UpdateAdminUserInput;
    };
    const data = await this.adminService.updateUser(params.id, body, auth.userId);
    res.status(200).json({ data });
  };

  getDashboard = async (_req: Request, res: Response): Promise<void> => {
    const auth = res.locals.auth as AuthContext;
    const data = await this.adminService.getDashboard(auth.role);
    res.status(200).json({ data });
  };
}
