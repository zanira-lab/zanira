import { Body, Controller, Get, Param, Post, Query, UseGuards } from "@nestjs/common";
import { SessionGuard } from "../../security/guards/session.guard";
import { AdminOnlyGuard } from "../../admin/guards/admin-only.guard";
import { VendorRiskRepo } from "./vendor-risk.repo";
import { VendorRiskService } from "./vendor-risk.service";
import { AdminRiskEventsQuerySchema } from "./vendor-risk.schemas";

@Controller("admin/vendor/risk")
@UseGuards(SessionGuard, AdminOnlyGuard)
export class AdminVendorRiskController {
  constructor(
    private readonly repo: VendorRiskRepo,
    private readonly svc: VendorRiskService,
  ) {}

  @Get(":vendorId")
  get(@Param("vendorId") vendorId: string) {
    return this.repo.getRiskScore(vendorId);
  }

  @Get(":vendorId/events")
  events(@Param("vendorId") vendorId: string, @Query() q: any) {
    const parsed = AdminRiskEventsQuerySchema.parse(q);
    return this.repo.listRiskEvents(vendorId, parsed.limit);
  }

  @Post(":vendorId/recompute")
  async recompute(@Param("vendorId") vendorId: string) {
    await this.svc.computeForVendor(vendorId);
    return this.svc.enforceFromScore(vendorId);
  }
}