import { Controller, Get, Query } from "@nestjs/common";
import { Roles } from "../security/decorators/roles.decorator";
import { RequirePermissions } from "../security/decorators/permissions.decorator";
import { PERM } from "../security/rbac/permissions";
import { AuditService } from "./audit.service";

function clamp(n: number, min: number, max: number) {
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

@Controller("admin/security-alerts")
@Roles("admin")
export class AuditAlertsController {
  constructor(private readonly audit: AuditService) {}

  @Get("recent")
  @RequirePermissions(PERM.AUDIT_READ)
  async recent(@Query("limit") limit?: string) {
    const out = await this.audit.search({
      limit: clamp(Number(limit ?? 50), 1, 200),
      actionPrefix: "security.alert.",
    });

    return { ok: true, ...out };
  }
}
