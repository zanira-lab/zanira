import { Injectable } from "@nestjs/common";
import crypto from "crypto";
import { AuditService } from "./audit.service";
import { RedisService } from "../security/redis/redis.service";

function normalizeEmail(s: string) {
  return String(s ?? "").trim().toLowerCase();
}

function sha256Hex(s: string) {
  return crypto.createHash("sha256").update(s).digest("hex");
}

function clamp(n: number, min: number, max: number) {
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

@Injectable()
export class AuditAlertsService {
  constructor(
    private readonly audit: AuditService,
    private readonly redis: RedisService,
  ) {}

  /**
   * Alert rule: auth failures threshold.
   * - Aggregates failures per (emailHash + ipHash) over a rolling window
   * - Emits an audit "alert" only when threshold reached, not on every failure
   */
  async onAuthFailure(rawEmail: string, rawIp: string, opts?: { windowSec?: number; threshold?: number }) {
    const email = normalizeEmail(rawEmail);
    const ip = String(rawIp ?? "").slice(0, 128);

    const windowSec = clamp(Number(opts?.windowSec ?? 600), 60, 3600); // 1m..60m
    const threshold = clamp(Number(opts?.threshold ?? 10), 3, 50);

    // Avoid putting PII directly in keys/targets
    const emailHash = sha256Hex(email);
    const ipHash = sha256Hex(ip);

    const key = `alert:authfail:${emailHash}:${ipHash}`;

    const n = await this.redis.incr(key);
    if (n === 1) await this.redis.expire(key, windowSec);

    // Only emit an alert when threshold is reached (and maybe at multiples)
    if (n !== threshold && n % threshold !== 0) return { ok: true, count: n, alerted: false };

    await this.audit.write(
      {
        actorId: null,
        actorType: "system",
        action: "security.alert.auth_failure.threshold",
        targetType: "principal",
        targetId: emailHash, // store hash, not raw email
        ip,
        meta: {
          emailHash,
          ipHash,
          windowSec,
          threshold,
          count: n,
          // If you truly need raw email, keep it out of audit. Put it in a separate secure incident system.
        },
      },
      { ip },
    );

    return { ok: true, count: n, alerted: true };
  }

  /**
   * Alert rule: privilege/permission changes.
   * Call ONLY from trusted admin flows.
   * Emits one event per change (these are high signal).
   */
  async onPrivilegeChange(args: {
    actorId: string;
    targetUserId: string;
    ip?: string | null;
    meta?: Record<string, unknown>;
  }) {
    const actorId = String(args.actorId ?? "").trim();
    const targetUserId = String(args.targetUserId ?? "").trim();
    const ip = args.ip ? String(args.ip).slice(0, 128) : null;

    if (!actorId || !targetUserId) return { ok: false };

    await this.audit.write(
      {
        actorId,
        actorType: "admin",
        action: "security.alert.privilege_change",
        targetType: "user",
        targetId: targetUserId,
        ip: ip ?? null,
        meta: {
          actorId,
          targetUserId,
          ...(args.meta ?? {}),
        },
      },
      { ip: ip ?? undefined },
    );

    return { ok: true };
  }
}
