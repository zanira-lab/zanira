// apps/api/src/wallet/integrity/integrity.types.ts
import { z } from "zod";

/**
 * Whitelisted integrity views.
 * NEVER accept arbitrary view/table names from request input.
 */
export const INTEGRITY_VIEWS = {
  // Tier 1 — core reconciliation
  WALLET_RECONCILIATION: "wallet.v_wallet_reconciliation",
  WALLET_RECONCILIATION_MISMATCHES: "wallet.v_wallet_reconciliation_mismatches",
  PROVIDER_EVENT_LEDGER_MISMATCHES: "wallet.v_provider_event_ledger_mismatches",
  LEDGER_TOPUPS_WITHOUT_PROVIDER_EVENT:
    "wallet.v_ledger_topups_without_provider_event",
  ACCOUNT_INTEGRITY_ISSUES: "wallet.v_account_integrity_issues",

  // Tier 2 — domain reconciliation
  DEBT_RECONCILIATION: "wallet.v_debt_reconciliation",
  DEBT_RECONCILIATION_ISSUES: "wallet.v_debt_reconciliation_issues",

  CASHBACK_RECONCILIATION: "wallet.v_cashback_reconciliation",
  CASHBACK_PENDING_DUE: "wallet.v_cashback_pending_due",
  CASHBACK_PENDING_AMOUNT_MISMATCH: "wallet.v_cashback_pending_amount_mismatch",
  CASHBACK_GRANTED_WITHOUT_PENDING: "wallet.v_cashback_granted_without_pending",
  CASHBACK_VOIDED_BUT_GRANTED: "wallet.v_cashback_voided_but_granted",
  CASHBACK_LEDGER_VS_REWARD_GRANTS: "wallet.v_cashback_ledger_vs_reward_grants",

  // Tier 3 — sensitive operational (SUPER_ADMIN only)
  ADMIN_AUDIT_GAPS: "wallet.v_admin_audit_gaps",
  ACCOUNTING_JOURNAL_MIRROR: "wallet.v_accounting_journal_mirror",
  NEGATIVE_OR_INVALID: "wallet.v_negative_or_invalid",
  VENDOR_HELD_QUEUE: "wallet.v_vendor_held_queue",
  VENDOR_PAYOUT_POLICY: "wallet.v_vendor_payout_policy",
} as const;

export type IntegrityViewKey = keyof typeof INTEGRITY_VIEWS;
export type IntegrityViewName = (typeof INTEGRITY_VIEWS)[IntegrityViewKey];

/**
 * Classification to enforce tier access + safer defaults.
 */
export type IntegrityTier = "TIER1" | "TIER2" | "TIER3";

/**
 * Per-view metadata: tier, default ordering column (must exist in the view),
 * and what columns are safe for search.
 */
export const INTEGRITY_VIEW_META: Record<
  IntegrityViewKey,
  {
    tier: IntegrityTier;
    defaultOrderBy: string; // safe identifier; validated by whitelist below
    searchableColumns: readonly string[];
  }
