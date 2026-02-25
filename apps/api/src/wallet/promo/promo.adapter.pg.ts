import { Inject, Injectable, Logger } from "@nestjs/common";
import type { Pool } from "pg";

import { DB_WALLET } from "../../db/db.tokens";
import { WalletPromoOrdersAdapter } from "./promo.adapter";

@Injectable()
export class WalletPromoOrdersAdapterPg extends WalletPromoOrdersAdapter {
  private readonly log = new Logger("WalletPromoOrdersAdapterPg");

  constructor(@Inject(DB_WALLET) private readonly db: Pool) {
    super();
  }

  /**
   * Returns true ONLY if customer has zero prior successful orders.
   * Fail-closed: if query errors, return false.
   */
  override async isFirstOrder(customerId: string): Promise<boolean> {
    if (!customerId || typeof customerId !== "string") {
      return false;
    }

    try {
      // ⚠️ Adjust table name if your orders table differs
      const q = await this.db.query(
        `
        select 1
        from wallet.orders
        where customer_id = $1
          and status in ('PAID','COMPLETED','FULFILLED')
        limit 1
        `,
        [customerId],
      );

      // If any prior successful order exists → NOT first order
      return (q.rowCount ?? 0) === 0;
    } catch (err) {
      // Fail closed for safety (promo should not apply if uncertain)
      this.log.error("isFirstOrder check failed", err as any);
      return false;
    }
  }
}