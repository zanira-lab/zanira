// apps/api/src/security/session/session.service.ts
import { Injectable, Logger, ForbiddenException, UnauthorizedException } from "@nestjs/common";
import crypto from "crypto";
import { RedisService } from "../redis/redis.service";

export type UserType = "admin" | "vendor" | "customer";

type SessionRecord = {
  sid: string;
  userId: string;
  userType: UserType;
  tokenVersion: number;

  createdAt: number;
  lastSeenAt: number;

  // absolute expiry (hard cap)
  expiresAt: number;

  // idle timeout in seconds (per role)
  idleTimeoutSec: number;

  // device binding (hashed)
  uaHash: string;
  ipHash: string;

  // refresh family
  refreshFamilyId: string;

  // --- Step-up (privileged re-auth window) ---
  // When present, user may perform privileged actions until this timestamp
  stepUpUntil?: number | null;
};

type RefreshRecord = {
  familyId: string;
  sid: string;
  userId: string;
  userType: UserType;
  tokenVersion: number;

  ridHash: string;
  issuedAt: number;
  expiresAt: number;

  // binding (hashed)
  uaHash: string;
  ipHash: string;

  // rotation / revoke state
  rotatedAt: number | null;
  rotatedToRidHash: string | null;
  revokedAt: number | null;

  // if reuse is detected
  reuseDetectedAt: number | null;
};

type FamilyState = {
  familyId: string;
  sid: string;
  userId: string;
  createdAt: number;

  compromisedAt: number | null;
  compromisedReason: string | null;
};

function envNum(name: string, def: number) {
  const raw = (process.env[name] ?? "").trim();
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : def;
}

function envBool(name: string, def: boolean) {
  const v = (process.env[name] ?? "").trim().toLowerCase();
  if (!v) return def;
  return v === "1" || v === "true" || v === "yes";
}

function clampInt(n: number, min: number, max: number) {
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

function sha256(s: string) {
  return crypto.createHash("sha256").update(s).digest("hex");
}

function randToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString("hex");
}

function nowMs() {
  return Date.now();
}

function ttlFromExpiresAt(expiresAt: number) {
  const remMs = expiresAt - nowMs();
  if (remMs <= 0) return 1;
  return Math.max(1, Math.ceil(remMs / 1000));
}

@Injectable()
export class SessionService {
  private readonly log = new Logger("SessionService");

  constructor(private readonly redis: RedisService) {}

  // -----------------------
  // Keyspace
  // -----------------------
  private sk(sid: string) {
    return `sess:${sid}`;
  }
  private currentRidKey(sid: string) {
    // stores ridHash (not rid)
    return `sess:${sid}:current_rid`;
  }
  private familyKey(familyId: string) {
    return `sess:family:${familyId}`;
  }
  private rk(ridHash: string) {
    // ridHash is sha256(rid)
    return `refresh:${ridHash}`;
  }
  private refreshLockKey(sid: string) {
    return `lock:refresh:${sid}`;
  }

  // -----------------------
  // Policy
  // -----------------------
  private sessionTtlSec() {
    // hard cap for session cookie lifetime (sid cookie maxAge should match this)
    return clampInt(envNum("SESSION_TTL_SECONDS", 86400), 300, 7 * 86400);
  }

  private refreshTtlSec() {
    // hard cap for refresh token
    return clampInt(envNum("REFRESH_TTL_SECONDS", 14 * 86400), 3600, 60 * 86400);
  }

  private idleTimeoutSecForRole(userType: UserType) {
    // Your requirements:
    // - Admin auto-logout after 10 minutes inactive
    // - Vendor auto-logout after 1h inactive
    // - Customer: choose longer (configurable)
    const adminIdle = clampInt(envNum("ADMIN_IDLE_LOGOUT_SECONDS", 600), 60, 6 * 3600);
    const vendorIdle = clampInt(envNum("VENDOR_IDLE_LOGOUT_SECONDS", 3600), 5 * 60, 24 * 3600);
    const customerIdle = clampInt(envNum("CUSTOMER_IDLE_LOGOUT_SECONDS", 8 * 3600), 5 * 60, 7 * 86400);

    if (userType === "admin") return adminIdle;
    if (userType === "vendor") return vendorIdle;
    return customerIdle;
  }

