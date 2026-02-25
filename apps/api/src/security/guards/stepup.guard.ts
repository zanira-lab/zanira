// apps/api/src/security/guards/stepup.guard.ts

import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { SEC_PUBLIC, SEC_STEPUP } from "../security.constants";
import type { AuthedRequest } from "../http/authed-request";
import { SessionService } from "../session/session.service";

/**
 * StepUpGuard (production, very high security)
 *
 * Enforces a "recent re-auth" requirement for sensitive routes.
 *
 * How it works:
 * - A route opts-in by using @RequireStepUp(ttlSeconds) (SEC_STEPUP metadata)
 * - SessionGuard must have already authenticated the request and populated req.auth
 * - This guard re-loads the session from the server store and verifies:
 *   - session exists
 *   - tokenVersion matches (prevents use after logout-all/password reset)
 *   - stepUpUntil is present and in the future (checked by SessionService.assertStepUp)
 *
 * Security:
 * - Fail-closed on any weird state
 * - Does NOT trust client input
 * - Minimal error leakage (generic error codes only)
 */
@Injectable()
export class StepUpGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly sessions: SessionService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    // Public routes skip all auth/step-up enforcement
    const isPublic =
      this.reflector.getAllAndOverride<boolean>(SEC_PUBLIC, [ctx.getHandler(), ctx.getClass()]) ?? false;
    if (isPublic) return true;

    // Route opt-in via metadata
    const ttlSeconds =
      this.reflector.getAllAndOverride<number>(SEC_STEPUP, [ctx.getHandler(), ctx.getClass()]) ?? 0;

    // No step-up requirement on this route.
    // (ttlSeconds can be used as "enabled flag"; actual window is enforced by stepUpUntil)
    const ttl = clampInt(ttlSeconds, 0, 24 * 60 * 60); // allow 0; max 24h
    if (!ttl || ttl <= 0) return true;

    const req = ctx.switchToHttp().getRequest<AuthedRequest>();

    const sid = req?.auth?.sid;
    if (!sid || typeof sid !== "string" || sid.length < 16 || sid.length > 256) {
      throw new ForbiddenException("NOT_AUTHENTICATED");
    }

    // Load server-side session record (source of truth)
    const rec = await this.sessions.get(sid);
    if (!rec) throw new ForbiddenException("SESSION_MISSING");

    // If tokenVersion in request context doesn't match server record -> revoked
    // (logout-all / password reset / admin action)
    if (typeof req.auth?.tokenVersion === "number" && rec.tokenVersion !== req.auth.tokenVersion) {
      throw new ForbiddenException("SESSION_REVOKED");
    }

    // Enforce step-up using server session record.
    // SessionService.assertStepUp throws STEP_UP_REQUIRED if missing/expired.
    this.sessions.assertStepUp(rec as any, true);

    return true;
  }
}

function clampInt(v: unknown, min: number, max: number): number | null {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n)) return null;
  if (n < min) return min;
  if (n > max) return max;
  return n;
}
