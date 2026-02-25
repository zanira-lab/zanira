// apps/api/src/security/rbac/rbac.util.ts
// HIGH SECURITY — emergency fallback only.
// IMPORTANT: Do NOT grant admin powers here. DB-backed PermissionsGuard is authoritative.

import type { PermissionCode } from "./permissions";
import { PERM } from "./permissions";
import type { UserType } from "../http/authed-request";

// Minimal self-scope perms only (safe fallback)
const fallbackPerms: Readonly<Record<UserType, ReadonlySet<PermissionCode>>> = Object.freeze({
  customer: new Set<PermissionCode>([
    PERM.IAM_READ_SELF,
    PERM.WALLET_READ_SELF,
    PERM.WALLET_TOPUP_SELF,
    PERM.LEDGER_READ_SELF,
  ]),

  vendor: new Set<PermissionCode>([
    PERM.IAM_READ_SELF,
    PERM.WALLET_READ_SELF,
    PERM.LEDGER_READ_SELF,
  ]),

  // ✅ admin gets only "read self" as fallback; everything else must be DB-checked
  admin: new Set<PermissionCode>([
    PERM.IAM_READ_SELF,
  ]),
});

export function userHasAllPerms(userType: UserType, required: readonly PermissionCode[]): boolean {
  const have = fallbackPerms[userType];
  if (!have) return false;
  for (const p of required) if (!have.has(p)) return false;
  return true;
}
