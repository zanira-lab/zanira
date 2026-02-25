// apps/api/src/wallet/integrity/integrity.schemas.ts
import { z } from "zod";
import { INTEGRITY_LIMITS, SeverityZ } from "./integrity.types";

/**
 * Shared pagination query
 */
export const IntegrityListQuerySchema = z.object({
  limit: z
    .coerce
    .number()
    .int()
    .min(1)
    .max(INTEGRITY_LIMITS.MAX_LIMIT)
    .default(INTEGRITY_LIMITS.DEFAULT_LIMIT),

  offset: z
    .coerce
    .number()
    .int()
    .min(0)
    .max(INTEGRITY_LIMITS.MAX_OFFSET)
    .default(0),

  orderBy: z.string().optional(),
  orderDir: z.enum(["asc", "desc"]).optional().default("desc"),

  // generic text search (applied only to whitelisted columns per view)
  q: z.string().optional(),

  // optional “severity” filter (heuristic applied to `issue`)
  severity: SeverityZ.optional(),
});

export type IntegrityListQuery = z.infer<typeof IntegrityListQuerySchema>;

/**
 * SUPER_ADMIN routes can specify which tier3 view to query (still whitelisted).
 */
export const SuperAdminViewKeySchema = z.enum([
  "ADMIN_AUDIT_GAPS",
  "ACCOUNTING_JOURNAL_MIRROR",
  "NEGATIVE_OR_INVALID",
  "VENDOR_HELD_QUEUE",
  "VENDOR_PAYOUT_POLICY",
]);

export type SuperAdminViewKey = z.infer<typeof SuperAdminViewKeySchema>;