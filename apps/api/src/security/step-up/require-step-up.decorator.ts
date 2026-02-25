// apps/api/src/security/step-up/require-step-up.decorator.ts
import { SetMetadata } from "@nestjs/common";
import { SEC_STEP_UP, type StepUpScope } from "./step-up.constants";

export const RequireStepUp = (scope: StepUpScope) => SetMetadata(SEC_STEP_UP, scope);
