// apps/api/src/wallet/promo/promo.module.ts
import { Module } from "@nestjs/common";

import { WalletDbModule } from "../wallet.db.module";

import { WalletPromoRepo } from "./promo.repo";
import { WalletPromoService } from "./promo.service";
import { WalletPromoCustomerController } from "./promo.customer.controller";

import { WalletPromoOrdersAdapter } from "./promo.adapter";
import { WalletPromoOrdersAdapterPg } from "./promo.adapter.pg";

@Module({
  imports: [WalletDbModule], // ✅ makes DB_WALLET available for WalletPromoRepo
  controllers: [WalletPromoCustomerController],
  providers: [
    WalletPromoRepo,
    WalletPromoService,

    // ✅ bind abstract adapter -> concrete implementation
    { provide: WalletPromoOrdersAdapter, useClass: WalletPromoOrdersAdapterPg },
  ],
  exports: [WalletPromoRepo, WalletPromoService, WalletPromoOrdersAdapter],
})
export class WalletPromoModule {}