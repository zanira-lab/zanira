// apps/api/src/bnpl/payments/bnpl.payments.webhook.service.ts
import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  UnauthorizedException,
} from "@nestjs/common";
import type { Request } from "express";

import type { AuditCtx } from "../bnpl.repo";
import { BnplRepo } from "../bnpl.repo";
import type { BnplWebhookProvider } from "../provider/bnpl.webhook";

function safeStr(v: unknown, max: number) {
  const s = String(v ?? "").trim();
  if (!s) return "";
  return s.length > max ? s.slice(0, max) : s;
}

/**
 * BNPL Payments Webhook Service (production-ready)
 *
 * ✅ Raw-body signature verification (req.rawBody)
 * ✅ Idempotent finalize by providerEventId
 * ✅ Row lock (FOR UPDATE) to prevent double-capture
 * ✅ Does NOT leak signature/verification internals
 *
 * IMPORTANT DI NOTE:
 * - BnplWebhookProvider is an interface => Nest cannot inject it by type
 * - We MUST inject via a token that your module provides (string token)
 *   Your BnplModule currently provides:  { provide: "BnplWebhookProvider", ... }
 */
@Injectable()
export class BnplPaymentsWebhookService {
  private readonly log = new Logger(BnplPaymentsWebhookService.name);

  constructor(
    private readonly repo: BnplRepo,

    // ✅ FIX: inject by token (prevents "dependency at index [1] undefined")
    @Inject("BnplWebhookProvider")
    private readonly provider: BnplWebhookProvider,
  ) {}

  /**
   * Finalizes payment status idempotently:
   * - verify signature
   * - parse webhook
   * - lock payment row (by providerEventId)
   * - update payment status
   * - enqueue settlement outbox event (optional but recommended)
   */
  async handleWebhook(req: Request): Promise<{ ok: true }> {
    const rawBody: Buffer | undefined = (req as any).rawBody;

    if (!rawBody || !Buffer.isBuffer(rawBody)) {
      // If this happens, your Nest app isn't configured to keep raw body.
      this.log.error("missing rawBody; cannot verify webhook signature");
      throw new BadRequestException("rawBody missing");
    }

    const headers = (req.headers ?? {}) as Record<string, any>;

    // 1) signature verify (reject fast)
    const sigOk = await Promise.resolve(this.provider.verifySignature({ rawBody, headers }));
    if (!sigOk) {
      this.log.warn("webhook signature invalid");
      throw new UnauthorizedException("invalid signature");
    }

    // 2) parse event
    const ev = await Promise.resolve(this.provider.parseWebhook({ rawBody, headers }));

    // Minimal audit context (system actor)
    const audit: AuditCtx = {
      actorType: "system",
      actorId: "bnpl_webhook",
      requestId: safeStr(req.headers["x-request-id"], 128) || undefined,
      ip:
        safeStr(req.headers["x-forwarded-for"], 256).split(",")[0]?.trim() ||
        safeStr((req as any).ip, 64) ||
        safeStr(req.socket?.remoteAddress, 64) ||
        undefined,
      ua: safeStr(req.headers["user-agent"], 256) || undefined,
    };

    // 3) tx: lock payment row and apply status
    await (this.repo as any).withAuditTx(audit, async (c: any) => {
      const providerEventId = safeStr(ev?.providerEventId, 220);
      if (!providerEventId) {
        this.log.warn("webhook missing providerEventId");
        throw new BadRequestException("invalid webhook payload");
      }

      // Payment is created by /customer/bnpl/payments/init
      const pay = await (this.repo as any).getPaymentByProviderEventIdForUpdateTx(c, providerEventId);

      if (!pay) {
        // In production we ACK unknown events to stop retries, but log it.
        this.log.warn(`unknown providerEventId=${providerEventId}`);
        return;
      }

      const incomingStatus = String(ev?.status ?? "").toLowerCase();
      const currentStatus = String(pay.status ?? "").toLowerCase();

      // Idempotent: if already final, do nothing
      if (currentStatus === "captured" && incomingStatus === "captured") return;
      if (currentStatus === "failed" && incomingStatus === "failed") return;

      const providerRef = ev?.providerRef ? safeStr(ev.providerRef, 200) : null;

      if (incomingStatus === "captured") {
        await (this.repo as any).markPaymentCapturedTx(c, {
          paymentId: pay.id,
          providerRef,
          metaPatch: {
            webhook: {
              at: new Date().toISOString(),
              raw: ev?.raw ?? null,
            },
          },
        });

        // Optional outbox -> settlement/allocations
        if (typeof (this.repo as any).enqueuePaymentCapturedEventTx === "function") {
          await (this.repo as any).enqueuePaymentCapturedEventTx(c, {
            providerEventId,
            paymentId: pay.id,
            loanId: pay.loanId,
            customerId: pay.customerId,
            provider: pay.provider,
            providerRef,
          });
        }

        this.log.log(`captured paymentId=${pay.id} providerEventId=${providerEventId}`);
        return;
      }

      if (incomingStatus === "failed") {
        await (this.repo as any).markPaymentFailedTx(c, {
          paymentId: pay.id,
          providerRef,
          metaPatch: {
            webhook: {
              at: new Date().toISOString(),
              raw: ev?.raw ?? null,
            },
          },
        });

        this.log.warn(`failed paymentId=${pay.id} providerEventId=${providerEventId}`);
        return;
      }

      // pending/unknown => store provider_ref for traceability only (best effort)
      await c.query(
        `update bnpl.payment
           set provider_ref = coalesce($2, provider_ref)
         where id = $1::uuid`,
        [pay.id, providerRef],
      );
    });

    return { ok: true };
  }
}