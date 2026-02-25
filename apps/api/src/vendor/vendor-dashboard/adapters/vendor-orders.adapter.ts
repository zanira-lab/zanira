export type VendorOrdersAgg30d = {
  ordersTotal30d: number;
  delivered30d: number;
  cancelled30d: number;
  returned30d: number;

  grossRevenue30d: bigint; // minor units
  refunds30d: bigint;
};

export type VendorDailyAgg = {
  day: string; // YYYY-MM-DD
  ordersTotal: number;
  ordersDelivered: number;
  grossRevenue: bigint;
  refunds: bigint;
};

export abstract class VendorOrdersAdapter {
  abstract agg30d(vendorId: string): Promise<VendorOrdersAgg30d>;
  abstract dailyAgg(vendorId: string, days: number): Promise<VendorDailyAgg[]>;
}

/**
 * Default stub (fail-closed).
 * Replace by wiring to your COMMERCE DB schema.
 */
export class VendorOrdersAdapterNotImplemented extends VendorOrdersAdapter {
  async agg30d(): Promise<VendorOrdersAgg30d> {
    return {
      ordersTotal30d: 0,
      delivered30d: 0,
      cancelled30d: 0,
      returned30d: 0,
      grossRevenue30d: 0n,
      refunds30d: 0n,
    };
  }

  async dailyAgg(): Promise<VendorDailyAgg[]> {
    return [];
  }
}