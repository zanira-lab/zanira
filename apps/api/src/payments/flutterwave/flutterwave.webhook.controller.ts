import {
  BadRequestException,
  Controller,
  Headers,
  HttpCode,
  Logger,
  Post,
  Req,
} from "@nestjs/common";
import type { Request } from "express";
import crypto from "crypto";
import { ConfigService } from "@nestjs/config";

// If you have this decorator in your codebase (you do in other modules), use it.
// Otherwise: ensure SessionGuard / CSRF do NOT apply to this route.
import { Public } from "../../security/decorators/public.decorator";

function safeStr(v: unknown, max: number) {
  const s = String(v ?? "").trim();
  if (!s) return "";
  return s.length > max ? s.slice(0, max) : s;
}

function timingSafeEq(a: string, b: string) {
  const aa = Buffer.from(a);
  const bb = Buffer.from(b);
  if (aa.length !== bb.length) return false;
  return crypto.timingSafeEqual(aa, bb);
}

/**
 * IMPORTANT:
 * - Webhooks must be PUBLIC and must return 200 fast.
 * - Do not do heavy work here. Enqueue into bnpl.event outbox and exit.
 * - Verify request authenticity using either:
 *   A) verif-hash equals your secret hash (simple, v3.0 docs)
 *   B) flutterwave-signature HMAC-SHA256 over raw body (newer docs)
 */
@Public()
@Controller("webhooks/flutterwave")
export class FlutterwaveWebhookController {
  private readonly log = new Logger("FlutterwaveWebhook");

  constructor(
    private readonly cfg: ConfigService,
    // TODO: inject a service that writes into bnpl.event/bnpl.payment idempotently:
    // private readonly bnpl: BnplService,
  ) {}

  @Post()
  @HttpCode(200)
  async handle(
    @Req() req: Request,
    @Headers("verif-hash") verifHashHeader?: string,
    @Headers("flutterwave-signature") flwSigHeader?: string,
  ) {
    const secretHash = safeStr(
      this.cfg.get<string>("FLW_WEBHOOK_SECRET_HASH") ?? process.env.FLW_WEBHOOK_SECRET_HASH,
      256,
    );

    if (!secretHash) {
      // Misconfiguration: accept nothing. Return 401 (Flutterwave will retry).
      throw new BadRequestException("webhook not configured");
    }

    // ------------------------------------------------------------------
    // Verification option A (recommended by Flutterwave v3.0 docs):
    // header "verif-hash" must equal your configured secret hash
    // ------------------------------------------------------------------
    const verifHash = safeStr(verifHashHeader ?? req.headers["verif-hash"], 512);
    const okVerifHash = verifHash && timingSafeEq(verifHash, secretHash);

    // ------------------------------------------------------------------
    // Verification option B (newer Flutterwave docs):
    // header "flutterwave-signature" is HMAC-SHA256(rawBody) base64
    // This REQUIRES rawBody capture in Nest/Express JSON middleware.
    // ------------------------------------------------------------------
    const allowHmac = (this.cfg.get<string>("FLW_WEBHOOK_ALLOW_HMAC") ?? "false") === "true";
    let okHmac = false;

    if (allowHmac) {
      const sig = safeStr(flwSigHeader ?? req.headers["flutterwave-signature"], 2000);
      const raw = (req as any).rawBody as Buffer | string | undefined;
      if (sig && raw) {
        const rawBuf = Buffer.isBuffer(raw) ? raw : Buffer.from(String(raw));
        const computed = crypto
          .createHmac("sha256", secretHash)
          .update(rawBuf)
          .digest("base64");
        okHmac = timingSafeEq(sig, computed);
      }
    }

    if (!okVerifHash && !okHmac) {
      // Don’t leak details
      this.log.warn(`reject webhook: bad signature ip=${safeStr((req as any).ip, 80)}`);
      // IMPORTANT: returning 401 makes provider retry; returning 200 silently drops it.
      // For security, prefer 401 so you notice issues.
      throw new BadRequestException("invalid webhook signature");
    }

    // Parse payload (keep small & safe)
    const payload = req.body ?? {};
    // DO NOT trust payload as “paid”. Always verify transaction server-side if your provider requires.
    // For BNPL you should:
    // 1) write bnpl.event row (idempotent)
    // 2) enqueue outbox for settlement allocator / ledger forwarder
    // 3) return 200 quickly

    // Example minimal extraction (adjust to Flutterwave payload shape you use)
    const eventType = safeStr((payload as any)?.event, 80) || "flutterwave.webhook";
    const providerEventId =
      safeStr((payload as any)?.id, 200) ||
      safeStr((payload as any)?.data?.id, 200) ||
      safeStr(req.headers["x-request-id"], 200) ||
      crypto.randomUUID();

    // TODO (you will wire this):
    // await this.bnpl.ingestProviderWebhook(
    //   { actorType: "system", actorId: "flutterwave", requestId: providerEventId },
    //   {
    //     provider: "flutterwave",
    //     providerEventId,
    //     type: eventType,
    //     payload,
    //   },
    // );

    // respond fast
    return { ok: true };
  }
}
