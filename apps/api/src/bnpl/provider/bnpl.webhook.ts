// apps/api/src/bnpl/provider/bnpl.webhook.ts
export type ProviderWebhookParseResult = {
  // Your idempotency key for BNPL payment row
  providerEventId: string;

  // Provider name (e.g. "fedapay" | "paydunya" | "mock")
  provider: string;

  // Provider reference / transaction id
  providerRef: string | null;

  // Captured = money confirmed received (success)
  status: "captured" | "failed" | "pending";

  // Optional: currency/amount from provider (best-effort cross-check)
  currency?: string | null;
  amountCents?: number | null;

  raw: any;
};

export interface BnplWebhookProvider {
  name(): string;

  /**
   * Verify signature against raw body.
   * MUST be constant-time compare.
   */
  verifySignature(args: {
    rawBody: Buffer;
    headers: Record<string, string | string[] | undefined>;
  }): boolean;

  /**
   * Parse raw webhook -> normalized event.
   * Must throw on invalid payload.
   */
  parseWebhook(args: {
    rawBody: Buffer;
    headers: Record<string, string | string[] | undefined>;
  }): ProviderWebhookParseResult;
}