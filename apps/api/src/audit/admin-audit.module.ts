import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { AdminAuditController } from "./admin-audit.controller";
import { AdminAuditService } from "./admin-audit.service";
import { AdminAuditRepo } from "./admin-audit.repo";

@Module({
  imports: [ConfigModule],
  controllers: [AdminAuditController],
  providers: [AdminAuditService, AdminAuditRepo],
  exports: [AdminAuditService],
})
export class AdminAuditModule {}
