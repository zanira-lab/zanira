// apps/api/src/security/security.constants.ts
// apps/api/src/security/security.constants.ts




export const SEC_PUBLIC = Symbol("SEC_PUBLIC");
export const SEC_PERMS = Symbol("SEC_PERMS");
export const SEC_STEPUP = Symbol("SEC_STEPUP");

// Cookie names (override via env if you want)
export const COOKIE_SID_DEFAULT = "zanira.sid";
export const CSRF_HEADER_DEFAULT = "x-csrf-token";
export const SEC_PERMS_MODE = "sec:perms_mode";
