// apps/api/src/audit/audit.taxonomy.ts
//
// Zanira Audit Event Taxonomy (VERY HIGH SECURITY / PROD)
// ------------------------------------------------------
// Goals:
// 1) Standardize action names across the entire platform
// 2) Prevent typos (compile-time) + reject unknown actions (runtime)
// 3) Support admin UI filters, analytics, export grouping, security alerts
// 4) Reduce risk of leaking secrets via audit meta (guardrails)
//
// Naming convention (v1):
//   v1.<domain>.<area>.<verb>[.<detail>]
//
// Examples:
//   v1.auth.login.success
//   v1.wallet.topup.posted
//   v1.vendor.kyc.approved
//
// NOTE:
// - Do NOT store secrets in meta (tokens, passwords, OTP codes, TOTP secrets).
// - Scrubbing should still exist in your audit.scrub.ts. This file adds extra guardrails.

export const AUDIT_TAXONOMY_VERSION = "v1" as const;

// ----------------------
// Domain and action rules
// ----------------------
export const AUDIT_DOMAINS = [
  "auth",
  "session",
  "mfa",
  "rbac",
  "wallet",
  "ledger",
  "vendor",
  "admin",
  "security",
  "system",
] as const;

export type AuditDomain = (typeof AUDIT_DOMAINS)[number];

export type AuditSeverity = "debug" | "info" | "warn" | "high" | "critical";

export type AuditActionString = `${typeof AUDIT_TAXONOMY_VERSION}.${string}`;

// ----------------------
// Event Taxonomy (typed)
// ----------------------
export const AUDIT_ACTIONS = {
  auth: {
    login: {
      success: "v1.auth.login.success",
      failed: "v1.auth.login.failed",
      rate_limited: "v1.auth.login.rate_limited",
      locked: "v1.auth.login.locked",
      mfa_required: "v1.auth.login.mfa_required",
    },
    logout: {
      success: "v1.auth.logout.success",
      all_devices: "v1.auth.logout.all_devices",
    },
    refresh: {
      success: "v1.auth.refresh.success",
      failed: "v1.auth.refresh.failed",
      reuse_detected: "v1.auth.refresh.reuse_detected",
    },
    signup: {
      customer: "v1.auth.signup.customer",
      vendor_pending_kyc: "v1.auth.signup.vendor.pending_kyc",
      admin_created: "v1.auth.signup.admin.created",
    },
    password: {
      changed: "v1.auth.password.changed",
      reset_requested: "v1.auth.password.reset_requested",
      reset_completed: "v1.auth.password.reset_completed",
    },
    verify: {
      email_start: "v1.auth.verify.email.start",
      email_ok: "v1.auth.verify.email.ok",
      email_fail: "v1.auth.verify.email.fail",
      phone_start: "v1.auth.verify.phone.start",
      phone_ok: "v1.auth.verify.phone.ok",
      phone_fail: "v1.auth.verify.phone.fail",
    },
  },

  session: {
    created: "v1.session.created",
    touched: "v1.session.touched",
    invalid: "v1.session.invalid",
    expired: "v1.session.expired",
    idle_logout: "v1.session.idle_logout",
    revoked: "v1.session.revoked",
  },

  mfa: {
    challenge: {
      created: "v1.mfa.challenge.created",
      failed: "v1.mfa.challenge.failed",
      consumed: "v1.mfa.challenge.consumed",
      locked: "v1.mfa.challenge.locked",
    },
    enroll: {
      start: "v1.mfa.enroll.start",
      ok: "v1.mfa.enroll.ok",
      fail: "v1.mfa.enroll.fail",
    },
  },

  rbac: {
    role: {
      granted: "v1.rbac.role.granted",
      revoked: "v1.rbac.role.revoked",
    },
    permission: {
      denied: "v1.rbac.permission.denied",
    },
  },

  wallet: {
    topup: {
      requested: "v1.wallet.topup.requested",
      posted: "v1.wallet.topup.posted",
      rejected: "v1.wallet.topup.rejected",
    },
    spend: {
      requested: "v1.wallet.spend.requested",
      posted: "v1.wallet.spend.posted",
      rejected: "v1.wallet.spend.rejected",
    },
  },

  ledger: {
    txn: {
      posted: "v1.ledger.txn.posted",
      rejected: "v1.ledger.txn.rejected",
    },
    invariant: {
      violation: "v1.ledger.invariant.violation",
    },
  },

  vendor: {
    profile: {
      created: "v1.vendor.profile.created",
      updated: "v1.vendor.profile.updated",
      status_changed: "v1.vendor.profile.status_changed",
    },

    kyc: {
      submitted: "v1.vendor.kyc.submitted",
      approved: "v1.vendor.kyc.approved",
      rejected: "v1.vendor.kyc.rejected",
      asset_accessed: "v1.vendor.kyc.asset.accessed",
    },

    feature: {
      updated: "v1.vendor.feature.updated",
    },

    apikey: {
      created: "v1.vendor.apikey.created",
      revoked: "v1.vendor.apikey.revoked",
    },

    webhook: {
      created: "v1.vendor.webhook.created",
      updated: "v1.vendor.webhook.updated",
      deleted: "v1.vendor.webhook.deleted",
    },

    // ✅ NEW: Vendor payout / settlement lifecycle
    payout: {
      profile_updated: "v1.vendor.payout.profile_updated",
      method_created: "v1.vendor.payout.method_created",
      method_updated: "v1.vendor.payout.method_updated",

      run_created: "v1.vendor.payout.run_created",
      payout_queued: "v1.vendor.payout.queued",
      payout_sent: "v1.vendor.payout.sent",
      payout_confirmed: "v1.vendor.payout.confirmed",
      payout_failed: "v1.vendor.payout.failed",
      payout_reversed: "v1.vendor.payout.reversed",

      release_processed: "v1.vendor.settlement.release_processed",
    },
  },

  admin: {
    audit: {
      health: "v1.admin.audit.health",
      search: "v1.admin.audit.search",
      export: "v1.admin.audit.export",
      verify_chain: "v1.admin.audit.verify_chain",
    },
    security_alert: {
      ack: "v1.admin.security_alert.ack",
    },
    provisioning: {
      approved: "v1.admin.provisioning.approved",
      rejected: "v1.admin.provisioning.rejected",
    },
  },

  security: {
    alert: {
      raised: "v1.security.alert.raised",
    },
    suspicious: {
      activity: "v1.security.suspicious.activity",
    },
    rate_limited: "v1.security.rate_limited",
  },

  system: {
    health: "v1.system.health",
    config_changed: "v1.system.config.changed",
  },
} as const;

