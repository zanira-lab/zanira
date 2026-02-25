import { BadRequestException, Body, Controller, Post, Req } from "@nestjs/common";
import type { Request } from "express";
import { VerifyLinkService } from "./verify-link.service";
import {
  EmailVerifyConfirmSchema,
  PhoneVerifyConfirmSchema,
  PhoneVerifyStartSchema,
} from "./mfa.enroll.schemas";

type AuthedRequest = Request & {
  auth?: { userId: string; userType: "admin" | "vendor" | "customer" };
};

@Controller("auth/verify")
export class VerifyLinkController {
  constructor(private readonly svc: VerifyLinkService) {}

  @Post("email/start")
  async emailStart(@Req() req: AuthedRequest) {
    if (!req.auth?.userId) throw new BadRequestException("NO_AUTH");
    const out = await this.svc.emailStart(req.auth.userId);
    return { ok: true, data: out };
  }

  @Post("email/confirm")
  async emailConfirm(@Req() req: AuthedRequest, @Body() body: unknown) {
    if (!req.auth?.userId) throw new BadRequestException("NO_AUTH");

    const parsed = EmailVerifyConfirmSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException("BAD_INPUT");

    const out = await this.svc.emailConfirm({
      userId: req.auth.userId,
      verifyId: parsed.data.verifyId,
      code: parsed.data.code,
    });

    return { ok: true, data: out };
  }

  @Post("phone/start")
  async phoneStart(@Req() req: AuthedRequest, @Body() body: unknown) {
    if (!req.auth?.userId) throw new BadRequestException("NO_AUTH");

    const parsed = PhoneVerifyStartSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException("BAD_INPUT");

    const out = await this.svc.phoneStart({
      userId: req.auth.userId,
      phoneE164: parsed.data.phoneE164,
    });

    return { ok: true, data: out };
  }

  @Post("phone/confirm")
  async phoneConfirm(@Req() req: AuthedRequest, @Body() body: unknown) {
    if (!req.auth?.userId) throw new BadRequestException("NO_AUTH");

    const parsed = PhoneVerifyConfirmSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException("BAD_INPUT");

    const out = await this.svc.phoneConfirm({
      userId: req.auth.userId,
      verifyId: parsed.data.verifyId,
      code: parsed.data.code,
    });

    return { ok: true, data: out };
  }
}
