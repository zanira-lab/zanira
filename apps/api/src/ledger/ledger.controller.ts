// apps/api/src/ledger/ledger.controller.ts
//
// VERY HIGH SECURITY LedgerController (Zanira)
//
// ✅ /ledger/health: liveness only
// ✅ /ledger/ready: DB readiness check (ping)
// ✅ /ledger/test-topup (DEV/TEST ONLY):
//    - hard-disabled in production
//    - requires explicit allow flag
//    - optional IP allowlist
//    - strict schema (reject unknown keys)
//    - HMAC signature over canonical message (stable across languages)
//    - replay protection via timestamp window
//    - throttled (rate limited)
//    - no internal error leaks
//
// IMPORTANT:
// - Real topups must be created ONLY from verified payment-provider webhooks.
// - Keep /test-topup for dev/test; never expose to public internet.
// - DB must enforce idempotency (idem) and business invariants (append-only, double-entry, etc).

import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Ip,
  Post,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Throttle } from "@nestjs/throttler";
import { createHmac, timingSafeEqual } from "crypto";
import { z, ZodError } from "zod";
import { LedgerDb } from "./ledger.db";

function isProd(env?: string) {
  return (env ?? "development").toLowerCase() === "production";
}

function parseAllowlist(csv: string | undefined): Set<string> | null {
  if (!csv) return null;
  const items = csv
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return items.length ? new Set(items) : null;
}

/**
 * Canonical message to sign: stable across languages.
 * Client signs: `${ts}.${canonical}`
 */
function canonicalTopupToSign(input: {
  idem: string;
  customerId: string;
  currency: string;
  amountMinor: bigint;
  externalRef: string | null;
}) {
  return [
    "wallet_topup",
    input.idem,
    input.customerId,
    input.currency,
    input.amountMinor.toString(),
    input.externalRef ?? "",
  ].join("|");
}

function parseOr400<T>(schema: z.ZodType<T>, body: unknown): T {
  try {
    return schema.parse(body);
  } catch (e) {
    if (e instanceof ZodError) throw new BadRequestException("Invalid request payload");
    throw e;
  }
}

function mustGetStrongSecretOrThrow(secret: string | undefined): string {
  if (!secret || secret.length < 32) {
    // Force strong secret so this cannot be enabled insecurely.
    throw new ForbiddenException("Missing/weak server secret configuration");
  }
  return secret;
}

function verifyDevSignatureOrThrow(opts: {
  secret: string;
  tsHeader: string | undefined;
  sigHeader: string | undefined;
  canonical: string;
}) {
  const { secret, tsHeader, sigHeader, canonical } = opts;

  if (!tsHeader || !sigHeader) throw new UnauthorizedException("Missing signature headers");

  const ts = Number(tsHeader);
  if (!Number.isFinite(ts)) throw new UnauthorizedException("Invalid timestamp");

  const now = Date.now();
  const skewMs = 2 * 60 * 1000; // 2 minutes
  if (Math.abs(now - ts) > skewMs) throw new UnauthorizedException("Stale request");

  // Client signs: `${ts}.${canonical}`
  const msg = `${ts}.${canonical}`;
  const expectedHex = createHmac("sha256", secret).update(msg).digest("hex");

  // Validate hex header to avoid Buffer oddities
  if (!/^[a-f0-9]{64}$/i.test(sigHeader)) throw new UnauthorizedException("Invalid signature format");

  const a = Buffer.from(expectedHex, "hex");
  const b = Buffer.from(sigHeader.toLowerCase(), "hex");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new UnauthorizedException("Invalid signature");
  }
}

// Strict schema (reject unknown keys). JSON cannot carry bigint, so accept number or numeric string.
const TopupSchema = z
  .object({
    // Idempotency key: MUST be random-ish; never sequential
    idem: z
      .string()
      .trim()
      .min(16)
      .max(128)
      .regex(/^[A-Za-z0-9_\-:.]+$/, "Invalid idem"),

    customerId: z.string().trim().min(3).max(128),

    // Benin now: lock to XOF for safety; expand later.
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .default("XOF")
      .refine((c) => c === "XOF", "Unsupported currency"),

    amountMinor: z
      .union([z.number().int(), z.string().regex(/^\d+$/)])
      .transform((v) => BigInt(v))
      .refine((v) => v > 0n, "amountMinor must be positive")
      .refine((v) => v <= 50_000_000n, "amountMinor too large"),

    externalRef: z.string().trim().min(1).max(200).optional(),
  })
  .strict();

