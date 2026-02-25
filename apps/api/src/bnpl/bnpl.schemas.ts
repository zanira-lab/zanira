// apps/api/src/bnpl/bnpl.schemas.ts
import { z } from "zod";

/**
 * BNPL governance from spec:
 * - Customers can only select plans offered by backend; cannot edit pricing/terms. :contentReference[oaicite:3]{index=3}
 * - Admin controls plans/limits/fees/splits/rules. :contentReference[oaicite:4]{index=4}
 * - Webhook/payment idempotency: unique providerEventId. :contentReference[oaicite:5]{index=5}
 */

const Currency3 = z
  .string()
  .trim()
  .toUpperCase()
  .refine((s) => /^[A-Z]{3}$/.test(s), "currency must be 3 letters");

const PlanCode = z
  .string()
  .trim()
  .toUpperCase()
  .min(2)
  .max(64)
  .refine((s) => /^[A-Z0-9_.-]{2,64}$/.test(s), "invalid planCode");

const Uuid = z.string().uuid();

function asBool(v: unknown) {
  if (typeof v === "boolean") return v;
  const s = String(v ?? "").trim().toLowerCase();
  if (["true", "1", "yes", "y"].includes(s)) return true;
  if (["false", "0", "no", "n"].includes(s)) return false;
  return v;
}

function asInt(v: unknown) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : v;
}

// ----------------------------
// Public/customer endpoints
// ----------------------------
export const ListPlansQuery = z.object({
  currency: Currency3.optional(),
  activeOnly: z.preprocess(asBool, z.boolean()).default(true),
  limit: z.preprocess(asInt, z.number().int().min(1).max(200)).default(50),
});

export const EligibilityBody = z.object({
  currency: Currency3,
  principalCents: z.number().int().min(1).max(9_000_000_000_000),
  // optional hints (never trusted for pricing, but useful for policy decisions)
  cartTotalCents: z.number().int().min(0).max(9_000_000_000_000).optional(),
  itemsCount: z.number().int().min(0).max(10_000).optional(),
});

export const OriginateBody = z
  .object({
    originateKey: z.string().trim().min(8).max(200), // will be hashed server-side
    orderId: z.string().trim().min(6).max(128),
    vendorId: Uuid.optional().nullable(),
    currency: Currency3,
    principalCents: z.number().int().min(1).max(9_000_000_000_000),
    planCode: PlanCode,

    autopayEnabled: z.preprocess(asBool, z.boolean()).optional().default(false),

    // safe, optional snapshot hints (NOT pricing authority)
    snapshot: z
      .object({
        cartTotalCents: z.number().int().min(0).max(9_000_000_000_000).optional(),
        shippingCents: z.number().int().min(0).max(9_000_000_000_000).optional(),
        itemsCount: z.number().int().min(0).max(10_000).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export const PayBody = z
  .object({
    loanId: Uuid,
    amountCents: z.number().int().min(1).max(9_000_000_000_000),
    currency: Currency3,

    provider: z.string().trim().min(2).max(40).default("manual"),
    providerEventId: z.string().trim().min(8).max(200), // UNIQUE idempotency per spec :contentReference[oaicite:6]{index=6}
    providerRef: z.string().trim().min(2).max(200).optional(),

    // optional: allow extra payment; allocation auto-split per spec :contentReference[oaicite:7]{index=7}
    meta: z
      .object({
        note: z.string().trim().max(300).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

// ----------------------------
// Admin endpoints (plans)
// ----------------------------
const PlanBaseFields = {
  code: PlanCode,
  name: z.string().trim().min(2).max(120),
  termMonths: z.number().int().min(1).max(60),
  aprBps: z.number().int().min(0).max(100_000), // used as vendor_interest in settlement model baseline
  feeBps: z.number().int().min(0).max(100_000), // used as platform fee baseline
  lateFeeCents: z.number().int().min(0).max(9_000_000_000),
  lateFeeCapCents: z.number().int().min(0).max(9_000_000_000),
  isActive: z.boolean(),
  currency: Currency3,
  minPrincipalCents: z.number().int().min(0).max(9_000_000_000_000),
  maxPrincipalCents: z.number().int().min(0).max(9_000_000_000_000),
};

export const AdminCreatePlanBody = z
  .object({
    ...PlanBaseFields,
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.maxPrincipalCents > 0 && v.maxPrincipalCents < v.minPrincipalCents) {
      ctx.addIssue({
        code: "custom",
        path: ["maxPrincipalCents"],
        message: "maxPrincipalCents must be 0 or >= minPrincipalCents",
      });
    }
    if (v.lateFeeCapCents > 0 && v.lateFeeCents > v.lateFeeCapCents) {
      ctx.addIssue({
        code: "custom",
        path: ["lateFeeCents"],
        message: "lateFeeCents must be <= lateFeeCapCents when cap is set",
      });
    }
  });

export const AdminUpdatePlanBody = z
  .object({
    ...PlanBaseFields,
    expectedPlanVersion: z.number().int().min(1),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.maxPrincipalCents > 0 && v.maxPrincipalCents < v.minPrincipalCents) {
      ctx.addIssue({
        code: "custom",
        path: ["maxPrincipalCents"],
        message: "maxPrincipalCents must be 0 or >= minPrincipalCents",
      });
    }
    if (v.lateFeeCapCents > 0 && v.lateFeeCents > v.lateFeeCapCents) {
      ctx.addIssue({
        code: "custom",
        path: ["lateFeeCents"],
        message: "lateFeeCents must be <= lateFeeCapCents when cap is set",
      });
    }
  });

// Back-compat alias if anything still imports it:
export const AdminUpsertPlanBody = AdminUpdatePlanBody;

export type ListPlansQueryT = z.infer<typeof ListPlansQuery>;
export type EligibilityBodyT = z.infer<typeof EligibilityBody>;
export type OriginateBodyT = z.infer<typeof OriginateBody>;
export type PayBodyT = z.infer<typeof PayBody>;
export type AdminCreatePlanBodyT = z.infer<typeof AdminCreatePlanBody>;
export type AdminUpdatePlanBodyT = z.infer<typeof AdminUpdatePlanBody>;
