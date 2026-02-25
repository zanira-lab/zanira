// apps/api/src/wallet/debts/debts.schemas.ts
import { z } from "zod";

export const UuidZ = z
  .string()
  .uuid()
  .transform((s) => s.toLowerCase());

export const DebtStatusZ = z.enum(["OPEN", "PARTIAL", "PAID", "WRITEOFF"]);

const LimitZ = z
  .coerce
  .number()
  .int()
  .min(1)
  .max(200)
  .default(50);

const IsoDateTimeZ = z
  .string()
  .refine((s) => !Number.isNaN(Date.parse(s)), "INVALID_DATETIME");

export const CustomerListDebtsQueryZ = z.object({
  limit: LimitZ,
  before: IsoDateTimeZ.optional(),
  currency: z.string().trim().min(3).max(8).optional(),
  status: DebtStatusZ.optional(),
});

export const CustomerListDebtReconciliationQueryZ = z.object({
  limit: LimitZ,
  before: IsoDateTimeZ.optional(),
  currency: z.string().trim().min(3).max(8).optional(),
  issueOnly: z
    .union([z.literal("true"), z.literal("false"), z.boolean()])
    .optional()
    .transform((v) => {
      if (v === undefined) return undefined;
      if (typeof v === "boolean") return v;
      return v === "true";
    }),
});

export const AdminListDebtsQueryZ = z.object({
  ownerId: z.string().trim().min(1).max(128), // debtor_owner_id filter
  limit: LimitZ,
  before: IsoDateTimeZ.optional(),
  currency: z.string().trim().min(3).max(8).optional(),
  status: DebtStatusZ.optional(),
});

export const AdminDebtWriteoffBodySchema = z.object({
  debtId: UuidZ,
  reason: z.string().trim().min(3).max(500),
});
export type AdminDebtWriteoffBody = z.infer<typeof AdminDebtWriteoffBodySchema>;
export const AdminDebtWriteoffBodyZ = AdminDebtWriteoffBodySchema;

export const AdminDebtCloseBodySchema = z.object({
  debtId: UuidZ,
  reason: z.string().trim().min(0).max(500).optional(),
});
export type AdminDebtCloseBody = z.infer<typeof AdminDebtCloseBodySchema>;
export const AdminDebtCloseBodyZ = AdminDebtCloseBodySchema;