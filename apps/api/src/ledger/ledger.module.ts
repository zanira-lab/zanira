import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";

import { LedgerController } from "./ledger.controller";
import { LedgerDb } from "./ledger.db";

@Module({
  imports: [ConfigModule],
  controllers: [LedgerController],
  providers: [LedgerDb],
  exports: [LedgerDb],
})
export class LedgerModule {}
