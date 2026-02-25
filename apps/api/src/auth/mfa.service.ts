// apps/api/src/auth/mfa.service.ts
import {
  Injectable,
  ForbiddenException,
  UnauthorizedException,
  InternalServerErrorException,
} from "@nestjs/common";
import * as otplib from "otplib";
import crypto from "crypto";
import { RedisService } from "../security/redis/redis.service";
import { OtpService } from "./otp.service";

type UserType = "admin" | "vendor" | "customer";
type MfaMethod = "sms" | "totp";

type LoginChallenge = {
  challengeId: string;
  userId: string;
  email: string;
  userType: UserType;
  method: MfaMethod;
  phoneE164: string | null;
  ipHash: string;
  uaHash: string;
  createdAt: number;
  expiresAt: number;
  failures: number;
};

function normEmail(email: string) {
  return String(email ?? "").trim().toLowerCase();
}

function sha256(s: string) {
  return crypto.createHash("sha256").update(s).digest("hex");
}

function getAuthenticator() {
  // ✅ compatible with your earlier TS errors
  const auth = (otplib as any).authenticator;
  if (!auth || typeof auth.generateSecret !== "function" || typeof auth.check !== "function") {
    throw new InternalServerErrorException("TOTP_NOT_AVAILABLE");
  }
  try {
    if (auth.options) auth.options = { ...auth.options, digits: 6, step: 30 };
  } catch {}
  return auth as { generateSecret(): string; check(token: string, secret: string): boolean };
}

@Injectable()
export class MfaService {
  constructor(
    private readonly otp: OtpService,
    private readonly redis: RedisService,
  ) {}

  // ---------- policy ----------
  mustHaveSecondFactor(userType: UserType) {
    return userType === "admin" || userType === "vendor";
  }

  assertAdminBusinessEmail(email: string, allowedDomains: string[]) {
    const e = normEmail(email);
    const domain = e.split("@")[1]?.toLowerCase() ?? "";
    const allow = allowedDomains.map((d) => d.trim().toLowerCase()).filter(Boolean);
    if (!domain || !allow.includes(domain)) throw new ForbiddenException("ADMIN_BUSINESS_EMAIL_REQUIRED");
  }

  // ---------- TOTP ----------
  createTotpSecret(): string {
    // In prod you should encrypt before storing (KMS). Your DB has totp_secret_enc column already.
    return getAuthenticator().generateSecret();
  }

  verifyTotp(secret: string, token: string): boolean {
    const s = String(secret ?? "").trim();
    const t = String(token ?? "").trim();
    if (!s || s.length < 16) return false;
    if (!/^\d{6}$/.test(t)) return false;
    return getAuthenticator().check(t, s);
  }

  // ---------- SMS OTP ----------
  async sendSmsOtp(phoneE164: string) {
    const p = String(phoneE164 ?? "").trim();
    if (!/^\+[1-9]\d{7,14}$/.test(p)) throw new ForbiddenException("PHONE_INVALID");
    await this.otp.sendOtp("login_sms", p, 300);
    return true;
  }

  async verifySmsOtp(phoneE164: string, code: string) {
    return this.otp.verifyOtp("login_sms", phoneE164, code);
  }

  async sendEmailVerifyOtp(email: string) {
    const e = normEmail(email);
    if (!e || e.length > 254 || !e.includes("@")) throw new ForbiddenException("EMAIL_INVALID");
    await this.otp.sendOtp("verify_email", e, 600);
    return true;
  }

  async verifyEmailOtp(email: string, code: string) {
    return this.otp.verifyOtp("verify_email", normEmail(email), code);
  }

  // ---------- login challenge (bind 2FA to password step) ----------
  private chKey(id: string) {
    return `mfa:ch:${id}`;
  }
  private chTtlSec() {
    return 300; // 5 min
  }

  async createLoginChallenge(args: {
    userId: string;
    email: string;
    userType: UserType;
    method: MfaMethod;
    phoneE164?: string | null;
    ip: string;
    ua: string;
  }) {
    const id = crypto.randomUUID();
    const now = Date.now();
    const rec: LoginChallenge = {
      challengeId: id,
      userId: args.userId,
      email: normEmail(args.email),
      userType: args.userType,
      method: args.method,
      phoneE164: args.phoneE164 ?? null,
      ipHash: sha256(args.ip),
      uaHash: sha256(args.ua ?? ""),
      createdAt: now,
      expiresAt: now + this.chTtlSec() * 1000,
      failures: 0,
    };
    await this.redis.setJson(this.chKey(id), rec, this.chTtlSec());
    return id;
  }

  async getAndAssertLoginChallenge(args: {
    challengeId: string;
    userId: string;
    email: string;
    method: MfaMethod;
    ip: string;
    ua: string;
  }) {
    const rec = await this.redis.getJson<LoginChallenge>(this.chKey(args.challengeId));
    if (!rec) throw new UnauthorizedException("MFA_CHALLENGE_INVALID");

    if (Date.now() > rec.expiresAt) throw new UnauthorizedException("MFA_CHALLENGE_EXPIRED");

    // strong binding
    if (rec.userId !== args.userId) throw new UnauthorizedException("MFA_CHALLENGE_INVALID");
    if (rec.email !== normEmail(args.email)) throw new UnauthorizedException("MFA_CHALLENGE_INVALID");
    if (rec.method !== args.method) throw new UnauthorizedException("MFA_METHOD_MISMATCH");
    if (rec.ipHash !== sha256(args.ip) || rec.uaHash !== sha256(args.ua ?? "")) {
      throw new UnauthorizedException("MFA_CHALLENGE_BINDING_MISMATCH");
    }

    if ((rec.failures ?? 0) >= 5) throw new ForbiddenException("MFA_CHALLENGE_LOCKED");
    return rec;
  }

  async noteChallengeFailure(challengeId: string) {
    const key = this.chKey(challengeId);
    const rec = await this.redis.getJson<LoginChallenge>(key);
    if (!rec) return;
    const failures = (rec.failures ?? 0) + 1;
    const ttlLeft = Math.max(1, Math.floor((rec.expiresAt - Date.now()) / 1000));
    await this.redis.setJson(key, { ...rec, failures }, ttlLeft);
  }

  async consumeChallenge(challengeId: string) {
    await this.redis.del(this.chKey(challengeId)).catch(() => {});
  }
}
