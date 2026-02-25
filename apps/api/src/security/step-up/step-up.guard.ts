// apps/api/src/security/step-up/step-up.guard.ts
import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { SEC_STEP_UP, type StepUpScope } from "./step-up.constants";
import type { AuthedRequest } from "../http/authed-request";
import { SessionService } from "../session/session.service";

@Injectable()
export class StepUpGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly sessions: SessionService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const required = this.reflector.getAllAndOverride<StepUpScope>(SEC_STEP_UP, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);

    if (!required) return true;

    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    if (!req.auth) throw new ForbiddenException("NO_AUTH");

    // Only admin/vendor can step-up
    if (req.auth.userType !== "admin" && req.auth.userType !== "vendor") {
      throw new ForbiddenException("STEP_UP_FORBIDDEN");
    }

    // For safety: re-read session from store (do not trust only req.auth.stepUpUntil)
    const rec = await this.sessions.get(req.auth.sid);
    if (!rec) throw new ForbiddenException("INVALID_SESSION");

    this.sessions.assertStepUp(rec, true);

    return true;
  }
}
