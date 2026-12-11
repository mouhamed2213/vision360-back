import type { Request, Response } from 'express';
import type { AuthContext } from '../../shared/middlewares/auth.js';
import type { SectorsService } from './sectors.service.js';
import type { CreateSectorInput, UpdateSectorInput } from './sectors.validators.js';

export class SectorsController {
  private readonly sectorsService: SectorsService;

  constructor(sectorsService: SectorsService) {
    this.sectorsService = sectorsService;
  }

  listPublic = async (_req: Request, res: Response): Promise<void> => {
    const sectors = await this.sectorsService.listPublic();
    res.status(200).json({ data: sectors });
  };

  getPublicBySlug = async (req: Request, res: Response): Promise<void> => {
    const slug = req.params.slug as string;
    const sector = await this.sectorsService.getPublicBySlug(slug);
    res.status(200).json({ data: sector });
  };

  listAdmin = async (_req: Request, res: Response): Promise<void> => {
    const sectors = await this.sectorsService.listAdmin();
    res.status(200).json({ data: sectors });
  };

  create = async (req: Request, res: Response): Promise<void> => {
    const auth = res.locals.auth as AuthContext;
    const body = req.body as CreateSectorInput;
    const sector = await this.sectorsService.create(body, auth.userId);
    res.status(201).json({ data: sector });
  };

  update = async (req: Request, res: Response): Promise<void> => {
    const auth = res.locals.auth as AuthContext;
    const id = req.params.id as string;
    const body = req.body as UpdateSectorInput;
    const sector = await this.sectorsService.update(id, body, auth.userId);
    res.status(200).json({ data: sector });
  };

  remove = async (req: Request, res: Response): Promise<void> => {
    const auth = res.locals.auth as AuthContext;
    const id = req.params.id as string;
    await this.sectorsService.remove(id, auth.userId);
    res.status(204).send();
  };
}
