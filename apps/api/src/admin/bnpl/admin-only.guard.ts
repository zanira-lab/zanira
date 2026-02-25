import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from "@nestjs/common";

@Injectable()
export class AdminOnlyGuard implements CanActivate {
  canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest() as any;
    const user = req.user;
    if (!user) throw new ForbiddenException("Auth required");
    if (user.userType !== "admin") throw new ForbiddenException("Admin only");
    return true;
  }
}
