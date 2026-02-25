// apps/api/src/admin/bnpl/bnpl.admin.plan.schemas.ts
import { z } from "zod";

export const Currency3 = z
  .string()
  .trim()
  .transform((s) => s.toUpperCase())
  .refine((s) => /^[A-Z]{3}$/.test(s), "currency must be 3 letters");

// XOF only for now (platform decision)
export const CurrencyXOF = Currency3.refine((c) => c === "XOF", "currency must be XOF");

export const IsoDate = z
  .string()
  .trim()
  .refine((s) => /^\d{4}-\d{2}-\d{2}$/.test(s), "date must be YYYY-MM-DD");

export const PlanCode = z.string().trim().min(2).max(64).transform((s) => s.toUpperCase());
export const PlanName = z.string().trim().min(2).max(140);

export const AdminListPlansQuery = z
  .object({
    currency: Currency3.optional(), // will be enforced to XOF in service
    activeOnly: z.coerce.boolean().optional().default(false),
    limit: z.coerce.number().int().min(1).max(200).default(50),

    // governance: include inactive/expired plans when needed
    includeExpired: z.coerce.boolean().optional().default(false),
    includeFuture: z.coerce.boolean().optional().default(false),
  })
  .strict();

export const AdminUpsertPlanBody = z
  .object({
    code: PlanCode,
    name: PlanName,

    termMonths: z.coerce.number().int().min(1).max(60),
    aprBps: z.coerce.number().int().min(0).max(200_000),
    feeBps: z.coerce.number().int().min(0).max(200_000),

    lateFeeCents: z.coerce.number().int().min(0).max(2_000_000_000),
    lateFeeCapCents: z.coerce.number().int().min(0).max(2_000_000_000),

    isActive: z.coerce.boolean(),

    currency: CurrencyXOF, // ✅ XOF only
    minPrincipalCents: z.coerce.number().int().min(1).max(2_000_000_000),
    maxPrincipalCents: z.coerce.number().int().min(1).max(2_000_000_000),

    // concurrency
    expectedPlanVersion: z.coerce.number().int().min(0).optional(),

    // scheduling
    effectiveFrom: IsoDate.optional(),
    effectiveTo: IsoDate.optional().nullable(),
  })
  .strict()
  .refine((x) => x.maxPrincipalCents >= x.minPrincipalCents, {
    message: "maxPrincipalCents must be >= minPrincipalCents",
    path: ["maxPrincipalCents"],
  })
  .refine(
    (x) => {
      if (!x.effectiveTo) return true;
      if (!x.effectiveFrom) return true;
      return x.effectiveTo >= x.effectiveFrom;
    },
    { message: "effectiveTo must be >= effectiveFrom", path: ["effectiveTo"] },
  );

export const AdminSetPlanActiveBody = z
  .object({
    code: PlanCode,
    isActive: z.coerce.boolean(),
  })
  .strict();

export const AdminBulkSetPlansActiveBody = z
  .object({
    codes: z.array(PlanCode).min(1).max(200),
    isActive: z.coerce.boolean(),
  })
  .strict();

export const AdminSetPlanEffectiveDatesBody = z
  .object({
    code: PlanCode,
    effectiveFrom: IsoDate,
    effectiveTo: IsoDate.optional().nullable(),
    expectedPlanVersion: z.coerce.number().int().min(0).optional(),
  })
  .strict()
  .refine((x) => !x.effectiveTo || x.effectiveTo >= x.effectiveFrom, {
    message: "effectiveTo must be >= effectiveFrom",
    path: ["effectiveTo"],
  });