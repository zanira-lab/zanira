// apps/api/src/bnpl/bnpl.admin.schemas.ts
import { z } from "zod";

const Uuid = z.string().uuid();

function asInt(v: unknown) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : v;
}
function asBool(v: unknown) {
  if (typeof v === "boolean") return v;
  const s = String(v ?? "").trim().toLowerCase();
  if (["true", "1", "yes", "y"].includes(s)) return true;
  if (["false", "0", "no", "n"].includes(s)) return false;
  return v;
}

export const AdminListLoansQuery = z
  .object({
    status: z.string().trim().min(2).max(40).optional(),
    currency: z.string().trim().toUpperCase().length(3).optional(),
    customerId: Uuid.optional(),
    vendorId: Uuid.optional(),
    orderId: z.string().trim().min(3).max(128).optional(),
    includeInstallments: z.preprocess(asBool, z.boolean()).default(false),
    limit: z.preprocess(asInt, z.number().int().min(1).max(200)).default(50),
    offset: z.preprocess(asInt, z.number().int().min(0).max(200_000)).default(0),
  })
  .strict();

export const AdminLoanIdParams = z.object({ loanId: Uuid }).strict();

export const AdminApproveLoanBody = z
  .object({
    loanId: Uuid,
    note: z.string().trim().max(300).optional(),
  })
  .strict();

export const AdminSetLoanStatusBody = z
  .object({
    loanId: Uuid,
    status: z.enum([
      "approved",
      "active",
      "paused",
      "completed",
      "defaulted",
      "written_off",
      "cancelled",
      "pending_approval",
    ]),
    note: z.string().trim().max(300).optional(),
  })
  .strict();

export const AdminWriteOffBody = z
  .object({
    loanId: Uuid,
    reason: z.string().trim().min(3).max(200),
    note: z.string().trim().max(300).optional(),
  })
  .strict();

export type AdminListLoansQueryT = z.infer<typeof AdminListLoansQuery>;
export type AdminApproveLoanBodyT = z.infer<typeof AdminApproveLoanBody>;
export type AdminSetLoanStatusBodyT = z.infer<typeof AdminSetLoanStatusBody>;
export type AdminWriteOffBodyT = z.infer<typeof AdminWriteOffBody>;
