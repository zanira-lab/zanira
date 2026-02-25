import { Module } from "@nestjs/common";
import { VendorKycAdminController } from "./vendor-kyc.admin.controller";
import { VendorKycAdminAssetsController } from "./vendor-kyc.admin.assets.controller";
import { VendorKycAdminService } from "./vendor-kyc.admin.service";
import { VendorKycAdminRepo } from "./vendor-kyc.admin.repo";
import { VendorKycStorage } from "../../vendor-kyc/vendor-kyc.storage";

@Module({
  controllers: [VendorKycAdminController, VendorKycAdminAssetsController],
  providers: [VendorKycAdminService, VendorKycAdminRepo, VendorKycStorage],
})
export class VendorKycAdminModule {}
