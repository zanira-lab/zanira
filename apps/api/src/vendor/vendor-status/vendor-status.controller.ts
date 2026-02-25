import { Body, Controller, Param, Post, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { SessionGuard } from "../../security/guards/session.guard";
import { AdminOnlyGuard } from "../../admin/guards/admin-only.guard";
import { VendorStatusService } from "./vendor-status.service";
import { AdminSetVendorStatusSchema, AdminRaiseVendorSignalSchema } from "./vendor-status.schemas";

type AuthedReq = Request & { auth?: { userId: string; userType: string; sid?: string } };

function auditFromReq(req: AuthedReq) {
  return {
    actorType: "admin" as const,
    actorId: String(req.auth?.userId ?? ""),
    requestId: String(req.auth?.sid ?? ""),
    ip: (req as any).ip,
    ua: String(req.headers["user-agent"] ?? ""),
  };
}

@Controller("admin/vendor/status")
@UseGuards(SessionGuard, AdminOnlyGuard)
export class AdminVendorStatusController {
  constructor(private readonly svc: VendorStatusService) {}

  @Post(":vendorId/set")
  set(@Req() req: AuthedReq, @Param("vendorId") vendorId: string, @Body() body: unknown) {
    const parsed = AdminSetVendorStatusSchema.parse(body);
    const a = auditFromReq(req);

    return this.svc.changeStatus({
      vendorId,
      toStatus: parsed.toStatus,
      reasonCode: parsed.reasonCode ?? null,
      reason: parsed.reason ?? null,
      actorType: "admin",
      actorId: a.actorId,
    });
  }

  @Post("signals/raise")
  raiseSignal(@Body() body: unknown) {
    const parsed = AdminRaiseVendorSignalSchema.parse(body);
    return this.svc.raiseSignal(parsed);
  }
}