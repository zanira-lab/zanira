// apps/api/src/bnpl/provider/bnpl.provider.ts
export type BnplProviderCreateCheckoutInput = {
  currency: string; // 3 letters
  amountCents: number;
  customerId: string;
  loanId: string;
  paymentId: string;
  providerEventId: string; // idempotency / reference
  returnUrl: string;
  meta?: Record<string, any>;
};

export type BnplProviderCreateCheckoutResult = {
  provider: string; // e.g. "paystack"
  providerRef: string; // provider-side reference
  checkoutUrl: string;
};

export type BnplProviderVerifyResult = {
  ok: boolean;
  status: "captured" | "failed" | "pending";
  providerRef: string | null;
  raw?: any;
};

/**
 * Provider contract:
 * - createCheckout returns a URL you redirect the customer to
 * - verify can be called by webhook handler or return endpoint to confirm capture
 */
export interface BnplPaymentsProvider {
  name(): string;
  createCheckout(input: BnplProviderCreateCheckoutInput): Promise<BnplProviderCreateCheckoutResult>;
  verify(providerEventId: string): Promise<BnplProviderVerifyResult>;
}