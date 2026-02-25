export type VendorSettlementSummary = {
  withdrawable: bigint;
  held: bigint;
  nextReleaseAt: string | null;
  fees30d: bigint;     // if available
  netRevenue30d: bigint;
};

export abstract class VendorLedgerAdapter {
  abstract settlement30d(vendorId: string): Promise<VendorSettlementSummary>;
}

export class VendorLedgerAdapterNotImplemented extends VendorLedgerAdapter {
  async settlement30d(): Promise<VendorSettlementSummary> {
    return { withdrawable: 0n, held: 0n, nextReleaseAt: null, fees30d: 0n, netRevenue30d: 0n };
  }
}