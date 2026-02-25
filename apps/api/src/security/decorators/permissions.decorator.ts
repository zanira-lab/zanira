// apps/api/src/security/decorators/permissions.decorator.ts
import { SetMetadata } from "@nestjs/common";
import { SEC_PERMS, SEC_PERMS_MODE } from "../security.constants";
import type { PermissionCode } from "../rbac/permissions";

export type PermMode = "ALL" | "ANY";

function normalizePerm(p: string) {
  const s = String(p ?? "").trim();
  if (!s) throw new Error("PERMISSION_EMPTY");
  if (s.length > 128) throw new Error("PERMISSION_TOO_LONG");
  return s;
}

function normalizeList(perms: readonly PermissionCode[]) {
  const list = perms.map((p) => normalizePerm(p)).filter(Boolean);
  const uniq = Array.from(new Set(list));
  if (uniq.length === 0) throw new Error("PERMISSIONS_REQUIRED");
  return Object.freeze(uniq) as readonly PermissionCode[];
}

/**
 * Default = ALL required.
 * Usage:
 *   @RequirePermissions(PERM.IAM_ADMIN_READ, PERM.LEDGER_ADMIN_READ)
 */
export function RequirePermissions(...perms: PermissionCode[]) {
  const safe = normalizeList(perms);
  return (target: any, key?: any, desc?: any) => {
    SetMetadata(SEC_PERMS, safe)(target, key, desc);
    SetMetadata(SEC_PERMS_MODE, "ALL" satisfies PermMode)(target, key, desc);
  };
}

/**
 * ANY-of permissions.
 * Usage:
 *   @RequireAnyPermission(PERM.WALLET_ADMIN_ADJUST, PERM.LEDGER_ADMIN_READ)
 */
export function RequireAnyPermission(...perms: PermissionCode[]) {
  const safe = normalizeList(perms);
  return (target: any, key?: any, desc?: any) => {
    SetMetadata(SEC_PERMS, safe)(target, key, desc);
    SetMetadata(SEC_PERMS_MODE, "ANY" satisfies PermMode)(target, key, desc);
  };
}
