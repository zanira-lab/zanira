import { Injectable } from "@nestjs/common";
import { VendorPayoutProvider } from "./vendor-payout.provider";

@Injectable()
export class VendorPayoutProviderRegistry {
  private readonly map = new Map<string, VendorPayoutProvider>();

  register(p: VendorPayoutProvider) {
    this.map.set(p.name(), p);
  }

  get(name: string): VendorPayoutProvider {
    return this.map.get(name) ?? this.map.get("stub")!;
  }
}