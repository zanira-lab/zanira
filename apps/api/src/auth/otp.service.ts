// apps/api/src/auth/otp.service.ts
import { Injectable, ForbiddenException } from "@nestjs/common";
import crypto from "crypto";
import { RedisService } from "../security/redis/redis.service";

type OtpRecord = {
  salt: string;
  digest: string; // sha256(salt:code)
  createdAt: number;
  expAt: number;
  attempts: number;
};

function sha256(s: string) {
  return crypto.createHash("sha256").update(s).digest("hex");
}

function timingSafeEqHex(aHex: string, bHex: string) {
  const a = Buffer.from(aHex, "hex");
  const b = Buffer.from(bHex, "hex");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

@Injectable()
export class OtpService {
  constructor(private readonly redis: RedisService) {}

  private otpKey(purpose: string, target: string) {
    // target is hashed so redis keys don’t reveal email/phone
    return `otp:${purpose}:${sha256(target.trim().toLowerCase())}`;
  }

  private rlKey(purpose: string, target: string) {
    return `otp:rl:${purpose}:${sha256(target.trim().toLowerCase())}`;
  }

  async sendOtp(purpose: string, target: string, ttlSec = 300): Promise<void> {
    const t = String(target ?? "").trim().toLowerCase();
    if (!t) throw new ForbiddenException("OTP_BAD_TARGET");

    // rate limit: 5 per 10 min per target
    const rl = this.rlKey(purpose, t);
    const n = await this.redis.incr(rl);
    if (n === 1) await this.redis.expire(rl, 600);
    if (n > 5) throw new ForbiddenException("OTP_RATE_LIMITED");

    // salted hash storage (never store raw otp)
    const code = String(crypto.randomInt(100000, 999999)); // 6 digits
    const salt = crypto.randomBytes(16).toString("hex");
    const digest = sha256(`${salt}:${code}`);

    const now = Date.now();
    const rec: OtpRecord = {
      salt,
      digest,
      createdAt: now,
      expAt: now + ttlSec * 1000,
      attempts: 0,
    };

    await this.redis.setJson(this.otpKey(purpose, t), rec, ttlSec);

    // ✅ PROD: send code via provider here (SMS/email). Do NOT return or log code.
    // DEV: if you need the code, log only in dev behind a flag in the caller.
    // eslint-disable-next-line no-unused-vars
    void code;
  }

  async verifyOtp(purpose: string, target: string, code: string): Promise<boolean> {
    const t = String(target ?? "").trim().toLowerCase();
    const c = String(code ?? "").trim();
    if (!t || !/^\d{6}$/.test(c)) return false;

    const key = this.otpKey(purpose, t);
    const rec = await this.redis.getJson<OtpRecord>(key);
    if (!rec) return false;

    const now = Date.now();
    if (now > rec.expAt) {
      await this.redis.del(key).catch(() => {});
      return false;
    }

    // attempt cap (no unlimited brute force)
    const attempts = (rec.attempts ?? 0) + 1;
    if (attempts > 6) {
      await this.redis.del(key).catch(() => {});
      return false;
    }

    const digest = sha256(`${rec.salt}:${c}`);
    const ok = timingSafeEqHex(rec.digest, digest);

    if (ok) {
      await this.redis.del(key).catch(() => {});
      return true;
    }

    // keep original expiry (don’t extend TTL forever)
    const ttlSecLeft = Math.max(1, Math.floor((rec.expAt - now) / 1000));
    await this.redis.setJson(key, { ...rec, attempts }, ttlSecLeft);
    return false;
  }
}
