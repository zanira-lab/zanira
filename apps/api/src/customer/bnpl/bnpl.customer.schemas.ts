// apps/api/src/customer/bnpl/bnpl.customer.schemas.ts
import { z } from "zod";

/**
 * Customer BNPL API schemas — Unified (new + legacy) — Production-ready
 *
 * This file merges:
 * ✅ your newer strict schemas (…Schema suffix) used by the hybrid controller/facade
 * ✅ legacy schemas (EligibilityQuery, PlansQuery, PreviewScheduleBody, OriginateBody, etc.)
 *
 * Design goals:
 * - Single source of truth exports (both NEW + LEGACY names kept)
 * - Strict validation
 * - Compatible with both controllers you posted
 * - Explicit types for every endpoint
 */

// ------------------------------------
// Primitives
// ------------------------------------
export const Uuid = z.string().trim().uuid();

export const Currency3 = z
  .string()
  .trim()
  .transform((s) => s.toUpperCase())
  .refine((s) => /^[A-Z]{3}$/.test(s), "currency must be 3 letters");

export const MonthYYYYMM = z
  .string()
  .trim()
  .refine((s) => /^\d{4}-\d{2}$/.test(s), "month must be YYYY-MM");

export const PlanCode = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .transform((s) => s.toUpperCase());

export const IdempotencyKey = z.string().trim().min(8).max(220);

// Standard pagination
export const Pagination = z
  .object({
    limit: z.coerce.number().int().min(1).max(200).default(50),
    offset: z.coerce.number().int().min(0).max(50_000).default(0),
  })
  .strict();

// ------------------------------------
// GET /customer/bnpl/eligibility
// ------------------------------------
// New strict schema used by hybrid controller (no amountCents here)
export const EligibilityQuerySchema = z
  .object({
    currency: Currency3.optional(),
    orderId: z.string().trim().min(1).max(140).optional(),
    vendorId: Uuid.optional(),
  })
  .strict();

export type EligibilityQueryT = z.infer<typeof EligibilityQuerySchema>;

// Legacy schema (includes amountCents, different mins)
export const EligibilityQuery = z
  .object({
    currency: Currency3.optional(),
    amountCents: z.coerce.number().int().min(1).max(2_000_000_000).optional(),
    vendorId: Uuid.optional(),
    orderId: z.string().trim().min(3).max(140).optional(),
  })
  .strict();

export type EligibilityQueryLegacyT = z.infer<typeof EligibilityQuery>;

// ------------------------------------
// GET /customer/bnpl/plans (legacy controller)
// ------------------------------------
export const PlansQuery = z
  .object({
    currency: Currency3.optional(),
    activeOnly: z.coerce.boolean().optional().default(true),
    limit: z.coerce.number().int().min(1).max(200).optional().default(50),
  })
  .strict();

export type PlansQueryT = z.infer<typeof PlansQuery>;

// ------------------------------------
// POST /customer/bnpl/preview (legacy controller)
// ------------------------------------
export const PreviewScheduleBody = z
  .object({
    planCode: z.string().trim().min(2).max(64),
    currency: Currency3,
    principalCents: z.coerce.number().int().min(1).max(2_000_000_000),
  })
  .strict();

export type PreviewScheduleBodyT = z.infer<typeof PreviewScheduleBody>;

// ------------------------------------
// POST /customer/bnpl/originate
// ------------------------------------
// New strict schema (your “updated” one) — vendorId REQUIRED, snapshotJson naming
export const OriginateBodySchema = z
  .object({
    originateKey: IdempotencyKey, // deterministic idempotency key from checkout/order
    orderId: z.string().trim().min(1).max(140),

    // required in your newer schema
    vendorId: Uuid,

    planCode: PlanCode,
    currency: Currency3,

    // newer: min(100) and higher max
    principalCents: z.coerce.number().int().min(100).max(50_000_000_000),

    autopayEnabled: z.coerce.boolean().optional().default(false),

    // new name
    snapshotJson: z.record(z.string(), z.any()).optional().default({}),
  })
  .strict();

export type OriginateBodyT = z.infer<typeof OriginateBodySchema>;

// Backwards-compatible alias (some code imports CustomerOriginateBody)
export const CustomerOriginateBody = OriginateBodySchema;
export type CustomerOriginateBodyT = OriginateBodyT;

// Legacy originate schema — vendorId optional, snapshot naming, different mins/max
export const OriginateBody = z
  .object({
    originateKey: z.string().trim().min(12).max(220),
    orderId: z.string().trim().min(3).max(140),
    vendorId: Uuid.optional().nullable(),
    planCode: z.string().trim().min(2).max(64),
    currency: Currency3,
    principalCents: z.coerce.number().int().min(1).max(2_000_000_000),
    autopayEnabled: z.coerce.boolean().optional().default(false),
    snapshot: z.record(z.string(), z.any()).optional().default({}),
  })
  .strict();

export type OriginateBodyLegacyT = z.infer<typeof OriginateBody>;

// ------------------------------------
// GET /customer/bnpl/loans
// ------------------------------------
export const CustomerListLoansQuery = Pagination.extend({
  status: z.string().trim().min(1).max(40).optional(),
  currency: Currency3.optional(),
  orderId: z.string().trim().min(1).max(140).optional(),
  vendorId: Uuid.optional(),
})
  .strict();

export type CustomerListLoansQueryT = z.infer<typeof CustomerListLoansQuery>;

