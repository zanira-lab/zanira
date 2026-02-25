import { Controller, Get, Param, Post, Query, Body, NotFoundException, UseGuards, Req } from "@nestjs/common";
import type { Request } from "express";
import { VendorKycAdminService } from "./vendor-kyc.admin.service";
import { ListKycQuerySchema, DecideSchema } from "./vendor-kyc.schemas";
import { SessionGuard } from "../../security/guards/session.guard";
import { PermissionsGuard } from "../../security/guards/permissions.guard";
import { RequirePermissions } from "../../security/decorators/require-permissions.decorator";
import { PERM } from "../../security/rbac/permissions";

type AuthedRequest = Request & {
  auth?: { userId: string; userType: "admin" | "vendor" | "customer" };
};

@Controller("admin/vendor-kyc")
@UseGuards(SessionGuard, PermissionsGuard)
export class VendorKycAdminController {
  constructor(private readonly svc: VendorKycAdminService) {}

  @Get()
  @RequirePermissions(PERM.VENDOR_KYC_READ)
  async list(@Query() q: any) {
    const parsed = ListKycQuerySchema.safeParse(q);
    if (!parsed.success) return { ok: false, error: "BAD_QUERY" };

    const out = await this.svc.list(parsed.data);
    return { ok: true, ...out };
  }

  @Get(":id")
  @RequirePermissions(PERM.VENDOR_KYC_READ)
  async get(@Param("id") id: string) {
    const row = await this.svc.getOne(id);
    if (!row) throw new NotFoundException("KYC_NOT_FOUND");
    return { ok: true, row };
  }

  @Post(":id/approve")
  @RequirePermissions(PERM.VENDOR_KYC_DECIDE)
  async approve(@Req() req: AuthedRequest, @Param("id") id: string, @Body() body: any) {
    const parsed = DecideSchema.safeParse(body ?? {});
    if (!parsed.success) return { ok: false, error: "BAD_BODY" };

    const actorAdminId = req.auth!.userId;
    const out = await this.svc.approve({ kycId: id, actorAdminId, note: parsed.data.note });
    return { ok: true, data: out };

  }

  @Post(":id/reject")
  @RequirePermissions(PERM.VENDOR_KYC_DECIDE)
  async reject(@Req() req: AuthedRequest, @Param("id") id: string, @Body() body: any) {
    const parsed = DecideSchema.safeParse(body ?? {});
    if (!parsed.success) return { ok: false, error: "BAD_BODY" };

    const actorAdminId = req.auth!.userId;
    const out = await this.svc.reject({ kycId: id, actorAdminId, note: parsed.data.note ?? "" });
    const { ok: _ignored, ...rest } = out as any;
    return { ok: true, ...rest };
  }
}
