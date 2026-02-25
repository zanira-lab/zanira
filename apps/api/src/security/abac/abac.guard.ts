import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { ABAC_META } from "./abac.constants";
import type { AbacRuleMeta } from "./abac.decorator";
import type { AbacResourceLoader } from "./abac.resource.decorator";
import { AbacEngine } from "./abac.engine";
import { buildAbacPrincipal } from "./abac.principal";
import type { AbacPrincipal } from "./abac.principal";

/**
 * Very-high-security ABAC Guard
 * - Deny-by-default when ABAC metadata exists and fails
 * - Principal is validated + normalized (fail-closed)
 * - Never trusts client-provided scope
 * - Optional server-side resource loading
 * - Attaches DB scope constraints to req.abacScope (service MUST enforce)
 * - Best-effort deny auditing
 */
@Injectable()
export class AbacGuard implements CanActivate {
  private readonly engine = new AbacEngine();

  constructor(private readonly reflector: Reflector) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const handler = ctx.getHandler();

    const meta = this.reflector.get<AbacRuleMeta>(ABAC_META.rule, handler);
    if (!meta) return true; // ABAC not required for this endpoint

    const req = ctx.switchToHttp().getRequest();

    // ✅ High-security principal: fail-closed + immutable
    let principal: AbacPrincipal;
    try {
      principal = buildAbacPrincipal(req.user);
    } catch {
      throw new ForbiddenException("ABAC_PRINCIPAL_INVALID");
    }

    const loader = this.reflector.get<AbacResourceLoader>(
      ABAC_META.resourceLoader,
      handler,
    );

    // Load resource only if a loader exists; policies that need it will deny otherwise.
    let resource: any | null = null;
    if (loader) {
      resource = await loader(req);
    }

    const decision = this.engine.evaluate({
      policy: meta.policy,
      principal,
      resource,
      ctx: {
        action: meta.action,
        resource: meta.resource,
        sensitivity: meta.sensitivity ?? "normal",
        route: req.route?.path ?? req.url ?? meta.policy,
        ip: req.ip,
        nowMs: Date.now(),
      },
    });

    if (!decision.allow) {
      // best-effort denial audit logging (must never break request flow)
      try {
        if (req.auditLogger?.denyAbac) {
          await req.auditLogger.denyAbac({
            userId: principal.userId,
            userType: principal.userType,
            route: req.url,
            policy: meta.policy,
            reason: decision.reason,
            ip: req.ip,
          });
        } else {
          console.warn("[ABAC_DENY]", {
            userId: principal.userId,
            userType: principal.userType,
            route: req.url,
            policy: meta.policy,
            reason: decision.reason,
            ip: req.ip,
          });
        }
      } catch {
        // ignore
      }

      throw new ForbiddenException(decision.reason);
    }

    // Attach scope for DB enforcement (service MUST use)
    req.abacScope = decision.scope ?? null;
    return true;
  }
}
