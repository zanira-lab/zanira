import { BadRequestException, Body, Controller, Post, Req } from "@nestjs/common";
import type { Request } from "express";
import { MfaEnrollService } from "./mfa.enroll.service";
import { SmsEnrollConfirmSchema, SmsEnrollStartSchema, TotpConfirmSchema } from "./mfa.enroll.schemas";

type AuthedRequest = Request & {
  auth?: { userId: string; userType: "admin" | "vendor" | "customer" };
};

@Controller("auth/mfa/enroll")
export class MfaEnrollController {
  constructor(private readonly svc: MfaEnrollService) {}

  // -------- TOTP --------

  @Post("totp/start")
  async totpStart(@Req() req: AuthedRequest) {
    if (!req.auth?.userId) throw new BadRequestException("NO_AUTH");
    const out = await this.svc.totpStart({ userId: req.auth.userId });
    // ✅ avoid ok spread collisions
    return { ok: true, data: out };
  }

  @Post("totp/confirm")
  async totpConfirm(@Req() req: AuthedRequest, @Body() body: unknown) {
    if (!req.auth?.userId) throw new BadRequestException("NO_AUTH");

    const parsed = TotpConfirmSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException("BAD_INPUT");

    const out = await this.svc.totpConfirm({
      userId: req.auth.userId,
      enrollId: parsed.data.enrollId,
      code: parsed.data.code,
    });

    return { ok: true, data: out };
  }

  // -------- SMS --------

  @Post("sms/start")
  async smsStart(@Req() req: AuthedRequest, @Body() body: unknown) {
    if (!req.auth?.userId) throw new BadRequestException("NO_AUTH");

    const parsed = SmsEnrollStartSchema.safeParse(body ?? {});
    if (!parsed.success) throw new BadRequestException("BAD_INPUT");

    const out = await this.svc.smsStart({
      userId: req.auth.userId,
      phoneE164: parsed.data.phoneE164,
    });

    return { ok: true, data: out };
  }

  @Post("sms/confirm")
  async smsConfirm(@Req() req: AuthedRequest, @Body() body: unknown) {
    if (!req.auth?.userId) throw new BadRequestException("NO_AUTH");

    const parsed = SmsEnrollConfirmSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException("BAD_INPUT");

    const out = await this.svc.smsConfirm({
      userId: req.auth.userId,
      enrollId: parsed.data.enrollId,
      code: parsed.data.code,
    });

    return { ok: true, data: out };
  }
}
