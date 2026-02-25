import { Module } from "@nestjs/common";
import { VendorStatusRepo } from "./vendor-status.repo";
import { VendorStatusService } from "./vendor-status.service";
import { AdminVendorStatusController } from "./vendor-status.controller";

@Module({
  providers: [VendorStatusRepo, VendorStatusService],
  controllers: [AdminVendorStatusController],
  exports: [VendorStatusService],
})
export class VendorStatusModule {}