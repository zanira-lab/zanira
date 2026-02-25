// apps/api/src/health/health.module.ts
import { Module } from "@nestjs/common";
import { HealthController } from "./health.controller";
import { HealthService } from "./health.service";
import { HealthBnpl } from "./health.bnpl";

@Module({
  controllers: [HealthController],
  providers: [HealthService, HealthBnpl],
  exports: [HealthService, HealthBnpl],
})
export class HealthModule {}
