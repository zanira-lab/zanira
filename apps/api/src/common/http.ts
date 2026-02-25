import type { Request } from "express";

export function reqIp(req: Request) {
  // With `app.set("trust proxy", 1)` express req.ip is safe behind proxy.
  const xf = req.header("x-forwarded-for");
  return (xf ? xf.split(",")[0].trim() : req.ip) ?? "";
}

export function reqUa(req: Request) {
  return req.header("user-agent") ?? "";
}

export function getCookie(req: Request, name: string): string | null {
  const anyReq = req as any;
  if (anyReq.cookies && typeof anyReq.cookies[name] === "string") return anyReq.cookies[name];

  const raw = req.header("cookie") ?? "";
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = raw.match(new RegExp(`(?:^|;\\s*)${escaped}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : null;
}
