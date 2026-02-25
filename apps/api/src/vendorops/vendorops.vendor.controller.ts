// apps/api/src/vendorops/vendorops.vendor.controller.ts
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import type { Request } from "express";

import { SessionGuard } from "../security/guards/session.guard";
import { VendorOnlyGuard } from "../vendor/guards/vendor-only.guard";
import { VendorOpsService } from "./vendorops.service";
import {
  ApiKeyCreateSchema,
  KycSubmitSchema,
  VendorBootstrapSchema,
  VendorPatchSchema,
  WebhookCreateSchema,
  WebhookPatchSchema,
} from "./vendorops.schemas";

function auditFromReq(req: Request) {
  const auth = (req as any).auth;
  return {
    actorType: "vendor" as const,
    actorId: String(auth?.userId ?? ""),
    requestId: String(auth?.sid ?? ""),
    ip: (req as any).ip,
    ua: String(req.headers["user-agent"] ?? ""),
  };
}

@Controller("vendor/me")
@UseGuards(SessionGuard, VendorOnlyGuard)
export class VendorMeController {
  constructor(private readonly svc: VendorOpsService) {}

  @Post("bootstrap")
  bootstrap(@Req() req: Request, @Body() body: unknown) {
    const auth = (req as any).auth;
    const input = VendorBootstrapSchema.parse(body);
    return this.svc.bootstrapVendor(auditFromReq(req), {
      ownerUserId: String(auth.userId),
      businessName: input.businessName,
      displayName: input.displayName,
      phoneE164: input.phoneE164 ?? null,
      email: input.email ?? null,
      countryCode: input.countryCode ?? null,
    });
  }

  @Get()
  me(@Req() req: Request) {
    const auth = (req as any).auth;
    return this.svc.getOrNullByOwner(String(auth.userId));
  }

  @Patch()
  patch(@Req() req: Request, @Body() body: unknown) {
    const auth = (req as any).auth;
    const input = VendorPatchSchema.parse(body);
    return this.svc.patchMe(auditFromReq(req), String(auth.userId), input);
  }

  @Post("kyc/submit")
  submitKyc(@Req() req: Request, @Body() body: unknown) {
    const auth = (req as any).auth;
    KycSubmitSchema.parse(body);
    return this.svc.submitKyc(auditFromReq(req), String(auth.userId));
  }

  @Get("kyc")
  myKyc(@Req() req: Request) {
    const auth = (req as any).auth;
    return this.svc.getMyKyc(String(auth.userId));
  }

  @Get("features")
  features(@Req() req: Request) {
    const auth = (req as any).auth;
    return this.svc.getMyFeatures(String(auth.userId));
  }

  @Get("api-keys")
  listKeys(@Req() req: Request) {
    const auth = (req as any).auth;
    return this.svc.listMyApiKeys(String(auth.userId));
  }

  @Post("api-keys")
  createKey(@Req() req: Request, @Body() body: unknown) {
    const auth = (req as any).auth;
    const input = ApiKeyCreateSchema.parse(body);
    return this.svc.createMyApiKey(auditFromReq(req), String(auth.userId), input.name);
  }

  @Delete("api-keys/:id")
  revokeKey(@Req() req: Request, @Param("id") id: string) {
    const auth = (req as any).auth;
    return this.svc.revokeMyApiKey(auditFromReq(req), String(auth.userId), id);
  }

  @Get("webhooks")
  listWebhooks(@Req() req: Request) {
    const auth = (req as any).auth;
    return this.svc.listMyWebhooks(String(auth.userId));
  }

  @Post("webhooks")
  createWebhook(@Req() req: Request, @Body() body: unknown) {
    const auth = (req as any).auth;
    const input = WebhookCreateSchema.parse(body);
    return this.svc.createMyWebhook(auditFromReq(req), String(auth.userId), input.url);
  }

  @Patch("webhooks/:id")
  patchWebhook(@Req() req: Request, @Param("id") id: string, @Body() body: unknown) {
    const auth = (req as any).auth;
    const input = WebhookPatchSchema.parse(body);
    return this.svc.patchMyWebhook(auditFromReq(req), String(auth.userId), id, input);
  }

  @Delete("webhooks/:id")
  deleteWebhook(@Req() req: Request, @Param("id") id: string) {
    const auth = (req as any).auth;
    return this.svc.deleteMyWebhook(auditFromReq(req), String(auth.userId), id);
  }
}