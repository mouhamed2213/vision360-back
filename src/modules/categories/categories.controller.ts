import type { Request, Response } from 'express';
import type { AuthContext } from '../../shared/middlewares/auth.js';
import type { CategoriesService } from './categories.service.js';
import type {
  CreateAttributeInput,
  CreateCategoryInput,
  UpdateAttributeInput,
  UpdateCategoryInput,
} from './categories.validators.js';

export class CategoriesController {
  private readonly categoriesService: CategoriesService;

  constructor(categoriesService: CategoriesService) {
    this.categoriesService = categoriesService;
  }

  listPublic = async (_req: Request, res: Response): Promise<void> => {
    const query = (res.locals.validated as { query?: { sector?: string } })?.query;
    const categories = await this.categoriesService.listPublicTree(query?.sector);
    res.status(200).json({ data: categories });
  };

  listAdmin = async (_req: Request, res: Response): Promise<void> => {
    const query = (res.locals.validated as { query?: { sectorId?: string } })?.query;
    const categories = await this.categoriesService.listAdmin(query?.sectorId);
    res.status(200).json({ data: categories });
  };

  createCategory = async (req: Request, res: Response): Promise<void> => {
    const auth = res.locals.auth as AuthContext;
    const body = req.body as CreateCategoryInput;
    const category = await this.categoriesService.createCategory(body, auth.userId);
    res.status(201).json({ data: category });
  };

  updateCategory = async (req: Request, res: Response): Promise<void> => {
    const auth = res.locals.auth as AuthContext;
    const id = req.params.id as string;
    const body = req.body as UpdateCategoryInput;
    const category = await this.categoriesService.updateCategory(id, body, auth.userId);
    res.status(200).json({ data: category });
  };

  deleteCategory = async (req: Request, res: Response): Promise<void> => {
    const auth = res.locals.auth as AuthContext;
    const id = req.params.id as string;
    await this.categoriesService.deleteCategory(id, auth.userId);
    res.status(204).send();
  };

  listAttributes = async (_req: Request, res: Response): Promise<void> => {
    const query = (res.locals.validated as { query?: { categoryId?: string } })?.query;
    const attributes = await this.categoriesService.listAttributes(query?.categoryId);
    res.status(200).json({ data: attributes });
  };

  createAttribute = async (req: Request, res: Response): Promise<void> => {
    const auth = res.locals.auth as AuthContext;
    const body = req.body as CreateAttributeInput;
    const attribute = await this.categoriesService.createAttribute(body, auth.userId);
    res.status(201).json({ data: attribute });
  };

  updateAttribute = async (req: Request, res: Response): Promise<void> => {
    const auth = res.locals.auth as AuthContext;
    const id = req.params.id as string;
    const body = req.body as UpdateAttributeInput;
    const attribute = await this.categoriesService.updateAttribute(id, body, auth.userId);
    res.status(200).json({ data: attribute });
  };

  deleteAttribute = async (req: Request, res: Response): Promise<void> => {
    const auth = res.locals.auth as AuthContext;
    const id = req.params.id as string;
    await this.categoriesService.deleteAttribute(id, auth.userId);
    res.status(204).send();
  };
}
