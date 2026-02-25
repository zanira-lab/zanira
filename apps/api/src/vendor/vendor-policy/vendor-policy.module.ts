import { Module } from "@nestjs/common";
import { VendorPolicyRepo } from "./vendor-policy.repo";
import { VendorPolicyService } from "./vendor-policy.service";
import { AdminVendorPolicyController } from "./vendor-policy.controller";

@Module({
  providers: [VendorPolicyRepo, VendorPolicyService],
  controllers: [AdminVendorPolicyController],
  exports: [VendorPolicyService],
})
export class VendorPolicyModule {}