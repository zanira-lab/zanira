// apps/api/src/security/guards/session.guard.ts
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import type { Response } from "express";
import { Reflector } from "@nestjs/core";
import { SEC_PUBLIC } from "../security.constants";
import type { AuthedRequest } from "../http/authed-request";
import { reqIp, reqUa } from "../http/ip";
import { SessionService } from "../session/session.service";

/**
 * Production-ready, very-high-security SessionGuard
 *
 * ✅ Skips @Public routes
 * ✅ Reads SID cookie safely (cookie-parser first, fallback header parse)
 * ✅ Validates session on server (source of truth) using validateAndTouch():
 *    - session exists
 *    - hard expiry (absolute cap)
 *    - inactivity timeout (auto logout)
 *    - optional UA/IP binding
 *    - refresh-family compromise (reuse detection kills the session)
 * ✅ Touches session (sliding idle window only)
 * ✅ Attaches req.auth for downstream guards (RBAC/Permissions/ABAC/Step-up/Gates)
 *
 * SECURITY NOTE:
 * - Fail closed, minimal leakage
 * - Clears sid cookie on failure to prevent loops
 *
 * IMPORTANT:
 * - Do NOT put business posture checks here (email/phone/KYC/MFA/status).
 *   Those belong in AccountGatesGuard via decorators/policies.
 */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionService,
  ) {}

  // -----------------------
  // Cookie helpers
  // -----------------------
  private sidCookieName(): string {
    return process.env.COOKIE_NAME?.trim() || "zanira.sid";
  }

  private getCookie(req: any, name: string): string | null {
    const n = String(name ?? "").trim();
    if (!n) return null;

    // cookie-parser (preferred)
    if (req?.cookies && typeof req.cookies[n] === "string") return req.cookies[n];

    // fallback parse (no dependency on cookie-parser)
    const raw = req?.header?.("cookie") ?? req?.headers?.cookie ?? "";
    if (!raw || typeof raw !== "string") return null;

    const escaped = n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const m = raw.match(new RegExp(`(?:^|;\\s*)${escaped}=([^;]*)`));
    return m ? decodeURIComponent(m[1]) : null;
  }

  private clearSid(res: Response) {
    // best-effort cleanup; match your cookie settings elsewhere
    res.clearCookie(this.sidCookieName(), { path: "/" });
  }

  // -----------------------
  // Guard entry
  // -----------------------
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(SEC_PUBLIC, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (isPublic) return true;

    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const res = ctx.switchToHttp().getResponse<Response>();

    const sid = this.getCookie(req as any, this.sidCookieName());
    if (!sid || typeof sid !== "string" || sid.length < 8 || sid.length > 256) {
      this.clearSid(res);
      throw new UnauthorizedException("NO_SESSION");
    }

    const v = await this.sessions.validateAndTouch({
      sid,
      ip: reqIp(req),
      ua: reqUa(req),
    });

    if (!v.ok) {
      this.clearSid(res);
      // Do NOT leak internal reason codes here
      throw new UnauthorizedException("INVALID_SESSION");
    }

    // Attach auth context (trusted only because it came from server-side session store)
    req.auth = {
      sid: v.session.sid,
      userId: v.session.userId,
      userType: v.session.userType,
      tokenVersion: v.session.tokenVersion,
    };

    return true;
  }
}
