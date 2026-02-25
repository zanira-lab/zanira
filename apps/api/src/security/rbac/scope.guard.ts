// apps/api/src/security/rbac/scope.guard.ts
import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { REQ_SCOPES } from "./require-scope";


export const SCOPES = [
  "bnpl:pricing:read",
  "bnpl:pricing:write",
  "bnpl:ops:read",
  "bnpl:ops:write",
] as const;



function toSet(v: any): Set<string> {
  if (!v) return new Set();
  if (Array.isArray(v)) return new Set(v.map(String));
  if (typeof v === "string") return new Set(v.split(",").map((s) => s.trim()).filter(Boolean));
  return new Set();
}

@Injectable()
export class ScopeGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<string[]>(REQ_SCOPES, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);

    if (!required || required.length === 0) return true;

    const req = ctx.switchToHttp().getRequest<any>();
    const user = req?.user ?? {};
    const scopes = toSet(user.scopes ?? user.scope ?? user.permissions);

    for (const s of required) {
      if (!scopes.has(s)) throw new ForbiddenException(`missing scope: ${s}`);
    }
    return true;
  }
}