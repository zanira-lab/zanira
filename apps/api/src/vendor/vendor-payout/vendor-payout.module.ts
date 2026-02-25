import { Module, OnModuleInit } from "@nestjs/common";
import { BullModule } from "@nestjs/bullmq";

import { VendorPayoutService } from "./vendor-payout.service";
import { VendorPayoutVendoropsRepo } from "./vendor-payout.repo.vendorops";
import { VendorPayoutLedgerRepo } from "./vendor-payout.repo.ledger";

import { VendorPayoutVendorController } from "./vendor-payout.vendor.controller";
import { VendorPayoutAdminController } from "./vendor-payout.admin.controller";

import { VendorPayoutJobs, VENDOR_PAYOUT_QUEUE } from "./vendor-payout.jobs";
import { VendorPayoutProviderRegistry } from "./vendor-payout.providers.registry";
import { StubPayoutProvider } from "./vendor-payout.providers.stub";

import { VendorPayoutReleaseWorker } from "./vendor-payout.worker.release";
import { VendorPayoutSchedulerWorker } from "./vendor-payout.worker.scheduler";
import { VendorPayoutOutboxWorker } from "./vendor-payout.worker.outbox";

@Module({
  imports: [
    BullModule.registerQueue({ name: VENDOR_PAYOUT_QUEUE }),
  ],
  controllers: [VendorPayoutVendorController, VendorPayoutAdminController],
  providers: [
    VendorPayoutService,
    VendorPayoutVendoropsRepo,
    VendorPayoutLedgerRepo,

    VendorPayoutJobs,
    VendorPayoutProviderRegistry,
    StubPayoutProvider,

    VendorPayoutReleaseWorker,
    VendorPayoutSchedulerWorker,
    VendorPayoutOutboxWorker,
  ],
  exports: [VendorPayoutService],
})
export class VendorPayoutModule implements OnModuleInit {
  constructor(
    private readonly registry: VendorPayoutProviderRegistry,
    private readonly stub: StubPayoutProvider,
  ) {}

  onModuleInit() {
    this.registry.register(this.stub);
  }
}