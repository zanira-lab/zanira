// apps/api/src/security/step-up/step-up.service.ts
import {
  Injectable,
  BadRequestException,
  ForbiddenException,
  UnauthorizedException,
} from "@nestjs/common";
import crypto from "crypto";
import { RedisService } from "../redis/redis.service";
import { MfaService } from "../../auth/mfa.service";
import { IamRepo } from "../../auth/iam.repo";
import { SessionService, UserType } from "../session/session.service";
import type { StepUpMethod, StepUpScope } from "./step-up.constants";

type StepUpChallenge = {
  challengeId: string;
  sid: string;
  userId: string;
  userType: UserType;
  scope: StepUpScope;
  method: StepUpMethod;
  phoneE164?: string | null;

  ipHash: string;
  uaHash: string;

  createdAt: number;
  expiresAt: number;
  failures: number;
};

function sha256(s: string) {
  return crypto.createHash("sha256").update(s).digest("hex");
}

function normCode(code: string) {
  return String(code ?? "").trim();
}

function ttlRemainingSec(expiresAt: number) {
  const rem = expiresAt - Date.now();
  return Math.max(1, Math.ceil(rem / 1000));
}

@Injectable()
export class StepUpService {
  constructor(
    private readonly redis: RedisService,
    private readonly iam: IamRepo,
    private readonly mfa: MfaService,
    private readonly sessions: SessionService,
  ) {}

  private ttlSeconds() {
    // short challenge TTL (independent from step-up window)
    const n = Number(process.env.STEP_UP_CHALLENGE_TTL_SECONDS ?? "300");
    return Number.isFinite(n) && n > 30 ? n : 300; // min 30s
  }

  private maxFailures() {
    const n = Number(process.env.STEP_UP_MAX_FAILURES ?? "5");
    return Number.isFinite(n) && n > 0 ? Math.min(Math.floor(n), 10) : 5; // cap
  }

  private key(challengeId: string) {
    return `stepup:ch:${challengeId}`;
  }

  /**
   * START step-up challenge (admin/vendor only)
   * Requires: user posture checks (verified + mfa enabled)
   */
  async start(args: {
    sid: string;
    userId: string;
    userType: UserType;
    scope: StepUpScope;
    ip: string;
    ua: string;
  }) {
    if (args.userType !== "admin" && args.userType !== "vendor") {
      throw new ForbiddenException("STEP_UP_FORBIDDEN");
    }

    // ✅ Fetch "public posture" by userId (no email dependency)
    // You MUST implement iam.findUserById(userId)
    const pub = await this.iam.findUserById(args.userId);
    if (!pub) throw new UnauthorizedException("INVALID_SESSION");

    // Enforce vendor readiness: email verified + phone verified + KYC approved + MFA enabled
    // NOTE: if you have a vendorKyc repo, enforce KYC approved here too.
    if (args.userType === "vendor") {
      if (!pub.emailVerified) throw new ForbiddenException("EMAIL_NOT_VERIFIED");
      if (!pub.phoneVerified || !pub.phoneE164) throw new ForbiddenException("PHONE_NOT_VERIFIED");
      if (!pub.mfaEnabled) throw new ForbiddenException("MFA_REQUIRED");
    }

    // Enforce admin posture: must have MFA enabled (prefer TOTP)
    if (args.userType === "admin") {
      if (!pub.mfaEnabled) throw new ForbiddenException("MFA_REQUIRED");
    }

    // Decide method
    // Admin: prefer totp unless explicitly sms; Vendor: sms by default
    const method: StepUpMethod =
      args.userType === "admin"
        ? ((pub.mfaMethod === "sms" ? "sms" : "totp") as StepUpMethod)
        : ("sms" as const);

    const challengeId = crypto.randomUUID();
    const now = Date.now();
    const ttl = this.ttlSeconds();

    const rec: StepUpChallenge = {
      challengeId,
      sid: args.sid,
      userId: args.userId,
      userType: args.userType,
      scope: args.scope,
      method,
      phoneE164: pub.phoneE164 ?? null,

      ipHash: sha256(args.ip ?? ""),
      uaHash: sha256(args.ua ?? ""),

      createdAt: now,
      expiresAt: now + ttl * 1000,
      failures: 0,
    };

    // If SMS: send OTP (never return OTP in prod)
    if (method === "sms") {
      if (!rec.phoneE164) throw new ForbiddenException("PHONE_REQUIRED");
      await this.mfa.sendSmsOtp(rec.phoneE164);
    }

    await this.redis.setJson(this.key(challengeId), rec, ttl);

    return {
      challengeId,
      method,
      phoneE164: method === "sms" ? rec.phoneE164 : null,
      expiresInSeconds: ttl,
    };
  }

  /**
   * VERIFY step-up challenge
   * On success: consume challenge + set session step-up window
   */
  async verify(args: {
    sid: string;
    userId: string;
    userType: UserType;
    challengeId: string;
    code: string;
    ip: string;
    ua: string;
  }) {
    const ch = await this.redis.getJson<StepUpChallenge>(this.key(args.challengeId));
    if (!ch) throw new UnauthorizedException("STEP_UP_INVALID");

    // binding checks (fail closed)
    if (ch.sid !== args.sid) throw new UnauthorizedException("STEP_UP_INVALID");
    if (ch.userId !== args.userId) throw new UnauthorizedException("STEP_UP_INVALID");
    if (ch.userType !== args.userType) throw new UnauthorizedException("STEP_UP_INVALID");
    if (Date.now() > ch.expiresAt) {
      await this.redis.del(this.key(args.challengeId)).catch(() => {});
      throw new UnauthorizedException("STEP_UP_EXPIRED");
    }
    if (ch.ipHash !== sha256(args.ip ?? "") || ch.uaHash !== sha256(args.ua ?? "")) {
      throw new UnauthorizedException("STEP_UP_BINDING_MISMATCH");
    }

    // lock policy
    if (ch.failures >= this.maxFailures()) {
      await this.redis.del(this.key(args.challengeId)).catch(() => {});
      throw new ForbiddenException("STEP_UP_LOCKED");
    }

    const code = normCode(args.code);
    if (!code) throw new BadRequestException("BAD_CODE");

    let ok = false;

    if (ch.method === "sms") {
      if (!ch.phoneE164) throw new ForbiddenException("PHONE_REQUIRED");
      ok = await this.mfa.verifySmsOtp(ch.phoneE164, code);
    } else {
      // ✅ TOTP path should NOT depend on email lookup.
      // You MUST implement iam.findUserAuthById(userId) to return totpSecretEnc, mfaEnabled, etc.
      const auth = await this.iam.findUserAuthById(args.userId);
      if (!auth?.totpSecretEnc) throw new ForbiddenException("TOTP_NOT_SETUP");
      ok = this.mfa.verifyTotp(auth.totpSecretEnc, code);
    }

    if (!ok) {
      ch.failures += 1;

      // If max failures reached after increment -> consume & lock
      if (ch.failures >= this.maxFailures()) {
        await this.redis.del(this.key(args.challengeId)).catch(() => {});
        throw new ForbiddenException("STEP_UP_LOCKED");
      }

      await this.redis.setJson(this.key(args.challengeId), ch, ttlRemainingSec(ch.expiresAt));
      throw new UnauthorizedException("STEP_UP_INVALID_CODE");
    }

    // Success: consume challenge + grant step-up window in the session
    await this.redis.del(this.key(args.challengeId)).catch(() => {});
    await this.sessions.setStepUpNow(args.sid, args.userType);

    return { ok: true };
  }
}
