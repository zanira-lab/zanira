// apps/api/src/admin/admin-provision/admin-provision.controller.ts
import { BadRequestException, Body, Controller, Get, Param, Post, Query, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { SessionGuard } from "../../security/guards/session.guard";
import { PermissionsGuard } from "../../security/guards/permissions.guard";
import { RequirePermissions } from "../../security/decorators/require-permissions.decorator";
import { PERM } from "../../security/rbac/permissions";
import { AdminProvisionService } from "./admin-provision.service";
import { CreateAdminRequestSchema, DecideAdminRequestSchema, ListAdminRequestsSchema } from "./admin-provision.schemas";

type AuthedRequest = Request & {
  auth?: { userId: string; userType: "admin" | "vendor" | "customer" };
};

@Controller("admin/admin-provision")
@UseGuards(SessionGuard, PermissionsGuard)
export class AdminProvisionController {
  constructor(private readonly svc: AdminProvisionService) {}

  @Get()
  @RequirePermissions(PERM.ADMIN_PROVISION)
  async list(@Query() q: any) {
    const parsed = ListAdminRequestsSchema.safeParse(q);
    if (!parsed.success) return { ok: false, error: "BAD_QUERY" };

    const out = await this.svc.list(parsed.data);
    return { ok: true, data: out };
  }

  @Get(":id")
  @RequirePermissions(PERM.ADMIN_PROVISION)
  async get(@Param("id") id: string) {
    const row = await this.svc.getOne(id);
    if (!row) return { ok: false, error: "NOT_FOUND" };
    return { ok: true, data: row };
  }

  /**
   * Super admin (or privileged admin) creates a pending admin request.
   * Business email is auto-generated from first/last + random suffix.
   */
  @Post("request")
  @RequirePermissions(PERM.ADMIN_PROVISION)
  async create(@Req() req: AuthedRequest, @Body() body: any) {
    if (!req.auth) throw new BadRequestException("NO_AUTH");
    if (req.auth.userType !== "admin") throw new BadRequestException("ONLY_ADMIN");

    const parsed = CreateAdminRequestSchema.safeParse(body ?? {});
    if (!parsed.success) return { ok: false, error: "BAD_BODY" };

    // configure your domain in env later (or move into ConfigService)
    const businessDomain = process.env.ADMIN_BUSINESS_EMAIL_DOMAIN?.trim() || "zanira.com";

    const out = await this.svc.createRequest({
      firstName: parsed.data.firstName,
      lastName: parsed.data.lastName,
      createdBy: req.auth.userId,
      businessDomain,
    });

    return { ok: true, data: out };
  }

  @Post(":id/approve")
  @RequirePermissions(PERM.ADMIN_PROVISION)
  async approve(@Req() req: AuthedRequest, @Param("id") id: string, @Body() body: any) {
    if (!req.auth) throw new BadRequestException("NO_AUTH");
    const parsed = DecideAdminRequestSchema.safeParse(body ?? {});
    if (!parsed.success) return { ok: false, error: "BAD_BODY" };

    const out = await this.svc.approve({
      requestId: id,
      actorAdminId: req.auth.userId,
      note: parsed.data.note,
    });

    return out.ok ? { ok: true, data: out } : { ok: false, error: out.reason, data: out };
  }

  @Post(":id/reject")
  @RequirePermissions(PERM.ADMIN_PROVISION)
  async reject(@Req() req: AuthedRequest, @Param("id") id: string, @Body() body: any) {
    if (!req.auth) throw new BadRequestException("NO_AUTH");
    const parsed = DecideAdminRequestSchema.safeParse(body ?? {});
    if (!parsed.success) return { ok: false, error: "BAD_BODY" };

    const out = await this.svc.reject({
      requestId: id,
      actorAdminId: req.auth.userId,
      note: parsed.data.note ?? "Rejected",
    });

    return out.ok ? { ok: true, data: out } : { ok: false, error: out.reason, data: out };
  }
}
