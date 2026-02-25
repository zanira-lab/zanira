import { BadRequestException, ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";
import crypto from "crypto";
import { RedisService } from "../security/redis/redis.service";
import { IamRepo } from "./iam.repo";
import { OtpService } from "./otp.service";

type EmailVerifyRec = {
  verifyId: string;
  userId: string;
  email: string;
  createdAt: number;
  expiresAt: number;
};

type PhoneVerifyRec = {
  verifyId: string;
  userId: string;
  phoneE164: string;
  createdAt: number;
  expiresAt: number;
};

function normEmail(s: string) {
  return String(s ?? "").trim().toLowerCase();
}

function assertE164(p: string) {
  const s = String(p ?? "").trim();
  if (!s.startsWith("+") || s.length < 8 || s.length > 20) throw new BadRequestException("PHONE_INVALID");
  return s;
}

@Injectable()
export class VerifyLinkService {
  constructor(
    private readonly iam: IamRepo,
    private readonly redis: RedisService,
    private readonly otp: OtpService,
  ) {}

  // ----------------
  // Email verify (logged in)
  // ----------------
  private emailKey(verifyId: string) {
    return `verify:email:${verifyId}`;
  }
  private emailTtlSec() {
    return 10 * 60;
  }

  async emailStart(userId: string) {
    const u = await this.iam.getUserForMfaEnrollById(userId);
    if (!u) throw new UnauthorizedException("NOT_AUTHENTICATED");

    const email = normEmail(u.email);
    if (!email.includes("@")) throw new BadRequestException("EMAIL_INVALID");

    // send OTP to THIS user's email only
    await this.otp.sendOtp("verify_email", email, 600);

    const verifyId = crypto.randomUUID();
    const now = Date.now();

    const rec: EmailVerifyRec = {
      verifyId,
      userId: u.id,
      email,
      createdAt: now,
      expiresAt: now + this.emailTtlSec() * 1000,
    };

    await this.redis.setJson(this.emailKey(verifyId), rec, this.emailTtlSec());
    return { verifyId };
  }

  async emailConfirm(args: { userId: string; verifyId: string; code: string }) {
    const rec = await this.redis.getJson<EmailVerifyRec>(this.emailKey(args.verifyId));
    if (!rec) throw new ForbiddenException("VERIFY_EXPIRED");
    if (rec.userId !== args.userId) throw new ForbiddenException("VERIFY_MISMATCH");
    if (Date.now() > rec.expiresAt) {
      await this.redis.del(this.emailKey(args.verifyId)).catch(() => {});
      throw new ForbiddenException("VERIFY_EXPIRED");
    }

    const ok = await this.otp.verifyOtp("verify_email", rec.email, String(args.code ?? "").trim());
    if (!ok) throw new ForbiddenException("OTP_INVALID");

    await this.iam.setEmailVerified(rec.userId);
    await this.redis.del(this.emailKey(args.verifyId)).catch(() => {});
    await this.iam.audit("account.email.verified", rec.userId, {});

    return { ok: true };
  }

  // ----------------
  // Phone verify (logged in)
  // ----------------
  private phoneKey(verifyId: string) {
    return `verify:phone:${verifyId}`;
  }
  private phoneTtlSec() {
    return 10 * 60;
  }

  async phoneStart(args: { userId: string; phoneE164: string }) {
    const u = await this.iam.getUserForMfaEnrollById(args.userId);
    if (!u) throw new UnauthorizedException("NOT_AUTHENTICATED");

    const phone = assertE164(args.phoneE164);

    // send OTP to the phone the user is trying to link
    await this.otp.sendOtp("verify_phone", phone, 300);

    const verifyId = crypto.randomUUID();
    const now = Date.now();

    const rec: PhoneVerifyRec = {
      verifyId,
      userId: u.id,
      phoneE164: phone,
      createdAt: now,
      expiresAt: now + this.phoneTtlSec() * 1000,
    };

    await this.redis.setJson(this.phoneKey(verifyId), rec, this.phoneTtlSec());
    return { verifyId, phoneE164: phone };
  }

  async phoneConfirm(args: { userId: string; verifyId: string; code: string }) {
    const rec = await this.redis.getJson<PhoneVerifyRec>(this.phoneKey(args.verifyId));
    if (!rec) throw new ForbiddenException("VERIFY_EXPIRED");
    if (rec.userId !== args.userId) throw new ForbiddenException("VERIFY_MISMATCH");
    if (Date.now() > rec.expiresAt) {
      await this.redis.del(this.phoneKey(args.verifyId)).catch(() => {});
      throw new ForbiddenException("VERIFY_EXPIRED");
    }

    const ok = await this.otp.verifyOtp("verify_phone", rec.phoneE164, String(args.code ?? "").trim());
    if (!ok) throw new ForbiddenException("OTP_INVALID");

    await this.iam.setPhoneVerified(rec.userId, rec.phoneE164);
    await this.redis.del(this.phoneKey(args.verifyId)).catch(() => {});
    await this.iam.audit("account.phone.verified", rec.userId, {});

    return { ok: true };
  }
}
