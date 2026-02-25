// apps/api/src/security/redis/redis.service.ts
//
// ✅ Very-high-security, production-ready Redis service (ioredis v5)
//
// Security hardening included:
// - Fail-closed in production if Redis is not reachable
// - Enforces TLS in production when using managed Redis (rediss://) unless explicitly allowed
// - No offline queue in production (prevents hidden memory growth)
// - Explicit connect() BEFORE any command (safe with offlineQueue disabled)
// - Strict key validation + namespace prefix + optional hashing helper
// - Payload caps for JSON writes (prevents oversized value abuse)
// - Atomic SET NX EX + token lock with safe Lua unlock
// - No sensitive URL/password logging
// - Bounded reconnect strategy + strict per-request retry
//
// Env (recommended):
// - REDIS_URL="redis://localhost:6381" or "rediss://..."
// - NODE_ENV=development|production
//
// Optional:
// - REDIS_TLS=true|false  (if using redis:// but TLS via stunnel/proxy)
// - REDIS_ALLOW_INSECURE_IN_PROD=true  (NOT recommended; for emergencies only)
// - REDIS_CONNECT_TIMEOUT_MS=5000
// - REDIS_INIT_ATTEMPTS=8
// - REDIS_INIT_BACKOFF_MS=250
// - REDIS_KEY_PREFIX="zanira:"  (default)
// - REDIS_JSON_MAX_BYTES=131072 (128KiB default)

import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import Redis, { Redis as RedisClient } from "ioredis";
import crypto from "crypto";

function envNum(v: string | undefined, def: number) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : def;
}