  // binding policy:
  // - UA binding is a strong signal and usually stable
  // - IP binding is optional (mobile networks change a lot)
  private bindUa() {
    return envBool("SESSION_BIND_UA", true);
  }
  private bindIp() {
    return envBool("SESSION_BIND_IP", false);
  }
  private bindRefreshUa() {
    return envBool("REFRESH_BIND_UA", true);
  }
  private bindRefreshIp() {
    return envBool("REFRESH_BIND_IP", false);
  }

  // -----------------------
  // Step-Up (ADD METHODS)
  // -----------------------
  private stepUpTtlSecondsFor(userType: UserType) {
    // Admin: 10 minutes, Vendor: 5 minutes by default
    if (userType === "admin") return Number(process.env.STEP_UP_ADMIN_SECONDS ?? "600");
    if (userType === "vendor") return Number(process.env.STEP_UP_VENDOR_SECONDS ?? "300");
    return 0;
  }

  assertStepUp(rec: any, required: boolean) {
    if (!required) return;
    const until = rec?.stepUpUntil ?? null;
    if (!until || typeof until !== "number" || nowMs() > until) {
      throw new ForbiddenException("STEP_UP_REQUIRED");
    }
  }

  async setStepUpNow(sid: string, userType: UserType) {
    const ttl = this.stepUpTtlSecondsFor(userType);
    if (ttl <= 0) return;

    const rec = await this.get(sid);
    if (!rec) throw new UnauthorizedException("INVALID_SESSION");

    const until = nowMs() + ttl * 1000;
    rec.stepUpUntil = until;

    // IMPORTANT: keep original session TTL; do not extend auth lifetime here
    await this.put(rec);
  }

  async clearStepUp(sid: string) {
    const rec = await this.get(sid);
    if (!rec) return;
    rec.stepUpUntil = null;
    await this.put(rec);
  }

  // -----------------------
  // Convenience methods for guards (ADD METHODS)
  // -----------------------
  async get(sid: string): Promise<SessionRecord | null> {
    const s = String(sid ?? "").trim();
    if (!s) return null;
    return this.redis.getJson<SessionRecord>(this.sk(s));
  }

  /**
   * Persist a session record WITHOUT extending auth lifetime:
   * - TTL is derived from rec.expiresAt (absolute hard cap)
   * - never uses "full SESSION_TTL_SECONDS" on updates
   */
  async put(rec: SessionRecord): Promise<void> {
    if (!rec?.sid) return;
    const ttlSec = ttlFromExpiresAt(rec.expiresAt);
    await this.redis.setJson(this.sk(rec.sid), rec, ttlSec);
  }

  // -----------------------
  // Create session + refresh
  // -----------------------
  async create(args: {
    userId: string;
    userType: UserType;
    tokenVersion: number;
    ip: string;
    ua: string;
  }): Promise<string> {
    const sid = crypto.randomUUID();
    const now = nowMs();

    const ttlSec = this.sessionTtlSec();
    const idle = this.idleTimeoutSecForRole(args.userType);

    const familyId = crypto.randomUUID();

    const rec: SessionRecord = {
      sid,
      userId: args.userId,
      userType: args.userType,
      tokenVersion: args.tokenVersion,

      createdAt: now,
      lastSeenAt: now,

      expiresAt: now + ttlSec * 1000,
      idleTimeoutSec: idle,

      uaHash: sha256(args.ua ?? ""),
      ipHash: sha256(args.ip ?? ""),

      refreshFamilyId: familyId,

      stepUpUntil: null,
    };

    // family state: lets us mark “compromised” on reuse detection
    const fam: FamilyState = {
      familyId,
      sid,
      userId: args.userId,
      createdAt: now,
      compromisedAt: null,
      compromisedReason: null,
    };

    await this.redis.setJson(this.sk(sid), rec, ttlSec);
    await this.redis.setJson(this.familyKey(familyId), fam, this.refreshTtlSec()); // keep as long as refresh TTL
    return sid;
  }

