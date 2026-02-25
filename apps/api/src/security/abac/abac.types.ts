// apps/api/src/security/abac/abac.types.ts
//
// VERY HIGH SECURITY ABAC Types
// - Single source of truth for ABAC engine/policies/guard
// - Principal type is imported from abac.principal.ts (validated + normalized + immutable)
// - Decisions support optional DB scope constraints (department/vendor/owner)
// - All denials use stable reason codes (string) for auditing

import type { AbacPrincipal } from "./abac.principal";

/**
 * Canonical ABAC Principal (trusted identity snapshot)
 * Built only via buildAbacPrincipal(req.user).
 */
export type Principal = AbacPrincipal;

/**
 * Actions represent the operation being attempted.
 * Keep this small and stable; expand intentionally.
 */
export type AbacAction =
  | "read"
  | "list"
  | "create"
  | "update"
  | "delete"
  | "export"
  | "approve";

/**
 * Sensitivity controls additional security requirements.
 * - high => requires step-up (recent MFA re-auth) enforced by the ABAC engine.
 */
export type AbacSensitivity = "normal" | "high";

/**
 * Context is trusted metadata computed by the server, never by clients.
 */
export type AbacContext = {
  action: AbacAction;
  resource: string; // e.g. "auditLog", "vendorKyc", "departmentDashboard"
  sensitivity: AbacSensitivity;
  route: string; // req.route?.path or req.url
  ip?: string;
  nowMs: number;
};

/**
 * Scope constraints returned by ABAC policies for list/search endpoints.
 * IMPORTANT: Services/Repos MUST enforce these constraints in DB queries.
 * This prevents accidental data leakage even if a controller forgets ABAC later.
 */
export type AbacScope = {
  departmentIds?: string[];
  vendorId?: string;
  ownerUserId?: string;
};

/**
 * ABAC Decision (deny-by-default on failures)
 */
export type AbacDecision =
  | {
      allow: true;
      scope?: AbacScope;
    }
  | {
      allow: false;
      reason: string; // stable reason code (e.g. "DEPARTMENT_SCOPE_VIOLATION")
    };
