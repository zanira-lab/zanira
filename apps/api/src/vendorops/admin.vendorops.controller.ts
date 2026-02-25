// apps/api/src/admin/vendorops/admin.vendorops.controller.ts
import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import type { Request } from "express";

import { SessionGuard } from "./../security/guards/session.guard";
import { VendorOpsService } from "./vendorops.service";
import {
  AdminKycListSchema,
  AdminKycReviewSchema,
  AdminVendorFeaturesSchema,
  AdminVendorListSchema,
  AdminVendorStatusSchema,
} from "./vendorops.schemas";

// TODO: replace with your real admin guard path
import { AdminOnlyGuard } from "../admin/guards/admin-only.guard";

function auditFromReq(req: Request) {
  const auth = (req as any).auth;
  return {
    actorType: "admin" as const,
    actorId: String(auth?.userId ?? ""),
    requestId: String(auth?.sid ?? ""),
    ip: (req as any).ip,
    ua: String(req.headers["user-agent"] ?? ""),
  };
}

@Controller("admin/vendorops")
@UseGuards(SessionGuard, AdminOnlyGuard)
export class AdminVendorOpsController {
  constructor(private readonly svc: VendorOpsService) {}

  @Get("vendors")
  listVendors(@Query() q: any) {
    const parsed = AdminVendorListSchema.parse(q);
    return this.svc.adminListVendors(parsed);
  }

  @Patch("vendors/:id/status")
  setStatus(@Req() req: Request, @Param("id") id: string, @Body() body: unknown) {
    const input = AdminVendorStatusSchema.parse(body);
    return this.svc.adminSetVendorStatus(auditFromReq(req), id, input.status);
  }

  @Get("kyc")
  listKyc(@Query() q: any) {
    const parsed = AdminKycListSchema.parse(q);
    return this.svc.adminListKyc(parsed);
  }

  @Post("kyc/:id/review")
  reviewKyc(@Req() req: Request, @Param("id") id: string, @Body() body: unknown) {
    const auth = (req as any).auth;
    const input = AdminKycReviewSchema.parse(body);

    return this.svc.adminReviewKyc(auditFromReq(req), {
      kycId: id,
      reviewerId: String(auth.userId),
      decision: input.decision,
      rejectionReason: input.rejectionReason,
    });
  }

  @Patch("vendors/:id/features")
  patchFeatures(@Req() req: Request, @Param("id") id: string, @Body() body: unknown) {
    const input = AdminVendorFeaturesSchema.parse(body);
    return this.svc.adminPatchFeatures(auditFromReq(req), id, input);
  }
}