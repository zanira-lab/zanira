export type PayoutRequest = {
  payoutId: string;
  vendorId: string;
  amountMinor: bigint;
  currency: "XOF";
  provider: string;
  methodType: string;
  providerToken?: string | null;
  // details are already decrypted in service if needed
  details?: any | null;
};

export type PayoutResult =
  | { ok: true; providerRef: string }
  | { ok: false; code: string; message: string };

export abstract class VendorPayoutProvider {
  abstract name(): string;
  abstract send(req: PayoutRequest): Promise<PayoutResult>;
}