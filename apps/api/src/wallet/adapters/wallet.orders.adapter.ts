import { Injectable, NotImplementedException } from "@nestjs/common";

export type OrderCashbackStatus =
  | "DELIVERED"
  | "RETURNED"
  | "CANCELLED"
  | "REFUNDED"
  | "UNKNOWN";

export type OrderCashbackSnapshot = {
  orderId: string;
  customerId: string;
  status: OrderCashbackStatus;
  deliveredAt: string | null; // ISO
  returnedAt: string | null; // ISO
};

/**
 * Adapter interface to your Commerce/Orders domain.
 *
 * The cashback job uses this to re-check eligibility at grant time.
 * Implement it using your existing orders DB/service.
 */
export abstract class WalletOrdersAdapter {
  abstract getOrderCashbackSnapshot(orderId: string): Promise<OrderCashbackSnapshot>;
}

/**
 * Safe default implementation.
 * Replace this provider in WalletModule with a real adapter.
 */
@Injectable()
export class WalletOrdersAdapterNotImplemented extends WalletOrdersAdapter {
  async getOrderCashbackSnapshot(): Promise<OrderCashbackSnapshot> {
    throw new NotImplementedException(
      "WalletOrdersAdapter not wired. Provide an implementation to enable cashback job.",
    );
  }
}
