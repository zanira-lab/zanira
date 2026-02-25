import { Module } from "@nestjs/common";
import { VendorPolicyModule } from "../vendor-policy/vendor-policy.module";
import { VendorStatusModule } from "../vendor-status/vendor-status.module";
import { VendorAppealsRepo } from "./vendor-appeals.repo";
import { VendorAppealsService } from "./vendor-appeals.service";
import { VendorAppealsController, AdminVendorAppealsController } from "./vendor-appeals.controller";

@Module({
  imports: [VendorPolicyModule, VendorStatusModule],
  providers: [VendorAppealsRepo, VendorAppealsService],
  controllers: [VendorAppealsController, AdminVendorAppealsController],
})
export class VendorAppealsModule {}