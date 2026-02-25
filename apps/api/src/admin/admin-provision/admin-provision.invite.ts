import { Injectable } from "@nestjs/common";
import crypto from "crypto";
import { RedisService } from "../../security/redis/redis.service";

function sha256Hex(s: string) {
  return crypto.createHash("sha256").update(s).digest("hex");
}

@Injectable()
export class AdminInviteService {
  constructor(private readonly redis: RedisService) {}

  private kInvite(hash: string) {
    return `admin_invite:${hash}`;
  }

  /**
   * Generate a one-time token.
   * Store only its SHA-256 hash in Redis.
   */
  async issueInvite(args: { requestId: string; ttlSeconds: number }) {
    const token = crypto.randomBytes(32).toString("base64url");
    const tokenHash = sha256Hex(token);

    const ok = await this.redis.setJsonNx(
      this.kInvite(tokenHash),
      { requestId: args.requestId, used: false, createdAt: new Date().toISOString() },
      args.ttlSeconds,
    );

    // Very unlikely collision; if it happens, regenerate once.
    if (!ok) {
      const token2 = crypto.randomBytes(32).toString("base64url");
      const hash2 = sha256Hex(token2);
      const ok2 = await this.redis.setJsonNx(
        this.kInvite(hash2),
        { requestId: args.requestId, used: false, createdAt: new Date().toISOString() },
        args.ttlSeconds,
      );
      if (!ok2) throw new Error("INVITE_TOKEN_CREATE_FAILED");
      return { token: token2, tokenHash: hash2 };
    }

    return { token, tokenHash };
  }

  async consumeInvite(token: string): Promise<{ requestId: string } | null> {
    const tokenHash = sha256Hex(token);
    const key = this.kInvite(tokenHash);

    // Lock to prevent double-consume
    return this.redis.withLock(`lock:${key}`, 10, async () => {
      const rec = await this.redis.getJson<{ requestId: string; used: boolean }>(key);
      if (!rec || rec.used) return null;

      await this.redis.setJson(key, { ...rec, used: true, usedAt: new Date().toISOString() }, 60); // short TTL after used
      return { requestId: rec.requestId };
    });
  }
}
