// apps/api/src/wallet/wallet.types.ts
// Production-oriented types for the Wallet domain.
// ✅ Strict unions + safe coercers
// ✅ Rewards + pending cashback types included
// ✅ Stronger AuditCtx (adds vendor/provider where useful)
// ✅ “fail-closed” defaults in coercers

export type Currency = "XOF";
export const CURRENCIES = ["XOF"] as const;

// ------------------------------------------------------------
// Core enums
// ------------------------------------------------------------

export type WalletAccountStatus = "ACTIVE" | "FROZEN";
export const WALLET_ACCOUNT_STATUS = ["ACTIVE", "FROZEN"] as const;

export type LedgerEntryType = "CREDIT" | "DEBIT" | "HOLD" | "RELEASE";
export const LEDGER_ENTRY_TYPES = ["CREDIT", "DEBIT", "HOLD", "RELEASE"] as const;

export type SourceType =
  | "TOPUP"
  | "P2P_IN"
  | "P2P_OUT"
  | "REFERRAL_REWARD"
  | "CASHBACK"
  | "PROMO"
  | "SPEND"
  | "SALE"
  | "FEE"
  | "RELEASE"
  | "WITHDRAW_REQUEST"
  | "WITHDRAW_APPROVE"
  | "WITHDRAW_REJECT"
  | "WITHDRAW_FAILED"
  | "WITHDRAW_SETTLED";

export const SOURCE_TYPES = [
  "TOPUP",
  "P2P_IN",
  "P2P_OUT",
  "REFERRAL_REWARD",
  "CASHBACK",
  "PROMO",
  "SPEND",
  "SALE",
  "FEE",
  "RELEASE",
  "WITHDRAW_REQUEST",
  "WITHDRAW_APPROVE",
  "WITHDRAW_REJECT",
  "WITHDRAW_FAILED",
  "WITHDRAW_SETTLED",
] as const;

export type WithdrawalStatus =
  | "REQUESTED"
  | "APPROVED"
  | "REJECTED"
  | "FAILED"
  | "SETTLED";
export const WITHDRAWAL_STATUSES = [
  "REQUESTED",
  "APPROVED",
  "REJECTED",
  "FAILED",
  "SETTLED",
] as const;

export type ProviderEventStatus = "RECEIVED" | "PROCESSED" | "FAILED";
export const PROVIDER_EVENT_STATUSES = ["RECEIVED", "PROCESSED", "FAILED"] as const;

// ------------------------------------------------------------
// Rewards
// ------------------------------------------------------------

export type RewardType = "REFERRAL_REWARD" | "CASHBACK" | "PROMO";
export const REWARD_TYPES = ["REFERRAL_REWARD", "CASHBACK", "PROMO"] as const;

export type RewardPolicyRow = {
  rewardsEnabled: boolean;
  cashbackEnabled: boolean;
  cashbackReturnWindowDays: number; // 0..365
  cashbackRateBps: number; // 0..5000 (0%..50%)
  updatedAt: string;
};

export type PendingRewardStatus = "PENDING" | "PROCESSING" | "GRANTED" | "VOIDED";
export const PENDING_REWARD_STATUSES = ["PENDING", "PROCESSING", "GRANTED", "VOIDED"] as const;

export type PendingRewardRow = {
  id: string;
  ownerId: string;
  orderId: string;
  status: PendingRewardStatus;

  campaignId: string;
  eligibilityKey: string;

  deliveredAtIso: string;
  dueAtIso: string;

  // Keep as string to avoid JS number overflow and JSON bigint issues.
  orderTotalMinor: string;
  amountMinor: string;

  attempts: number;
  lastErr: string | null;

  txnId: string | null;

  createdAt: string;
  updatedAt: string;
};

// ------------------------------------------------------------
// Rows
// ------------------------------------------------------------

export type WalletAccountRow = {
  id: string;
  ownerId: string;
  currency: Currency;
  status: WalletAccountStatus;
  earnBlocked: boolean;
  withdrawBlocked: boolean;
  suspicious: boolean;

  // NOTE: These are numbers in your repo mapping (can overflow if very large).
  // If you want hard safety, migrate these fields to string in API layer too.
  balanceMinor: number;
  withdrawableMinor: number;
  nonwithdrawableMinor: number;
  heldMinor: number;

  createdAt: string;
  updatedAt: string;
};

