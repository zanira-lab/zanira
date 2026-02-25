// apps/api/src/admin/bnpl/bnpl.admin.loan.schemas.ts
import { z } from "zod";

export const Uuid = z.string().uuid();

export const IsoDate = z
  .string()
  .trim()
  .refine((s) => /^\d{4}-\d{2}-\d{2}$/.test(s), "date must be YYYY-MM-DD");

export const LoanStatus = z.enum([
  "draft",
  "pending_approval",
  "approved",
  "active",
  "paused",
  "completed",
  "defaulted",
  "written_off",
  "cancelled",
  "frozen",
]);

export const AdminListLoansQuery = z
  .object({
    limit: z.coerce.number().int().min(1).max(200).default(50),
    offset: z.coerce.number().int().min(0).max(50_000).default(0),

    status: LoanStatus.optional(),
    customerId: Uuid.optional(),
    vendorId: Uuid.optional(),
    orderId: z.string().trim().min(1).max(140).optional(),

    // created_at range
    from: IsoDate.optional(),
    to: IsoDate.optional(),

    // “fast views”
    overdueOnly: z.coerce.boolean().optional().default(false),
  })
  .strict()
  .refine((q) => !(q.from && q.to) || q.to >= q.from, {
    message: "to must be >= from",
    path: ["to"],
  });

export const AdminLoanIdParam = z.object({ loanId: Uuid }).strict();

export const AdminLoanActionBody = z
  .object({
    // Optional for extra safety: if provided, repo enforces current status
    expectedStatus: LoanStatus.optional(),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

export const AdminSetLoanStatusBody = z
  .object({
    loanId: Uuid,
    status: LoanStatus,
    expectedStatus: LoanStatus.optional(),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

export const AdminOverdueQuery = z
  .object({
    limit: z.coerce.number().int().min(1).max(200).default(50),
    offset: z.coerce.number().int().min(0).max(50_000).default(0),
    vendorId: Uuid.optional(),
    customerId: Uuid.optional(),
  })
  .strict();

export const AdminApplyLateFeeBody = z
  .object({
    installmentId: Uuid,
    // optional override (guarded). If omitted, uses plan defaults in snapshot/plan.
    lateFeeCents: z.coerce.number().int().min(0).max(2_000_000_000).optional(),
    note: z.string().trim().max(500).optional(),
  })
  .strict();