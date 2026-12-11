import type { Request, Response } from 'express';
import type { AuthContext } from '../../shared/middlewares/auth.js';
import type { ShippingService } from './shipping.service.js';
import type {
  CreateZoneInput,
  UpdateShipmentInput,
  UpdateZoneInput,
} from './shipping.validators.js';

export class ShippingController {
  private readonly shippingService: ShippingService;

  constructor(shippingService: ShippingService) {
    this.shippingService = shippingService;
  }

  listPublicZones = async (_req: Request, res: Response): Promise<void> => {
    const zones = await this.shippingService.listPublicZones();
    res.status(200).json({ data: zones });
  };

  listAdminZones = async (_req: Request, res: Response): Promise<void> => {
    const zones = await this.shippingService.listAdminZones();
    res.status(200).json({ data: zones });
  };

  createZone = async (req: Request, res: Response): Promise<void> => {
    const auth = res.locals.auth as AuthContext;
    const body = req.body as CreateZoneInput;
    const zone = await this.shippingService.createZone(body, auth.userId);
    res.status(201).json({ data: zone });
  };

  updateZone = async (req: Request, res: Response): Promise<void> => {
    const auth = res.locals.auth as AuthContext;
    const id = req.params.id as string;
    const body = req.body as UpdateZoneInput;
    const zone = await this.shippingService.updateZone(id, body, auth.userId);
    res.status(200).json({ data: zone });
  };

  deleteZone = async (req: Request, res: Response): Promise<void> => {
    const auth = res.locals.auth as AuthContext;
    const id = req.params.id as string;
    await this.shippingService.deleteZone(id, auth.userId);
    res.status(204).send();
  };

  updateShipment = async (req: Request, res: Response): Promise<void> => {
    const auth = res.locals.auth as AuthContext;
    const orderId = req.params.orderId as string;
    const body = req.body as UpdateShipmentInput;
    const shipment = await this.shippingService.updateShipment(orderId, body, auth.userId);
    res.status(200).json({ data: shipment });
  };
}
