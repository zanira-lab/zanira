// apps/api/src/admin/bnpl/bnpl.admin.schemas.ts
import { z } from "zod";

export const Uuid = z.string().uuid();
export const Currency3 = z
  .string()
  .trim()
  .transform((s) => s.toUpperCase())
  .refine((s) => /^[A-Z]{3}$/.test(s), "currency must be 3 letters");

export const IsoDate = z
  .string()
  .trim()
  .refine((s) => /^\d{4}-\d{2}-\d{2}$/.test(s), "date must be YYYY-MM-DD");

export const AdminListLoansQuery = z
  .object({
    limit: z.coerce.number().int().min(1).max(500).default(50),
    offset: z.coerce.number().int().min(0).max(200_000).default(0),

    status: z.string().trim().min(1).max(40).optional(),
    customerId: Uuid.optional(),
    vendorId: Uuid.optional(),
    orderId: z.string().trim().min(1).max(140).optional(),

    from: IsoDate.optional(),
    to: IsoDate.optional(),
  })
  .strict();

export const AdminLoanActionBody = z
  .object({
    loanId: Uuid,
    action: z.enum(["approve", "decline", "activate", "pause", "writeoff", "close", "freeze"]),
    reason: z.string().trim().min(2).max(500).optional(),
  })
  .strict();

export const AdminManualAdjustBody = z
  .object({
    loanId: Uuid,
    // minimal safe: add a manual fee/credit event and reconcile via allocation/ledger
    kind: z.enum(["manual_fee", "manual_credit"]),
    amountCents: z.coerce.number().int().min(1).max(2_000_000_000),
    memo: z.string().trim().min(2).max(280),
    externalKey: z.string().trim().min(8).max(200), // idempotency
  })
  .strict();

export const AdminListOutboxQuery = z
  .object({
    handler: z.string().trim().min(1).max(80),
    status: z.enum(["pending", "processing", "done", "failed"]).optional(),
    limit: z.coerce.number().int().min(1).max(500).default(50),
    offset: z.coerce.number().int().min(0).max(200_000).default(0),
  })
  .strict();

export const AdminRetryEventBody = z
  .object({
    eventId: Uuid,
    availableNow: z.coerce.boolean().optional().default(true),
  })
  .strict();