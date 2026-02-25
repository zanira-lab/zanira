// apps/api/src/bnpl/bnpl.vendor.schemas.ts
import { z } from "zod";

function asInt(v: unknown) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : v;
}

export const VendorListLoansQuery = z
  .object({
    status: z.string().trim().min(2).max(40).optional(),
    currency: z.string().trim().toUpperCase().length(3).optional(),
    orderId: z.string().trim().min(3).max(128).optional(),
    limit: z.preprocess(asInt, z.number().int().min(1).max(200)).default(50),
    offset: z.preprocess(asInt, z.number().int().min(0).max(200_000)).default(0),
  })
  .strict();

export const VendorLoanIdParams = z.object({ loanId: z.string().uuid() }).strict();

export type VendorListLoansQueryT = z.infer<typeof VendorListLoansQuery>;
