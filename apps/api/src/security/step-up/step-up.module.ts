
// apps/api/src/security/step-up/step-up.module.ts
import { Module } from "@nestjs/common";
import { StepUpController } from "./step-up.controller";
import { StepUpService } from "./step-up.service";
//import { StepUpGuard } from "./step-up.guard";
// StepUpService depends on: IamRepo + MfaService
// Those live in AuthModule, so StepUpModule must import it.
import { AuthModule } from "../../auth/auth.module";

@Module({
  imports: [AuthModule],
  controllers: [StepUpController],
  providers: [StepUpService],
  exports: [StepUpService],
})
export class StepUpModule {}