function envBool(v: string | undefined, def = false) {
  if (v == null) return def;
  const s = String(v).trim().toLowerCase();
  return s === "1" || s === "true" || s === "yes" || s === "y";
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function isProd(nodeEnv?: string) {
  return (nodeEnv ?? "development").toLowerCase() === "production";
}

function sanitizeRedisUrlForLogs(url: string) {
  // remove credentials if present: redis://user:pass@host:port -> redis://***@host:port
  try {
    const u = new URL(url);
    if (u.username || u.password) {
      u.username = "***";
      u.password = "***";
    }
    return u.toString();
  } catch {
    return "redis://***";
  }
}

function safeKeyPart(input: string) {
  const k = String(input ?? "");
  // no control chars
  if (/[\r\n\t\0]/.test(k)) throw new Error("REDIS_BAD_KEY");
  // forbid spaces (avoid accidental multi-part keys)
  if (/\s/.test(k)) throw new Error("REDIS_BAD_KEY");
  // forbid wildcards (avoid accidental pattern usage)
  if (k.includes("*") || k.includes("?") || k.includes("[")) throw new Error("REDIS_BAD_KEY");
  if (!k || k.length > 200) throw new Error("REDIS_BAD_KEY");
  return k;
}

function clampTtlSeconds(ttlSeconds: number) {
  const ttl = Math.floor(Number(ttlSeconds));
  if (!Number.isFinite(ttl) || ttl < 1) return 1;
  if (ttl > 60 * 60 * 24 * 30) return 60 * 60 * 24 * 30; // cap at 30 days
  return ttl;
}

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger("RedisService");
  private client: RedisClient | null = null;

  constructor(private readonly config: ConfigService) {}

  /**
   * Access the raw client when you truly need it (BullMQ / advanced ops).
   * Prefer the safe helpers below for app code.
   */
  get raw(): RedisClient {
    if (!this.client) throw new Error("REDIS_NOT_READY");
    return this.client;
  }

  private keyPrefix(): string {
    return (this.config.get<string>("REDIS_KEY_PREFIX") ?? "zanira:").trim() || "zanira:";
  }

  private jsonMaxBytes(): number {
    return envNum(this.config.get<string>("REDIS_JSON_MAX_BYTES"), 128 * 1024);
  }

  private fullKey(k: string): string {
    const prefix = this.keyPrefix();
    const part = safeKeyPart(k);
    // ensure prefix ends with :
    const p = prefix.endsWith(":") ? prefix : `${prefix}:`;
    return `${p}${part}`;
  }

  private ensureUrlPolicy(url: string) {
    const nodeEnv = this.config.get<string>("NODE_ENV") ?? process.env.NODE_ENV ?? "development";
    const prod = isProd(nodeEnv);

    // Accept redis:// or rediss://
    if (!/^redis(s)?:\/\//i.test(url)) throw new Error("REDIS_URL must start with redis:// or rediss://");

    const isRediss = /^rediss:\/\//i.test(url);
    const tlsFlag = envBool(this.config.get<string>("REDIS_TLS"), false);
    const allowInsecure = envBool(this.config.get<string>("REDIS_ALLOW_INSECURE_IN_PROD"), false);

    // In prod, require TLS unless explicitly allowed (NOT recommended)
    if (prod && !isRediss && !tlsFlag && !allowInsecure) {
      throw new Error("In production, Redis must use TLS (rediss:// or REDIS_TLS=true). Refusing insecure redis://");
    }
  }

  async onModuleInit() {
    const url = (this.config.get<string>("REDIS_URL") ?? "").trim();
    if (!url) throw new Error("Missing REDIS_URL");

    this.ensureUrlPolicy(url);

    const nodeEnv = this.config.get<string>("NODE_ENV") ?? process.env.NODE_ENV ?? "development";
    const prod = isProd(nodeEnv);

    const connectTimeout = envNum(this.config.get<string>("REDIS_CONNECT_TIMEOUT_MS"), 5_000);
    const tlsFlag = envBool(this.config.get<string>("REDIS_TLS"), false);

    // High security: offline queue disabled in prod ALWAYS.
    const offlineQueue = prod ? false : envBool(this.config.get<string>("REDIS_OFFLINE_QUEUE"), false);

    // More attempts in prod so short transient Redis restarts don't kill deploys immediately.
    const maxInitAttempts = envNum(this.config.get<string>("REDIS_INIT_ATTEMPTS"), prod ? 10 : 6);
    const baseBackoffMs = envNum(this.config.get<string>("REDIS_INIT_BACKOFF_MS"), 250);

    const safeUrlForLog = sanitizeRedisUrlForLogs(url);

    const client = new Redis(url, {
      lazyConnect: true, // ✅ we call connect() ourselves
      enableOfflineQueue: offlineQueue,
      connectTimeout,

      // strict: fail fast
      maxRetriesPerRequest: 1,

      // bounded backoff reconnect (no runaway)
      retryStrategy: (times) => {
        // 200ms, 450ms, 700ms ... capped at 5s
        const ms = Math.min(5_000, 200 + times * 250);
        return ms;
      },

      // TLS if either rediss:// or REDIS_TLS=true
      tls: tlsFlag || /^rediss:\/\//i.test(url) ? {} : undefined,
    });

    // Minimal logs, no secret details
    client.on("error", (e) => this.log.error(e?.message ?? "redis error"));
    client.on("reconnecting", () => this.log.warn("redis reconnecting"));
    client.on("end", () => this.log.warn("redis connection ended"));

    let lastErr: unknown = null;

    for (let i = 1; i <= maxInitAttempts; i++) {
      try {
        this.log.log(`init attempt ${i}/${maxInitAttempts} -> connect ${safeUrlForLog}`);
        await client.connect(); // ✅ connect before any command

        // Hard readiness check
        const pong = await client.ping();
        if (pong !== "PONG") throw new Error("REDIS_PING_FAILED");

        // Optional: identify client connection in Redis (useful in prod ops)
        // Ignored if not supported
        try {
          await (client as any).call("CLIENT", "SETNAME", `zanira-api:${nodeEnv}`);
        } catch {}

        this.client = client;
        this.log.log("connected + ping ok");
        return;
      } catch (e) {
        lastErr = e;
        this.log.warn(`redis init attempt ${i} failed: ${e instanceof Error ? e.message : String(e)}`);

        // Close partial connection before retry
        try {
          client.disconnect(false);
        } catch {}

        // Exponential-ish backoff with cap
        const wait = Math.min(5_000, baseBackoffMs * i);
        await sleep(wait);
      }
    }

    // Fail closed: auth/sessions/audit depend on Redis
    throw new Error(
      `Redis init failed after ${maxInitAttempts} attempts: ${lastErr instanceof Error ? lastErr.message : String(lastErr)}`,
    );
  }

  async onModuleDestroy() {
    const c = this.client;
    this.client = null;

    if (!c) return;

    try {
      await c.quit();
    } catch {
      try {
        c.disconnect(false);
      } catch {}
    }
  }

  // ----------------------------
  // Low-level safe primitives
  // ----------------------------

  async get(key: string): Promise<string | null> {
    return this.raw.get(this.fullKey(key));
  }

  async del(key: string): Promise<number> {
    return this.raw.del(this.fullKey(key));
  }

  async ttl(key: string): Promise<number> {
    return this.raw.ttl(this.fullKey(key));
  }

  async expire(key: string, ttlSeconds: number): Promise<number> {
    const ttl = clampTtlSeconds(ttlSeconds);
    return this.raw.expire(this.fullKey(key), ttl);
  }

  async incr(key: string): Promise<number> {
    return this.raw.incr(this.fullKey(key));
  }

  async incrBy(key: string, by: number): Promise<number> {
    const n = Math.floor(Number(by));
    if (!Number.isFinite(n)) throw new Error("REDIS_BAD_INCRBY");
    return this.raw.incrby(this.fullKey(key), n);
  }

  // ----------------------------
  // SET via CALL (avoids TS overload pain)
  // ----------------------------

  private async callSet(args: string[]): Promise<"OK" | null> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = (await (this.raw as any).call("SET", ...args)) as string | null;
    return res === "OK" ? "OK" : null;
  }

  // ----------------------------
  // JSON helpers (payload capped)
  // ----------------------------

  async setJson(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    const k = this.fullKey(key);
    const ttl = clampTtlSeconds(ttlSeconds);

    const body = JSON.stringify(value);
    const maxBytes = this.jsonMaxBytes();
    if (Buffer.byteLength(body, "utf8") > maxBytes) throw new Error("REDIS_JSON_TOO_LARGE");

    const ok = await this.callSet([k, body, "EX", String(ttl)]);
    if (!ok) throw new Error("REDIS_SET_FAILED");
  }

  async setJsonNx(key: string, value: unknown, ttlSeconds: number): Promise<boolean> {
    const k = this.fullKey(key);
    const ttl = clampTtlSeconds(ttlSeconds);

    const body = JSON.stringify(value);
    const maxBytes = this.jsonMaxBytes();
    if (Buffer.byteLength(body, "utf8") > maxBytes) throw new Error("REDIS_JSON_TOO_LARGE");

    const ok = await this.callSet([k, body, "NX", "EX", String(ttl)]);
    return ok === "OK";
  }

  async getJson<T>(key: string): Promise<T | null> {
    const k = this.fullKey(key);
    const v = await this.raw.get(k);
    if (!v) return null;

    try {
      return JSON.parse(v) as T;
    } catch {
      // corruption defense: delete unreadable key
      await this.raw.del(k).catch(() => {});
      return null;
    }
  }

  // ----------------------------
  // Security helpers
  // ----------------------------

  /**
   * Hash an identifier before using it in keys
   * (prevents leaking emails/phones in keyspace)
   */
  hashKeyPart(input: string): string {
    const s = String(input ?? "").trim().toLowerCase();
    return crypto.createHash("sha256").update(s).digest("hex");
  }

  /**
   * Best-practice distributed lock:
   * - SET NX EX with random token
   * - unlock only if token matches (Lua)
   */
  async withLock<T>(lockKey: string, ttlSeconds: number, fn: () => Promise<T>): Promise<T> {
    const key = this.fullKey(lockKey);
    const ttl = clampTtlSeconds(ttlSeconds);
    const token = crypto.randomBytes(16).toString("hex");

    const ok = await this.callSet([key, token, "NX", "EX", String(ttl)]);
    if (ok !== "OK") throw new Error("LOCK_BUSY");

    try {
      return await fn();
    } finally {
      const lua = `
        if redis.call("GET", KEYS[1]) == ARGV[1] then
          return redis.call("DEL", KEYS[1])
        else
          return 0
        end
      `;
      try {
        await this.raw.eval(lua, 1, key, token);
      } catch {
        // never crash on unlock failure
      }
    }
  }
}
