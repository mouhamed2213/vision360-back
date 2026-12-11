import type { Request, Response } from 'express';
import type { AuthContext } from '../../shared/middlewares/auth.js';
import type { InventoryService } from './inventory.service.js';
import type {
  MovementsQuery,
  StockAdjustmentInput,
  StockListQuery,
  StockReceiptInput,
} from './inventory.validators.js';

export class InventoryController {
  private readonly inventoryService: InventoryService;

  constructor(inventoryService: InventoryService) {
    this.inventoryService = inventoryService;
  }

  listStock = async (_req: Request, res: Response): Promise<void> => {
    const query = (res.locals.validated as { query: StockListQuery }).query;
    const result = await this.inventoryService.listStock(query);
    res.status(200).json(result);
  };

  listMovements = async (_req: Request, res: Response): Promise<void> => {
    const query = (res.locals.validated as { query: MovementsQuery }).query;
    const result = await this.inventoryService.listMovements(query);
    res.status(200).json(result);
  };

  receive = async (req: Request, res: Response): Promise<void> => {
    const auth = res.locals.auth as AuthContext;
    const body = req.body as StockReceiptInput;
    const result = await this.inventoryService.receiveStock(body, auth.userId);
    res.status(200).json({ data: result });
  };

  adjust = async (req: Request, res: Response): Promise<void> => {
    const auth = res.locals.auth as AuthContext;
    const body = req.body as StockAdjustmentInput;
    const result = await this.inventoryService.adjustStock(body, auth.userId);
    res.status(200).json({ data: result });
  };

  expireReservations = async (_req: Request, res: Response): Promise<void> => {
    const result = await this.inventoryService.expirePendingReservations();
    res.status(200).json({ data: result });
  };
}