@Controller("ledger")
export class LedgerController {
  private readonly ipAllowlist: Set<string> | null;

  constructor(
    private readonly ledger: LedgerDb,
    private readonly config: ConfigService,
  ) {
    this.ipAllowlist = parseAllowlist(this.config.get<string>("LEDGER_TEST_IP_ALLOWLIST"));
  }

  @Get("health")
  @HttpCode(HttpStatus.OK)
  async health() {
    // Liveness only: do NOT leak dependencies, versions, DB reachability.
    return { ok: true, service: "ledger", ts: new Date().toISOString() };
  }

  @Get("ready")
  @HttpCode(HttpStatus.OK)
  async ready() {
    // Readiness: confirm DB connectivity.
    await this.ledger.ping();
    return { ok: true, service: "ledger", ready: true, ts: new Date().toISOString() };
  }

  /**
   * DEV/TEST ONLY endpoint.
   *
   * Safety rails:
   * - Disabled in production ALWAYS.
   * - Requires LEDGER_TEST_TOPUP_ENABLED=true
   * - Requires strong LEDGER_DEV_HMAC_SECRET (>=32 chars)
   * - Optional IP allowlist: LEDGER_TEST_IP_ALLOWLIST="127.0.0.1,::1"
   *
   * Rate limiting (requires ThrottlerModule globally):
   * - 5 requests / 60 seconds per client
   */
  @Post("test-topup")
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60 } })

  async testTopup(
    @Body() body: unknown,
    @Ip() ip: string,
    @Headers("x-ledger-ts") xLedgerTs?: string,
    @Headers("x-ledger-signature") xLedgerSig?: string,
  ) {
    // Hard prod kill switch
    const env = this.config.get<string>("NODE_ENV") ?? "development";
    if (isProd(env)) throw new ForbiddenException("Disabled in production");

    // Explicit enable flag
    const enabled =
      (this.config.get<string>("LEDGER_TEST_TOPUP_ENABLED") ?? "").toLowerCase() === "true";
    if (!enabled) throw new ForbiddenException("Endpoint disabled");

    // Optional IP allowlist
    if (this.ipAllowlist && !this.ipAllowlist.has(ip)) {
      throw new ForbiddenException("IP not allowed");
    }

    // Strong secret required
    const secret = mustGetStrongSecretOrThrow(this.config.get<string>("LEDGER_DEV_HMAC_SECRET"));

    // Validate input
    const input = parseOr400(TopupSchema, body);

    const canonical = canonicalTopupToSign({
      idem: input.idem,
      customerId: input.customerId,
      currency: input.currency,
      amountMinor: input.amountMinor,
      externalRef: input.externalRef ?? null,
    });

    // Verify signature + replay window
    verifyDevSignatureOrThrow({
      secret,
      tsHeader: xLedgerTs,
      sigHeader: xLedgerSig,
      canonical,
    });

    try {
      const txnId = await this.ledger.walletTopup({


        idem: input.idem,
        customerId: input.customerId,
        currency: input.currency,
        amountMinor: input.amountMinor,
        externalRef: input.externalRef ?? null,
      });

      return { ok: true, txnId };
    } catch (e: any) {
      // Do not leak details. (Log server-side if needed.)
      // eslint-disable-next-line no-console
      console.error("[ledger.testTopup] failed", {
        message: e?.message,
        code: e?.code,
      });

      // A tiny bit of safe signal (optional):
      // If your DB throws exact string, you can map it. Otherwise keep generic.
      if (typeof e?.message === "string" && e.message.toLowerCase().includes("overdraft")) {
        throw new ForbiddenException("Topup blocked by policy");
      }

      throw new ForbiddenException("Topup rejected");
    }
  }
}
