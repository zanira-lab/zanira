// apps/api/src/bnpl/provider/mock.provider.ts
import crypto from "crypto";
import type {
  BnplPaymentsProvider,
  BnplProviderCreateCheckoutInput,
  BnplProviderCreateCheckoutResult,
  BnplProviderVerifyResult,
} from "./bnpl.provider";

/**
 * DEV-ONLY provider:
 * - creates a fake checkout URL
 * - verify returns "captured" if providerEventId contains "ok"
 *
 * In production: replace with real provider implementation.
 */
export class MockBnplProvider implements BnplPaymentsProvider {
  name() {
    return "mock";
  }

  async createCheckout(input: BnplProviderCreateCheckoutInput): Promise<BnplProviderCreateCheckoutResult> {
    const providerRef = "mock_" + crypto.randomBytes(10).toString("hex");
    const checkoutUrl =
      input.returnUrl +
      (input.returnUrl.includes("?") ? "&" : "?") +
      `bnplProvider=mock&providerEventId=${encodeURIComponent(input.providerEventId)}&providerRef=${encodeURIComponent(
        providerRef,
      )}`;
    return { provider: "mock", providerRef, checkoutUrl };
  }

  async verify(providerEventId: string): Promise<BnplProviderVerifyResult> {
    const s = String(providerEventId ?? "");
    if (!s) return { ok: false, status: "failed", providerRef: null };

    // very explicit dev behavior
    if (s.toLowerCase().includes("ok")) {
      return { ok: true, status: "captured", providerRef: `mock_ref_${s}`, raw: { providerEventId: s } };
    }
    if (s.toLowerCase().includes("pending")) {
      return { ok: true, status: "pending", providerRef: `mock_ref_${s}`, raw: { providerEventId: s } };
    }
    return { ok: true, status: "failed", providerRef: `mock_ref_${s}`, raw: { providerEventId: s } };
  }
}