import { Body, Controller, Patch, Param, Post, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { SessionGuard } from "../../security/guards/session.guard";
import { AdminOnlyGuard } from "../../admin/guards/admin-only.guard";
import { VendorPayoutService } from "./vendor-payout.service";
import { AdminOverrideZ, AdminPolicyPatchZ } from "./vendor-payout.schemas";

type AuthedReq = Request & { auth?: { userId: string } };

@Controller("admin/vendor/payout")
@UseGuards(SessionGuard, AdminOnlyGuard)
export class VendorPayoutAdminController {
  constructor(private readonly svc: VendorPayoutService) {}

  @Patch("policy")
  patchPolicy(@Body() body: unknown) {
    const parsed = AdminPolicyPatchZ.parse(body);
    return this.svc.adminPatchPolicy(parsed);
  }

  @Post("vendors/:vendorId/override")
  override(@Req() req: AuthedReq, @Param("vendorId") vendorId: string, @Body() body: unknown) {
    const parsed = AdminOverrideZ.parse(body);
    return this.svc.adminOverrideVendor(vendorId, String(req.auth!.userId), parsed);
  }
}