import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { AppError } from '../../shared/errors/app-error.js';
import type {
  InitiatePaymentInput,
  InitiatePaymentOutput,
  MobileMoneyMethod,
  ParsedWebhookEvent,
  PaymentProvider,
  VerifyPaymentOutput,
} from './payment-provider.js';

export const MOCK_WEBHOOK_SIGNATURE_HEADER = 'x-mock-signature';

export function signMockWebhookPayload(rawBody: Buffer | string, secret: string): string {
  return createHmac('sha256', secret).update(rawBody).digest('hex');
}

/**
 * Fournisseur de paiement SIMULÉ pour le MVP (Wave et Orange Money).
 * Strictement interdit en production (NODE_ENV=production).
 */
export class MockPaymentProvider implements PaymentProvider {
  public readonly method: MobileMoneyMethod;
  private readonly webhookSecret: string;
  private readonly simulatedAmounts = new Map<string, number>();

  constructor(method: MobileMoneyMethod, webhookSecret: string) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('MockPaymentProvider est strictement interdit lorsque NODE_ENV=production.');
    }
    this.method = method;
    this.webhookSecret = webhookSecret;
  }

  async initiate(input: InitiatePaymentInput): Promise<InitiatePaymentOutput> {
    const prefix = this.method === 'WAVE' ? 'MOCK-WAVE' : 'MOCK-OM';
    const providerRef = `${prefix}-${randomUUID().slice(0, 12).toUpperCase()}`;
    this.simulatedAmounts.set(providerRef, input.amountXof);

    return {
      providerRef,
      redirectUrl: `${input.returnUrl}?mockProvider=${this.method}&ref=${providerRef}`,
    };
  }

  async verify(providerRef: string): Promise<VerifyPaymentOutput> {
    const amountXof = this.simulatedAmounts.get(providerRef) ?? 0;
    return { status: 'PENDING', amountXof };
  }

  async parseWebhook(
    headers: Record<string, string | string[] | undefined>,
    rawBody: Buffer,
  ): Promise<ParsedWebhookEvent> {
    const rawHeader = headers[MOCK_WEBHOOK_SIGNATURE_HEADER];
    const providedSig = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;

    if (!providedSig) {
      throw new AppError(401, 'INVALID_WEBHOOK_SIGNATURE', 'Signature webhook manquante.');
    }

    const expectedSig = signMockWebhookPayload(rawBody, this.webhookSecret);
    const providedBuf = Buffer.from(providedSig, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');

    if (providedBuf.length !== expectedBuf.length || !timingSafeEqual(providedBuf, expectedBuf)) {
      throw new AppError(401, 'INVALID_WEBHOOK_SIGNATURE', 'Signature webhook invalide.');
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawBody.toString('utf8')) as Record<string, unknown>;
    } catch {
      throw new AppError(400, 'INVALID_WEBHOOK_PAYLOAD', 'Payload webhook JSON invalide.');
    }

    const eventId = parsed.eventId;
    const providerRef = parsed.providerRef;
    const status = parsed.status;
    const amountXof = parsed.amountXof;
    const failureReason = parsed.failureReason;

    if (
      typeof eventId !== 'string' ||
      typeof providerRef !== 'string' ||
      (status !== 'SUCCEEDED' && status !== 'FAILED') ||
      typeof amountXof !== 'number' ||
      !Number.isInteger(amountXof) ||
      amountXof < 0
    ) {
      throw new AppError(400, 'INVALID_WEBHOOK_PAYLOAD', 'Champs webhook manquants ou invalides.');
    }

    return {
      eventId,
      providerRef,
      status,
      amountXof,
      ...(typeof failureReason === 'string' ? { failureReason } : {}),
    };
  }
}
