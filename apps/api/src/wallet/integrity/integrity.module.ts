// apps/api/src/wallet/integrity/integrity.module.ts

import { Module } from "@nestjs/common";
import { IntegrityRepo } from "./integrity.repo";
import { IntegrityService } from "./integrity.service";
import { WalletIntegrityAdminController } from "./wallet.integrity.admin.controller";
import { WalletIntegritySuperAdminController } from "./wallet.integrity.superadmin.controller";
import { WalletDbModule } from "../wallet.db.module";

@Module({
  imports: [WalletDbModule],
  providers: [IntegrityRepo, IntegrityService],
  controllers: [WalletIntegrityAdminController, WalletIntegritySuperAdminController],
  exports: [IntegrityService, IntegrityRepo],
})
export class WalletIntegrityModule {}