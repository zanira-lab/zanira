// apps/api/src/wallet/integrity/integrity.service.ts
import { Injectable } from "@nestjs/common";
import { PERM, type PermissionCode } from "../../security/rbac/permissions";
import { IntegrityRepo } from "./integrity.repo";
import {
  INTEGRITY_VIEW_META,
  type IntegrityViewKey,
  type IntegrityListResult,
} from "./integrity.types";
import type { IntegrityListQuery } from "./integrity.schemas";

/**
 * We don't assume a specific user shape; we enforce using:
 * - req.user.permissions: PermissionCode[]
 * - req.user.role: string
 */
function hasPerm(user: any, perm: PermissionCode): boolean {
  const perms: unknown = user?.permissions ?? user?.perms ?? user?.permissionCodes;
  if (Array.isArray(perms)) return perms.includes(perm);
  return false;
}

function isSuperAdmin(user: any): boolean {
  const role = String(user?.role ?? user?.kind ?? "").toUpperCase();
  return role === "SUPER_ADMIN" || role === "ROOT";
}

function requirePerm(user: any, perm: PermissionCode): void {
  if (!hasPerm(user, perm)) throw new Error("FORBIDDEN");
}

function requireSuper(user: any): void {
  if (!isSuperAdmin(user)) throw new Error("SUPER_ADMIN_REQUIRED");
}

@Injectable()
export class IntegrityService {
  constructor(private readonly repo: IntegrityRepo) {}

  /**
   * Standard admin read:
   * - requires wallet admin read
   * - allows Tier1 + Tier2 only
   */
  async adminList(viewKey: IntegrityViewKey, user: any, q: IntegrityListQuery): Promise<IntegrityListResult> {
    requirePerm(user, PERM.WALLET_ADMIN_READ);

    const tier = INTEGRITY_VIEW_META[viewKey].tier;
    if (tier === "TIER3") {
      // Tier3 is SUPER_ADMIN-only; force separate route.
      throw new Error("SUPER_ADMIN_REQUIRED");
    }

    return this.repo.listFromView(viewKey, q);
  }

  /**
   * SUPER_ADMIN surface:
   * - requires wallet admin read + super admin role
   * - allows Tier3 views
   */
  async superAdminList(viewKey: IntegrityViewKey, user: any, q: IntegrityListQuery): Promise<IntegrityListResult> {
    requirePerm(user, PERM.WALLET_ADMIN_READ);
    requireSuper(user);

    return this.repo.listFromView(viewKey, q);
  }
}