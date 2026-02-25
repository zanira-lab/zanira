// apps/api/src/auth/auth.service.ts
import { Injectable, UnauthorizedException, ForbiddenException, BadRequestException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import crypto, { randomUUID } from "crypto";

import { IamRepo } from "./iam.repo";
import { verifyPassword, hashPassword } from "./password.service";
import { MfaService } from "./mfa.service";
import { VendorKycRepo } from "../vendor-kyc/vendor-kyc.repo";
import { StorageService } from "./storage.service";
import { SessionService } from "../security/session/session.service";
import { RedisService } from "../security/redis/redis.service";

type UserType = "admin" | "vendor" | "customer";
type MfaMethod = "sms" | "totp";

type LoginStage =
  | { stage: "ok"; sid: string; rid: string; user: { id: string; email: string; userType: UserType } }
  | { stage: "mfa_required"; challengeId: string; method: MfaMethod; phoneE164?: string | null; needsEnrollment?: boolean };

function normalizeEmail(email: string) {
  return String(email ?? "").trim().toLowerCase();
}
function assertEmailLike(email: string) {
  if (!email || email.length > 254 || !email.includes("@")) throw new BadRequestException("INVALID_EMAIL");
}
function safeKeyPart(s: string) {
  return crypto.createHash("sha256").update(String(s ?? "")).digest("hex");
}

function sha256Hex(buf: Buffer) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function clampInt(n: number, min: number, max: number) {
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

@Injectable()
export class AuthService {
  constructor(
    private readonly config: ConfigService,
    private readonly iam: IamRepo,
    private readonly mfa: MfaService,
    private readonly sessions: SessionService,
    private readonly kyc: VendorKycRepo,
    private readonly storage: StorageService,
    private readonly redis: RedisService,
  ) {}

  private adminDomains(): string[] {
    return (this.config.get<string>("ADMIN_EMAIL_DOMAINS") ?? "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
  }

  private rateKey(kind: "pw" | "mfa", email: string, ip: string) {
    // don’t store raw email/ip in redis keys
    return `rl:${kind}:${safeKeyPart(normalizeEmail(email))}:${safeKeyPart(ip)}`;
  }

  private async assertNotRateLimited(kind: "pw" | "mfa", email: string, ip: string) {
    const key = this.rateKey(kind, email, ip);
    const max = kind === "pw" ? 10 : 6;
    const windowSec = 600;

    const n = await this.redis.incr(key);
    if (n === 1) await this.redis.expire(key, windowSec);
    if (n > max) throw new ForbiddenException(kind === "pw" ? "RATE_LIMIT_PASSWORD" : "RATE_LIMIT_MFA");
  }

  // ---------- Signup ----------
  async customerSignup(args: { email: string; password: string; phoneE164?: string }) {
    const email = normalizeEmail(args.email);
    assertEmailLike(email);

    const existing = await this.iam.findUserByEmail(email);
    if (existing) throw new ForbiddenException("EMAIL_ALREADY_USED");

    const passwordHash = await hashPassword(args.password);

    const u = await this.iam.createUser({
      email,
      userType: "customer",
      status: "active",
      passwordHash,
      phoneE164: args.phoneE164 ?? null,
    });

    await this.mfa.sendEmailVerifyOtp(email);
    await this.iam.audit("customer.signup", u.id, { email });
    return { ok: true };
  }

  // NOTE: your vendor signup currently uses base64 in SignupController.
  // You’re already upgrading to multipart streaming in vendor-kyc. Keep signup lightweight.
  async vendorSignup(args: {
    email: string;
    password: string;
    phoneE164: string;
    idCardNumber: string;
    firstName: string;
    lastName: string;
    dateOfBirth: string;
    idCardFile: { contentType: string; bytes: Buffer };
  }) {
    const email = normalizeEmail(args.email);
    assertEmailLike(email);

    // Extra hardening: basic password policy (don’t depend solely on argon2 cost)
    const pwLen = String(args.password ?? "").length;
    if (pwLen < 10 || pwLen > 200) throw new BadRequestException("WEAK_PASSWORD");

    const existing = await this.iam.findUserByEmail(email);
    if (existing) throw new ForbiddenException("EMAIL_ALREADY_USED");

    // Hard validate phone shape early (avoid storing garbage)
    const phone = String(args.phoneE164 ?? "").trim();
    if (!/^\+[1-9]\d{7,14}$/.test(phone)) throw new BadRequestException("PHONE_INVALID");

    // Validate minimal KYC fields
    const idCardNumber = String(args.idCardNumber ?? "").trim();
    const firstName = String(args.firstName ?? "").trim();
    const lastName = String(args.lastName ?? "").trim();
    const dob = String(args.dateOfBirth ?? "").trim(); // expects YYYY-MM-DD (your DB stores date text)
    if (!idCardNumber || idCardNumber.length > 64) throw new BadRequestException("KYC_BAD_ID");
    if (!firstName || firstName.length > 80) throw new BadRequestException("KYC_BAD_FIRST");
    if (!lastName || lastName.length > 80) throw new BadRequestException("KYC_BAD_LAST");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) throw new BadRequestException("KYC_BAD_DOB");

    // File hardening
    const ct = String(args.idCardFile?.contentType ?? "").trim().toLowerCase();
    const allowed = new Set(["image/jpeg", "image/png", "application/pdf"]);
    if (!allowed.has(ct)) throw new BadRequestException("KYC_FILE_TYPE");

    const bytes = Buffer.isBuffer(args.idCardFile?.bytes) ? args.idCardFile.bytes : Buffer.from([]);
    const maxBytes = 8 * 1024 * 1024; // 8MB cap
    const sizeBytes = bytes.length;
    if (sizeBytes <= 0) throw new BadRequestException("KYC_FILE_EMPTY");
    if (sizeBytes > maxBytes) throw new BadRequestException("KYC_FILE_TOO_LARGE");

    // Compute hash SERVER-SIDE (don’t trust client)
    const sha = sha256Hex(bytes);

    const passwordHash = await hashPassword(args.password);

    // vendor starts pending_kyc — cannot login until approved
    const u = await this.iam.createUser({
      email,
      userType: "vendor",
      status: "pending_kyc",
      passwordHash,
      phoneE164: phone,
    });

    // Storage key: avoid leaking raw IDs in object paths? (optional)
    // Keeping your existing pattern but with stable folders and random leaf.
    const key = `vendor-kyc/${u.id}/${randomUUID()}`;
    const stored = await this.storage.putObject({
      key,
      contentType: ct,
      body: bytes,
    });

    // ✅ FIX: remove args.fileSha256 (it doesn’t exist) and use server-computed sha
    await this.kyc.upsertPending({
      userId: u.id,
      idCardNumber,
      firstName,
      lastName,
      dob,
      objectKey: stored.key,
      mime: ct,
      sizeBytes,
      sha256: sha,
    });

    // vendor must verify both
    await this.mfa.sendEmailVerifyOtp(email);
    await this.mfa.sendSmsOtp(phone);

    // vendor must have MFA (at least sms)
    await this.iam.setMfa(u.id, "sms", null);

    await this.iam.audit("vendor.signup.pending_kyc", u.id, { email });
    return { ok: true };
  }

  // ---------- Login (password step) ----------
  async loginPassword(args: { email: string; password: string; ip: string; ua: string }): Promise<LoginStage> {
    const email = normalizeEmail(args.email);
    assertEmailLike(email);
    await this.assertNotRateLimited("pw", email, args.ip);

    // Small hardening: normalize UA/IP length to avoid log/key abuse
    const ip = String(args.ip ?? "").slice(0, 128);
    const ua = String(args.ua ?? "").slice(0, 512);

    const user = await this.iam.findUserForAuthByEmail(email);
    if (!user) throw new UnauthorizedException("AUTH_FAILED");

    // status gate
    if (user.status !== "active") {
      if (user.userType === "vendor") throw new ForbiddenException("VENDOR_NOT_APPROVED");
      throw new ForbiddenException("ACCOUNT_NOT_ACTIVE");
    }

    // admin domain + strong posture
    if (user.userType === "admin") {
      this.mfa.assertAdminBusinessEmail(user.email, this.adminDomains());
      if (!user.emailVerified) throw new ForbiddenException("ADMIN_EMAIL_NOT_VERIFIED");
    }

    const ok = await verifyPassword(user.passwordHash, args.password);
    if (!ok) throw new UnauthorizedException("AUTH_FAILED");

    // vendor hard requirements BEFORE MFA stage completes
    if (user.userType === "vendor") {
      if (!user.emailVerified) throw new ForbiddenException("EMAIL_NOT_VERIFIED");
      if (!user.phoneVerified || !user.phoneE164) throw new ForbiddenException("PHONE_NOT_VERIFIED");
      // KYC approved is represented by user.status === active (set by your admin KYC approval code)
    }

    // MFA required for admin+vendor
    if (this.mfa.mustHaveSecondFactor(user.userType)) {
      const method: MfaMethod =
        user.userType === "vendor" ? "sms" : ((user.mfaMethod ?? "totp") as MfaMethod);

      // ensure deliverability for SMS
      if (method === "sms") {
        if (!user.phoneE164) throw new ForbiddenException("PHONE_REQUIRED");
        await this.mfa.sendSmsOtp(user.phoneE164);
      }

      // For admins: if they have no TOTP secret yet, require enrollment
      const needsEnrollment = user.userType === "admin" && (!user.totpSecretEnc || !user.mfaEnabled);

      const challengeId = await this.mfa.createLoginChallenge({
        userId: user.id,
        email: user.email,
        userType: user.userType,
        method,
        phoneE164: user.phoneE164 ?? null,
        ip,
        ua,
      });

      return { stage: "mfa_required", challengeId, method, phoneE164: user.phoneE164 ?? null, needsEnrollment };
    }



    // customers may login without MFA (you can change policy later)
    const sid = await this.sessions.create({
      userId: user.id,
      userType: user.userType,
      tokenVersion: user.tokenVersion,
      ip,
      ua,
    });
    const rid = await this.sessions.issueRefresh({
      userId: user.id,
      userType: user.userType,
      tokenVersion: user.tokenVersion,
      ip,
      ua,
      sid,
    });

    await this.iam.audit("auth.login.success", user.id, { userType: user.userType });
    return { stage: "ok", sid, rid, user: { id: user.id, email: user.email, userType: user.userType } };
  }

  // ---------- Login (MFA verify) ----------
  async loginMfaVerify(args: {
    email: string;
    ip: string;
    ua: string;
    challengeId: string;
    method: MfaMethod;
    code: string;
  }) {
    const email = normalizeEmail(args.email);
    assertEmailLike(email);
    await this.assertNotRateLimited("mfa", email, args.ip);

    const ip = String(args.ip ?? "").slice(0, 128);
    const ua = String(args.ua ?? "").slice(0, 512);

    // Hard sanitize code (prevents weird unicode / huge payload)
    const code = String(args.code ?? "").trim();
    if (!code || code.length > 12) throw new BadRequestException("MFA_BAD_CODE");

    const user = await this.iam.findUserForAuthByEmail(email);
    if (!user) throw new UnauthorizedException("AUTH_FAILED");
    if (user.status !== "active") throw new ForbiddenException("ACCOUNT_NOT_ACTIVE");

    if (user.userType === "admin") {
      this.mfa.assertAdminBusinessEmail(user.email, this.adminDomains());
      if (!user.emailVerified) throw new ForbiddenException("ADMIN_EMAIL_NOT_VERIFIED");
    }

    if (user.userType === "vendor") {
      if (!user.emailVerified) throw new ForbiddenException("EMAIL_NOT_VERIFIED");
      if (!user.phoneVerified || !user.phoneE164) throw new ForbiddenException("PHONE_NOT_VERIFIED");
    }

    const ch = await this.mfa.getAndAssertLoginChallenge({
      challengeId: String(args.challengeId ?? "").trim(),
      userId: user.id,
      email,
      method: args.method,
      ip,
      ua,
    });

    let ok = false;

    if (args.method === "sms") {
      const phone = ch.phoneE164 ?? user.phoneE164;
      if (!phone) throw new ForbiddenException("PHONE_REQUIRED");
      ok = await this.mfa.verifySmsOtp(phone, code);
    } else {
      if (!user.totpSecretEnc) throw new ForbiddenException("TOTP_NOT_SETUP");
      ok = this.mfa.verifyTotp(user.totpSecretEnc, code);
    }

    if (!ok) {
      await this.mfa.noteChallengeFailure(ch.challengeId);
      throw new UnauthorizedException("MFA_INVALID");
    }

    await this.mfa.consumeChallenge(ch.challengeId);

    const sid = await this.sessions.create({
      userId: user.id,
      userType: user.userType,
      tokenVersion: user.tokenVersion,
      ip,
      ua,
    });
    const rid = await this.sessions.issueRefresh({
      userId: user.id,
      userType: user.userType,
      tokenVersion: user.tokenVersion,
      ip,
      ua,
      sid,
    });

    await this.iam.audit("auth.mfa.success", user.id, { method: args.method });
    return { sid, rid, user: { id: user.id, email: user.email, userType: user.userType } };
  }
}
