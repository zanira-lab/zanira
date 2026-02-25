import type { ReferralQualificationSnapshot } from "./referrals.types";

export abstract class WalletReferralsOrdersAdapter {
  abstract getReferralQualificationSnapshot(
    referredCustomerId: string
  ): Promise<ReferralQualificationSnapshot>;
}
