import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { SessionGuard } from "../../security/guards/session.guard";
import { VendorOnlyGuard } from "../../vendor/guards/vendor-only.guard";
import { AdminOnlyGuard } from "../../admin/guards/admin-only.guard";
import { VendorAppealsService } from "./vendor-appeals.service";
import {
  VendorAppealCreateSchema,
  VendorAppealCancelSchema,
  AdminAppealsListSchema,
  AdminAppealDecisionSchema,
} from "./vendor-appeals.schemas";

type AuthedReq = Request & { auth?: { userId: string } };

@Controller("vendor/appeals")
@UseGuards(SessionGuard, VendorOnlyGuard)
export class VendorAppealsController {
  constructor(private readonly svc: VendorAppealsService) {}

  @Get("me")
  listMine(@Req() req: AuthedReq) {
    return this.svc.vendorListMyAppeals(String(req.auth!.userId));
  }

  @Post()
  create(@Req() req: AuthedReq, @Body() body: unknown) {
    const parsed = VendorAppealCreateSchema.parse(body);
    return this.svc.vendorCreateAppeal(String(req.auth!.userId), parsed as any);
  }

  @Post(":id/cancel")
  cancel(@Req() req: AuthedReq, @Param("id") id: string, @Body() body: unknown) {
    const parsed = VendorAppealCancelSchema.parse(body);
    return this.svc.vendorCancelAppeal(String(req.auth!.userId), id, parsed.note ?? null);
  }
}

@Controller("admin/vendor/appeals")
@UseGuards(SessionGuard, AdminOnlyGuard)
export class AdminVendorAppealsController {
  constructor(private readonly svc: VendorAppealsService) {}

  @Get()
  list(@Query() q: any) {
    const parsed = AdminAppealsListSchema.parse(q);
    return this.svc.adminList(parsed);
  }

  @Get(":id")
  get(@Param("id") id: string) {
    return this.svc.adminGetOne(id);
  }

  @Post(":id/decide")
  decide(@Req() req: AuthedReq, @Param("id") id: string, @Body() body: unknown) {
    const parsed = AdminAppealDecisionSchema.parse(body);
    return this.svc.adminDecide(String(req.auth!.userId), {
      id,
      decision: parsed.decision,
      decisionReason: parsed.decisionReason,
    });
  }
}