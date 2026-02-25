// apps/api/src/wallet/debts/debts.module.ts
import { Module } from "@nestjs/common";

import { DebtsRepo } from "./debts.repo";
import { DebtsService } from "./debts.service";
import { WalletDbModule } from "../wallet.db.module";
import { WalletDebtsCustomerController } from "./wallet.debts.customer.controller";
import { WalletDebtsAdminController } from "./wallet.debts.admin.controller";

@Module({
  imports: [WalletDbModule], 
  controllers: [WalletDebtsCustomerController, WalletDebtsAdminController],
  providers: [DebtsRepo, DebtsService],
  exports: [DebtsService, DebtsRepo],
})
export class WalletDebtsModule {}