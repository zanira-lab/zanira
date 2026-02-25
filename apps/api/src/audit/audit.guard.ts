import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from "@nestjs/common";

@Injectable()
export class AuditAdminGuard implements CanActivate {
  canActivate(ctx: ExecutionContext) {
    const req: any = ctx.switchToHttp().getRequest();
    const auth = req.auth;
    if (!auth) throw new ForbiddenException("FORBIDDEN");
    if (auth.userType !== "admin") throw new ForbiddenException("FORBIDDEN");
    return true;
  }
}
