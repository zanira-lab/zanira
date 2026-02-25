// apps/api/src/bnpl/bnpl.types.ts (ensure fields exist)
export type BnplPlan = {
  id: string;
  code: string;
  name: string;
  termMonths: number;
  aprBps: number;
  feeBps: number;
  lateFeeCents: number;
  lateFeeCapCents: number;
  isActive: boolean;
  currency: string;
  minPrincipalCents: number;
  maxPrincipalCents: number;
  planVersion: number;
  createdAt: string;
  updatedAt: string;

  effectiveFrom?: string; // YYYY-MM-DD
  effectiveTo?: string | null; // YYYY-MM-DD | null
};