import { Module } from "@nestjs/common";
import { VendorDashboardController } from "./vendor-dashboard.controller";
import { VendorDashboardRepo } from "./vendor-dashboard.repo";
import { VendorDashboardService } from "./vendor-dashboard.service";
import { VendorDashboardWorker } from "./vendor-dashboard.worker";

import { VendorOrdersAdapter, VendorOrdersAdapterNotImplemented } from "./adapters/vendor-orders.adapter";
import { VendorLedgerAdapter, VendorLedgerAdapterNotImplemented } from "./adapters/vendor-ledger.adapter";

@Module({
  controllers: [VendorDashboardController],
  providers: [
    VendorDashboardRepo,
    VendorDashboardService,
    VendorDashboardWorker,

    // Adapters: swap these with real implementations later
    { provide: VendorOrdersAdapter, useClass: VendorOrdersAdapterNotImplemented },
    { provide: VendorLedgerAdapter, useClass: VendorLedgerAdapterNotImplemented },
  ],
  exports: [VendorDashboardService],
})
export class VendorDashboardModule {}