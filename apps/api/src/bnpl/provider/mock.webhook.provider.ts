// apps/api/src/bnpl/provider/mock.webhook.provider.ts
import crypto from "crypto";
import type { BnplWebhookProvider, ProviderWebhookParseResult } from "./bnpl.webhook";

function safeStr(v: unknown, max: number) {
  const s = String(v ?? "").trim();
  if (!s) return "";
  return s.length > max ? s.slice(0, max) : s;
}
function timingSafeEq(a: string, b: string) {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

/**
 * DEV webhook provider.
 * Header: x-mock-signature must equal SHA256(rawBody + secret).
 */
export class MockWebhookProvider implements BnplWebhookProvider {
  name() {
    return "mock";
  }

  verifySignature(args: { rawBody: Buffer; headers: Record<string, any> }): boolean {
    const secret = String(process.env.BNPL_MOCK_WEBHOOK_SECRET ?? "");
    if (!secret) return false;

    const got = safeStr(args.headers["x-mock-signature"], 200);
    if (!got) return false;

    const want = crypto.createHash("sha256").update(args.rawBody).update(secret).digest("hex");
    return timingSafeEq(got, want);
  }

  parseWebhook(args: { rawBody: Buffer }): ProviderWebhookParseResult {
    const j = JSON.parse(args.rawBody.toString("utf8") || "{}");

    const providerEventId = safeStr(j.providerEventId ?? j.eventId ?? j.id, 220);
    if (!providerEventId) throw new Error("missing providerEventId");

    const statusRaw = safeStr(j.status, 40).toLowerCase();
    const status: ProviderWebhookParseResult["status"] =
      statusRaw === "captured" || statusRaw === "success"
        ? "captured"
        : statusRaw === "failed" || statusRaw === "error"
          ? "failed"
          : "pending";

    return {
      providerEventId,
      provider: "mock",
      providerRef: safeStr(j.providerRef ?? j.reference ?? null, 200) || null,
      status,
      currency: safeStr(j.currency ?? null, 3) || null,
      amountCents: typeof j.amountCents === "number" ? Math.trunc(j.amountCents) : null,
      raw: j,
    };
  }
}