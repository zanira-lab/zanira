import { Module } from "@nestjs/common";
import { VendorPolicyModule } from "../vendor-policy/vendor-policy.module";
import { VendorStatusModule } from "../vendor-status/vendor-status.module";
import { VendorRiskRepo } from "./vendor-risk.repo";
import { VendorRiskService } from "./vendor-risk.service";
import { AdminVendorRiskController } from "./vendor-risk.controller";
import { VendorRiskWorker } from "./vendor-risk.worker";

@Module({
  imports: [VendorPolicyModule, VendorStatusModule],
  providers: [VendorRiskRepo, VendorRiskService, VendorRiskWorker],
  controllers: [AdminVendorRiskController],
  exports: [VendorRiskService],
})
export class VendorRiskModule {}