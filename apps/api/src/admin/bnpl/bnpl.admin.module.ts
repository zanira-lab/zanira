import { Module } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { BnplModule } from "../../bnpl/bnpl.module";
import { AdminOnlyGuard } from "./admin-only.guard";
import { BnplAdminController } from "./bnpl.admin.controller";
import { BnplAdminLoansController } from "./bnpl.admin.loans.controller";
import { BnplAdminPlanController } from "./bnpl.admin.plan.controller";

import { ScopeGuard } from "../../security/rbac/scope.guard";

@Module({
  imports: [BnplModule],
  controllers: [BnplAdminController, BnplAdminLoansController, BnplAdminPlanController,],
  providers: [AdminOnlyGuard,  ScopeGuard, Reflector],
})
export class BnplAdminModule {}




