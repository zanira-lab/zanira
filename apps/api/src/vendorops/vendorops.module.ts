// apps/api/src/vendorops/vendorops.module.ts
import { Module } from "@nestjs/common";
import { VendorOpsRepo } from "./vendorops.repo";
import { VendorOpsService } from "./vendorops.service";
import { VendorMeController } from "./vendorops.vendor.controller";
import { AdminVendorOpsController } from "./admin.vendorops.controller";

@Module({
  controllers: [VendorMeController, AdminVendorOpsController],
  providers: [VendorOpsRepo, VendorOpsService],
  exports: [VendorOpsService],
})
export class VendorOpsModule {}