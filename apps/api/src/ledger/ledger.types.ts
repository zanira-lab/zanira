// apps/api/src/ledger/ledger.types.ts
export type LedgerCredit = {
  externalKey: string; // idempotency key
  currency: string; // ISO 4217
  amountCents: number;

  // Who gets credited
  vendorId?: string | null;
  platformAccount?: string | null;

  // Traceability
  source: "bnpl";
  loanId: string;
  paymentId: string;
  meta?: Record<string, unknown>;
};
