// apps/api/src/security/rbac/permissions.ts
// Zanira — High-Security RBAC Permission Catalog
//
// Design goals:
// - Single source of truth for permission codes
// - Strong typing via PermissionCode union
// - Explicit separation of sensitive / power permissions
// - Safe runtime validation helpers for admin grant/revoke APIs
// - Stable, dot-style permission naming

/* ------------------------------------------------------------------ */
/* Permission catalog                                                  */
/* ------------------------------------------------------------------ */

export const PERM = {
  // =========================
  // IAM — self
  // =========================
  IAM_READ_SELF: "iam.read.self",
  IAM_UPDATE_SELF: "iam.update.self",

  // =========================
  // IAM — admin / identity ops
  // =========================
  IAM_ADMIN_READ: "iam.admin.read",
  IAM_ADMIN_MANAGE: "iam.admin.manage",
  ADMIN_PROVISION: "iam.admin.provision", // invite / bootstrap admins
  IAM_PERMS_GRANT: "iam.perms.grant",     // grant/revoke permissions

  // =========================
  // Audit
  // =========================
  AUDIT_READ: "audit.read",
  AUDIT_EXPORT: "audit.export", // high-risk (bulk data exfil path)

  // =========================
  // Vendor KYC
  // =========================
  VENDOR_KYC_READ: "vendor.kyc.read",
  VENDOR_KYC_DECIDE: "vendor.kyc.decide",

  // =========================
  // Wallet — user
  // =========================
  WALLET_READ_SELF: "wallet.read.self",
  WALLET_TOPUP_SELF: "wallet.topup.self",
  WALLET_WITHDRAW_SELF: "wallet.withdraw.self",

  // =========================
  // Wallet — admin / money ops
  // =========================
  WALLET_ADMIN_READ: "wallet.admin.read",
  WALLET_ADMIN_ADJUST: "wallet.admin.adjust",
  WALLET_ADMIN_FREEZE: "wallet.admin.freeze",

  WALLET_DEBTS_READ_SELF: "wallet.debts.read.self",
  WALLET_DEBTS_ADMIN_READ: "wallet.debts.admin.read",
  WALLET_DEBTS_ADMIN_WRITE: "wallet.debts.admin.write",

  // =========================
  // Ledger — user/admin
  // =========================
  LEDGER_READ_SELF: "ledger.read.self",
  LEDGER_ADMIN_READ: "ledger.admin.read",
  LEDGER_ADMIN_POST: "ledger.admin.post",

  // =========================
  // BNPL
  // =========================
  BNPL_READ_SELF: "bnpl.read.self",
  BNPL_ADMIN_DECIDE: "bnpl.admin.decide",
  BNPL_ADMIN_CONFIG: "bnpl.admin.config",

  // =========================
  // Platform / Ops / Config
  // =========================
  OPS_CONFIG_READ: "ops.config.read",
  OPS_CONFIG_WRITE: "ops.config.write",
} as const;

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

/** Union of all permission string literals */
export type PermissionCode = (typeof PERM)[keyof typeof PERM];

/* ------------------------------------------------------------------ */
/* Runtime sets & helpers                                              */
/* ------------------------------------------------------------------ */

/** Frozen array of all permissions (safe to expose read-only). */
export const ALL_PERMS: readonly PermissionCode[] = Object.freeze(
  Object.values(PERM) as PermissionCode[],
);

/** Fast lookup set for runtime validation. */
export const ALL_PERMS_SET: ReadonlySet<PermissionCode> = new Set(ALL_PERMS);

/* ------------------------------------------------------------------ */
/* Power permissions (SUPER_ADMIN only grant/revoke)                   */
/* ------------------------------------------------------------------ */
/**
 * These permissions unlock:
 * - identity / role control
 * - audit bulk export
 * - money movement
 * - platform configuration
 *
 * Only SUPER_ADMIN (or root authority) should be allowed
 * to grant or revoke these.
 */
export const POWER_PERMS: ReadonlySet<PermissionCode> = new Set([
  // IAM control
  PERM.IAM_ADMIN_MANAGE,
  PERM.ADMIN_PROVISION,
  PERM.IAM_PERMS_GRANT,

  // Audit exfil path
  PERM.AUDIT_EXPORT,

  // Money / ledger mutation
  PERM.WALLET_ADMIN_ADJUST,
  PERM.WALLET_ADMIN_FREEZE,
  PERM.LEDGER_ADMIN_POST,

  // Risk / policy config
  PERM.BNPL_ADMIN_CONFIG,
  PERM.OPS_CONFIG_WRITE,
]);

/* ------------------------------------------------------------------ */
/* Validation utilities (use in admin APIs)                            */
/* ------------------------------------------------------------------ */

/**
 * Assert a permission is known & safe.
 * Use in admin grant/revoke endpoints to block arbitrary strings.
 */
export function assertKnownPermission(p: unknown): asserts p is PermissionCode {
  const s = String(p ?? "").trim();

  if (!s) throw new Error("PERMISSION_EMPTY");
  if (s.length > 128) throw new Error("PERMISSION_TOO_LONG");

  if (!ALL_PERMS_SET.has(s as PermissionCode)) {
    throw new Error("PERMISSION_UNKNOWN");
  }
}

/**
 * Normalize + validate a permission list:
 * - validates each entry
 * - removes duplicates
 * - freezes result
 */
export function normalizePermissions(list: unknown[]): readonly PermissionCode[] {
  const out: PermissionCode[] = [];

  for (const item of list ?? []) {
    assertKnownPermission(item);
    out.push(item as PermissionCode);
  }

  return Object.freeze(Array.from(new Set(out)));
}
