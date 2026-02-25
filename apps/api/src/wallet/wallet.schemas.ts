// apps/api/src/wallet/wallet.schemas.ts
import { z } from "zod";

/**
 * Wallet Zod Schemas (production-ready, high security)
 * Goals:
 * - Strict input validation + normalization
 * - Idempotency keys are safe for logging + DB keys
 * - Money is handled as BigInt (string-in, bigint-out) to avoid float bugs
 * - Fail-closed defaults where appropriate
 */

export const CurrencyZ = z.literal("XOF");

// ------------------------------------------------------------
// Common primitives
// ------------------------------------------------------------

export const IdemKeyZ = z
  .string()
  .trim()
  .min(6)
  .max(120)
  // allow safe characters only; must start alnum
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9._|:-]*$/, "Invalid idempotency key format");

export const UUIDZ = z.string().uuid();

export const SafeIdZ = (min = 1, max = 80) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    // conservative: prevent weird control chars. Allow letters/numbers/_-:.|@ (and spaces via trim removal)
    .regex(/^[a-zA-Z0-9][a-zA-Z0-9_\-:.|@/]*$/, "Invalid identifier format");

export const MemoZ = z.string().trim().max(140).optional().default("");

// ISO timestamp (timestamptz-friendly) validation
export const IsoDateTimeZ = z
  .string()
  .trim()
  .min(10)
  .max(40)
  .refine((s) => Number.isFinite(new Date(s).getTime()), "Invalid ISO timestamp");

// ------------------------------------------------------------
// Money
// ------------------------------------------------------------

// String input (recommended for APIs) -> bigint
// NOTE: JSON cannot serialize BigInt, so you should stringify BigInt on output.
export const MoneyMinorTextZ = z
  .string()
  .trim()
  .regex(/^[0-9]+$/, "amountMinor must be a positive integer string")
  .transform((s) => BigInt(s))
  .refine((n) => n > 0n, "amountMinor must be > 0")
  // hard sanity cap: 1e15 minor units (adjust if you need higher)
  .refine((n) => n <= 1_000_000_000_000_000n, "amountMinor too large");

// Number input (only if you absolutely need it)
export const MoneyMinorIntZ = z
  .number()
  .int()
  .positive()
  .max(1_000_000_000_000); // sanity

// Optional money string -> bigint | null
export const MoneyMinorTextNullableZ = z
  .union([z.string().trim().regex(/^[0-9]+$/), z.null(), z.undefined()])
  .transform((v) => {
    if (v == null) return null;
    const s = String(v).trim();
    if (!s) return null;
    const n = BigInt(s);
    return n > 0n ? n : null;
  });

// ------------------------------------------------------------
// Wallet API bodies
// ------------------------------------------------------------

export const TopupBodyZ = z
  .object({
    idemKey: IdemKeyZ,
    amountMinor: MoneyMinorTextZ,
    externalRef: z.string().trim().min(4).max(200),
    currency: CurrencyZ.optional().default("XOF"),
  })
  .strict();

// Rewards internal hooks (orders -> wallet rewards)
export const InternalOrderDeliveredZ = z
  .object({
    orderId: z.string().trim().min(1).max(120),
    customerId: z.string().trim().min(1).max(80),
    deliveredAtIso: IsoDateTimeZ,
    orderTotalMinor: MoneyMinorTextZ,
    vendorId: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

export const InternalOrderReturnedZ = z
  .object({
    orderId: z.string().trim().min(1).max(120),
    customerId: z.string().trim().min(1).max(80),
    reason: z.string().trim().min(3).max(200),
  })
  .strict();

export const RewardGrantBodyZ = z
  .object({
    idemKey: IdemKeyZ,
    rewardType: z.enum(["REFERRAL_REWARD", "CASHBACK", "PROMO"]),
    campaignId: z.string().trim().max(80).optional().default(""),
    eligibilityKey: z.string().trim().min(1).max(140),
    amountMinor: MoneyMinorTextZ,
    referenceType: z.string().trim().min(1).max(40),
    referenceId: z.string().trim().min(1).max(140),
  })
  .strict();

export const SpendBodyZ = z
  .object({
    idemKey: IdemKeyZ,
    amountMinor: MoneyMinorTextZ,
    orderId: z.string().trim().min(1).max(80),
    vendorId: z.string().trim().min(1).max(80),
    currency: CurrencyZ.optional().default("XOF"),
    // "WITH" withdrawable, "NON" nonwithdrawable (e.g. cashback)
    bucket: z.enum(["WITH", "NON"]),
  })
  .strict();

export const P2PBodyZ = z
  .object({
    idemKey: IdemKeyZ,
    receiverCustomerId: z.string().trim().min(2).max(80),
    amountMinor: MoneyMinorTextZ,
    memo: MemoZ,
  })
  .strict();

export const P2PReverseBodyZ = z
  .object({
    idemKey: IdemKeyZ,
    originalTxnId: UUIDZ,
    reason: z.string().trim().min(3).max(200),
  })
  .strict();

export const WithdrawRequestBodyZ = z
  .object({
    idemKey: IdemKeyZ,
    amountMinor: MoneyMinorTextZ,
  })
  .strict();

export const WithdrawApproveBodyZ = z
  .object({
    withdrawalId: UUIDZ,
    payoutRef: z.string().trim().min(3).max(200),
  })
  .strict();

export const WithdrawRejectBodyZ = z
  .object({
    withdrawalId: UUIDZ,
    reason: z.string().trim().min(3).max(200),
  })
  .strict();

// ------------------------------------------------------------
// Provider events / webhooks (normalized ingestion)
// ------------------------------------------------------------

export const ProviderEventIngestBodyZ = z
  .object({
    // normalized fields your webhook adapter extracts
    eventId: z.string().trim().min(1).max(140),
    eventType: z.string().trim().min(1).max(140),

    // verification outcome from adapter
    verified: z.boolean().optional().default(false),
    verificationErr: z.string().trim().max(300).optional().default(""),

    ownerId: z.string().trim().max(80).optional().default(""),

    // this is optional because not all events have amounts; keep int positive
    amountMinor: z.number().int().positive().optional(),

    externalRef: z.string().trim().max(200).optional().default(""),

    // store raw material for audit/replay
    headersJson: z.unknown().optional().default({}),
    payloadJson: z.unknown().optional().default({}),
  })
  .strict();

export const ProviderConfirmTopupParamsZ = z
  .object({
    provider: z.string().trim().min(1).max(20),
    eventId: z.string().trim().min(1).max(140),
  })
  .strict();