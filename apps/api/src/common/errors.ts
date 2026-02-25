// Central place for *public* error codes (no internal leakage).
export type AppErrorCode =
  | "BAD_INPUT"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "RATE_LIMITED"
  | "CONFLICT"
  | "INTERNAL";

export function publicError(code: AppErrorCode, message?: string) {
  // message is optional and should be generic; avoid secrets.
  return { ok: false as const, error: code, message: message ?? undefined };
}
