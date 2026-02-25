import { Injectable, Logger } from "@nestjs/common";
import { Inject } from "@nestjs/common";
import type { Pool } from "pg";
import crypto from "crypto";

import { DB_WALLET } from "../../db/db.tokens";

function safeStr(v: unknown, max: number) {
  const s = String(v ?? "").trim();
  if (!s) return "";
  return s.length > max ? s.slice(0, max) : s;
}

@Injectable()
export class WalletWebhookService {
  private readonly log = new Logger("WalletWebhookService");

  constructor(@Inject(DB_WALLET) private readonly db: Pool) {}

  // TODO: replace with per-provider verification (HMAC/ED25519/etc.)
  private verifySignature(input: {
    provider: string;
    rawBody: string;
    headers: Record<string, string>;
  }): { verified: boolean; err?: string } {
    // Example: HMAC SHA256 with header x-signature
    const provider = input.provider.toUpperCase();

    if (provider === "TEST") {
      // Allow in dev
      return { verified: true };
    }

    const sig = input.headers["x-signature"] ?? "";
    const secret = process.env.WALLET_WEBHOOK_SECRET ?? "";
    if (!secret) return { verified: false, err: "missing secret" };
    if (!sig) return { verified: false, err: "missing signature" };

    const mac = crypto.createHmac("sha256", secret).update(input.rawBody).digest("hex");
    const ok = crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(sig));
    return ok ? { verified: true } : { verified: false, err: "bad signature" };
  }

  async handleProviderWebhook(input: {
    headers: Record<string, string>;
    payload: unknown;
    ip: string;
    ua: string;
  }): Promise<{ status: string }> {
    // Minimal normalized extraction (provider-specific adapters are better)
    const provider = safeStr(input.headers["x-provider"] ?? "TEST", 40).toUpperCase();

    // You want *stable* event id from provider. For TEST you can pass x-event-id or compute hash.
    const payloadJson = input.payload ?? {};
    const rawBody = JSON.stringify(payloadJson);

    const eventId =
      safeStr(input.headers["x-event-id"], 140) ||
      crypto.createHash("sha256").update(rawBody).digest("hex").slice(0, 40);

    const eventType = safeStr((payloadJson as any)?.type ?? "unknown", 140);

    // normalized fields (customize per provider)
    const ownerId = safeStr((payloadJson as any)?.ownerId ?? (payloadJson as any)?.customerId ?? "", 80);
    const amountMinorRaw = (payloadJson as any)?.amountMinor ?? (payloadJson as any)?.amount_minor ?? null;
    const amountMinor = amountMinorRaw == null ? null : BigInt(String(amountMinorRaw));
    const externalRef = safeStr((payloadJson as any)?.externalRef ?? (payloadJson as any)?.reference ?? "", 200);

    const verifiedRes = this.verifySignature({
      provider,
      rawBody,
      headers: Object.fromEntries(Object.entries(input.headers).map(([k, v]) => [k.toLowerCase(), String(v)])),
    });

    // Upsert provider event (raw + normalized)
    const headersJson = {
      ip: safeStr(input.ip, 80),
      ua: safeStr(input.ua, 200),
      ...Object.fromEntries(Object.entries(input.headers).map(([k, v]) => [k.toLowerCase(), String(v)])),
    };

    const upsertQ = `
      select wallet.upsert_provider_event(
        $1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8,$9,$10
      ) as id
    `;
    await this.db.query(upsertQ, [
      provider,
      eventId,
      eventType,
      verifiedRes.verified,
      verifiedRes.err ?? "",
      JSON.stringify(headersJson),
      JSON.stringify(payloadJson),
      ownerId,
      amountMinor == null ? null : amountMinor.toString(),
      externalRef,
    ]);

    if (!verifiedRes.verified) {
      this.log.warn(`Webhook not verified provider=${provider} eventId=${eventId} err=${verifiedRes.err}`);
      return { status: "FAILED_NOT_VERIFIED" };
    }

    // Confirm credit (idempotent by provider_event status)
    try {
      const confirmQ = `select app.post_wallet_topup_confirm_from_event($1,$2) as txn_id`;
      const r = await this.db.query(confirmQ, [provider, eventId]);
      const txnId = String(r.rows?.[0]?.txn_id ?? "");
      this.log.log(`Topup confirmed provider=${provider} eventId=${eventId} txn=${txnId}`);
      return { status: "PROCESSED" };
    } catch (e: any) {
      this.log.error(`Confirm failed provider=${provider} eventId=${eventId}: ${e?.message ?? e}`);
      // provider_event row already exists; you can also update status to FAILED here if you want,
      // but the SQL confirm function marks FAILED for not-verified only. For other failures,
      // let ops retry by re-sending event.
      return { status: "FAILED_CONFIRM" };
    }
  }
}