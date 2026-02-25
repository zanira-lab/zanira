// apps/api/src/security/http/ip.ts
import type { AuthedRequest } from "./authed-request";

export function reqIp(req: AuthedRequest): string {
  const xf = (req as any).header?.("x-forwarded-for") ?? (req as any).headers?.["x-forwarded-for"];
  const raw = typeof xf === "string" ? xf.split(",")[0].trim() : "";
  const ip = raw || (req as any).ip || "";
  return String(ip);
}

export function reqUa(req: AuthedRequest): string {
  const ua = (req as any).header?.("user-agent") ?? (req as any).headers?.["user-agent"] ?? "";
  return String(ua);
}
