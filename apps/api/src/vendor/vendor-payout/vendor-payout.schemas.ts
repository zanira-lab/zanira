import { z } from "zod";

export const MethodTypeZ = z.enum(["mobile_money", "bank", "paypal", "card"]);
export const ProviderZ = z.string().trim().min(2).max(32);

export const UpsertProfileZ = z.object({
  mode: z.enum(["auto", "manual"]).optional(),
  cadence: z.enum(["weekly", "monthly"]).optional(),
  weekday: z.coerce.number().int().min(1).max(7).optional(),
  monthday: z.coerce.number().int().min(1).max(28).optional(),
  runHourUtc: z.coerce.number().int().min(0).max(23).optional(),
  minPayoutAmount: z.coerce.number().int().min(0).max(9_000_000_000).optional(),
  defaultMethodId: z.string().uuid().optional().nullable(),
}).strict();

export const CreateMethodZ = z.object({
  methodType: MethodTypeZ,
  provider: ProviderZ,

  // token-first
  providerToken: z.string().trim().min(6).max(512).optional(),

  // encrypted fallback fields (only if no token)
  details: z.record(z.string(), z.any()).optional(),

  label: z.string().trim().min(2).max(64),
  masked: z.string().trim().min(2).max(64),
}).strict();

export const PatchMethodZ = z.object({
  status: z.enum(["active", "disabled", "needs_reverify"]).optional(),
  label: z.string().trim().min(2).max(64).optional(),
  masked: z.string().trim().min(2).max(64).optional(),
}).strict();

export const AdminPolicyPatchZ = z.object({
  globalMode: z.enum(["auto", "manual", "paused"]).optional(),
  cadence: z.enum(["weekly", "monthly"]).optional(),
  weekday: z.coerce.number().int().min(1).max(7).optional(),
  monthday: z.coerce.number().int().min(1).max(28).optional(),
  runHourUtc: z.coerce.number().int().min(0).max(23).optional(),

  minPayoutAmount: z.coerce.number().int().min(0).max(9_000_000_000).optional(),
  maxPayoutAmount: z.coerce.number().int().min(1).max(9_000_000_000).optional(),
  maxPayoutsPerRun: z.coerce.number().int().min(1).max(100_000).optional(),

  allowMobileMoney: z.coerce.boolean().optional(),
  allowBank: z.coerce.boolean().optional(),
  allowPaypal: z.coerce.boolean().optional(),
  allowCard: z.coerce.boolean().optional(),
}).strict();

export const AdminOverrideZ = z.object({
  forcedMode: z.enum(["auto", "manual", "paused"]),
  reasonCode: z.string().trim().max(64).optional(),
  reason: z.string().trim().max(300).optional(),
  expiresAt: z.string().datetime().optional().nullable(),
}).strict();