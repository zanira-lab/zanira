import { BadRequestException, ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";
import crypto from "crypto";
import * as otplib from "otplib";
import { RedisService } from "../security/redis/redis.service";
import { IamRepo } from "./iam.repo";
import { OtpService } from "./otp.service";
import { KmsService } from "./kms/kms.service";

type UserType = "admin" | "vendor" | "customer";
type MfaMethod = "sms" | "totp";

type TotpEnrollRecord = {
  enrollId: string;
  userId: string;
  userType: UserType;
  email: string;
  secret: string; // plaintext secret ONLY in redis short TTL
  createdAt: number;
  expiresAt: number;
};

type SmsEnrollRecord = {
  enrollId: string;
  userId: string;
  userType: UserType;
  phoneE164: string;
  createdAt: number;
  expiresAt: number;
};

function getAuthenticator() {
  const auth = (otplib as any).authenticator;
  if (!auth || typeof auth.generateSecret !== "function" || typeof auth.check !== "function") {
    throw new Error("TOTP_NOT_AVAILABLE");
  }
  // enforce sane defaults
  try {
    auth.options = { ...(auth.options ?? {}), digits: 6, step: 30, window: 1 };
  } catch {}
  return auth as { generateSecret: () => string; check: (token: string, secret: string) => boolean; keyuri: (user: string, service: string, secret: string) => string };
}

function normEmail(s: string) {
  return String(s ?? "").trim().toLowerCase();
}

function assertE164(p: string) {
  const s = String(p ?? "").trim();
  if (!s.startsWith("+") || s.length < 8 || s.length > 20) throw new BadRequestException("PHONE_INVALID");
  return s;
}

@Injectable()
export class MfaEnrollService {
  constructor(
    private readonly iam: IamRepo,
    private readonly redis: RedisService,
    private readonly otp: OtpService,
    private readonly kms: KmsService,
  ) {}

  // -------------------
  // TOTP enrollment
  // -------------------
  private totpKey(enrollId: string) {
    return `mfa:enroll:totp:${enrollId}`;
  }
  private totpTtlSec() {
    return 10 * 60; // 10 minutes
  }

  async totpStart(args: { userId: string }) {
    const u = await this.iam.getUserForMfaEnrollById(args.userId);
    if (!u) throw new UnauthorizedException("NOT_AUTHENTICATED");

    // Policy: admins + vendors must enroll MFA. Customers optional.
    if (u.userType === "vendor" || u.userType === "admin") {
      if (u.status !== "active") throw new ForbiddenException("ACCOUNT_NOT_ACTIVE");
    }

    const auth = getAuthenticator();
    const secret = auth.generateSecret();

    const serviceName = (process.env.TOTP_ISSUER ?? "Zanira").trim() || "Zanira";
    const email = normEmail(u.email);

    // otpauth URI for QR
    const otpauth = auth.keyuri(email, serviceName, secret);

    const enrollId = crypto.randomUUID();
    const now = Date.now();

    const rec: TotpEnrollRecord = {
      enrollId,
      userId: u.id,
      userType: u.userType,
      email,
      secret,
      createdAt: now,
      expiresAt: now + this.totpTtlSec() * 1000,
    };

    await this.redis.setJson(this.totpKey(enrollId), rec, this.totpTtlSec());

    // Optional: try to generate QR data URL if qrcode package exists.
    // Frontend can always render QR from otpauth (recommended).
    let qrDataUrl: string | null = null;
    try {
      const qrcode = await import("qrcode").catch(() => null as any);
      if (qrcode?.toDataURL) {
        qrDataUrl = await qrcode.toDataURL(otpauth, { errorCorrectionLevel: "M" });
      }
    } catch {
      qrDataUrl = null;
    }

    return {
      enrollId,
      otpauth,
      qrDataUrl, // may be null (frontend should render from otpauth)
    };
  }

  async totpConfirm(args: { userId: string; enrollId: string; code: string }) {
    const rec = await this.redis.getJson<TotpEnrollRecord>(this.totpKey(args.enrollId));
    if (!rec) throw new ForbiddenException("TOTP_ENROLL_EXPIRED");

    if (rec.userId !== args.userId) throw new ForbiddenException("TOTP_ENROLL_MISMATCH");
    if (Date.now() > rec.expiresAt) {
      await this.redis.del(this.totpKey(args.enrollId)).catch(() => {});
      throw new ForbiddenException("TOTP_ENROLL_EXPIRED");
    }

    const code = String(args.code ?? "").trim();
    if (!/^\d{6,8}$/.test(code)) throw new BadRequestException("BAD_TOTP_CODE");

    const auth = getAuthenticator();
    const ok = auth.check(code, rec.secret);
    if (!ok) throw new ForbiddenException("TOTP_INVALID");

    // Encrypt secret with KMS before storing in DB
    const enc = await this.kms.encryptText(rec.secret);

    // Persist MFA enabled + method totp
    await this.iam.setMfa(rec.userId, "totp", enc);

    // one-time: remove enroll record (prevents replay)
    await this.redis.del(this.totpKey(args.enrollId)).catch(() => {});

    await this.iam.audit("mfa.totp.enrolled", rec.userId, { userType: rec.userType });
    return { ok: true };
  }

  // -------------------
  // SMS enrollment
  // -------------------
  private smsKey(enrollId: string) {
    return `mfa:enroll:sms:${enrollId}`;
  }
  private smsTtlSec() {
    return 10 * 60;
  }

  async smsStart(args: { userId: string; phoneE164?: string }) {
    const u = await this.iam.getUserForMfaEnrollById(args.userId);
    if (!u) throw new UnauthorizedException("NOT_AUTHENTICATED");

    // choose phone: provided overrides stored (but still must verify via OTP)
    const phone = assertE164(args.phoneE164 ?? u.phoneE164 ?? "");
    const enrollId = crypto.randomUUID();
    const now = Date.now();

    // send OTP (rate limited in OtpService)
    await this.otp.sendOtp("mfa_enroll_sms", phone, 300);

    const rec: SmsEnrollRecord = {
      enrollId,
      userId: u.id,
      userType: u.userType,
      phoneE164: phone,
      createdAt: now,
      expiresAt: now + this.smsTtlSec() * 1000,
    };

    await this.redis.setJson(this.smsKey(enrollId), rec, this.smsTtlSec());

    return { enrollId, phoneE164: phone };
  }

  async smsConfirm(args: { userId: string; enrollId: string; code: string }) {
    const rec = await this.redis.getJson<SmsEnrollRecord>(this.smsKey(args.enrollId));
    if (!rec) throw new ForbiddenException("SMS_ENROLL_EXPIRED");

    if (rec.userId !== args.userId) throw new ForbiddenException("SMS_ENROLL_MISMATCH");
    if (Date.now() > rec.expiresAt) {
      await this.redis.del(this.smsKey(args.enrollId)).catch(() => {});
      throw new ForbiddenException("SMS_ENROLL_EXPIRED");
    }

    const ok = await this.otp.verifyOtp("mfa_enroll_sms", rec.phoneE164, String(args.code ?? "").trim());
    if (!ok) throw new ForbiddenException("OTP_INVALID");

    // On SMS enroll, we also mark phone verified and set MFA to sms
    await this.iam.setPhoneVerified(rec.userId, rec.phoneE164);
    await this.iam.setMfa(rec.userId, "sms", null);

    await this.redis.del(this.smsKey(args.enrollId)).catch(() => {});
    await this.iam.audit("mfa.sms.enrolled", rec.userId, { userType: rec.userType });

    return { ok: true };
  }
}
