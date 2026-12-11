import type { Request, Response } from 'express';
import type { MobileMoneyMethod } from '../../infrastructure/payment/payment-provider.js';
import type { AuthContext } from '../../shared/middlewares/auth.js';
import type { PaymentsService } from './payments.service.js';
import type {
  AdminPaymentsQuery,
  InitiatePaymentBody,
  UpdatePaymentSettingsInput,
} from './payments.validators.js';

function normalizeWebhookMethod(raw: string): MobileMoneyMethod {
  return raw.toLowerCase() === 'wave' ? 'WAVE' : 'ORANGE_MONEY';
}

export class PaymentsController {
  private readonly paymentsService: PaymentsService;

  constructor(paymentsService: PaymentsService) {
    this.paymentsService = paymentsService;
  }

  getPublicMethods = async (_req: Request, res: Response): Promise<void> => {
    const methods = await this.paymentsService.getPublicPaymentMethods();
    res.status(200).json({ data: methods });
  };

  initiate = async (req: Request, res: Response): Promise<void> => {
    const orderId = req.params.orderId as string;
    const body = req.body as InitiatePaymentBody;
    const auth = res.locals.auth as AuthContext | undefined;
    const headerGuestToken = req.header('x-order-token') ?? undefined;
    const idempotencyKey = req.header('idempotency-key') ?? undefined;

    const result = await this.paymentsService.initiatePayment(
      orderId,
      body,
      {
        ...(auth?.userId ? { userId: auth.userId } : {}),
        ...(headerGuestToken ? { guestToken: headerGuestToken } : {}),
      },
      idempotencyKey,
    );

    res.status(201).json({ data: result });
  };

  getStatus = async (req: Request, res: Response): Promise<void> => {
    const paymentId = req.params.id as string;
    const auth = res.locals.auth as AuthContext | undefined;
    const query = (res.locals.validated as { query?: { token?: string } })?.query;
    const guestToken = query?.token ?? req.header('x-order-token') ?? undefined;

    const status = await this.paymentsService.getPaymentStatus(paymentId, {
      ...(auth?.userId ? { userId: auth.userId } : {}),
      ...(guestToken ? { guestToken } : {}),
    });

    res.status(200).json({ data: status });
  };

  webhook = async (req: Request, res: Response): Promise<void> => {
    const method = normalizeWebhookMethod(req.params.method as string);
    const rawBody = Buffer.isBuffer(req.body)
      ? req.body
      : Buffer.from(JSON.stringify(req.body ?? {}), 'utf8');

    const result = await this.paymentsService.handleWebhook(method, req.headers, rawBody);
    res.status(200).json({ data: result });
  };

  listAdmin = async (_req: Request, res: Response): Promise<void> => {
    const query = (res.locals.validated as { query: AdminPaymentsQuery }).query;
    const result = await this.paymentsService.listAdminPayments(query);
    res.status(200).json(result);
  };

  collectCod = async (req: Request, res: Response): Promise<void> => {
    const auth = res.locals.auth as AuthContext;
    const id = req.params.id as string;
    const payment = await this.paymentsService.collectCashOnDelivery(id, auth.userId);
    res.status(200).json({ data: payment });
  };

  getAdminSettings = async (_req: Request, res: Response): Promise<void> => {
    const settings = await this.paymentsService.getPublicPaymentMethods();
    res.status(200).json({ data: settings });
  };

  updateAdminSettings = async (req: Request, res: Response): Promise<void> => {
    const auth = res.locals.auth as AuthContext;
    const body = req.body as UpdatePaymentSettingsInput;
    const updated = await this.paymentsService.updateSettings(body, auth.userId);
    res.status(200).json({ data: updated });
  };
}
