import { Module } from "@nestjs/common";
import { AdminVendorsController } from "./vendor-admin.controller";
import { VendorStatusRepo } from "../vendor-status/vendor-status.repo";

@Module({
  providers: [VendorStatusRepo],
  controllers: [AdminVendorsController],
})
export class VendorAdminModule {}