> = {
  WALLET_RECONCILIATION: {
    tier: "TIER1",
    defaultOrderBy: "currency",
    searchableColumns: ["currency"],
  },
  WALLET_RECONCILIATION_MISMATCHES: {
    tier: "TIER1",
    defaultOrderBy: "issue",
    searchableColumns: ["issue", "currency"],
  },
  PROVIDER_EVENT_LEDGER_MISMATCHES: {
    tier: "TIER1",
    defaultOrderBy: "event_id",
    searchableColumns: ["event_id", "provider", "issue"],
  },
  LEDGER_TOPUPS_WITHOUT_PROVIDER_EVENT: {
    tier: "TIER1",
    defaultOrderBy: "txn_id",
    searchableColumns: ["txn_id", "external_ref", "issue"],
  },
  ACCOUNT_INTEGRITY_ISSUES: {
    tier: "TIER1",
    defaultOrderBy: "account_id",
    searchableColumns: ["account_id", "owner_id", "issue", "currency"],
  },

  DEBT_RECONCILIATION: {
    tier: "TIER2",
    defaultOrderBy: "debt_id",
    searchableColumns: ["debt_id", "debtor_owner_id", "creditor_owner_id", "issue"],
  },
  DEBT_RECONCILIATION_ISSUES: {
    tier: "TIER2",
    defaultOrderBy: "debt_id",
    searchableColumns: ["debt_id", "debtor_owner_id", "creditor_owner_id", "issue"],
  },

  CASHBACK_RECONCILIATION: {
    tier: "TIER2",
    defaultOrderBy: "owner_id",
    searchableColumns: ["owner_id", "order_id", "issue"],
  },
  CASHBACK_PENDING_DUE: {
    tier: "TIER2",
    defaultOrderBy: "pending_reward_id",
    searchableColumns: ["pending_reward_id", "owner_id", "order_id"],
  },
  CASHBACK_PENDING_AMOUNT_MISMATCH: {
    tier: "TIER2",
    defaultOrderBy: "pending_reward_id",
    searchableColumns: ["pending_reward_id", "owner_id", "order_id", "issue"],
  },
  CASHBACK_GRANTED_WITHOUT_PENDING: {
    tier: "TIER2",
    defaultOrderBy: "grant_id",
    searchableColumns: ["grant_id", "owner_id", "order_id", "issue"],
  },
  CASHBACK_VOIDED_BUT_GRANTED: {
    tier: "TIER2",
    defaultOrderBy: "grant_id",
    searchableColumns: ["grant_id", "owner_id", "order_id", "issue"],
  },
  CASHBACK_LEDGER_VS_REWARD_GRANTS: {
    tier: "TIER2",
    defaultOrderBy: "owner_id",
    searchableColumns: ["owner_id", "order_id", "issue"],
  },

  ADMIN_AUDIT_GAPS: {
    tier: "TIER3",
    defaultOrderBy: "created_at",
    searchableColumns: ["issue", "action", "admin_id"],
  },
  ACCOUNTING_JOURNAL_MIRROR: {
    tier: "TIER3",
    defaultOrderBy: "created_at",
    searchableColumns: ["currency", "external_ref", "issue"],
  },
  NEGATIVE_OR_INVALID: {
    tier: "TIER3",
    defaultOrderBy: "issue",
    searchableColumns: ["issue", "currency", "owner_id", "account_id"],
  },
  VENDOR_HELD_QUEUE: {
    tier: "TIER3",
    defaultOrderBy: "created_at",
    searchableColumns: ["vendor_id", "issue"],
  },
  VENDOR_PAYOUT_POLICY: {
    tier: "TIER3",
    defaultOrderBy: "vendor_id",
    searchableColumns: ["vendor_id"],
  },
};

/**
 * Hard caps — prevent admin endpoints from becoming a bulk exfiltration path.
 */
export const INTEGRITY_LIMITS = {
  MAX_LIMIT: 500,
  DEFAULT_LIMIT: 100,
  MAX_OFFSET: 50_000,
  MAX_SEARCH_LEN: 96,
} as const;

export type IntegrityListResult = {
  view: IntegrityViewName;
  tier: IntegrityTier;
  limit: number;
  offset: number;
  rows: Record<string, unknown>[];
};

/**
 * Safe identifier checks: we only allow order_by that is in a per-view allowlist.
 */
export function normalizeSafeOrderBy(
  viewKey: IntegrityViewKey,
  orderBy?: string | null,
): string {
  const meta = INTEGRITY_VIEW_META[viewKey];
  const candidate = String(orderBy ?? "").trim();
  if (!candidate) return meta.defaultOrderBy;

  // Only allow [a-zA-Z0-9_]
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(candidate)) {
    return meta.defaultOrderBy;
  }

  // Must be one of the explicitly allowed columns for that view:
  // (defaultOrderBy + searchableColumns + common columns)
  const allow = new Set<string>([
    meta.defaultOrderBy,
    ...meta.searchableColumns,
    "created_at",
    "updated_at",
    "issue",
    "currency",
    "id",
  ]);

  return allow.has(candidate) ? candidate : meta.defaultOrderBy;
}

export function normalizeSearchTerm(s?: string | null): string | null {
  const t = String(s ?? "").trim();
  if (!t) return null;
  if (t.length > INTEGRITY_LIMITS.MAX_SEARCH_LEN) return t.slice(0, INTEGRITY_LIMITS.MAX_SEARCH_LEN);
  return t;
}

/**
 * Optional: a light “severity” concept (views usually provide `issue` strings).
 * We keep this heuristic in backend, without forcing DB schema changes.
 */
export const SeverityZ = z.enum(["low", "medium", "high"]);
export type Severity = z.infer<typeof SeverityZ>;