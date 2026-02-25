import { VendorPayoutProvider, type PayoutRequest, type PayoutResult } from "./vendor-payout.provider";

export class StubPayoutProvider extends VendorPayoutProvider {
  name() { return "stub"; }

  async send(req: PayoutRequest): Promise<PayoutResult> {
    // simulate success (prod: replace with real provider)
    return { ok: true, providerRef: `stub_${req.payoutId}` };
  }
}