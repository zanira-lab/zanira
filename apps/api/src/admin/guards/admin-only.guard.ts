// apps/api/src/admin/guards/admin-only.guard.ts
import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";

function safeStr(v: unknown, max: number) {
  const s = String(v ?? "").trim();
  if (!s) return "";
  return s.length > max ? s.slice(0, max) : s;
}

@Injectable()
export class AdminOnlyGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<any>();
    const user = req?.user;
    if (!user) throw new UnauthorizedException("unauthorized");

    const userType = safeStr(user.userType ?? user.type ?? user.actorType, 32);
    const adminId = safeStr(user.adminId ?? user.admin_id ?? user.id, 80);

    if (!adminId) throw new UnauthorizedException("missing admin identity");
    if (userType && userType !== "admin") throw new ForbiddenException("admin only");

    return true;
  }
}