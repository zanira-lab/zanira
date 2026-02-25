import {
  Body,
  Controller,
  Get,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import type { Request } from "express";

import { AdminAuditService } from "./admin-audit.service";

import { Roles } from "../security/decorators/roles.decorator";
import { RequirePermissions } from "../security/decorators/permissions.decorator";
import { PERM } from "../security/rbac/permissions";

import { Abac } from "../security/abac/abac.decorator";
import { AbacGuard } from "../security/abac/abac.guard";

/**
 * VERY HIGH SECURITY ADMIN AUDIT CONTROLLER
 * - Requires authenticated admin/subadmin (via your global auth/session guard)
 * - RBAC: Roles + Permissions gate first
 * - ABAC: enforces department scoping for subadmins via req.abacScope
 * - Never trusts client input for department scope
 */
@Controller("admin/audit")
@UseGuards(AbacGuard) // ABAC runs only when @Abac is present
@Roles("admin") // keep your RBAC (you can later allow "subadmin" too)
@RequirePermissions(PERM.AUDIT_READ)
export class AdminAuditController {
  constructor(private readonly svc: AdminAuditService) {}

  /**
   * Health check (admin-only)
   */
  @Get("health")
  async health() {
    return this.svc.health();
  }

  /**
   * Search audit logs.
   *
   * SECURITY:
   * - ABAC policy returns req.abacScope (e.g. departmentIds for subadmins)
   * - Service MUST apply req.abacScope in DB query (hard enforcement)
   */
  @Post("search")
  @Abac({ policy: "audit.list", action: "list", resource: "auditLog" })
  async search(@Req() req: Request, @Body() body: unknown) {
    // req.user: set by your auth/session guard
    // req.abacScope: set by AbacGuard on allow
    return this.svc.search({
      principal: (req as any).user,
      abacScope: (req as any).abacScope ?? null,
      body,
    });
  }

  /**
   * Optional: Verify audit chain integrity (admin-only).
   * You already have /verify-chain in your route scan, so keep it secured.
   */
  @Get("verify-chain")
  @Abac({ policy: "audit.list", action: "read", resource: "auditLog" })
  async verifyChain(@Req() req: Request) {
    return this.svc.verifyChain({
      principal: (req as any).user,
      abacScope: (req as any).abacScope ?? null,
    });
  }
}
