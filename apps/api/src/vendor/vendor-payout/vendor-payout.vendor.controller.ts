import { Body, Controller, Get, Param, Patch, Post, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { SessionGuard } from "../../security/guards/session.guard";
import { VendorOnlyGuard } from "../guards/vendor-only.guard";
import { VendorPayoutService } from "./vendor-payout.service";
import { CreateMethodZ, PatchMethodZ, UpsertProfileZ } from "./vendor-payout.schemas";

type AuthedReq = Request & { auth?: { userId: string } };

@Controller("vendor/payout")
@UseGuards(SessionGuard, VendorOnlyGuard)
export class VendorPayoutVendorController {
  constructor(private readonly svc: VendorPayoutService) {}

  @Get("config")
  config(@Req() req: AuthedReq) {
    return this.svc.getMyPayoutConfig(String(req.auth!.userId));
  }

  @Patch("profile")
  patchProfile(@Req() req: AuthedReq, @Body() body: unknown) {
    const parsed = UpsertProfileZ.parse(body);
    return this.svc.updateMyProfile(String(req.auth!.userId), parsed);
  }

  @Post("methods")
  createMethod(@Req() req: AuthedReq, @Body() body: unknown) {
    const parsed = CreateMethodZ.parse(body);
    return this.svc.createMyMethod(String(req.auth!.userId), parsed);
  }

  @Patch("methods/:id")
  patchMethod(@Req() req: AuthedReq, @Param("id") id: string, @Body() body: unknown) {
    const parsed = PatchMethodZ.parse(body);
    return this.svc.patchMyMethod(String(req.auth!.userId), id, parsed);
  }
}