// apps/api/src/admin/admin-provision/admin-provision.module.ts
import { Module } from "@nestjs/common";
import { AdminProvisionController } from "./admin-provision.controller";
import { AdminProvisionService } from "./admin-provision.service";
import { AdminProvisionRepo } from "./admin-provision.repo";

@Module({
  controllers: [AdminProvisionController],
  providers: [AdminProvisionService, AdminProvisionRepo],
})
export class AdminProvisionModule {}
