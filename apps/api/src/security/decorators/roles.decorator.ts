import { SetMetadata } from "@nestjs/common";

export const SEC_ROLES = "sec:roles";
export const SEC_ROLES_MODE = "sec:roles_mode";

export type RoleMode = "ALL" | "ANY";

function normalizeRole(r: string) {
  const s = String(r ?? "").trim();
  if (!s) throw new Error("ROLE_EMPTY");
  if (s.length > 64) throw new Error("ROLE_TOO_LONG");
  return s;
}

function normalizeList(roles: readonly string[]) {
  const list = roles.map(normalizeRole);
  const uniq = Array.from(new Set(list));
  if (uniq.length === 0) throw new Error("ROLES_REQUIRED");
  return Object.freeze(uniq) as readonly string[];
}

/**
 * Default = ALL required.
 * Usage: @Roles("admin")
 */
export function Roles(...roles: string[]) {
  const safe = normalizeList(roles);
  return (target: any, key?: any, desc?: any) => {
    SetMetadata(SEC_ROLES, safe)(target, key, desc);
    SetMetadata(SEC_ROLES_MODE, "ALL" satisfies RoleMode)(target, key, desc);
  };
}

/**
 * ANY-of roles.
 * Usage: @AnyRole("admin", "super_admin")
 */
export function AnyRole(...roles: string[]) {
  const safe = normalizeList(roles);
  return (target: any, key?: any, desc?: any) => {
    SetMetadata(SEC_ROLES, safe)(target, key, desc);
    SetMetadata(SEC_ROLES_MODE, "ANY" satisfies RoleMode)(target, key, desc);
  };
}
