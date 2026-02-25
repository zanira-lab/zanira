import { Body, Controller, Get, Post, Query, BadRequestException } from "@nestjs/common";
import { Roles } from "../security/decorators/roles.decorator";
import { RequirePermissions } from "../security/decorators/permissions.decorator";
import { PERM } from "../security/rbac/permissions";
import { AuditService } from "./audit.service";
import type { AuditActorType, AuditSearchQuery } from "./audit.types";

function clamp(n: number, min: number, max: number) {
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

function strOrNull(v: unknown, max = 256): string | null {
  const s = String(v ?? "").trim();
  if (!s) return null;
  return s.length > max ? s.slice(0, max) : s;
}

function isActorType(v: any): v is AuditActorType {
  return v === "admin" || v === "vendor" || v === "customer" || v === "system";
}

@Controller("admin/audit")
@Roles("admin")
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get("health")
  @RequirePermissions(PERM.AUDIT_READ)
  async health() {
    return { ok: true, service: "audit" };
  }

  @Post("search")
  @RequirePermissions(PERM.AUDIT_READ)
  async search(@Body() body: unknown) {
    const b = (body ?? {}) as Record<string, unknown>;

    const limit = clamp(Number(b.limit ?? 50), 1, 200);

    const actorTypeRaw = strOrNull(b.actorType, 32);
    const actorType = actorTypeRaw && isActorType(actorTypeRaw) ? (actorTypeRaw as AuditActorType) : null;
    if (actorTypeRaw && !actorType) throw new BadRequestException("AUDIT_BAD_ACTOR_TYPE");

    // Prevent expensive wildcard abuse; keep q small
    const q = strOrNull(b.q, 128);

    const query: AuditSearchQuery = {
      limit,
      cursor: strOrNull(b.cursor, 64),
      actorId: strOrNull(b.actorId, 128),
      actorType,
      action: strOrNull(b.action, 128),
      actionPrefix: strOrNull(b.actionPrefix, 64),
      targetType: strOrNull(b.targetType, 64),
      targetId: strOrNull(b.targetId, 128),
      q,
    };

    const out = await this.audit.search(query);
    return { ok: true, ...out };
  }

  @Get("verify-chain")
  @RequirePermissions(PERM.AUDIT_READ)
  async verifyChain(@Query("limit") limit?: string) {
    const n = clamp(Number(limit ?? 500), 1, 5000);
    const out = await this.audit.verifyChain(n);
    return { ...out };

  }
}
