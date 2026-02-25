import { Body, Controller, Get, Post, Query, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { SessionGuard } from "../../security/guards/session.guard";
import { AdminOnlyGuard } from "../../admin/guards/admin-only.guard";
import { VendorPolicyService } from "./vendor-policy.service";
import { AdminPolicyListSchema, AdminPolicySetSchema } from "./vendor-policy.schemas";
import type { PolicyKey } from "./vendor-policy.keys";

type AuthedReq = Request & { auth?: { userId: string; sid?: string } };

@Controller("admin/vendor/policy")
@UseGuards(SessionGuard, AdminOnlyGuard)
export class AdminVendorPolicyController {
  constructor(private readonly svc: VendorPolicyService) {}

  @Get()
  list(@Query() q: any) {
    const parsed = AdminPolicyListSchema.parse(q);
    return this.svc.list(parsed.prefix ?? null);
  }

  @Post("set")
  set(@Req() req: AuthedReq, @Body() body: unknown) {
    const parsed = AdminPolicySetSchema.parse(body);
    const adminId = String(req.auth?.userId ?? "");
    return this.svc.set(parsed.key as PolicyKey, parsed.value, adminId || null);
  }
}