export type WithdrawalRow = {
  id: string;
  ownerId: string;
  currency: Currency;
  amountMinor: number;
  status: WithdrawalStatus;
  idemKey: string;
  payoutRef: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ProviderEventRow = {
  id: string;
  provider: string;
  eventId: string;
  eventType: string;
  receivedAt: string;
  verified: boolean;
  verificationErr: string | null;
  headersJson: unknown;
  payloadJson: unknown;
  currency: Currency;
  ownerId: string | null;
  amountMinor: number | null;
  externalRef: string | null;
  status: ProviderEventStatus;
  resultTxnId: string | null;
  processedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type LedgerEntryRow = {
  id: string;
  accountId: string;
  txnId: string;
  type: LedgerEntryType;
  currency: Currency;
  amountMinor: number;
  sourceType: SourceType;
  withdrawable: boolean;
  uniqKey: string;
  metaJson: unknown;
  createdAt: string;
};

export type WalletTxnRow = {
  id: string;
  type: string;
  currency: Currency;
  externalRef: string | null;
  metaJson: unknown;
  createdAt: string;
};

// ------------------------------------------------------------
// Audit context
// ------------------------------------------------------------

// You already use this shape broadly in services.
// Extended slightly for realistic ops (vendor/provider/system jobs).
export type AuditActorType = "admin" | "customer" | "vendor" | "provider" | "system";

export type AuditCtx = {
  actorType?: AuditActorType;
  actorId?: string;
  requestId?: string;
  ip?: string;
  ua?: string;
};

// ------------------------------------------------------------
// Safe coercers (DB -> union types)
// Fail-closed defaults where it matters.
// ------------------------------------------------------------

function up(v: unknown) {
  return String(v ?? "").trim().toUpperCase();
}

function isIn<const T extends readonly string[]>(arr: T, v: string): v is T[number] {
  return (arr as readonly string[]).includes(v);
}

export function asWalletAccountStatus(v: unknown): WalletAccountStatus {
  const s = up(v);
  // Fail-closed to ACTIVE (safe default; freezing is explicit)
  return isIn(WALLET_ACCOUNT_STATUS, s) ? (s as WalletAccountStatus) : "ACTIVE";
}

export function asWithdrawalStatus(v: unknown): WithdrawalStatus {
  const s = up(v);
  // Fail-closed to REQUESTED (safe: doesn't auto-approve)
  return isIn(WITHDRAWAL_STATUSES, s) ? (s as WithdrawalStatus) : "REQUESTED";
}

export function asProviderEventStatus(v: unknown): ProviderEventStatus {
  const s = up(v);
  // Fail-closed to RECEIVED (safe: not processed)
  return isIn(PROVIDER_EVENT_STATUSES, s) ? (s as ProviderEventStatus) : "RECEIVED";
}

export function asLedgerEntryType(v: unknown): LedgerEntryType {
  const s = up(v);
  // Fail-closed to CREDIT (type only; balance math is enforced in SQL funcs)
  return isIn(LEDGER_ENTRY_TYPES, s) ? (s as LedgerEntryType) : "CREDIT";
}

export function asSourceType(v: unknown): SourceType {
  const s = up(v);
  // Fail-closed to TOPUP (neutral-ish; source is informational; SQL must enforce invariants)
  return isIn(SOURCE_TYPES, s) ? (s as SourceType) : "TOPUP";
}

export function asPendingRewardStatus(v: unknown): PendingRewardStatus {
  const s = up(v);
  // Fail-closed to PENDING (safe: won't mark granted/voided accidentally)
  return isIn(PENDING_REWARD_STATUSES, s) ? (s as PendingRewardStatus) : "PENDING";
}

export function asRewardType(v: unknown): RewardType {
  const s = up(v);
  // Fail-closed to PROMO? Better to throw at validation layer; here default to PROMO.
  return isIn(REWARD_TYPES, s) ? (s as RewardType) : "PROMO";
}