// Legacy name used by older controller
export const ListMyLoansQuery = z
  .object({
    limit: z.coerce.number().int().min(1).max(200).default(50),
    offset: z.coerce.number().int().min(0).max(50_000).default(0),
    status: z.string().trim().min(1).max(40).optional(),
    currency: Currency3.optional(),
    orderId: z.string().trim().min(1).max(140).optional(),
    vendorId: Uuid.optional(),
  })
  .strict();

export type ListMyLoansQueryT = z.infer<typeof ListMyLoansQuery>;

// ------------------------------------
// POST /customer/bnpl/autopay
// ------------------------------------
// New schema (includes defaultPaymentMethodRef)
export const AutopayBodySchema = z
  .object({
    loanId: Uuid,
    enabled: z.coerce.boolean(),
    defaultPaymentMethodRef: z.string().trim().max(200).nullable().optional(),
  })
  .strict();

export type AutopayBodyT = z.infer<typeof AutopayBodySchema>;

// Backwards-compatible alias (route param loanId + body enabled)
export const CustomerAutopayBody = z
  .object({
    enabled: z.coerce.boolean(),
    defaultPaymentMethodRef: z.string().trim().max(200).nullable().optional(),
  })
  .strict();

export type CustomerAutopayBodyT = z.infer<typeof CustomerAutopayBody>;

// Legacy autopay schema (no defaultPaymentMethodRef)
export const AutopayBody = z
  .object({
    loanId: Uuid,
    enabled: z.coerce.boolean(),
  })
  .strict();

export type AutopayBodyLegacyT = z.infer<typeof AutopayBody>;

// ------------------------------------
// POST /customer/bnpl/payments/init (new)
// ------------------------------------
export const PaymentsInitBodySchema = z
  .object({
    loanId: Uuid,
    installmentId: Uuid.nullable().optional(), // null => next payable installment
    providerEventId: IdempotencyKey, // idempotency for initiating provider checkout
    returnUrl: z.string().trim().max(500).optional(),
  })
  .strict();

export type PaymentsInitBodyT = z.infer<typeof PaymentsInitBodySchema>;

// Backwards-compatible alias (if other code imports CustomerCreatePaymentIntentBody)
export const CustomerCreatePaymentIntentBody = PaymentsInitBodySchema;
export type CustomerCreatePaymentIntentBodyT = PaymentsInitBodyT;

// Legacy payment init body (no providerEventId)
export const PaymentInitBody = z
  .object({
    loanId: Uuid,
    installmentId: Uuid.optional().nullable(),
    returnUrl: z.string().trim().min(10).max(500).optional(),
  })
  .strict();

export type PaymentInitBodyT = z.infer<typeof PaymentInitBody>;

// ------------------------------------
// GET /customer/bnpl/payments/return (legacy UI polling)
// ------------------------------------
export const PaymentReturnQuery = z
  .object({
    provider: z.string().trim().min(2).max(40).optional(),
    reference: z.string().trim().min(2).max(200).optional(), // providerRef
    eventId: z.string().trim().min(2).max(220).optional(), // providerEventId
  })
  .strict();

export type PaymentReturnQueryT = z.infer<typeof PaymentReturnQuery>;

// ------------------------------------
// POST /customer/bnpl/payments/confirm (new strict)
// ------------------------------------
export const CustomerConfirmPaymentBody = z
  .object({
    provider: z.string().trim().min(2).max(40),
    providerEventId: IdempotencyKey,
    providerRef: z.string().trim().min(2).max(220).optional().nullable(),

    loanId: Uuid.optional().nullable(),
    paymentId: Uuid.optional().nullable(),

    amountCents: z.coerce.number().int().min(1).max(50_000_000_000).optional().nullable(),
    currency: Currency3.optional().nullable(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (!v.loanId && !v.paymentId) {
      ctx.addIssue({
        code: "custom",
        path: ["loanId"],
        message: "loanId or paymentId is required",
      });
    }
  });

export type CustomerConfirmPaymentBodyT = z.infer<typeof CustomerConfirmPaymentBody>;

// ------------------------------------
// GET /customer/bnpl/loans/:loanId/payoff-quote
// ------------------------------------
export const CustomerPayoffQuoteQuery = z
  .object({
    asOf: z.string().trim().min(10).max(30).optional().nullable(),
  })
  .strict();

export type CustomerPayoffQuoteQueryT = z.infer<typeof CustomerPayoffQuoteQuery>;

// ------------------------------------
// POST /customer/bnpl/loans/:loanId/payoff-pay
// ------------------------------------
export const CustomerPayoffPayBody = z
  .object({
    quoteId: z.string().trim().min(20).max(5000),
    clientKey: IdempotencyKey,
    provider: z.string().trim().min(2).max(40).optional().nullable(),
  })
  .strict();

export type CustomerPayoffPayBodyT = z.infer<typeof CustomerPayoffPayBody>;

// ------------------------------------
// GET /customer/bnpl/loans/:loanId/statement
// ------------------------------------
export const CustomerStatementQuery = z
  .object({
    kind: z.enum(["statement", "schedule", "payments"]).default("statement"),
    format: z.enum(["json", "url"]).default("json"),
  })
  .strict();

export type CustomerStatementQueryT = z.infer<typeof CustomerStatementQuery>;

// Legacy statement query name
export const LegacyStatementQuery = CustomerStatementQuery;
export type LegacyStatementQueryT = CustomerStatementQueryT;

// ------------------------------------
// GET /customer/bnpl/statements?month=YYYY-MM
// ------------------------------------
export const StatementsQuerySchema = z
  .object({
    month: z.string().trim().regex(/^\d{4}-\d{2}$/, "month must be YYYY-MM"),
  })
  .strict();

export type StatementsQueryT = z.infer<typeof StatementsQuerySchema>;