// ----------------------
// Types: union of actions
// ----------------------
type NestedValues<T> =
  T extends string
    ? T
    : T extends Record<string, any>
      ? { [K in keyof T]: NestedValues<T[K]> }[keyof T]
      : never;

export type AuditAction = NestedValues<typeof AUDIT_ACTIONS>;

// ----------------------
// Runtime validation helpers
// ----------------------
export const ALL_AUDIT_ACTIONS: AuditAction[] = (() => {
  const out: string[] = [];
  const walk = (v: any) => {
    if (!v) return;
    if (typeof v === "string") out.push(v);
    else if (typeof v === "object") for (const k of Object.keys(v)) walk(v[k]);
  };
  walk(AUDIT_ACTIONS);
  return out as AuditAction[];
})();

const ACTION_SET = new Set<string>(ALL_AUDIT_ACTIONS);

/**
 * True if action is in our known taxonomy.
 * Use this in repos/services that accept arbitrary action strings.
 */
export function isKnownAuditAction(action: string): action is AuditAction {
  return ACTION_SET.has(action);
}

/**
 * Fail-closed: throw if action is not in taxonomy.
 * Use at the audit "ingestion edge" (e.g., AuditService.log()).
 */
export function assertKnownAuditAction(action: string): asserts action is AuditAction {
  if (!isKnownAuditAction(action)) {
    // Do NOT include attacker-controlled string in error message in prod logs,
    // but local/dev it’s helpful.
    const prod = (process.env.NODE_ENV ?? "development").toLowerCase() === "production";
    throw new Error(prod ? "UNKNOWN_AUDIT_ACTION" : `UNKNOWN_AUDIT_ACTION: ${action}`);
  }
}