  /**
   * Issue initial refresh token for an existing session.
   * Stores ONLY ridHash server-side (cookie stores raw rid).
   */
  async issueRefresh(args: {
    userId: string;
    userType: UserType;
    tokenVersion: number;
    ip: string;
    ua: string;
    sid: string;
  }): Promise<string> {
    const session = await this.redis.getJson<SessionRecord>(this.sk(args.sid));
    if (!session) throw new Error("SESSION_NOT_FOUND");

    // basic integrity
    if (session.userId !== args.userId) throw new Error("SESSION_MISMATCH");
    if (session.tokenVersion !== args.tokenVersion) throw new Error("TOKEN_VERSION_MISMATCH");

    const rid = randToken(32);
    const ridHash = sha256(rid);

    const now = nowMs();
    const ttlSec = this.refreshTtlSec();

    const rr: RefreshRecord = {
      familyId: session.refreshFamilyId,
      sid: session.sid,
      userId: session.userId,
      userType: session.userType,
      tokenVersion: session.tokenVersion,

      ridHash,
      issuedAt: now,
      expiresAt: now + ttlSec * 1000,

      uaHash: sha256(args.ua ?? ""),
      ipHash: sha256(args.ip ?? ""),

      rotatedAt: null,
      rotatedToRidHash: null,
      revokedAt: null,
      reuseDetectedAt: null,
    };

    await this.redis.setJson(this.rk(ridHash), rr, ttlSec);

    // current refresh pointer for rotation & reuse detection
    await this.redis.setJson(this.currentRidKey(session.sid), { ridHash }, ttlSec);

    return rid;
  }

  // -----------------------
  // Validate + touch (idle logout engine)
  // -----------------------
  async validateAndTouch(args: {
    sid: string;
    ip: string;
    ua: string;
  }): Promise<
    | {
        ok: true;
        session: Pick<SessionRecord, "sid" | "userId" | "userType" | "tokenVersion" | "expiresAt" | "idleTimeoutSec">;
      }
    | { ok: false; reason: "NO_SESSION" | "EXPIRED" | "IDLE_TIMEOUT" | "BINDING_MISMATCH" | "COMPROMISED" }
  > {
    const rec = await this.redis.getJson<SessionRecord>(this.sk(args.sid));
    if (!rec) return { ok: false, reason: "NO_SESSION" };

    const now = nowMs();

    // hard expiry
    if (now > rec.expiresAt) {
      await this.del(rec.sid).catch(() => {});
      return { ok: false, reason: "EXPIRED" };
    }

    // family compromised?
    const fam = await this.redis.getJson<FamilyState>(this.familyKey(rec.refreshFamilyId));
    if (fam?.compromisedAt) {
      await this.del(rec.sid).catch(() => {});
      return { ok: false, reason: "COMPROMISED" };
    }

    // device binding
    if (this.bindUa()) {
      if (rec.uaHash !== sha256(args.ua ?? "")) return { ok: false, reason: "BINDING_MISMATCH" };
    }
    if (this.bindIp()) {
      if (rec.ipHash !== sha256(args.ip ?? "")) return { ok: false, reason: "BINDING_MISMATCH" };
    }

    // idle timeout (auto-logout)
    const idleMs = rec.idleTimeoutSec * 1000;
    if (idleMs > 0 && now - rec.lastSeenAt > idleMs) {
      await this.del(rec.sid).catch(() => {});
      return { ok: false, reason: "IDLE_TIMEOUT" };
    }

    // touch (sliding idle window only)
    rec.lastSeenAt = now;

    // CRITICAL: do NOT extend auth lifetime; keep TTL aligned to expiresAt
    await this.put(rec);

    return {
      ok: true,
      session: {
        sid: rec.sid,
        userId: rec.userId,
        userType: rec.userType,
        tokenVersion: rec.tokenVersion,
        expiresAt: rec.expiresAt,
        idleTimeoutSec: rec.idleTimeoutSec,
      },
    };
  }

