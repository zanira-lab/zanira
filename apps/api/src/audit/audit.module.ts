import { Module } from "@nestjs/common";
import { AuditController } from "./audit.controller";
import { AuditService } from "./audit.service";
import { AuditRepo } from "./audit.repo";
import { AuditExportController } from "./audit.export.controller";
import { AuditExportService } from "./audit.export.service";
import { AuditAlertsService } from "./audit.alerts.service";
import { AuditAlertsController } from "./audit.alerts.controller";
import { AuditAdminGuard } from "./audit.guard";

@Module({
  controllers: [AuditController, AuditExportController, AuditAlertsController],
  providers: [AuditService, AuditRepo, AuditExportService, AuditAlertsService, AuditAdminGuard],
  exports: [AuditService, AuditAlertsService],
})
export class AuditModule {}