// ----------------------
// Severity mapping (for alerts/UI)
// ----------------------
export const AUDIT_SEVERITY: Record<AuditAction, AuditSeverity> = {
  // AUTH
  "v1.auth.login.success": "info",
  "v1.auth.login.failed": "warn",
  "v1.auth.login.rate_limited": "high",
  "v1.auth.login.locked": "high",
  "v1.auth.login.mfa_required": "info",
  "v1.auth.logout.success": "info",
  "v1.auth.logout.all_devices": "high",
  "v1.auth.refresh.success": "debug",
  "v1.auth.refresh.failed": "warn",
  "v1.auth.refresh.reuse_detected": "critical",
  "v1.auth.signup.customer": "info",
  "v1.auth.signup.vendor.pending_kyc": "info",
  "v1.auth.signup.admin.created": "high",
  "v1.auth.password.changed": "high",
  "v1.auth.password.reset_requested": "warn",
  "v1.auth.password.reset_completed": "high",
  "v1.auth.verify.email.start": "debug",
  "v1.auth.verify.email.ok": "info",
  "v1.auth.verify.email.fail": "warn",
  "v1.auth.verify.phone.start": "debug",
  "v1.auth.verify.phone.ok": "info",
  "v1.auth.verify.phone.fail": "warn",

  // SESSION
  "v1.session.created": "debug",
  "v1.session.touched": "debug",
  "v1.session.invalid": "warn",
  "v1.session.expired": "info",
  "v1.session.idle_logout": "info",
  "v1.session.revoked": "high",

  // MFA
  "v1.mfa.challenge.created": "debug",
  "v1.mfa.challenge.failed": "warn",
  "v1.mfa.challenge.consumed": "info",
  "v1.mfa.challenge.locked": "high",
  "v1.mfa.enroll.start": "info",
  "v1.mfa.enroll.ok": "high",
  "v1.mfa.enroll.fail": "warn",

  // RBAC
  "v1.rbac.role.granted": "high",
  "v1.rbac.role.revoked": "high",
  "v1.rbac.permission.denied": "warn",

  // WALLET
  "v1.wallet.topup.requested": "info",
  "v1.wallet.topup.posted": "high",
  "v1.wallet.topup.rejected": "warn",
  "v1.wallet.spend.requested": "info",
  "v1.wallet.spend.posted": "high",
  "v1.wallet.spend.rejected": "warn",

  // LEDGER
  "v1.ledger.txn.posted": "high",
  "v1.ledger.txn.rejected": "warn",
  "v1.ledger.invariant.violation": "critical",

  // VENDOR
  "v1.vendor.profile.created": "info",
  "v1.vendor.profile.updated": "info",
  "v1.vendor.profile.status_changed": "high",

  "v1.vendor.kyc.submitted": "info",
  "v1.vendor.kyc.approved": "high",
  "v1.vendor.kyc.rejected": "warn",
  "v1.vendor.kyc.asset.accessed": "high",

  "v1.vendor.feature.updated": "high",

  "v1.vendor.apikey.created": "high",
  "v1.vendor.apikey.revoked": "high",

  "v1.vendor.webhook.created": "high",
  "v1.vendor.webhook.updated": "high",
  "v1.vendor.webhook.deleted": "high",

  // ✅ NEW: VENDOR PAYOUT / SETTLEMENT
  "v1.vendor.payout.profile_updated": "high",
  "v1.vendor.payout.method_created": "high",
  "v1.vendor.payout.method_updated": "high",
  "v1.vendor.payout.run_created": "high",
  "v1.vendor.payout.queued": "high",
  "v1.vendor.payout.sent": "high",
  "v1.vendor.payout.confirmed": "high",
  "v1.vendor.payout.failed": "critical",
  "v1.vendor.payout.reversed": "high",
  "v1.vendor.settlement.release_processed": "info",

  // ADMIN/AUDIT
  "v1.admin.audit.health": "debug",
  "v1.admin.audit.search": "debug",
  "v1.admin.audit.export": "high",
  "v1.admin.audit.verify_chain": "high",
  "v1.admin.security_alert.ack": "high",
  "v1.admin.provisioning.approved": "high",
  "v1.admin.provisioning.rejected": "high",

  // SECURITY/SYSTEM
  "v1.security.alert.raised": "critical",
  "v1.security.suspicious.activity": "critical",
  "v1.security.rate_limited": "high",
  "v1.system.health": "debug",
  "v1.system.config.changed": "high",
};

// ----------------------
// Meta guardrails (extra safety)
// ----------------------
/**
 * Keys that must never appear in audit meta.
 * Your scrubber should remove them; this list helps you enforce it centrally.
 */
export const AUDIT_META_FORBIDDEN_KEYS = new Set<string>([
  "password",
  "passwordHash",
  "hash",
  "token",
  "accessToken",
  "refreshToken",
  "csrf",
  "otp",
  "code",
  "totp",
  "totpSecret",
  "totpSecretEnc",
  "secret",
  "authorization",
  "cookie",
  "set-cookie",
]);

/**
 * Quick scan (best-effort) to block obvious secret fields before writing.
 * Use in AuditService.log() before insert.
 */
export function metaSeemsSafe(meta: unknown): boolean {
  if (meta == null) return true;

  const seen = new WeakSet<object>();
  const walk = (v: any): boolean => {
    if (v == null) return true;
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return true;
    if (Array.isArray(v)) return v.every(walk);
    if (typeof v === "object") {
      if (seen.has(v)) return true;
      seen.add(v);
      for (const [k, val] of Object.entries(v)) {
        if (AUDIT_META_FORBIDDEN_KEYS.has(String(k))) return false;
        if (!walk(val)) return false;
      }
      return true;
    }
    return true;
  };

  return walk(meta);
}