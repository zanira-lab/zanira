import { Module } from "@nestjs/common";

import { WalletDbModule } from "../wallet.db.module";
import { WalletReferralsRepo } from "./referrals.repo";
import { WalletReferralsService } from "./referrals.service";
import { WalletReferralsJob } from "./referrals.job";
import { WalletReferralsInternalController } from "./referrals.internal.controller";

import { WalletReferralsOrdersAdapterPg } from "./referrals.adapter.pg";
import { WalletReferralsOrdersAdapter } from "./referrals.adapter";

@Module({
  imports: [WalletDbModule],
  controllers: [WalletReferralsInternalController],
  providers: [
    WalletReferralsRepo,
    WalletReferralsService,
    WalletReferralsJob,
    { provide: WalletReferralsOrdersAdapter, useClass: WalletReferralsOrdersAdapterPg },
  ],
  exports: [
    WalletReferralsRepo,
    WalletReferralsService,
    WalletReferralsJob,
    WalletReferralsOrdersAdapter,
  ],
})
export class WalletReferralsModule {}