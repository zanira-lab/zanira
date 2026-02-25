// apps/api/src/security/step-up/step-up.constants.ts
export const SEC_STEP_UP = "SEC_STEP_UP";

export type StepUpScope =
  | "ADMIN_SENSITIVE"
  | "VENDOR_SENSITIVE";

export type StepUpMethod = "totp" | "sms";
