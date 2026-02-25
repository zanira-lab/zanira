// apps/api/src/security/decorators/require-stepup.decorator.ts
import { SetMetadata } from "@nestjs/common";
import { SEC_STEPUP } from "../security.constants";

/** Require recent step-up (MFA re-check) within ttlSeconds */
export const RequireStepUp = (ttlSeconds: number) => SetMetadata(SEC_STEPUP, ttlSeconds);
