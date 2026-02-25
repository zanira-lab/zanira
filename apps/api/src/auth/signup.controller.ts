import { Body, Controller, Post, Req, Res, UnauthorizedException } from "@nestjs/common";
import type { Request, Response } from "express";
import { Public } from "../security/decorators/public.decorator";
import { CustomerSignupSchema, VendorSignupSchema, VerifyEmailSchema, VerifyPhoneSchema } from "./auth.schemas";
import { AuthService } from "./auth.service";
import { MfaService } from "./mfa.service";
import { IamRepo } from "./iam.repo";

@Public()
@Controller("auth")
export class SignupController {
  constructor(
    private readonly auth: AuthService,
    private readonly mfa: MfaService,
    private readonly iam: IamRepo,
  ) {}

  @Post("customer/signup")
  async customer(@Body() body: unknown) {
    const parsed = CustomerSignupSchema.safeParse(body);
    if (!parsed.success) throw new UnauthorizedException("BAD_INPUT");
    await this.auth.customerSignup(parsed.data);
    return { ok: true, active: true };
  }

  // Vendor KYC upload: send base64 for now to keep code self-contained.
  // In production, use multipart upload + streaming.
  @Post("vendor/signup")
  async vendor(@Body() body: any) {
    const parsed = VendorSignupSchema.safeParse(body);
    if (!parsed.success) throw new UnauthorizedException("BAD_INPUT");

    const idCardB64 = String(body.idCardBase64 ?? "");
    const contentType = String(body.idCardContentType ?? "image/jpeg");
    if (!idCardB64 || idCardB64.length < 1000) throw new UnauthorizedException("ID_CARD_REQUIRED");

    const bytes = Buffer.from(idCardB64, "base64");

    await this.auth.vendorSignup({
      ...parsed.data,
      idCardFile: { contentType, bytes },
    });

    // require vendor email verify
    const otp = await this.mfa.sendEmailVerifyOtp(parsed.data.email);
    // dev only: you may log OTP; never return it in prod
    return { ok: true, emailVerificationSent: true, devOtp: process.env.NODE_ENV === "development" ? otp : undefined };
  }

  @Post("verify/email")
  async verifyEmail(@Body() body: unknown) {
    const parsed = VerifyEmailSchema.safeParse(body);
    if (!parsed.success) throw new UnauthorizedException("BAD_INPUT");

    const ok = await this.mfa.verifyEmailOtp(parsed.data.email, parsed.data.code);
    if (!ok) throw new UnauthorizedException("INVALID_CODE");

    const u = await this.iam.findUserByEmail(parsed.data.email);
    if (!u) throw new UnauthorizedException("NOT_FOUND");

    await this.iam.setEmailVerified(u.id);
    return { ok: true };
  }

  @Post("verify/phone")
  async verifyPhone(@Body() body: unknown) {
    const parsed = VerifyPhoneSchema.safeParse(body);
    if (!parsed.success) throw new UnauthorizedException("BAD_INPUT");

    const ok = await this.mfa.verifySmsOtp(parsed.data.phoneE164, parsed.data.code);
    if (!ok) throw new UnauthorizedException("INVALID_CODE");

    // phone verification is tied to logged-in user normally.
    // For simplicity: you can store "pending phone verify token" and link it.
    // Here we just return ok; next step: implement authenticated linking.
    return { ok: true };
  }
}
