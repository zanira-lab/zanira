

import { CanActivate, ExecutionContext, Injectable } from "@nestjs/common";
import type { AuthedRequest } from "../http/authed-request";

@Injectable()
export class DevAuthGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();

    const isProd = (process.env.NODE_ENV ?? "").toLowerCase() === "production";
    if (isProd) return true; // never bypass in prod

    const expected = String(process.env.DEV_AUTH_TOKEN ?? "").trim();
    if (!expected) return true;

    const header = String(req.headers["x-dev-auth"] ?? "").trim();
    if (!header || header !== expected) return true;

    const userId = String(process.env.DEV_AUTH_USER_ID ?? "dev-admin").trim();
    const userType = (String(process.env.DEV_AUTH_USER_TYPE ?? "admin").trim() as any) || "admin";
    const tokenVersion = Number(process.env.DEV_AUTH_TOKEN_VERSION ?? 1);

    req.auth = {
      sid: "dev",
      userId,
      userType,
      tokenVersion: Number.isFinite(tokenVersion) ? tokenVersion : 1,
    };

    (req as any).user = {
      id: userId,
      userId,
      userType,
      tokenVersion: req.auth.tokenVersion,
    };

    // ✅ If dev header matches, we explicitly allow the request to proceed
    return true;
  }
}
