// apps/api/src/security/decorators/stepup.decorator.ts
import { SetMetadata } from "@nestjs/common";
import { SEC_STEPUP } from "../security.constants";

/**
 * Require recent "step-up" (MFA / re-auth) for sensitive routes.
 * ttlSeconds = maximum age allowed since step-up.
 */
export const RequireStepUp = (ttlSeconds = 300) => SetMetadata(SEC_STEPUP, ttlSeconds);
