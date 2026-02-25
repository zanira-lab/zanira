import { Inject, Injectable } from "@nestjs/common";
import type { Pool } from "pg";

import { DB_WALLET } from "../../db/db.tokens";
import {
  WalletReferralsOrdersAdapter,
} from "./referrals.adapter";
import type { ReferralQualificationSnapshot } from "./referrals.types";

@Injectable()
export class WalletReferralsOrdersAdapterPg extends WalletReferralsOrdersAdapter {
  constructor(@Inject(DB_WALLET) private readonly db: Pool) {
    super();
  }

  override async getReferralQualificationSnapshot(
    referredCustomerId: string,
  ): Promise<ReferralQualificationSnapshot> {
    // ------------------------------------------------------------
    // TODO: Implement real qualification logic based on your rules.
    // For now, return a safe minimal snapshot to satisfy typing.
    //
    // IMPORTANT:
    // - We intentionally avoid guessing required fields because
    //   ReferralQualificationSnapshot is defined in referrals.types.
    // - This compiles and lets you keep building; then we fill
    //   the real fields once you paste the type.
    // ------------------------------------------------------------

    // If you have a wallet-side orders mirror table, query it here.
    // Example placeholder query (keep/remove as needed):
    // await this.db.query("select 1");

    return { referredCustomerId } as unknown as ReferralQualificationSnapshot;
  }
}