  // -----------------------
  // Refresh rotation + reuse detection
  // -----------------------
  /**
   * Rotate refresh token:
   * - accepts (rid, sid)
   * - verifies rid belongs to sid and is the CURRENT refresh token
   * - issues a new rid and marks old rid as rotated+revoked
   *
   * Reuse detection:
   * - if an *old* rid is used (not current), we mark the whole family compromised,
   *   revoke the session, and invalidate the current refresh.
   */
  async rotateRefresh(args: { rid: string; sid: string; ip: string; ua: string }): Promise<string | null> {
    const sid = String(args.sid ?? "").trim();
    const rid = String(args.rid ?? "").trim();
    if (!sid || sid.length < 8 || !rid || rid.length < 20) return null;

    // single-flight rotation per session (prevents race)
    return this.redis.withLock(this.refreshLockKey(sid), 5, async () => {
      const session = await this.redis.getJson<SessionRecord>(this.sk(sid));
      if (!session) return null;

      // If family compromised -> refuse
      const famKey = this.familyKey(session.refreshFamilyId);
      const fam = await this.redis.getJson<FamilyState>(famKey);
      if (fam?.compromisedAt) {
        await this.del(sid).catch(() => {});
        return null;
      }

      const ridHash = sha256(rid);
      const now = nowMs();

      const presented = await this.redis.getJson<RefreshRecord>(this.rk(ridHash));
      if (!presented) return null;

      // basic checks
      if (presented.sid !== sid) return null;
      if (presented.userId !== session.userId) return null;
      if (presented.tokenVersion !== session.tokenVersion) return null;

      if (presented.revokedAt) return null;
      if (presented.rotatedAt) {
        // already rotated -> this is a reuse attempt unless it matches current (handled below)
        // we will treat as reuse once we compare current pointer
      }

      if (now > presented.expiresAt) return null;

      // binding (refresh)
      if (this.bindRefreshUa()) {
        if (presented.uaHash !== sha256(args.ua ?? "")) return null;
      }
      if (this.bindRefreshIp()) {
        if (presented.ipHash !== sha256(args.ip ?? "")) return null;
      }

      // determine the current refresh ridHash for this session
      const cur = await this.redis.getJson<{ ridHash: string }>(this.currentRidKey(sid));
      const currentRidHash = cur?.ridHash ?? null;

      // If the presented token is NOT the current one -> REUSE DETECTED
      if (!currentRidHash || currentRidHash !== ridHash) {
        // mark reuse in presented record (best effort)
        try {
          presented.reuseDetectedAt = now;
          presented.revokedAt = now;
          await this.redis.setJson(this.rk(ridHash), presented, this.refreshTtlSec());
        } catch {}

        // mark family compromised
        try {
          const nextFam: FamilyState =
            fam ?? {
              familyId: session.refreshFamilyId,
              sid,
              userId: session.userId,
              createdAt: session.createdAt,
              compromisedAt: null,
              compromisedReason: null,
            };
          nextFam.compromisedAt = now;
          nextFam.compromisedReason = "refresh_reuse_detected";
          await this.redis.setJson(famKey, nextFam, this.refreshTtlSec());
        } catch {}

        // revoke current refresh too (best effort)
        if (currentRidHash) {
          try {
            const curRec = await this.redis.getJson<RefreshRecord>(this.rk(currentRidHash));
            if (curRec && !curRec.revokedAt) {
              curRec.revokedAt = now;
              curRec.reuseDetectedAt = now;
              await this.redis.setJson(this.rk(currentRidHash), curRec, this.refreshTtlSec());
            }
          } catch {}
          await this.redis.del(this.rk(currentRidHash)).catch(() => {});
        }

        // revoke session
        await this.del(sid).catch(() => {});
        return null;
      }

      // Normal rotation path: issue new rid and revoke old
      const newRid = randToken(32);
      const newHash = sha256(newRid);

      const ttlSec = this.refreshTtlSec();
      const newRec: RefreshRecord = {
        familyId: session.refreshFamilyId,
        sid: session.sid,
        userId: session.userId,
        userType: session.userType,
        tokenVersion: session.tokenVersion,

        ridHash: newHash,
        issuedAt: now,
        expiresAt: now + ttlSec * 1000,

        uaHash: sha256(args.ua ?? ""),
        ipHash: sha256(args.ip ?? ""),

        rotatedAt: null,
        rotatedToRidHash: null,
        revokedAt: null,
        reuseDetectedAt: null,
      };

      // mark old as rotated+revoked (prevents replay even if current pointer update fails)
      presented.rotatedAt = now;
      presented.rotatedToRidHash = newHash;
      presented.revokedAt = now;

      await this.redis.setJson(this.rk(newHash), newRec, ttlSec);
      await this.redis.setJson(this.rk(ridHash), presented, ttlSec);

      // advance current pointer
      await this.redis.setJson(this.currentRidKey(sid), { ridHash: newHash }, ttlSec);

      return newRid;
    });
  }

  async revokeRefresh(rid: string): Promise<void> {
    const r = String(rid ?? "").trim();
    if (!r) return;
    const rh = sha256(r);
    await this.redis.del(this.rk(rh)).catch(() => {});
  }

  // -----------------------
  // Logout helpers
  // -----------------------
  async del(sid: string): Promise<void> {
    const s = String(sid ?? "").trim();
    if (!s) return;

    // best-effort revoke current refresh
    const cur = await this.redis.getJson<{ ridHash: string }>(this.currentRidKey(s));
    if (cur?.ridHash) {
      await this.redis.del(this.rk(cur.ridHash)).catch(() => {});
    }

    await this.redis.del(this.currentRidKey(s)).catch(() => {});
    await this.redis.del(this.sk(s)).catch(() => {});
  }
}
