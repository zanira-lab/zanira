// apps/api/src/wallet/wallet.module.ts
import { Module } from "@nestjs/common";

import { WalletDbModule } from "./wallet.db.module";

import { WalletRepo } from "./wallet.repo";
import { WalletService } from "./wallet.service";
import {
  WalletOrdersAdapter,
  WalletOrdersAdapterNotImplemented,
} from "./adapters/wallet.orders.adapter";

import { WalletCustomerController } from "./wallet.customer.controller";
import { WalletAdminController } from "./wallet.admin.controller";
import { WalletProviderController } from "./wallet.provider.controller";

import { WalletReferralsModule } from "./referrals/referrals.module";
import { WalletPromoModule } from "./promo/promo.module";

import { WalletRewardsService } from "./rewards/wallet.rewards.service";
import { WalletRewardsInternalController } from "./rewards/wallet.rewards.internal.controller";
import { InternalAuthGuard } from "./rewards/internal-auth.guard";
import { WalletRewardsJob } from "./rewards/wallet.rewards.job";

import { WalletDebtsModule } from "./debts/debts.module";

// ✅ GAP 3 — Integrity/Reconciliation Views module
import { WalletIntegrityModule } from "./integrity/integrity.module";

@Module({
  imports: [
    WalletDbModule,
    WalletReferralsModule,
    WalletPromoModule,
    WalletDebtsModule,
    WalletIntegrityModule, // ✅ add it here
  ],
  controllers: [
    WalletCustomerController,
    WalletAdminController,
    WalletProviderController,
    WalletRewardsInternalController,
    // ✅ debts controllers live inside WalletDebtsModule
    // ✅ integrity controller lives inside WalletIntegrityModule
  ],
  providers: [
    WalletRepo,
    WalletService,
    WalletRewardsService,
    InternalAuthGuard,
    WalletRewardsJob,

    { provide: WalletOrdersAdapter, useClass: WalletOrdersAdapterNotImplemented },
  ],
  exports: [WalletDbModule, WalletService, WalletRepo, WalletOrdersAdapter],
})
export class WalletModule {}