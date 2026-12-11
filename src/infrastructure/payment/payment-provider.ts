export type MobileMoneyMethod = 'WAVE' | 'ORANGE_MONEY';

export interface InitiatePaymentInput {
  orderId: string;
  amountXof: number;
  idempotencyKey: string;
  returnUrl: string;
}

export interface InitiatePaymentOutput {
  providerRef: string;
  redirectUrl?: string;
}

export interface VerifyPaymentOutput {
  status: 'PENDING' | 'SUCCEEDED' | 'FAILED';
  amountXof: number;
}

export interface ParsedWebhookEvent {
  eventId: string;
  providerRef: string;
  status: 'SUCCEEDED' | 'FAILED';
  amountXof: number;
  failureReason?: string;
}

export interface PaymentProvider {
  readonly method: MobileMoneyMethod;
  initiate(input: InitiatePaymentInput): Promise<InitiatePaymentOutput>;
  verify(providerRef: string): Promise<VerifyPaymentOutput>;
  parseWebhook(
    headers: Record<string, string | string[] | undefined>,
    rawBody: Buffer,
  ): Promise<ParsedWebhookEvent>;
}
